from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import cv2
import numpy as np


@dataclass
class SharedContours:
    region_paths: dict[int, str]
    boundary_paths: list[str]


def _direction(a: int, b: int, stride: int) -> int:
    delta = b - a
    if delta == 1:
        return 0
    if delta == stride:
        return 1
    if delta == -1:
        return 2
    return 3


def extract_shared_contours(
    region_map: np.ndarray,
    width_mm: float,
    height_mm: float,
    epsilon_px: float,
    fine_regions: set[int] | None = None,
) -> SharedContours:
    """Extrae fronteras sobre las esquinas de los píxeles y simplifica cada una una vez."""
    h, w = region_map.shape
    stride = w + 1
    padded = np.pad(region_map.astype(np.int32, copy=False), 1, constant_values=-1)

    horizontal = padded[:-1, 1:-1] != padded[1:, 1:-1]
    vertical = padded[1:-1, :-1] != padded[1:-1, 1:]

    hy, hx = np.nonzero(horizontal)
    vy, vx = np.nonzero(vertical)
    h_start = (hy * stride + hx).astype(np.int64)
    v_start = (vy * stride + vx).astype(np.int64)

    starts = np.concatenate((h_start, v_start))
    ends = np.concatenate((h_start + 1, v_start + stride))
    edge_count = len(starts)

    # Lado derecho al recorrer starts -> ends.
    # Horizontal hacia la derecha: abajo. Vertical hacia abajo: izquierda.
    right_sides = np.concatenate(
        (padded[hy + 1, hx + 1], padded[vy + 1, vx])
    ).astype(np.int32)
    left_sides = np.concatenate(
        (padded[hy, hx + 1], padded[vy + 1, vx + 1])
    ).astype(np.int32)

    vertex_count = (h + 1) * (w + 1)
    degree = np.bincount(starts, minlength=vertex_count) + np.bincount(
        ends, minlength=vertex_count
    )

    # Adyacencia CSR.
    incident_vertices = np.concatenate((starts, ends))
    order = np.argsort(incident_vertices, kind="stable")
    incident_edges = (order % edge_count) if edge_count else order
    offsets = np.zeros(vertex_count + 1, dtype=np.int64)
    np.cumsum(degree, out=offsets[1:])

    s_list = starts.tolist()
    e_list = ends.tolist()
    off = offsets.tolist()
    adj = incident_edges.tolist()
    deg = degree.tolist()
    visited = bytearray(edge_count)

    sx = width_mm / w
    sy = height_mm / h

    def fmt(x: float, y: float) -> str:
        return f"{x * sx:.2f},{y * sy:.2f}"

    def walk(start_vertex: int, first_edge: int) -> tuple[list[int], int]:
        chain = [start_vertex]
        vertex = start_vertex
        edge = first_edge
        while True:
            visited[edge] = 1
            vertex = e_list[edge] if s_list[edge] == vertex else s_list[edge]
            chain.append(vertex)
            if deg[vertex] != 2 or vertex == start_vertex:
                break
            a = adj[off[vertex]]
            b = adj[off[vertex] + 1]
            edge = b if a == edge else a
            if visited[edge]:
                break
        return chain, first_edge

    # Cada mitad: (región, inicio, fin, dirección inicial, dirección final, cadena, invertida)
    halves: list[tuple[int, int, int, int, int, int, bool]] = []
    chains: list[dict] = []
    boundary_paths: list[str] = []
    right_list = right_sides.tolist()
    left_list = left_sides.tolist()

    def process(start_vertex: int, first_edge: int) -> None:
        chain, edge = walk(start_vertex, first_edge)
        if s_list[edge] == start_vertex:
            right = right_list[edge]
            left = left_list[edge]
        else:
            right = left_list[edge]
            left = right_list[edge]

        closed = chain[0] == chain[-1]
        # Los rasgos finos conservan mejor su forma.
        eps = epsilon_px * 0.5 if fine_regions and (left in fine_regions or right in fine_regions) else epsilon_px
        # Conservar solo los cambios de dirección antes de simplificar.
        compact = [chain[0]]
        prev_dir = _direction(chain[0], chain[1], stride)
        first_dir = prev_dir
        for i in range(1, len(chain) - 1):
            d = _direction(chain[i], chain[i + 1], stride)
            if d != prev_dir:
                compact.append(chain[i])
                prev_dir = d
        compact.append(chain[-1])
        last_dir = prev_dir

        if closed and deg[start_vertex] != 2:
            # Conservar la unión donde esta vuelta toca otras fronteras.
            pts = np.array(
                [[v % stride, v // stride] for v in compact], dtype=np.float32
            ).reshape(-1, 1, 2)
            middle = len(compact) // 2
            first = cv2.approxPolyDP(pts[: middle + 1], eps, False).reshape(-1, 2)
            second = cv2.approxPolyDP(pts[middle:], eps, False).reshape(-1, 2)
            approx = np.concatenate((first, second[1:]), axis=0)[:-1]
        elif closed:
            # Quitar el duplicado final y, si el inicio es colineal, también el inicio.
            compact.pop()
            if len(compact) > 2 and first_dir == last_dir:
                compact.pop(0)
            pts = np.array(
                [[v % stride, v // stride] for v in compact], dtype=np.float32
            ).reshape(-1, 1, 2)
            approx = cv2.approxPolyDP(pts, eps, True).reshape(-1, 2)
        else:
            pts = np.array(
                [[v % stride, v // stride] for v in compact], dtype=np.float32
            ).reshape(-1, 1, 2)
            if len(compact) > 2:
                approx = cv2.approxPolyDP(pts, eps, False).reshape(-1, 2)
            else:
                approx = pts.reshape(-1, 2)

        if closed and len(approx) < 3:
            approx = pts.reshape(-1, 2)
            if deg[start_vertex] != 2:
                approx = approx[:-1]
        points = [fmt(float(x), float(y)) for x, y in approx]
        original = pts.reshape(-1, 2)
        if closed and deg[start_vertex] != 2:
            original = original[:-1]
        original_points = [fmt(float(x), float(y)) for x, y in original]

        chain_id = len(chains)
        chains.append(
            {
                "points": points,
                "original": original_points,
                "closed": closed,
                "internal": right != -1 and left != -1,
            }
        )

        if right != -1:
            halves.append(
                (right, chain[0], chain[-1], first_dir, last_dir, chain_id, False)
            )
        if left != -1:
            halves.append(
                (
                    left,
                    chain[-1],
                    chain[0],
                    (last_dir + 2) % 4,
                    (first_dir + 2) % 4,
                    chain_id,
                    True,
                )
            )

    junction_vertices = np.flatnonzero((degree > 0) & (degree != 2)).tolist()
    for vertex in junction_vertices:
        for k in range(off[vertex], off[vertex + 1]):
            edge = adj[k]
            if not visited[edge]:
                process(vertex, edge)

    # Ciclos cerrados sin uniones, por ejemplo una región dentro de otra.
    for edge in range(edge_count):
        if not visited[edge]:
            process(s_list[edge], edge)

    outgoing: dict[tuple[int, int], list[int]] = defaultdict(list)
    for i, (region, start, end, _, _, _, _) in enumerate(halves):
        outgoing[(region, start)].append(i)

    def assemble() -> tuple[dict[int, list[str]], set[int]]:
        subpaths: dict[int, list[str]] = defaultdict(list)
        restore: set[int] = set()
        used = bytearray(len(halves))

        for i, half in enumerate(halves):
            if used[i]:
                continue
            region = half[0]
            loop: list[str] = []
            loop_chains: list[int] = []
            current = i
            while not used[current]:
                used[current] = 1
                _, start, end, _, last_dir, chain_id, reverse = halves[current]
                points = chains[chain_id]["points"]
                if reverse:
                    points = points[::-1]
                loop_chains.append(chain_id)
                if start == end:
                    loop.extend(points)
                    break
                if loop:
                    loop.extend(points[1:])
                else:
                    loop.extend(points)

                candidates = [
                    c
                    for c in outgoing.get((region, end), ())
                    if (not used[c] or c == i)
                    and halves[c][1] != halves[c][2]
                ]
                if not candidates:
                    break

                # En contactos diagonales, girar hacia la región para mantener
                # separados los contornos que solo se tocan en una esquina.
                def turn_rank(c: int) -> int:
                    turn = (halves[c][3] - last_dir) % 4
                    if turn == 1:
                        return 0
                    if turn == 0:
                        return 1
                    if turn == 3:
                        return 2
                    return 3

                current = min(candidates, key=turn_rank)

            if len(loop) > 1 and loop[0] == loop[-1]:
                loop.pop()

            coords = [tuple(map(float, point.split(","))) for point in loop]
            area = 0.5 * sum(
                coords[j][0] * coords[(j + 1) % len(coords)][1]
                - coords[(j + 1) % len(coords)][0] * coords[j][1]
                for j in range(len(coords))
            )
            if len(loop) < 3 or abs(area) < 1e-8:
                for chain_id in loop_chains:
                    if chains[chain_id]["points"] != chains[chain_id]["original"]:
                        restore.add(chain_id)
            if len(loop) >= 3:
                subpaths[region].append("M " + " L ".join(loop) + " Z")

        return subpaths, restore

    subpaths, restore = assemble()
    if restore:
        # Recuperar la geometría original de contornos pequeños que colapsaron,
        # manteniendo la misma frontera para ambas regiones vecinas.
        for chain_id in restore:
            chains[chain_id]["points"] = chains[chain_id]["original"]
        subpaths, _ = assemble()

    for chain in chains:
        if chain["internal"]:
            path = "M " + " L ".join(chain["points"])
            if chain["closed"]:
                path += " Z"
            boundary_paths.append(path)

    region_paths = {
        region: " ".join(parts) for region, parts in subpaths.items()
    }
    return SharedContours(region_paths=region_paths, boundary_paths=boundary_paths)
