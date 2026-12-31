from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from app.colors import to_real_lab


@dataclass
class Components:
    """Mapa único de componentes conexas de todos los colores."""

    ids: np.ndarray  # 0..n-1 por píxel
    color: np.ndarray
    area: np.ndarray
    boxes: np.ndarray  # x, y, w, h

    def __len__(self) -> int:
        return len(self.color)


def label_components(label_map: np.ndarray) -> Components:
    ids = np.zeros(label_map.shape, dtype=np.int32)
    colors: list[np.ndarray] = []
    stats_all: list[np.ndarray] = []
    offset = 0
    for color in np.unique(label_map):
        mask = (label_map == color).view(np.uint8)
        x, y, w, h = cv2.boundingRect(mask)
        crop = mask[y : y + h, x : x + w]
        count, comp, stats, _ = cv2.connectedComponentsWithStats(crop, connectivity=4)
        stats = stats[1:].copy()
        stats[:, 0] += x
        stats[:, 1] += y
        inside = crop.astype(bool)
        ids[y : y + h, x : x + w][inside] = comp[inside] - 1 + offset
        colors.append(np.full(count - 1, int(color), dtype=np.int32))
        stats_all.append(stats)
        offset += count - 1
    stats = np.concatenate(stats_all, axis=0)
    return Components(
        ids=ids,
        color=np.concatenate(colors),
        area=stats[:, cv2.CC_STAT_AREA].astype(np.int64),
        boxes=stats[:, :4],
    )


def count_regions(label_map: np.ndarray) -> int:
    total = 0
    for color in np.unique(label_map):
        mask = (label_map == color).view(np.uint8)
        total += cv2.connectedComponents(mask, connectivity=4)[0] - 1
    return total


def component_fraction(components: Components, mask: np.ndarray | None) -> np.ndarray:
    if mask is None:
        return np.zeros(len(components))
    inside = np.bincount(components.ids[mask], minlength=len(components))
    return inside / components.area


def _adjacency(components: Components) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    n = len(components)
    ids = components.ids.astype(np.int64)
    a = np.concatenate((ids[:, :-1].ravel(), ids[:-1, :].ravel()))
    b = np.concatenate((ids[:, 1:].ravel(), ids[1:, :].ravel()))
    keep = a != b
    a, b = a[keep], b[keep]
    keys, lengths = np.unique(np.concatenate((a * n + b, b * n + a)), return_counts=True)
    return keys // n, keys % n, lengths


def reduce_to_budget(
    label_map: np.ndarray,
    centers_lab: np.ndarray,
    budget: int,
    protected: np.ndarray | None = None,
    spared: np.ndarray | None = None,
    spared_weight: float = 4.0,
    max_rounds: int = 20,
) -> np.ndarray:
    """Fusiona primero las zonas menos visibles hasta quedar dentro del tope.

    Las zonas dentro de `protected` nunca se fusionan ni absorben vecinas.
    Las de `spared` se conservan más tiempo.
    """
    real = to_real_lab(centers_lab)
    distances = np.linalg.norm(real[:, None, :] - real[None, :, :], axis=2)
    current = label_map.copy()

    for _ in range(max_rounds):
        comps = label_components(current)
        n = len(comps)
        excess = n - budget
        if excess <= 0:
            break
        src, dst, length = _adjacency(comps)
        locked = component_fraction(comps, protected) >= 0.5
        valid = ~locked[src] & ~locked[dst]
        src, dst, length = src[valid], dst[valid], length[valid]
        if src.size == 0:
            break

        contrast = distances[comps.color[src], comps.color[dst]]
        cost = contrast / (1.0 + np.log1p(length) * 0.25)
        order = np.lexsort((cost, src))
        src, dst, contrast = src[order], dst[order], contrast[order]
        first = np.ones(len(src), dtype=bool)
        first[1:] = src[1:] != src[:-1]
        src, dst, contrast = src[first], dst[first], contrast[first]

        importance = comps.area[src] * (contrast + 6.0)
        importance = importance * (
            1.0 + (spared_weight - 1.0) * component_fraction(comps, spared)[src]
        )

        target = comps.color.copy()
        touched = np.zeros(n, dtype=bool)
        merged = 0
        limit = max(1, min(excess, n // 4))
        for k in np.argsort(importance, kind="stable"):
            s, d = int(src[k]), int(dst[k])
            if touched[s] or touched[d]:
                continue
            target[s] = comps.color[d]
            touched[s] = touched[d] = True
            merged += 1
            if merged >= limit:
                break
        if merged == 0:
            break
        current = target[comps.ids]

    return current
