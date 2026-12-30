from __future__ import annotations

import math

import cv2
import numpy as np

# Desviación máxima por canal respecto al color de la paleta.
MAX_EDGE_SHIFT = 22.0
TEXTURE_AMPLITUDE = 4.0
REFERENCE_SIDE = 680


def _round_edges(
    labels: np.ndarray, colors: np.ndarray, sigma: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Redondea los escalones del contorno y guarda el color vecino de cada píxel."""
    h, w = labels.shape
    pad = int(math.ceil(sigma * 3))
    best = labels.copy()
    second = labels.copy()
    best_w = np.zeros((h, w), np.float32)
    second_w = np.zeros((h, w), np.float32)

    for color in colors:
        mask = (labels == color).view(np.uint8)
        x, y, bw, bh = cv2.boundingRect(mask)
        box = (slice(max(0, y - pad), min(h, y + bh + pad)), slice(max(0, x - pad), min(w, x + bw + pad)))
        weight = cv2.GaussianBlur(
            mask[box].astype(np.float32), (0, 0), sigma, borderType=cv2.BORDER_REPLICATE
        )
        b, s, bw_, sw_ = best[box], second[box], best_w[box], second_w[box]
        wins = weight > bw_
        runner = ~wins & (weight > sw_)
        s[wins] = b[wins]
        sw_[wins] = bw_[wins]
        s[runner] = color
        sw_[runner] = weight[runner]
        b[wins] = color
        bw_[wins] = weight[wins]

    share = second_w / np.maximum(best_w + second_w, 1e-6)
    return best, second, share


def _noise(shape: tuple[int, int], cell: float, rng: np.random.Generator) -> np.ndarray:
    h, w = shape
    small = rng.standard_normal((max(2, int(h / cell) + 2), max(2, int(w / cell) + 2))).astype(np.float32)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC)


def _strokes(shape: tuple[int, int], angle: float, rng: np.random.Generator) -> np.ndarray:
    """Ruido alargado en una dirección, como las cerdas de un pincel."""
    h, w = shape
    grain = _noise(shape, 1.6, rng)
    length = 11
    kernel = np.zeros((length, length), np.float32)
    c = length // 2
    dx, dy = math.cos(angle) * c, math.sin(angle) * c
    cv2.line(kernel, (int(c - dx), int(c - dy)), (int(c + dx), int(c + dy)), 1.0, 1, cv2.LINE_AA)
    out = cv2.filter2D(grain, cv2.CV_32F, kernel / kernel.sum(), borderType=cv2.BORDER_REFLECT)
    return out / max(float(out.std()), 1e-6)


def _paint_texture(labels: np.ndarray, palette: np.ndarray) -> np.ndarray:
    rng = np.random.default_rng(29)
    h, w = labels.shape
    scale = min(1.0, REFERENCE_SIDE / max(h, w))
    shape = (max(1, round(h * scale)), max(1, round(w * scale)))
    small = cv2.resize(labels.astype(np.float32), shape[::-1], interpolation=cv2.INTER_NEAREST)
    # Cada color lleva su propia dirección de pincelada.
    layers = [_strokes(shape, math.radians(a), rng) for a in (25, 70, 115, 155)]
    strokes = np.zeros(shape, np.float32)
    direction = palette.astype(np.int32).sum(axis=1) % len(layers)
    choice = direction[small.astype(np.int32)]
    for i, layer in enumerate(layers):
        np.copyto(strokes, layer, where=choice == i)
    broad = _noise(shape, 28, rng)
    texture = np.clip(0.5 * strokes + 0.5 * broad, -1.6, 1.6) / 1.6
    return cv2.resize(texture, (w, h), interpolation=cv2.INTER_LINEAR)


def render_simulation(
    label_map: np.ndarray,
    centers_bgr: np.ndarray,
    protected: np.ndarray | None = None,
    faces: np.ndarray | None = None,
) -> np.ndarray:
    """Pinta las zonas con bordes suaves y una textura sutil de pincel.

    Solo usa el mapa de zonas y la paleta, y cada píxel queda cerca de su color.
    """
    labels = label_map.astype(np.int32)
    palette = np.asarray(centers_bgr, dtype=np.float32)
    colors = np.unique(labels)
    # Escala relativa al tamaño de la imagen: vista previa y entrega se ven igual.
    unit = max(labels.shape) / REFERENCE_SIDE

    rounded, neighbor, share = _round_edges(labels, colors, max(0.8, 1.5 * unit))
    face_mix = None
    if faces is not None and faces.any():
        # Dentro de los rostros se suaviza menos para no perder la expresión.
        f_rounded, f_neighbor, f_share = _round_edges(labels, colors, max(0.6, 0.8 * unit))
        rounded = np.where(faces, f_rounded, rounded)
        neighbor = np.where(faces, f_neighbor, neighbor)
        share = np.where(faces, f_share, share)
        face_mix = cv2.GaussianBlur(faces.astype(np.float32), (0, 0), max(1.0, 4 * unit))
    if protected is not None and protected.any():
        # Ojos y boca conservan su forma exacta.
        keep = cv2.dilate(protected.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
        neighbor = np.where(keep, np.where(rounded == labels, neighbor, rounded), neighbor)
        rounded = np.where(keep, labels, rounded)

    base = palette[rounded]
    diff = palette[neighbor] - base
    contrast = np.abs(diff).max(axis=2)
    # Los tonos cercanos se funden con suavidad; los contrastes altos solo se suavizan.
    soft = np.clip((90.0 - contrast) / 50.0, 0.0, 1.0)
    if face_mix is not None:
        soft = soft * (1.0 - 0.6 * face_mix)
    crisp = np.clip((share - 0.5 + 0.22 / max(unit, 0.7)) * max(unit, 0.7) / 0.22, 0.0, 1.0) * 0.5
    mix = crisp + (share - crisp) * soft
    mix = np.where(share < 0.02, 0.0, mix)
    mix = np.minimum(mix, MAX_EDGE_SHIFT / np.maximum(contrast, 1e-6))
    painted = base + diff * mix[:, :, None]

    texture = _paint_texture(rounded, palette)
    # En tonos muy oscuros o muy claros la textura se atenúa.
    light = base.mean(axis=2)
    gain = np.clip(np.minimum(light, 255.0 - light) / 40.0, 0.35, 1.0)
    if face_mix is not None:
        gain = gain * (1.0 - 0.7 * face_mix)
    painted += np.round(texture * gain * TEXTURE_AMPLITUDE)[:, :, None]
    return np.clip(np.rint(painted), 0, 255).astype(np.uint8)
