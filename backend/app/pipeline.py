from __future__ import annotations

import base64
import math
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import cv2
import numpy as np
from sklearn.cluster import MiniBatchKMeans

from app.colors import assign_labels, centers_to_bgr, merge_similar_centers, refine_palette, to_real_lab
from app.formats import FORMAT_MM, MAX_COLORS, MIN_COLORS, safe_margin_mm
from app.contours import extract_shared_contours
from app.difficulty import RegionRules, format_detail_scale, resolve_region_rules
from app.regions import count_regions, label_components, reduce_to_budget
from app.face_features import (
    FEATURE_MIN_RADIUS_MM,
    MAX_FACE_REGION_GROWTH,
    build_face_features,
    constrain_skin_labels,
    extract_feature_cores,
    feature_readable_radius_mm,
    feature_scale,
    reserve_face_colors,
    stamp_features,
)
from app.faces import (
    Face,
    adapt_palette_to_faces,
    compose_crops,
    crop_pixels,
    detect_faces,
    enhance_faces,
    face_mask,
    face_weights,
    mark_shadowed_faces,
    reframe_crop,
    suggest_face_crop,
    transform_faces,
)
from app.simulation import render_simulation
from app.smoothing import smooth_labels
from app.schemas import (
    CropBox,
    DetectedFace,
    DetailLevel,
    ImageAnalysis,
    Orientation,
    PaletteColor,
    PaletteStyle,
    PaperFormat,
    PipelineStats,
    RegionVector,
)

# Dimensiones físicas (ancho, alto) en mm en orientación vertical
PAPER_MM = FORMAT_MM

MIN_READABLE_RADIUS_MM = 1.4  # un dígito, radio inscrito mínimo (~2.8 mm)
MIN_READABLE_RADIUS_TWO_DIGIT_MM = 1.9  # dos dígitos necesitan más ancho
FACE_READABLE_RADIUS_MM = 1.15
FACE_READABLE_RADIUS_TWO_DIGIT_MM = 1.55
PREVIEW_MAX_SIDE = 680
MAX_CLEANUP_PASSES = 12
CONTRAST_KEEP_DELTA = 40.0
CONTRAST_KEEP_RATIO = 0.5
MAX_READABILITY_ROUNDS = 6


def readable_radius_mm(
    color_index: int,
    format_scale: float = 1.0,
    on_face: bool = False,
    face_strength: float = 1.0,
) -> float:
    """Radio inscrito mínimo para que el número quepa con comodidad."""
    two_digits = color_index >= 10
    general = (
        MIN_READABLE_RADIUS_TWO_DIGIT_MM if two_digits else MIN_READABLE_RADIUS_MM
    )
    if not on_face:
        return general * format_scale
    face = (
        FACE_READABLE_RADIUS_TWO_DIGIT_MM
        if two_digits
        else FACE_READABLE_RADIUS_MM
    )
    strength = float(np.clip(face_strength, 0.0, 1.0))
    return (general + (face - general) * strength) * format_scale


def label_is_readable(
    label_radius: float,
    color_index: int,
    format_scale: float = 1.0,
    on_face: bool = False,
    face_strength: float = 1.0,
) -> bool:
    return round(label_radius, 2) >= round(
        readable_radius_mm(color_index, format_scale, on_face, face_strength), 2
    )


def _component_face_info(
    faces: np.ndarray | None,
    face_strength: np.ndarray | None,
    comp_map: np.ndarray,
    cid: int,
    bx: int,
    by: int,
    bw: int,
    bh: int,
    area: int,
) -> tuple[bool, float]:
    if faces is None:
        return False, 0.0
    face_crop = faces[by : by + bh, bx : bx + bw]
    if not face_crop.any():
        return False, 0.0
    component = comp_map[by : by + bh, bx : bx + bw] == cid
    if np.count_nonzero(face_crop & component) < area * 0.6:
        return False, 0.0
    strength = 1.0
    if face_strength is not None:
        strength = float(
            np.median(face_strength[by : by + bh, bx : bx + bw][face_crop & component])
        )
    return True, strength


def _is_protected(
    protected: np.ndarray | None,
    comp_map: np.ndarray,
    cid: int,
    bx: int,
    by: int,
    bw: int,
    bh: int,
    area: int,
) -> bool:
    if protected is None:
        return False
    crop = protected[by : by + bh, bx : bx + bw]
    if not crop.any():
        return False
    component = comp_map[by : by + bh, bx : bx + bw] == cid
    return np.count_nonzero(crop & component) >= area * 0.5


def _label_outside_safe_area(
    label_x: float,
    label_y: float,
    width_mm: float,
    height_mm: float,
    margin_mm: float,
) -> bool:
    return (
        label_x < margin_mm
        or label_x > width_mm - margin_mm
        or label_y < margin_mm
        or label_y > height_mm - margin_mm
    )


