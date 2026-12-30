from __future__ import annotations

import cv2
import numpy as np

from app.colors import to_real_lab
from app.schemas import DetailLevel

# pasadas de mayoría, ventana mm, ancho de franjas a reducir mm, contraste máximo
SMOOTH_RULES: dict[DetailLevel, tuple[int, float, float, float]] = {
    "amplio": (2, 3.2, 4.0, 32.0),
    "medio": (2, 2.4, 3.2, 32.0),
    "fino": (1, 1.3, 1.6, 24.0),
}


def _kernel_size(size_mm: float, px_per_mm: float) -> int:
    size = max(3, int(round(size_mm * px_per_mm)))
    return size if size % 2 == 1 else size + 1


def _majority_pass(
    labels: np.ndarray,
    distances: np.ndarray,
    kernel_size: int,
    max_contrast: float,
) -> np.ndarray:
    h, w = labels.shape
    radius = kernel_size // 2
    colors = np.unique(labels)

    # Frecuencia local del color actual y del mejor candidato similar.
    own = np.zeros((h, w), dtype=np.float32)
    boxes: list[tuple[int, int, int, int, int]] = []
    for color in colors:
        x, y, bw, bh = cv2.boundingRect((labels == color).view(np.uint8))
        if bw == 0 or bh == 0:
            continue
        x0, y0 = max(0, x - radius), max(0, y - radius)
        x1, y1 = min(w, x + bw + radius), min(h, y + bh + radius)
        boxes.append((int(color), x0, y0, x1, y1))

    frequencies: dict[int, np.ndarray] = {}
    # Guardar frecuencias cuantizadas limita la memoria en imágenes grandes.
    for color, x0, y0, x1, y1 in boxes:
        crop = labels[y0:y1, x0:x1]
        mask = (crop == color).astype(np.float32)
        freq = cv2.boxFilter(
            mask,
            cv2.CV_32F,
            (kernel_size, kernel_size),
            borderType=cv2.BORDER_REPLICATE,
        )
        own[y0:y1, x0:x1][crop == color] = freq[crop == color]
        frequencies[color] = np.rint(freq * 255.0).astype(np.uint8)

    best = labels.copy()
    best_score = own.copy()
    for color, x0, y0, x1, y1 in boxes:
        crop = labels[y0:y1, x0:x1]
        freq = frequencies[color].astype(np.float32) / 255.0
        score = best_score[y0:y1, x0:x1]
        allowed = distances[crop, color] <= max_contrast
        change = (
            allowed
            & (crop != color)
            & (freq >= 0.38)
            & (freq > score + 0.05)
        )
        best[y0:y1, x0:x1][change] = color
        score[change] = freq[change]

    return best


def _reduce_thin_strips(
    labels: np.ndarray,
    distances: np.ndarray,
    kernel_size: int,
    max_contrast: float,
) -> np.ndarray:
    h, w = labels.shape
    radius = kernel_size // 2
    kernel = cv2.getStructuringElement(
        cv2.MORPH_ELLIPSE, (kernel_size, kernel_size)
    )
    thin = np.zeros((h, w), dtype=bool)

    for color in np.unique(labels):
        mask_full = labels == color
        x, y, bw, bh = cv2.boundingRect(mask_full.view(np.uint8))
        x0, y0 = max(0, x - radius), max(0, y - radius)
        x1, y1 = min(w, x + bw + radius), min(h, y + bh + radius)
        mask = mask_full[y0:y1, x0:x1].astype(np.uint8)
        padded = cv2.copyMakeBorder(
            mask, radius, radius, radius, radius, cv2.BORDER_REPLICATE
        )
        opened = cv2.morphologyEx(padded, cv2.MORPH_OPEN, kernel)
        opened = opened[radius:-radius, radius:-radius]
        thin[y0:y1, x0:x1] |= (mask > 0) & (opened == 0)

    if not thin.any() or thin.all():
        return labels

    result = labels.copy()

    # Procesar componentes de cada color para conservar detalles de alto contraste.
    for color_value in np.unique(labels[thin]):
        color = int(color_value)
        full = (labels == color) & thin
        ox, oy, ow, oh = cv2.boundingRect(full.view(np.uint8))
        count, comp, stats, _ = cv2.connectedComponentsWithStats(
            full[oy : oy + oh, ox : ox + ow].view(np.uint8), connectivity=4
        )
        comp = np.pad(comp, 1)
        row = distances[color]
        for cid in range(1, count):
            x, y, bw, bh, _ = stats[cid].tolist()
            x0, y0 = max(0, ox + x - 1), max(0, oy + y - 1)
            x1, y1 = min(w, ox + x + bw + 1), min(h, oy + y + bh + 1)
            component = comp[y0 - oy + 1 : y1 - oy + 1, x0 - ox + 1 : x1 - ox + 1] == cid
            crop = labels[y0:y1, x0:x1]

            neighbors = np.zeros_like(component)
            neighbors[1:, :] |= component[:-1, :]
            neighbors[:-1, :] |= component[1:, :]
            neighbors[:, 1:] |= component[:, :-1]
            neighbors[:, :-1] |= component[:, 1:]
            neighbors &= ~component

            neighbor_colors = crop[neighbors]
            neighbor_colors = neighbor_colors[neighbor_colors != color]
            if neighbor_colors.size == 0:
                continue

            histogram = np.bincount(neighbor_colors, minlength=len(distances))
            values = np.flatnonzero(histogram)
            counts = histogram[values]
            dist = row[values]
            similar = dist <= max_contrast
            if not similar.any():
                continue

            values, counts, dist = values[similar], counts[similar], dist[similar]
            scores = counts / (1.0 + (dist / 12.0) ** 2)
            replacement = int(values[int(np.argmax(scores))])
            result[y0:y1, x0:x1][component] = replacement

    return result


def smooth_labels(
    label_map: np.ndarray,
    centers_lab: np.ndarray,
    px_per_mm: float,
    detail_level: DetailLevel,
    faces: np.ndarray | None = None,
) -> np.ndarray:
    passes, window_mm, strip_mm, max_contrast = SMOOTH_RULES[detail_level]
    real = to_real_lab(centers_lab)
    distances = np.linalg.norm(real[:, None, :] - real[None, :, :], axis=2)

    result = label_map.astype(np.int32, copy=True)
    window = _kernel_size(window_mm, px_per_mm)
    for _ in range(passes):
        result = _majority_pass(result, distances, window, max_contrast)

    strip_kernel = _kernel_size(strip_mm, px_per_mm)
    result = _reduce_thin_strips(result, distances, strip_kernel, max_contrast)

    if faces is not None and faces.any():
        # Procesar solo el entorno de los rostros con un suavizado más ligero.
        x, y, bw, bh = cv2.boundingRect(faces.astype(np.uint8))
        pad = 3
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1 = min(label_map.shape[1], x + bw + pad)
        y1 = min(label_map.shape[0], y + bh + pad)
        detail = label_map[y0:y1, x0:x1].astype(np.int32, copy=True)
        # La piel se suaviza a medias; ojos y boca se fijan después como zonas propias.
        detail = _majority_pass(detail, distances, _kernel_size(window_mm * 0.5, px_per_mm), 20.0)
        detail = _reduce_thin_strips(
            detail, distances, _kernel_size(strip_mm * 0.5, px_per_mm), 20.0
        )
        mask = faces[y0:y1, x0:x1]
        result[y0:y1, x0:x1][mask] = detail[mask]

    return result
