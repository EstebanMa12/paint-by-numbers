from __future__ import annotations

import logging
import math
import threading
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from sklearn.cluster import KMeans

from app.colors import MIN_COLOR_DELTA, assign_labels, ciede2000, to_real_lab
from app.schemas import CropBox

logger = logging.getLogger(__name__)

MODEL_PATH = Path(__file__).resolve().parent / "models" / "face_detection_yunet_2023mar.onnx"
DETECTION_THRESHOLD = 0.82
_detector_lock = threading.Lock()
_detector = None


@dataclass
class Face:
    # Coordenadas en píxeles
    x: float
    y: float
    w: float
    h: float
    confidence: float
    landmarks: np.ndarray | None = None
    shadowed: bool = False


def detect_faces(bgr: np.ndarray) -> tuple[list[Face], bool]:
    """Detecta rostros localmente. Si el detector falla, la plantilla sigue generándose."""
    h, w = bgr.shape[:2]
    if min(h, w) < 16:
        return [], True
    try:
        scale = min(1.0, 1000.0 / max(h, w))
        image = bgr
        if scale < 1.0:
            image = cv2.resize(
                bgr,
                (max(1, round(w * scale)), max(1, round(h * scale))),
                interpolation=cv2.INTER_AREA,
            )
        ih, iw = image.shape[:2]
        with _detector_lock:
            global _detector
            if _detector is None:
                previous = cv2.utils.logging.getLogLevel()
                try:
                    cv2.utils.logging.setLogLevel(cv2.utils.logging.LOG_LEVEL_ERROR)
                    _detector = cv2.FaceDetectorYN.create(
                        str(MODEL_PATH), "", (iw, ih), DETECTION_THRESHOLD, 0.3, 5000
                    )
                finally:
                    cv2.utils.logging.setLogLevel(previous)
            _detector.setInputSize((iw, ih))
            _, found = _detector.detect(image)
    except cv2.error:
        logger.warning("No se pudo ejecutar la detección de rostros.", exc_info=True)
        return [], False

    if found is None:
        return [], True

    sx, sy = w / iw, h / ih
    faces: list[Face] = []
    for row in found:
        x, y, fw, fh = (float(v) for v in row[:4])
        x0, y0 = max(0.0, x * sx), max(0.0, y * sy)
        x1, y1 = min(float(w), (x + fw) * sx), min(float(h), (y + fh) * sy)
        if x1 - x0 < 4 or y1 - y0 < 4:
            continue
        landmarks = row[4:14].reshape(5, 2).astype(np.float32) * np.array(
            [sx, sy], dtype=np.float32
        )
        faces.append(
            Face(x0, y0, x1 - x0, y1 - y0, float(row[-1]), landmarks)
        )
    faces.sort(key=lambda f: f.x)
    return faces, True


def transform_faces(
    faces: list[Face],
    x0: int,
    y0: int,
    crop_w: int,
    crop_h: int,
    out_w: int,
    out_h: int,
) -> tuple[list[Face], int]:
    """Lleva los rostros al recorte y cuenta los que quedan fuera o cortados."""
    result: list[Face] = []
    outside = 0
    sx, sy = out_w / crop_w, out_h / crop_h
    for f in faces:
        ax0 = max(f.x, x0)
        ay0 = max(f.y, y0)
        ax1 = min(f.x + f.w, x0 + crop_w)
        ay1 = min(f.y + f.h, y0 + crop_h)
        visible = max(0.0, ax1 - ax0) * max(0.0, ay1 - ay0)
        fraction = visible / max(f.w * f.h, 1e-6)
        if fraction < 0.85:
            outside += 1
        if fraction < 0.4:
            continue
        landmarks = None
        if f.landmarks is not None:
            landmarks = (f.landmarks - np.array([x0, y0], dtype=np.float32)) * np.array(
                [sx, sy], dtype=np.float32
            )
        result.append(
            Face(
                (ax0 - x0) * sx,
                (ay0 - y0) * sy,
                (ax1 - ax0) * sx,
                (ay1 - ay0) * sy,
                f.confidence,
                landmarks,
            )
        )
    return result, outside


def _ellipse(shape: tuple[int, int], f: Face, expand: float = 1.0) -> np.ndarray:
    mask = np.zeros(shape, dtype=np.uint8)
    center = (int(round(f.x + f.w / 2)), int(round(f.y + f.h * 0.5)))
    axes = (
        max(1, int(round(f.w * 0.56 * expand))),
        max(1, int(round(f.h * 0.56 * expand))),
    )
    cv2.ellipse(mask, center, axes, 0, 0, 360, 1, -1)
    return mask.astype(bool)