def _nudge_label_into_safe_area(
    sub_mask: np.ndarray,
    bx: int,
    by: int,
    cx_px: int,
    cy_px: int,
    sx: float,
    sy: float,
    width_mm: float,
    height_mm: float,
    margin_mm: float,
) -> tuple[int, int]:
    """Mueve el número al interior seguro si la región tiene espacio allí."""
    label_x = (cx_px + 0.5) * sx
    label_y = (cy_px + 0.5) * sy
    if not _label_outside_safe_area(label_x, label_y, width_mm, height_mm, margin_mm):
        return cx_px, cy_px

    ys, xs = np.nonzero(sub_mask)
    if ys.size == 0:
        return cx_px, cy_px
    mx = (bx + xs + 0.5) * sx
    my = (by + ys + 0.5) * sy
    inside = (
        (mx >= margin_mm)
        & (mx <= width_mm - margin_mm)
        & (my >= margin_mm)
        & (my <= height_mm - margin_mm)
    )
    if not np.any(inside):
        return cx_px, cy_px

    inner = np.zeros_like(sub_mask)
    inner[ys[inside], xs[inside]] = 1
    padded = np.pad(inner, 1, mode="constant", constant_values=0)
    dist = cv2.distanceTransform(padded, cv2.DIST_L2, 5)
    _, _, _, max_loc = cv2.minMaxLoc(dist)
    return bx + int(max_loc[0]) - 1, by + int(max_loc[1]) - 1


@dataclass
class PipelineResult:
    width_mm: float
    height_mm: float
    palette: list[PaletteColor]
    regions: list[RegionVector]
    stats: PipelineStats
    simulated_bgr: np.ndarray
    template_bgr: np.ndarray
    boundary_paths: list[str] | None = None
    analysis: ImageAnalysis | None = None
    region_areas_mm2: np.ndarray | None = None
    protected_features: np.ndarray | None = None
    flat_bgr: np.ndarray | None = None
    # Recuadros (x, y, ancho, alto) en mm de las caras con rasgos diminutos.
    face_details: list[tuple[float, float, float, float]] | None = None


def _resolve_paper_mm(
    img_w: int, img_h: int, paper: PaperFormat, orientation: Orientation
) -> tuple[float, float]:
    w_mm, h_mm = PAPER_MM[paper]
    if orientation == "landscape" or (orientation == "auto" and img_w > img_h):
        return h_mm, w_mm
    return w_mm, h_mm


def _center_crop_box(img: np.ndarray, target_aspect: float) -> tuple[int, int, int, int]:
    h, w = img.shape[:2]
    current_aspect = w / h
    if abs(current_aspect - target_aspect) < 1e-3:
        return 0, 0, w, h
    if current_aspect > target_aspect:
        new_w = max(1, int(round(h * target_aspect)))
        x0 = (w - new_w) // 2
        return x0, 0, new_w, h
    new_h = max(1, int(round(w / target_aspect)))
    y0 = (h - new_h) // 2
    return 0, y0, w, new_h


def _center_crop_to_aspect(img: np.ndarray, target_aspect: float) -> np.ndarray:
    x0, y0, w, h = _center_crop_box(img, target_aspect)
    return img[y0 : y0 + h, x0 : x0 + w]


def resolve_effective_crop(
    image_bytes: bytes,
    paper_format: PaperFormat,
    orientation: Orientation,
    crop: CropBox | None = None,
) -> CropBox:
    """Recorte efectivo respecto a la foto original, con proporción del formato."""
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Archivo de imagen inválido o corrupto.")

    base = CropBox(x=0.0, y=0.0, width=1.0, height=1.0)
    if crop is not None:
        h, w = bgr.shape[:2]
        x0, y0, x1, y1 = crop_pixels(crop, w, h)
        base = CropBox(
            x=x0 / w, y=y0 / h, width=(x1 - x0) / w, height=(y1 - y0) / h
        )
        bgr = bgr[y0:y1, x0:x1]

    source_h, source_w = bgr.shape[:2]
    width_mm, height_mm = _resolve_paper_mm(source_w, source_h, paper_format, orientation)
    cx, cy, cw, ch = _center_crop_box(bgr, width_mm / height_mm)
    local_crop = CropBox(
        x=cx / source_w, y=cy / source_h, width=cw / source_w, height=ch / source_h
    )
    return compose_crops(base, local_crop)


def _enhance_vibrant(bgr: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[:, :, 1] = np.clip(hsv[:, :, 1] * 1.22, 0, 255)
    hsv[:, :, 2] = np.clip(hsv[:, :, 2] * 1.04, 0, 255)
    return cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)


