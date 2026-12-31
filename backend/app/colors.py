from __future__ import annotations

import cv2
import numpy as np

MIN_COLOR_DELTA = 8.0
# Distancia mínima sobre el RGB ya redondeado que verá el usuario.
MIN_FINAL_COLOR_DELTA = 7.0


def to_real_lab(lab: np.ndarray) -> np.ndarray:
    """Convierte Lab de OpenCV (escala 8 bits) a CIELAB estándar."""
    out = np.asarray(lab, dtype=np.float64).copy()
    out[..., 0] *= 100.0 / 255.0
    out[..., 1:] -= 128.0
    return out


def ciede2000(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    """Diferencia perceptual CIEDE2000 entre colores CIELAB estándar."""
    x = np.asarray(lab1, dtype=np.float64)
    y = np.asarray(lab2, dtype=np.float64)
    l1, a1, b1 = x[..., 0], x[..., 1], x[..., 2]
    l2, a2, b2 = y[..., 0], y[..., 1], y[..., 2]

    c1 = np.hypot(a1, b1)
    c2 = np.hypot(a2, b2)
    cb = (c1 + c2) / 2.0
    g = 0.5 * (1.0 - np.sqrt(cb**7 / (cb**7 + 25.0**7)))
    a1p = (1.0 + g) * a1
    a2p = (1.0 + g) * a2
    c1p = np.hypot(a1p, b1)
    c2p = np.hypot(a2p, b2)
    h1 = np.degrees(np.arctan2(b1, a1p)) % 360.0
    h2 = np.degrees(np.arctan2(b2, a2p)) % 360.0

    dl = l2 - l1
    dc = c2p - c1p
    dh = h2 - h1
    dh = np.where(dh > 180.0, dh - 360.0, dh)
    dh = np.where(dh < -180.0, dh + 360.0, dh)
    dh = np.where(c1p * c2p == 0, 0.0, dh)
    d_h = 2.0 * np.sqrt(c1p * c2p) * np.sin(np.radians(dh / 2.0))

    lb = (l1 + l2) / 2.0
    cbp = (c1p + c2p) / 2.0
    hb = (h1 + h2) / 2.0
    hb = np.where(
        np.abs(h1 - h2) > 180.0,
        np.where(h1 + h2 < 360.0, hb + 180.0, hb - 180.0),
        hb,
    )
    hb = np.where(c1p * c2p == 0, h1 + h2, hb)

    t = (
        1.0
        - 0.17 * np.cos(np.radians(hb - 30.0))
        + 0.24 * np.cos(np.radians(2.0 * hb))
        + 0.32 * np.cos(np.radians(3.0 * hb + 6.0))
        - 0.20 * np.cos(np.radians(4.0 * hb - 63.0))
    )
    sl = 1.0 + 0.015 * (lb - 50.0) ** 2 / np.sqrt(20.0 + (lb - 50.0) ** 2)
    sc = 1.0 + 0.045 * cbp
    sh = 1.0 + 0.015 * cbp * t
    rt = (
        -2.0
        * np.sqrt(cbp**7 / (cbp**7 + 25.0**7))
        * np.sin(np.radians(60.0 * np.exp(-(((hb - 275.0) / 25.0) ** 2))))
    )
    return np.sqrt(
        (dl / sl) ** 2
        + (dc / sc) ** 2
        + (d_h / sh) ** 2
        + rt * (dc / sc) * (d_h / sh)
    )


def palette_distances(centers: np.ndarray) -> np.ndarray:
    real = to_real_lab(centers)
    return ciede2000(real[:, None, :], real[None, :, :])


def assign_labels(flat: np.ndarray, centers: np.ndarray) -> np.ndarray:
    labels = np.empty(len(flat), dtype=np.int32)
    chunk = 100_000
    centers_t = np.ascontiguousarray(centers.T, dtype=np.float32)
    offset = np.sum(centers_t * centers_t, axis=0)
    for start in range(0, len(flat), chunk):
        end = min(start + chunk, len(flat))
        block = flat[start:end].astype(np.float32, copy=False)
        labels[start:end] = np.argmin(offset - 2.0 * (block @ centers_t), axis=1)
    return labels


def centers_to_bgr(centers: np.ndarray) -> np.ndarray:
    u8 = np.clip(np.round(centers), 0, 255).astype(np.uint8).reshape(1, -1, 3)
    return cv2.cvtColor(u8, cv2.COLOR_LAB2BGR).reshape(-1, 3)


def rounded_centers_lab(centers: np.ndarray) -> np.ndarray:
    """Lab de los centros después de convertirlos a BGR de 8 bits."""
    bgr = centers_to_bgr(centers)
    lab = cv2.cvtColor(bgr.reshape(1, -1, 3), cv2.COLOR_BGR2LAB).reshape(-1, 3)
    return lab.astype(np.float32)


def _same_rounded_bgr(left: np.ndarray, right: np.ndarray) -> bool:
    return bool(np.array_equal(left, right))


def _merge_closest_groups(
    groups: list[dict],
    distances: np.ndarray,
    threshold: float,
    rounded_bgr: np.ndarray | None = None,
) -> bool:
    np.fill_diagonal(distances, np.inf)
    i, j = np.unravel_index(int(np.argmin(distances)), distances.shape)
    close = float(distances[i, j]) < threshold
    identical = False
    if rounded_bgr is not None:
        identical = _same_rounded_bgr(rounded_bgr[int(i)], rounded_bgr[int(j)])
    if not close and not identical:
        return False
    a, b = groups[int(i)], groups[int(j)]
    total = a["count"] + b["count"]
    a["center"] = (a["center"] * a["count"] + b["center"] * b["count"]) / total
    a["count"] = total
    a["members"].extend(b["members"])
    groups.pop(int(j))
    return True


def merge_similar_centers(
    centers: np.ndarray, counts: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """Fusiona los pares más parecidos y devuelve centros y mapeo de etiquetas."""
    groups: list[dict] = []
    for i in range(len(centers)):
        if counts[i] > 0:
            groups.append(
                {
                    "center": centers[i].astype(np.float64).copy(),
                    "count": float(counts[i]),
                    "members": [i],
                }
            )

    while len(groups) > 1:
        current = np.array([g["center"] for g in groups])
        if not _merge_closest_groups(groups, palette_distances(current), MIN_COLOR_DELTA):
            break

    # El redondeo a RGB de 8 bits puede acercar centros que en Lab parecían distintos.
    while len(groups) > 1:
        current = np.array([g["center"] for g in groups], dtype=np.float32)
        rounded_lab = rounded_centers_lab(current)
        rounded_bgr = centers_to_bgr(current)
        if not _merge_closest_groups(
            groups,
            palette_distances(rounded_lab),
            MIN_FINAL_COLOR_DELTA,
            rounded_bgr=rounded_bgr,
        ):
            break

    mapping = np.zeros(len(centers), dtype=np.int32)
    for idx, group in enumerate(groups):
        mapping[group["members"]] = idx
    merged = np.array([g["center"] for g in groups], dtype=np.float32)
    return merged, mapping


def _split_cluster(points: np.ndarray) -> np.ndarray | None:
    if len(points) < 20:
        return None
    mean = points.mean(axis=0)
    centered = points - mean
    cov = centered.T @ centered / len(points)
    values, vectors = np.linalg.eigh(cov)
    if values[-1] <= 1e-6:
        return None
    axis = vectors[:, -1]
    projection = centered @ axis
    low_limit, high_limit = np.percentile(projection, [25, 75])
    low = projection <= low_limit
    high = projection >= high_limit
    if not low.any() or not high.any():
        return None
    centers = np.stack((points[low].mean(axis=0), points[high].mean(axis=0)))
    if np.allclose(centers[0], centers[1]):
        return None

    for _ in range(12):
        d0 = np.sum((points - centers[0]) ** 2, axis=1)
        d1 = np.sum((points - centers[1]) ** 2, axis=1)
        first = d0 <= d1
        if first.sum() < 5 or (~first).sum() < 5:
            return None
        updated = np.stack((points[first].mean(axis=0), points[~first].mean(axis=0)))
        if np.allclose(updated, centers, atol=1e-3):
            centers = updated
            break
        centers = updated
    return centers.astype(np.float32)


def refine_palette(
    bgr: np.ndarray,
    label_map: np.ndarray,
    centers: np.ndarray,
    target_colors: int,
    seed: int = 42,
    weights: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Fusiona colores similares y reutiliza los liberados donde hay más variación."""
    flat = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32).reshape(-1, 3)
    counts = np.bincount(label_map.ravel(), minlength=len(centers))
    merge_counts = counts
    if weights is not None:
        merge_counts = np.bincount(
            label_map.ravel(), weights=weights.ravel(), minlength=len(centers)
        )
    merged, mapping = merge_similar_centers(centers, merge_counts)
    freed = int(np.count_nonzero(counts)) - len(merged)
    if freed <= 0:
        return mapping[label_map].reshape(label_map.shape), merged

    rng = np.random.default_rng(seed)
    sample_size = min(len(flat), 35_000)
    sample_idx = rng.choice(flat.shape[0], size=sample_size, replace=False)
    if weights is not None:
        probability = weights.ravel().astype(np.float64)
        probability /= probability.sum()
        sample_idx = rng.choice(
            flat.shape[0], size=sample_size, replace=True, p=probability
        )
    sample = flat[sample_idx]

    current = merged.copy()
    limit = min(target_colors, len(current) + freed)

    while len(current) < limit:
        sample_labels = assign_labels(sample, current)
        errors = np.zeros(len(current), dtype=np.float64)
        residual = np.sum((sample - current[sample_labels]) ** 2, axis=1)
        np.add.at(errors, sample_labels, residual)

        best_candidate = None
        best_gain = 0.0
        min_support = max(10, int(len(sample) * 0.008))

        for idx in np.argsort(errors)[::-1]:
            if errors[idx] <= best_gain:
                break
            points = sample[sample_labels == idx]
            split = _split_cluster(points)
            if split is None:
                continue

            candidate = np.concatenate(
                (np.delete(current, int(idx), axis=0), split), axis=0
            )
            real = to_real_lab(candidate)
            rounded_real = to_real_lab(rounded_centers_lab(candidate))
            rounded_bgr = centers_to_bgr(candidate)
            valid = True
            for n in (len(candidate) - 2, len(candidate) - 1):
                d = ciede2000(real[n][None, :], real)
                d[n] = np.inf
                if float(d.min()) < MIN_COLOR_DELTA:
                    valid = False
                    break
                final_d = ciede2000(rounded_real[n][None, :], rounded_real)
                final_d[n] = np.inf
                same_rgb = np.all(rounded_bgr == rounded_bgr[n], axis=1)
                same_rgb[n] = False
                if float(final_d.min()) < MIN_FINAL_COLOR_DELTA or bool(np.any(same_rgb)):
                    valid = False
                    break
            if not valid:
                continue

            split_labels = assign_labels(points, split)
            support = np.bincount(split_labels, minlength=2)
            if int(support.min()) < min_support:
                continue
            new_error = float(np.sum((points - split[split_labels]) ** 2))
            gain = float(errors[idx]) - new_error
            if gain > best_gain:
                best_gain = gain
                best_candidate = candidate.astype(np.float32)

        if best_candidate is None:
            break
        current = best_candidate

    labels = assign_labels(flat, current).reshape(label_map.shape)
    return labels, current


_COLOR_NAMES: tuple[tuple[str, tuple[int, int, int]], ...] = (
    ("Blanco", (250, 250, 250)),
    ("Marfil", (250, 244, 228)),
    ("Crema", (245, 232, 200)),
    ("Gris claro", (205, 205, 205)),
    ("Gris", (150, 150, 150)),
    ("Gris oscuro", (90, 90, 90)),
    ("Gris carbón", (55, 55, 58)),
    ("Negro", (20, 20, 22)),
    ("Negro cálido", (38, 30, 26)),
    ("Blanco hueso", (240, 236, 226)),
    ("Beige claro", (235, 222, 200)),
    ("Gris cálido", (160, 150, 140)),
    ("Café medio", (130, 90, 62)),
    ("Café rojizo", (125, 65, 45)),
    ("Marrón", (85, 65, 50)),
    ("Rosa claro", (248, 210, 215)),
    ("Rosa", (238, 160, 175)),
    ("Rosa viejo", (200, 130, 135)),
    ("Fucsia", (210, 50, 130)),
    ("Coral", (240, 120, 100)),
    ("Salmón", (245, 160, 135)),
    ("Durazno", (250, 205, 175)),
    ("Rojo", (205, 40, 40)),
    ("Rojo oscuro", (140, 30, 35)),
    ("Vino tinto", (100, 25, 45)),
    ("Terracota", (185, 90, 60)),
    ("Naranja", (240, 130, 30)),
    ("Naranja claro", (250, 180, 110)),
    ("Mostaza", (210, 165, 45)),
    ("Ocre", (190, 135, 55)),
    ("Amarillo", (245, 215, 50)),
    ("Amarillo claro", (250, 238, 150)),
    ("Beige", (220, 200, 170)),
    ("Arena", (205, 180, 140)),
    ("Caramelo", (180, 120, 70)),
    ("Canela", (160, 105, 70)),
    ("Café claro", (150, 115, 85)),
    ("Café", (110, 75, 50)),
    ("Café oscuro", (70, 48, 35)),
    ("Chocolate", (90, 55, 40)),
    ("Topo", (130, 115, 105)),
    ("Oliva", (120, 120, 50)),
    ("Verde oliva oscuro", (80, 85, 40)),
    ("Verde lima", (170, 210, 70)),
    ("Verde claro", (170, 215, 150)),
    ("Verde menta", (170, 225, 195)),
    ("Verde salvia", (140, 160, 125)),
    ("Verde", (60, 150, 70)),
    ("Verde bosque", (40, 95, 55)),
    ("Verde oscuro", (25, 60, 40)),
    ("Turquesa", (50, 180, 180)),
    ("Aguamarina", (130, 210, 215)),
    ("Verde azulado", (30, 120, 125)),
    ("Celeste", (150, 200, 240)),
    ("Azul claro", (120, 165, 215)),
    ("Azul grisáceo", (120, 140, 165)),
    ("Azul", (45, 95, 200)),
    ("Azul petróleo", (30, 80, 105)),
    ("Azul oscuro", (30, 50, 110)),
    ("Azul noche", (20, 28, 55)),
    ("Lavanda", (195, 180, 225)),
    ("Lila", (170, 130, 200)),
    ("Morado", (110, 60, 150)),
    ("Morado oscuro", (65, 40, 90)),
    ("Malva", (165, 130, 150)),
    ("Ciruela", (110, 60, 90)),
)


def _rgb_to_real_lab(rgb: np.ndarray) -> np.ndarray:
    bgr = np.asarray(rgb, dtype=np.uint8).reshape(1, -1, 3)[..., ::-1]
    lab = cv2.cvtColor(np.ascontiguousarray(bgr), cv2.COLOR_BGR2LAB).reshape(-1, 3)
    return to_real_lab(lab)


_COLOR_NAME_LAB = _rgb_to_real_lab(np.array([rgb for _, rgb in _COLOR_NAMES]))


def color_name(rgb: list[int] | tuple[int, int, int]) -> str:
    """Nombre en español más cercano a un color RGB."""
    lab = _rgb_to_real_lab(np.array([rgb]))
    distances = ciede2000(lab, _COLOR_NAME_LAB)
    return _COLOR_NAMES[int(np.argmin(distances))][0]