def face_mask(shape: tuple[int, int], faces: list[Face]) -> np.ndarray:
    mask = np.zeros(shape, dtype=bool)
    for f in faces:
        mask |= _ellipse(shape, f)
    return mask


def mark_shadowed_faces(bgr: np.ndarray, faces: list[Face]) -> None:
    if not faces:
        return
    scene_l = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)[:, :, 0]
    scene_bright = float(np.percentile(scene_l[::4, ::4], 75)) * 100.0 / 255.0
    h, w = bgr.shape[:2]
    for f in faces:
        x0, y0 = max(0, int(f.x)), max(0, int(f.y))
        x1 = min(w, max(x0 + 1, int(math.ceil(f.x + f.w))))
        y1 = min(h, max(y0 + 1, int(math.ceil(f.y + f.h))))
        local = Face(f.x - x0, f.y - y0, f.w, f.h, f.confidence)
        mask = _ellipse((y1 - y0, x1 - x0), local)
        light = scene_l[y0:y1, x0:x1][mask].astype(np.float32) * 100.0 / 255.0
        if light.size == 0:
            continue
        median = float(np.median(light))
        upper = float(np.percentile(light, 75))
        # Comparar con la escena evita aclarar en exceso retratos uniformes.
        f.shadowed = bool(
            (median < 46 and scene_bright - median > 22)
            or (median < 30 and upper < 42)
        )


def enhance_faces(
    bgr: np.ndarray, smooth: np.ndarray, faces: list[Face]
) -> np.ndarray:
    """Aclara sombras y realza los rasgos solo dentro de cada rostro."""
    h, w = bgr.shape[:2]
    result = smooth.copy()

    for f in faces:
        x0 = max(0, int(math.floor(f.x - f.w * 0.25)))
        y0 = max(0, int(math.floor(f.y - f.h * 0.25)))
        x1 = min(w, int(math.ceil(f.x + f.w * 1.25)))
        y1 = min(h, int(math.ceil(f.y + f.h * 1.25)))
        if x1 <= x0 or y1 <= y0:
            continue

        local = Face(f.x - x0, f.y - y0, f.w, f.h, f.confidence)
        mask = _ellipse((y1 - y0, x1 - x0), local)
        if not mask.any():
            continue

        original = bgr[y0:y1, x0:x1]
        lab = cv2.cvtColor(original.astype(np.float32) / 255.0, cv2.COLOR_BGR2LAB)
        light = lab[:, :, 0]
        median = float(np.median(light[mask]))
        enhanced_l = light.copy()
        if f.shadowed:
            target = min(58.0, median + min(18.0, (58.0 - median) * 0.65))
            if median > 2:
                gamma = math.log(max(target, 1.0) / 100.0) / math.log(
                    min(max(median, 1.0), 99.0) / 100.0
                )
                gamma = float(np.clip(gamma, 0.55, 1.0))
                enhanced_l = 100.0 * np.power(np.clip(light / 100.0, 0, 1), gamma)

        sigma = max(1.0, f.w * 0.075)
        base = cv2.GaussianBlur(enhanced_l, (0, 0), sigma)
        detail = enhanced_l - base
        amount = 0.75 if f.w < 100 else 0.4
        enhanced_l = enhanced_l + amount * np.clip(detail, -22, 22)
        lab[:, :, 0] = np.clip(enhanced_l, 0, 100)

        # Recuperar algo de calidez en piel apagada, sin inventar color en grises.
        if f.shadowed:
            warm = (lab[:, :, 1] > 3) & (lab[:, :, 2] > 2) & (light > 12)
            lab[:, :, 1] = np.where(warm, lab[:, :, 1] * 1.10, lab[:, :, 1])
            lab[:, :, 2] = np.where(warm, lab[:, :, 2] * 1.10, lab[:, :, 2])

        rgb = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
        enhanced = np.clip(np.round(rgb * 255.0), 0, 255).astype(np.uint8)
        # Piel más pareja y, sobre ojos y boca, un filtro que conserva bordes.
        crisp = cv2.bilateralFilter(enhanced, d=3, sigmaColor=14, sigmaSpace=3)
        d = int(np.clip(round(f.w * 0.06), 5, 11))
        enhanced = cv2.bilateralFilter(enhanced, d=d, sigmaColor=20, sigmaSpace=d)
        if f.landmarks is not None and len(f.landmarks) >= 5:
            pts = f.landmarks - np.array([x0, y0], dtype=np.float32)
            span = max(4.0, float(np.hypot(*(pts[1] - pts[0]))))
            keep = np.zeros(mask.shape, dtype=np.float32)
            for cx, cy in pts[:2]:
                cv2.ellipse(keep, (int(cx), int(cy)), (int(span * 0.4), int(span * 0.26)), 0, 0, 360, 1.0, -1)
            mx, my = (pts[3] + pts[4]) / 2
            cv2.ellipse(keep, (int(mx), int(my)), (int(span * 0.6), int(span * 0.34)), 0, 0, 360, 1.0, -1)
            keep = cv2.GaussianBlur(keep, (0, 0), max(0.8, span * 0.06))[:, :, None]
            enhanced = np.round(enhanced * (1 - keep) + crisp * keep).astype(np.uint8)

        alpha = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), max(0.8, f.w * 0.035))
        alpha = np.where(mask, np.maximum(alpha, 0.85), alpha * 0.5)[:, :, None]
        current = result[y0:y1, x0:x1].astype(np.float32)
        blended = current * (1.0 - alpha) + enhanced.astype(np.float32) * alpha
        result[y0:y1, x0:x1] = np.clip(np.round(blended), 0, 255).astype(np.uint8)

    return result