def _quantize_cielab(
    bgr: np.ndarray,
    num_colors: int,
    seed: int = 42,
    weights: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Cuantiza en espacio perceptual CIELAB usando submuestreo rápido."""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    h, w = lab.shape[:2]
    flat = lab.reshape(-1, 3)

    rng = np.random.default_rng(seed)
    sample_size = min(len(flat), 35_000)
    sample_idx = rng.choice(len(flat), size=sample_size, replace=False)

    kmeans = MiniBatchKMeans(
        n_clusters=num_colors,
        batch_size=2048,
        max_iter=100,
        n_init=3,
        random_state=seed,
    )
    if weights is None:
        kmeans.fit(flat[sample_idx])
    else:
        face_idx = np.flatnonzero(weights.ravel() > 1.0)
        if len(face_idx):
            extra = rng.choice(face_idx, size=min(4000, max(1000, len(face_idx))), replace=True)
            combined = np.concatenate((sample_idx, extra))
            # Corregir el peso de las muestras para conservar la distribución deseada.
            base_weights = weights.ravel()[sample_idx].astype(np.float64)
            combined_weights = np.concatenate(
                (base_weights, np.full(len(extra), float(weights.ravel()[face_idx[0]]) * len(face_idx) / len(flat) * sample_size / len(extra)))
            )
            kmeans.fit(flat[combined], sample_weight=combined_weights)
        else:
            kmeans.fit(flat[sample_idx])
    centers_lab = kmeans.cluster_centers_.astype(np.float32)

    # Asignación vectorizada en chunks para mantener uso de RAM bajo
    labels = assign_labels(flat, centers_lab)

    # Convertir centros Lab -> BGR reales para visualización y paleta
    centers_lab_u8 = np.clip(np.round(centers_lab), 0, 255).astype(np.uint8).reshape(1, -1, 3)
    centers_bgr = cv2.cvtColor(centers_lab_u8, cv2.COLOR_LAB2BGR).reshape(-1, 3)
    return labels.reshape(h, w), centers_lab, centers_bgr


def _merge_component_into_neighbor(
    cleaned: np.ndarray,
    centers_lab: np.ndarray,
    comp_map: np.ndarray,
    cid: int,
    color_id: int,
    bx: int,
    by: int,
    bw: int,
    bh: int,
    kernel: np.ndarray,
    protected: np.ndarray | None = None,
) -> bool:
    h, w = cleaned.shape
    x0, y0 = max(0, bx - 1), max(0, by - 1)
    x1, y1 = min(w, bx + bw + 1), min(h, by + bh + 1)

    comp_crop = comp_map[y0:y1, x0:x1] == cid
    dilated = cv2.dilate(comp_crop.astype(np.uint8), kernel, iterations=1).astype(bool)
    border = dilated & (~comp_crop)

    neighbor_labels = cleaned[y0:y1, x0:x1][border]
    neighbor_labels = neighbor_labels[neighbor_labels != color_id]
    if protected is not None:
        # No extender ojos ni boca sobre la piel que los rodea.
        free = cleaned[y0:y1, x0:x1][border & ~protected[y0:y1, x0:x1]]
        free = free[free != color_id]
        if free.size:
            neighbor_labels = free
    if neighbor_labels.size == 0:
        # Solo hay contacto diagonal: tomar cualquier color del borde.
        diagonal = cv2.dilate(comp_crop.astype(np.uint8), np.ones((3, 3), np.uint8))
        neighbor_labels = cleaned[y0:y1, x0:x1][diagonal.astype(bool) & ~comp_crop]
        neighbor_labels = neighbor_labels[neighbor_labels != color_id]
    if neighbor_labels.size == 0:
        return False

    candidates = np.flatnonzero(np.bincount(neighbor_labels, minlength=len(centers_lab)))
    dists = np.linalg.norm(centers_lab[candidates] - centers_lab[color_id], axis=1)
    best_neighbor = int(candidates[int(np.argmin(dists))])
    cleaned[y0:y1, x0:x1][comp_crop] = best_neighbor
    return True


def _cleanup_unpaintable_regions(
    label_map: np.ndarray,
    centers_lab: np.ndarray,
    px_per_mm: float,
    rules: RegionRules,
    faces: np.ndarray | None = None,
    face_strength: np.ndarray | None = None,
    max_passes: int = MAX_CLEANUP_PASSES,
) -> np.ndarray:
    """Fusiona regiones muy pequeñas o demasiado finas en el vecino más cercano en Lab."""
    min_area_px = max(12, int(round(rules.min_area_mm2 * (px_per_mm ** 2))))
    min_radius_px = max(1.5, rules.min_radius_mm * px_per_mm)
    face_area_px = max(4, int(round(rules.face_area_mm2 * (px_per_mm ** 2))))
    face_radius_px = max(1.0, rules.face_radius_mm * px_per_mm)

    cleaned = label_map.copy()
    kernel = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    real = to_real_lab(centers_lab)
    contrast = np.linalg.norm(real[:, None, :] - real[None, :, :], axis=2)
    h, w = cleaned.shape

    for _ in range(max_passes):
        changed = False
        unique_colors = np.unique(cleaned)
        for color_id in unique_colors:
            mask = (cleaned == color_id).astype(np.uint8)
            num_comp, comp_map, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)

            for cid in range(1, num_comp):
                area = int(stats[cid, cv2.CC_STAT_AREA])
                bx = int(stats[cid, cv2.CC_STAT_LEFT])
                by = int(stats[cid, cv2.CC_STAT_TOP])
                bw = int(stats[cid, cv2.CC_STAT_WIDTH])
                bh = int(stats[cid, cv2.CC_STAT_HEIGHT])


                area_limit = min_area_px
                radius_limit = min_radius_px
                on_face, strength = _component_face_info(
                    faces, face_strength, comp_map, cid, bx, by, bw, bh, area
                )
                if on_face:
                    area_limit = face_area_px
                    radius_limit = face_radius_px
                    if face_strength is not None:
                        area_limit = int(
                            round(min_area_px + (face_area_px - min_area_px) * strength)
                        )
                        radius_limit = min_radius_px + (face_radius_px - min_radius_px) * strength

                too_small = area < area_limit
                too_thin = False
                if not too_small:
                    sub_mask = (comp_map[by : by + bh, bx : bx + bw] == cid).astype(np.uint8)
                    padded = cv2.copyMakeBorder(sub_mask, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0)
                    dist = cv2.distanceTransform(padded, cv2.DIST_L2, 3)
                    if float(dist.max()) < radius_limit:
                        too_thin = True

                if not (too_small or too_thin):
                    continue

                # Un detalle que contrasta mucho con su entorno se conserva más.
                if not on_face and area >= area_limit * CONTRAST_KEEP_RATIO:
                    y0, x0 = max(0, by - 1), max(0, bx - 1)
                    y1, x1 = min(h, by + bh + 1), min(w, bx + bw + 1)
                    comp_crop = (comp_map[y0:y1, x0:x1] == cid).astype(np.uint8)
                    ring = cv2.dilate(comp_crop, kernel).astype(bool) & (comp_crop == 0)
                    around = cleaned[y0:y1, x0:x1][ring]
                    around = around[around != color_id]
                    if around.size and contrast[color_id, around].mean() >= CONTRAST_KEEP_DELTA:
                        if too_small:
                            continue
                        if float(dist.max()) >= radius_limit * math.sqrt(CONTRAST_KEEP_RATIO):
                            continue

                if _merge_component_into_neighbor(
                    cleaned,
                    centers_lab,
                    comp_map,
                    cid,
                    int(color_id),
                    bx,
                    by,
                    bw,
                    bh,
                    kernel,
                ):
                    changed = True

        if not changed:
            break

    return cleaned


def _merge_unreadable_regions(
    label_map: np.ndarray,
    centers_lab: np.ndarray,
    color_remap: dict[int, int],
    px_per_mm: float,
    format_scale: float,
    faces: np.ndarray | None = None,
    face_strength: np.ndarray | None = None,
    max_passes: int = MAX_CLEANUP_PASSES,
    protected: np.ndarray | None = None,
) -> np.ndarray:
    """Fusiona regiones visibles cuyo número no cabe, según el índice ya asignado."""
    cleaned = label_map.copy()
    kernel = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))

    for _ in range(max_passes):
        changed = False
        unique_colors = np.unique(cleaned)
        for color_id in unique_colors:
            display_index = color_remap.get(int(color_id))
            if display_index is None:
                continue
            mask = (cleaned == color_id).astype(np.uint8)
            num_comp, comp_map, stats, _ = cv2.connectedComponentsWithStats(
                mask, connectivity=4
            )

            for cid in range(1, num_comp):
                area = int(stats[cid, cv2.CC_STAT_AREA])
                bx = int(stats[cid, cv2.CC_STAT_LEFT])
                by = int(stats[cid, cv2.CC_STAT_TOP])
                bw = int(stats[cid, cv2.CC_STAT_WIDTH])
                bh = int(stats[cid, cv2.CC_STAT_HEIGHT])
                if _is_protected(protected, comp_map, cid, bx, by, bw, bh, area):
                    continue
                sub_mask = (comp_map[by : by + bh, bx : bx + bw] == cid).astype(np.uint8)
                padded = cv2.copyMakeBorder(sub_mask, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0)
                dist = cv2.distanceTransform(padded, cv2.DIST_L2, 5)
                radius_mm = float(dist.max()) / px_per_mm
                on_face, strength = _component_face_info(
                    faces, face_strength, comp_map, cid, bx, by, bw, bh, area
                )
                if label_is_readable(
                    radius_mm,
                    display_index,
                    format_scale,
                    on_face,
                    strength,
                ):
                    continue
                if _merge_component_into_neighbor(
                    cleaned,
                    centers_lab,
                    comp_map,
                    cid,
                    int(color_id),
                    bx,
                    by,
                    bw,
                    bh,
                    kernel,
                    protected,
                ):
                    changed = True

        if not changed:
            break

    return cleaned


def _display_remap(label_map: np.ndarray, centers_lab: np.ndarray) -> dict[int, int]:
    surviving_ids = np.unique(label_map)
    order = np.argsort(centers_lab[surviving_ids, 0])[::-1]
    surviving_ids = surviving_ids[order]
    return {int(old_id): idx for idx, old_id in enumerate(surviving_ids, start=1)}


def _extract_regions_and_vectors(
    label_map: np.ndarray,
    color_remap: dict[int, int],
    mm_per_px: float,
    extract_paths: bool,
    width_mm: float,
    height_mm: float,
    safe_margin: float = 0.0,
    format_scale: float = 1.0,
    faces: np.ndarray | None = None,
    face_strength: np.ndarray | None = None,
    protected: np.ndarray | None = None,
) -> tuple[list[RegionVector], list[str]]:
    """Calcula polo de inaccesibilidad (y SVG paths en mm si se solicita) por bbox."""
    regions: list[RegionVector] = []
    region_id = 1
    h, w = label_map.shape
    sx = width_mm / w
    sy = height_mm / h
    region_map = np.zeros((h, w), dtype=np.int32) if extract_paths else None
    fine_regions: set[int] = set()

    for old_id, display_index in color_remap.items():
        mask = (label_map == old_id).astype(np.uint8)
        num_comp, comp_map, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)

        for cid in range(1, num_comp):
            area = int(stats[cid, cv2.CC_STAT_AREA])
            bx = int(stats[cid, cv2.CC_STAT_LEFT])
            by = int(stats[cid, cv2.CC_STAT_TOP])
            bw = int(stats[cid, cv2.CC_STAT_WIDTH])
            bh = int(stats[cid, cv2.CC_STAT_HEIGHT])

            sub_mask = (comp_map[by : by + bh, bx : bx + bw] == cid).astype(np.uint8)
            padded = cv2.copyMakeBorder(sub_mask, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0)

            # Polo de inaccesibilidad exacto dentro del bbox
            dist = cv2.distanceTransform(padded, cv2.DIST_L2, 5)
            _, max_val, _, max_loc = cv2.minMaxLoc(dist)
            cx_px = bx + max_loc[0] - 1
            cy_px = by + max_loc[1] - 1
            if safe_margin > 0:
                cx_px, cy_px = _nudge_label_into_safe_area(
                    sub_mask,
                    bx,
                    by,
                    cx_px,
                    cy_px,
                    sx,
                    sy,
                    width_mm,
                    height_mm,
                    safe_margin,
                )
            radius_mm = float(max_val) * mm_per_px
            on_face, strength = _component_face_info(
                faces, face_strength, comp_map, cid, bx, by, bw, bh, area
            )

            readable = label_is_readable(
                radius_mm, display_index, format_scale, on_face, strength
            )
            small_feature = None
            if protected is not None and _is_protected(protected, comp_map, cid, bx, by, bw, bh, area):
                fine_regions.add(region_id)
                if not readable:
                    readable = round(radius_mm, 2) >= round(
                        feature_readable_radius_mm(display_index, format_scale), 2
                    )
                    small_feature = None if readable else True
            elif not readable and protected is not None and protected.any():
                # Restos encerrados entre rasgos: también se numeran en el detalle.
                small_feature = True

            if region_map is not None:
                region_map[by : by + bh, bx : bx + bw][sub_mask.astype(bool)] = region_id

            regions.append(
                RegionVector(
                    id=region_id,
                    color_index=display_index,
                    path="",
                    label_x=round((cx_px + 0.5) * sx, 2),
                    label_y=round((cy_px + 0.5) * sy, 2),
                    label_radius=round(radius_mm, 2),
                    readable=readable,
                    small_feature=small_feature,
                )
            )
            region_id += 1

    boundary_paths: list[str] = []
    if region_map is not None:
        epsilon_px = max(0.8, 0.35 / mm_per_px)  # simplificación ~0.35 mm
        contours = extract_shared_contours(
            region_map, width_mm, height_mm, epsilon_px, fine_regions
        )
        for region in regions:
            region.path = contours.region_paths.get(region.id, "")
        boundary_paths = contours.boundary_paths

    return regions, boundary_paths


def _label_font_mm(radius_mm: float, format_scale: float) -> float:
    # Solo los rasgos faciales protegidos bajan de 1.15 mm de radio.
    min_mm = 1.25 * format_scale
    if radius_mm < FACE_READABLE_RADIUS_MM * format_scale:
        min_mm = 1.05 * feature_scale(format_scale)
    max_mm = 3.6 * format_scale
    return float(np.clip(radius_mm * 0.92, min_mm, max_mm))


def _render_template_preview(
    label_map: np.ndarray,
    regions: list[RegionVector],
    px_per_mm: float,
    py_per_mm: float,
    format_scale: float = 1.0,
) -> np.ndarray:
    """Renderiza plantilla de contornos gris suave + números centrados."""
    h, w = label_map.shape
    canvas = np.full((h, w, 3), 255, dtype=np.uint8)

    # Bordes vectorizados (1px gris suave #9E9E9E)
    edges = np.zeros((h, w), dtype=bool)
    edges[:-1, :] |= label_map[:-1, :] != label_map[1:, :]
    edges[:, :-1] |= label_map[:, :-1] != label_map[:, 1:]
    canvas[edges] = (158, 158, 158)

    font = cv2.FONT_HERSHEY_SIMPLEX
    for r in regions:
        if not r.readable:
            continue
        text = str(r.color_index)
        font_mm = _label_font_mm(r.label_radius, format_scale)
        font_scale = float(np.clip((font_mm * px_per_mm) / 22.0, 0.28, 0.72))
        (tw, th), _ = cv2.getTextSize(text, font, font_scale, 1)
        tx = int(round(r.label_x * px_per_mm - tw / 2))
        ty = int(round(r.label_y * py_per_mm + th / 2))
        cv2.putText(
            canvas,
            text,
            (tx, ty),
            font,
            font_scale,
            (51, 65, 85),
            1,
            cv2.LINE_AA,
        )

    return canvas


def encode_png_b64(bgr: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", bgr, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not ok:
        raise ValueError("No se pudo codificar la imagen PNG.")
    return base64.b64encode(buf.tobytes()).decode("ascii")


def _face_detail_boxes(
    regions: list[RegionVector],
    faces: list[Face],
    sx: float,
    sy: float,
    width_mm: float,
    height_mm: float,
) -> list[tuple[float, float, float, float]]:
    """Encuadra cada cara que tenga números demasiado pequeños para la plantilla."""
    pending = [r for r in regions if r.small_feature]
    if not pending or not faces:
        return []
    boxes = [(f.x * sx, f.y * sy, f.w * sx, f.h * sy) for f in faces]
    groups: dict[int, list[RegionVector]] = {}
    for r in pending:
        nearest = min(
            range(len(boxes)),
            key=lambda i: math.hypot(
                (r.label_x - boxes[i][0] - boxes[i][2] / 2) / boxes[i][2],
                (r.label_y - boxes[i][1] - boxes[i][3] / 2) / boxes[i][3],
            ),
        )
        groups.setdefault(nearest, []).append(r)

    out = []
    for index, members in groups.items():
        x, y, w, h = boxes[index]
        # Encuadre ceñido a ojos y boca, sin perder el contexto de la cara.
        xs = [r.label_x for r in members] + [x + w * 0.15, x + w * 0.85]
        ys = [r.label_y for r in members] + [y + h * 0.25, y + h * 0.9]
        pad = max(w, h) * 0.12
        x0, x1 = max(0.0, min(xs) - pad), min(width_mm, max(xs) + pad)
        y0, y1 = max(0.0, min(ys) - pad), min(height_mm, max(ys) + pad)
        out.append((x0, y0, x1 - x0, y1 - y0))
    return sorted(out, key=lambda b: b[0] + b[2] / 2)


def _trim_to_face_budget(
    label_map: np.ndarray,
    centers_lab: np.ndarray,
    budget: int,
    protected: np.ndarray,
    feature_mask: np.ndarray,
    faces: np.ndarray,
) -> np.ndarray:
    """Recorta zonas sobrantes: primero el fondo, luego la piel y nunca ojos ni boca."""
    if count_regions(label_map) <= budget:
        return label_map
    return reduce_to_budget(
        label_map, centers_lab, budget,
        protected=protected, spared=faces | feature_mask, spared_weight=6.0,
    )


def run_pipeline(
    image_bytes: bytes,
    paper_format: PaperFormat = "A4",
    orientation: Orientation = "auto",
    num_colors: int = 18,
    detail_level: DetailLevel = "medio",
    palette_style: PaletteStyle = "fiel",
    preview_mode: bool = True,
    enhance_face_details: bool = True,
    crop: CropBox | None = None,
    crop_applied: bool = False,
    min_region_mm2: float | None = None,
) -> PipelineResult:
    t0 = time.perf_counter()

    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Archivo de imagen inválido o corrupto.")

    # 1. Formato físico y recorte aspect-locked
    base = CropBox(x=0.0, y=0.0, width=1.0, height=1.0)
    if crop is not None:
        h, w = bgr.shape[:2]
        x0, y0, x1, y1 = crop_pixels(crop, w, h)
        if crop_applied:
            base = crop
        else:
            base = CropBox(
                x=x0 / w, y=y0 / h, width=(x1 - x0) / w, height=(y1 - y0) / h
            )
            bgr = bgr[y0:y1, x0:x1]

    source_h, source_w = bgr.shape[:2]
    detected, detection_available = detect_faces(bgr)
    width_mm, height_mm = _resolve_paper_mm(source_w, source_h, paper_format, orientation)
    cx, cy, cw, ch = _center_crop_box(bgr, width_mm / height_mm)
    bgr = bgr[cy : cy + ch, cx : cx + cw]
    local_crop = CropBox(
        x=cx / source_w, y=cy / source_h, width=cw / source_w, height=ch / source_h
    )
    effective_crop = compose_crops(base, local_crop)

    # 2. Resolución de trabajo óptima (preview rápido vs exportación detallada)
    max_side = PREVIEW_MAX_SIDE if preview_mode else 1600
    h, w = bgr.shape[:2]
    scale = min(1.0, max_side / max(h, w))
    if scale < 1.0:
        bgr = cv2.resize(
            bgr,
            (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
            interpolation=cv2.INTER_AREA,
        )

    faces, faces_outside = transform_faces(
        detected, cx, cy, cw, ch, bgr.shape[1], bgr.shape[0]
    )

    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    analysis_scale = min(1.0, 680 / max(gray.shape))
    if analysis_scale < 1:
        gray = cv2.resize(gray, None, fx=analysis_scale, fy=analysis_scale, interpolation=cv2.INTER_AREA)
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    # Una imagen casi uniforme no se considera necesariamente desenfocada.
    blurry = bool(sharpness < 35.0 and float(gray.std()) > 18.0)

    suggested = suggest_face_crop(
        detected, source_w, source_h, width_mm, height_mm, local_crop
    )
    reframed = None
    if faces_outside:
        reframed = reframe_crop(detected, source_w, source_h, width_mm, height_mm)

    if palette_style == "vibrante":
        bgr = _enhance_vibrant(bgr)

    # 3. Suavizado preservando bordes
    smooth = cv2.bilateralFilter(bgr, d=7, sigmaColor=45, sigmaSpace=45)
    smooth = cv2.bilateralFilter(smooth, d=7, sigmaColor=35, sigmaSpace=45)

    mask = None
    weights = None
    plain_smooth = smooth
    mark_shadowed_faces(bgr, faces)
    if enhance_face_details and faces:
        smooth = enhance_faces(bgr, smooth, faces)
        mask = face_mask(bgr.shape[:2], faces)
        weights = face_weights(mask)

    # 4. Cuantización perceptual en CIELAB y redistribución de colores similares
    num_colors = max(MIN_COLORS, min(MAX_COLORS, num_colors))
    label_map, centers_lab, _ = _quantize_cielab(smooth, num_colors, weights=weights)
    label_map, centers_lab = refine_palette(
        smooth, label_map, centers_lab, num_colors, weights=weights
    )
    if mask is not None and weights is not None:
        label_map, centers_lab = adapt_palette_to_faces(
            smooth, label_map, centers_lab, mask, weights, num_colors
        )

    # 5. Suavizado de etiquetas y limpieza de regiones no pintables calibrada en mm
    px_per_mm = label_map.shape[1] / width_mm
    mm_per_px = 1.0 / px_per_mm
    format_scale = format_detail_scale(width_mm, height_mm)
    rules = resolve_region_rules(
        detail_level, format_scale, min_region_mm2, width_mm * height_mm
    )
    strength = None
    features = None
    protected = None
    if mask is not None:
        strength = np.zeros(mask.shape, dtype=np.float32)
        for f in faces:
            width = f.w * mm_per_px / format_scale
            # Los rostros grandes conservan sus rasgos con zonas más fáciles de pintar.
            value = float(np.clip(1.0 - (width - 20.0) / 60.0, 0.35, 1.0))
            local = face_mask(mask.shape, [f])
            strength[local] = np.maximum(strength[local], value)

        scale = feature_scale(format_scale)
        features = build_face_features(mask.shape, faces, mm_per_px / scale)
        extract_feature_cores(smooth, features, FEATURE_MIN_RADIUS_MM * scale * px_per_mm)
        label_map, centers_lab = reserve_face_colors(
            smooth, label_map, centers_lab, features, num_colors
        )
        label_map = constrain_skin_labels(smooth, label_map, centers_lab, features)

    def segment(labels, centers, face_zone, face_power, budget, cores=None, merge_weights=None, px_per_mm=px_per_mm):
        labels = smooth_labels(
            labels, centers, px_per_mm / format_scale, detail_level, faces=face_zone
        )
        labels = _cleanup_unpaintable_regions(
            labels, centers, px_per_mm, rules,
            faces=face_zone, face_strength=face_power,
        )
        counts = np.bincount(
            labels.ravel(),
            weights=None if merge_weights is None else merge_weights.ravel(),
            minlength=len(centers),
        )
        if cores is not None:
            # Los tonos que pedirán los rasgos sobreviven a la fusión.
            trial, trial_guard = stamp_features(labels, centers, cores)
            counts = counts + np.bincount(trial[trial_guard], minlength=len(centers)) * 20.0
        centers, mapping = merge_similar_centers(centers, counts)
        labels = mapping[labels].reshape(labels.shape)

        # Tras fusionar colores pueden reaparecer islas; limpiar hasta estabilizar.
        labels = _cleanup_unpaintable_regions(
            labels, centers, px_per_mm, rules,
            faces=face_zone, face_strength=face_power
        )
        # Fusionar antes las ilegibles para que el tope cuente zonas reales.
        labels = _merge_unreadable_regions(
            labels, centers, _display_remap(labels, centers), px_per_mm, format_scale,
            faces=face_zone, face_strength=face_power
        )
        labels = reduce_to_budget(
            labels, centers, budget, spared=face_zone
        )
        for _ in range(MAX_READABILITY_ROUNDS):
            before = labels.copy()
            labels = _merge_unreadable_regions(
                labels, centers, _display_remap(labels, centers), px_per_mm, format_scale,
                faces=face_zone, face_strength=face_power
            )
            labels = _cleanup_unpaintable_regions(
                labels, centers, px_per_mm, rules,
                faces=face_zone, face_strength=face_power
            )
            if np.array_equal(before, labels):
                break
        return labels, centers

    if features is None:
        label_map, centers_lab = segment(label_map, centers_lab, None, None, rules.max_regions)
    else:
        # La referencia sin protección se mide a resolución de vista previa.
        shrink = min(1.0, PREVIEW_MAX_SIDE / max(plain_smooth.shape[:2]))

        def plain_count() -> int:
            image = plain_smooth
            if shrink < 1.0:
                image = cv2.resize(
                    image,
                    (max(1, round(image.shape[1] * shrink)), max(1, round(image.shape[0] * shrink))),
                    interpolation=cv2.INTER_AREA,
                )
            labels, centers, _ = _quantize_cielab(image, num_colors)
            labels, centers = refine_palette(image, labels, centers, num_colors)
            labels, _ = segment(
                labels, centers, None, None, rules.max_regions, px_per_mm=px_per_mm * shrink
            )
            return count_regions(labels)

        # La versión sin protección se calcula en paralelo para fijar el tope.
        with ThreadPoolExecutor(max_workers=1) as pool:
            pending = pool.submit(plain_count)
            label_map, centers_lab = segment(
                label_map, centers_lab, mask, strength, rules.max_regions, features, weights
            )
            growth = MAX_FACE_REGION_GROWTH if shrink >= 1.0 else MAX_FACE_REGION_GROWTH - 0.07
            budget = int(pending.result() * growth)
        # Los rasgos se fijan al final, sobre las zonas que de verdad quedaron.
        label_map, protected = stamp_features(label_map, centers_lab, features)
        label_map = _merge_unreadable_regions(
            label_map, centers_lab, _display_remap(label_map, centers_lab), px_per_mm,
            format_scale, faces=mask, face_strength=strength, protected=protected,
        )
        label_map = _trim_to_face_budget(
            label_map, centers_lab, budget, protected, features.mask, mask
        )

    centers_bgr = centers_to_bgr(centers_lab)

    # 6. Construir paleta ordenada por luminosidad (de claro a oscuro, más cómodo al pintar)
    surviving_ids, counts = np.unique(label_map, return_counts=True)
    total_px = float(label_map.size)
    order = np.argsort(centers_lab[surviving_ids, 0])[::-1]  # L* descendente
    surviving_ids = surviving_ids[order]
    counts = counts[order]

    palette: list[PaletteColor] = []
    color_remap = {}
    for idx, (old_id, cnt) in enumerate(zip(surviving_ids, counts), start=1):
        color_remap[int(old_id)] = idx
        b, g, r = [int(v) for v in centers_bgr[old_id]]
        palette.append(
            PaletteColor(
                index=idx,
                hex=f"#{r:02X}{g:02X}{b:02X}",
                rgb=[r, g, b],
                area_pct=round((float(cnt) / total_px) * 100.0, 2),
            )
        )

    # 7. Extraer regiones, polo de inaccesibilidad y (en modo final) paths SVG
    regions, boundary_paths = _extract_regions_and_vectors(
        label_map,
        color_remap,
        mm_per_px,
        extract_paths=not preview_mode,
        width_mm=width_mm,
        height_mm=height_mm,
        safe_margin=safe_margin_mm(paper_format),
        format_scale=format_scale,
        faces=mask,
        face_strength=strength,
        protected=protected,
    )
    regions_per_color = Counter(region.color_index for region in regions)
    for color in palette:
        color.region_count = regions_per_color[color.index]

    # 8. Renders de salida
    flat_bgr = centers_bgr[label_map]
    simulated_bgr = render_simulation(label_map, centers_bgr, protected, faces=mask)
    template_bgr = _render_template_preview(
        label_map,
        regions,
        px_per_mm,
        label_map.shape[0] / height_mm,
        format_scale=format_scale,
    )

    out_h, out_w = bgr.shape[:2]
    dark_area = sum(
        color.area_pct
        for color in palette
        if 0.2126 * color.rgb[0] + 0.7152 * color.rgb[1] + 0.0722 * color.rgb[2] < 35
    )
    analysis = ImageAnalysis(
        detection_available=detection_available,
        faces_enhanced=bool(enhance_face_details and faces),
        faces=[
            DetectedFace(
                x=f.x / out_w,
                y=f.y / out_h,
                width=f.w / out_w,
                height=f.h / out_h,
                width_mm=round(f.w / out_w * width_mm, 1),
                height_mm=round(f.h / out_h * height_mm, 1),
                confidence=round(f.confidence, 3),
                shadowed=f.shadowed,
            )
            for f in faces
        ],
        faces_outside_crop=faces_outside,
        crop=effective_crop,
        suggested_crop=compose_crops(base, suggested) if suggested else None,
        reframed_crop=compose_crops(base, reframed) if reframed else None,
        blurry=blurry,
        dark_area_pct=round(min(100.0, dark_area), 1),
    )

    readable_count = sum(1 for r in regions if r.readable)
    readable_pct = round((readable_count / len(regions)) * 100.0, 1) if regions else 100.0
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    stats = PipelineStats(
        width_mm=width_mm,
        height_mm=height_mm,
        region_count=len(regions),
        readable_labels_pct=readable_pct,
        processing_ms=elapsed_ms,
    )

    return PipelineResult(
        width_mm=width_mm,
        height_mm=height_mm,
        palette=palette,
        regions=regions,
        stats=stats,
        simulated_bgr=simulated_bgr,
        template_bgr=template_bgr,
        boundary_paths=boundary_paths if not preview_mode else None,
        analysis=analysis,
        region_areas_mm2=label_components(label_map).area * mm_per_px**2,
        protected_features=protected,
        flat_bgr=flat_bgr,
        face_details=_face_detail_boxes(
            regions, faces, width_mm / out_w, height_mm / out_h, width_mm, height_mm
        ),
    )