def face_weights(mask: np.ndarray) -> np.ndarray:
    """Da a los rostros una participación relevante en el cálculo de la paleta."""
    weights = np.ones(mask.shape, dtype=np.float32)
    fraction = float(mask.mean())
    if 0 < fraction < 0.3:
        # Los rostros representan aproximadamente el 25 % del peso total.
        extra = (0.25 / 0.75) * (1.0 - fraction) / fraction
        weights[mask] = float(np.clip(extra, 1.0, 40.0))
    return weights


def adapt_palette_to_faces(
    bgr: np.ndarray,
    labels: np.ndarray,
    centers: np.ndarray,
    mask: np.ndarray,
    weights: np.ndarray,
    target_colors: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Sustituye colores poco útiles por tonos que mejoran los rostros."""
    flat = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32).reshape(-1, 3)
    face_idx = np.flatnonzero(mask.ravel())
    if len(face_idx) < 12:
        return labels, centers

    rng = np.random.default_rng(42)
    face_sample = flat[
        rng.choice(face_idx, size=min(len(face_idx), 6000), replace=False)
    ]
    global_idx = rng.choice(len(flat), size=min(len(flat), 12000), replace=False)
    sample = np.concatenate((flat[global_idx], face_sample), axis=0)
    # Normalizar pesos para que la muestra facial adicional no altere demasiado el total.
    global_weights = weights.ravel()[global_idx].astype(np.float64)
    face_weight = float(weights.ravel()[face_idx[0]])
    sample_weights = np.concatenate(
        (
            global_weights,
            np.full(
                len(face_sample),
                face_weight * len(face_idx) / len(flat) * len(global_idx) / len(face_sample),
            ),
        )
    )

    k = min(5, max(2, target_colors // 4))
    unique = np.unique(face_sample.astype(np.uint8), axis=0)
    k = min(k, len(unique))
    if k < 1:
        return labels, centers
    km = KMeans(n_clusters=k, n_init=3, random_state=42)
    km.fit(face_sample)
    candidates = [c.astype(np.float32) for c in km.cluster_centers_]

    # Añadir tonos extremos de la cara: ojos, cejas, dientes y brillos.
    order = np.argsort(face_sample[:, 0])
    n = max(1, len(order) // 10)
    candidates.append(np.median(face_sample[order[:n]], axis=0).astype(np.float32))
    candidates.append(np.median(face_sample[order[-n:]], axis=0).astype(np.float32))

    current = centers.astype(np.float32).copy()

    def errors(palette: np.ndarray, points: np.ndarray) -> np.ndarray:
        assigned = assign_labels(points, palette)
        return np.sum((points - palette[assigned]) ** 2, axis=1)

    max_changes = 2 if target_colors < 12 else 4
    for _ in range(max_changes):
        current_errors = errors(current, sample)
        current_total = float(np.sum(current_errors * sample_weights))
        face_errors = errors(current, face_sample)
        current_face = float(face_errors.mean())

        assigned = assign_labels(sample, current)
        best = None
        best_total = current_total

        # Coste de eliminar cada color existente.
        removals: list[tuple[float, int]] = []
        if len(current) >= target_colors:
            for i in range(len(current)):
                reduced = np.delete(current, i, axis=0)
                members = assigned == i
                if not members.any():
                    cost = 0.0
                else:
                    cost = float(
                        np.sum(
                            (errors(reduced, sample[members]) - current_errors[members])
                            * sample_weights[members]
                        )
                    )
                removals.append((cost, i))
            removals.sort()
            removal_options: list[int | None] = [i for _, i in removals[:5]]
        else:
            removal_options = [None]

        real = to_real_lab(current)
        for candidate in candidates:
            cand_real = to_real_lab(candidate)
            distances = ciede2000(cand_real[None, :], real)
            for remove in removal_options:
                keep = np.ones(len(current), dtype=bool)
                if remove is not None:
                    keep[remove] = False
                if np.any(distances[keep] < MIN_COLOR_DELTA):
                    continue
                proposal = np.concatenate((current[keep], candidate[None, :]), axis=0)
                new_face = float(errors(proposal, face_sample).mean())
                if new_face >= current_face * 0.94:
                    continue
                total = float(np.sum(errors(proposal, sample) * sample_weights))
                if total < best_total:
                    best_total = total
                    best = proposal.astype(np.float32)

        if best is None:
            break
        current = best

    if current.shape == centers.shape and np.array_equal(current, centers):
        return labels, centers
    return assign_labels(flat, current).reshape(labels.shape), current


def _fit_crop(
    img_w: int,
    img_h: int,
    aspect: float,
    left: float,
    top: float,
    right: float,
    bottom: float,
) -> CropBox:
    """Crea un rectángulo con la proporción del papel dentro de la imagen."""
    width = max(1.0, right - left)
    height = max(1.0, bottom - top)
    if width / height < aspect:
        width = height * aspect
    else:
        height = width / aspect

    if width > img_w:
        width = float(img_w)
        height = width / aspect
    if height > img_h:
        height = float(img_h)
        width = height * aspect

    cx = (left + right) / 2
    cy = (top + bottom) / 2
    x = float(np.clip(cx - width / 2, 0, img_w - width))
    y = float(np.clip(cy - height / 2, 0, img_h - height))
    return CropBox(
        x=x / img_w,
        y=y / img_h,
        width=width / img_w,
        height=height / img_h,
    )


def suggest_face_crop(
    faces: list[Face],
    img_w: int,
    img_h: int,
    width_mm: float,
    height_mm: float,
    current: CropBox,
) -> CropBox | None:
    if not faces:
        return None
    left = min(f.x - f.w * 1.15 for f in faces)
    right = max(f.x + f.w * 2.15 for f in faces)
    top = min(f.y - f.h * 0.95 for f in faces)
    bottom = max(f.y + f.h * 3.6 for f in faces)

    crop = _fit_crop(img_w, img_h, width_mm / height_mm, left, top, right, bottom)
    magnification = current.width / max(crop.width, 1e-6)
    if magnification < 1.2:
        return None
    return crop


def reframe_crop(
    faces: list[Face],
    img_w: int,
    img_h: int,
    width_mm: float,
    height_mm: float,
) -> CropBox | None:
    """Mueve el encuadre completo para incluir los rostros que el centro recorta."""
    if not faces:
        return None
    aspect = width_mm / height_mm
    if img_w / img_h > aspect:
        height = float(img_h)
        width = height * aspect
    else:
        width = float(img_w)
        height = width / aspect
    cx = (min(f.x for f in faces) + max(f.x + f.w for f in faces)) / 2
    cy = (min(f.y for f in faces) + max(f.y + f.h for f in faces)) / 2
    return _fit_crop(
        img_w,
        img_h,
        aspect,
        cx - width / 2,
        cy - height / 2,
        cx + width / 2,
        cy + height / 2,
    )


def compose_crops(outer: CropBox, inner: CropBox) -> CropBox:
    return CropBox(
        x=outer.x + inner.x * outer.width,
        y=outer.y + inner.y * outer.height,
        width=inner.width * outer.width,
        height=inner.height * outer.height,
    )


def crop_pixels(crop: CropBox, w: int, h: int) -> tuple[int, int, int, int]:
    values = (crop.x, crop.y, crop.width, crop.height)
    if (
        not all(math.isfinite(v) for v in values)
        or crop.x < 0
        or crop.y < 0
        or crop.width <= 0
        or crop.height <= 0
        or crop.x + crop.width > 1.001
        or crop.y + crop.height > 1.001
    ):
        raise ValueError("El recorte de la imagen no es válido.")
    x0 = min(w - 1, max(0, int(round(crop.x * w))))
    y0 = min(h - 1, max(0, int(round(crop.y * h))))
    x1 = min(w, max(x0 + 1, int(round((crop.x + crop.width) * w))))
    y1 = min(h, max(y0 + 1, int(round((crop.y + crop.height) * h))))
    return x0, y0, x1, y1
