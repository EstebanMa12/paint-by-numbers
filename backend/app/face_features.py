from __future__ import annotations

import math
from dataclasses import dataclass, field

import cv2
import numpy as np

from app.colors import (
    MIN_COLOR_DELTA,
    MIN_FINAL_COLOR_DELTA,
    assign_labels,
    ciede2000,
    rounded_centers_lab,
    to_real_lab,
)
from app.faces import Face, face_mask

# Radio inscrito mínimo (mm en A4) para que un rasgo lleve su número.
FEATURE_READABLE_RADIUS_MM = 0.95
FEATURE_READABLE_RADIUS_TWO_DIGIT_MM = 1.25
MAX_FACE_REGION_GROWTH = 1.15


def feature_readable_radius_mm(color_index: int, format_scale: float = 1.0) -> float:
    base = (
        FEATURE_READABLE_RADIUS_TWO_DIGIT_MM
        if color_index >= 10
        else FEATURE_READABLE_RADIUS_MM
    )
    return base * format_scale


@dataclass
class Feature:
    kind: str  # "eye", "mouth", "brow", "nose"
    face: int
    center: tuple[float, float]
    axes: tuple[float, float]
    angle: float
    window: np.ndarray
    core: np.ndarray | None = None
    inner: np.ndarray | None = None  # pupila dentro del ojo
    tone: np.ndarray | None = None
    inner_tone: np.ndarray | None = None
    parts: list[tuple[np.ndarray, np.ndarray]] = field(default_factory=list)

    @property
    def essential(self) -> bool:
        return self.kind in ("eye", "mouth")


@dataclass
class FaceFeatures:
    features: list[Feature]
    mask: np.ndarray  # ventanas de todos los rasgos
    skin: list[np.ndarray] = field(default_factory=list)
    lip_colors: set[int] = field(default_factory=set)

    @property
    def protected(self) -> np.ndarray:
        out = np.zeros_like(self.mask)
        for f in self.features:
            if f.core is not None:
                out |= f.core
        return out


def _ellipse_mask(shape, center, axes, angle) -> np.ndarray:
    mask = np.zeros(shape, dtype=np.uint8)
    cv2.ellipse(
        mask,
        (int(round(center[0])), int(round(center[1]))),
        (max(1, int(round(axes[0]))), max(1, int(round(axes[1])))),
        angle,
        0,
        360,
        1,
        -1,
    )
    return mask.astype(bool)


def build_face_features(shape: tuple[int, int], faces: list[Face]) -> FaceFeatures:
    """Máscaras de ojos, boca, cejas y nariz a partir de los 5 puntos de YuNet."""
    h, w = shape
    features: list[Feature] = []
    union = np.zeros(shape, dtype=bool)
    skin: list[np.ndarray] = []

    for index, face in enumerate(faces):
        local_union = np.zeros(shape, dtype=bool)
        points = face.landmarks
        if points is not None and len(points) >= 5:
            points = np.asarray(points, dtype=np.float64)
            left, right = sorted(points[:2], key=lambda p: p[0])
            nose = points[2]
            m_left, m_right = sorted(points[3:5], key=lambda p: p[0])
            axis = right - left
            span = float(np.hypot(*axis))
            if span >= 4:
                ux = axis / span
                uy = np.array([-ux[1], ux[0]])
                angle = math.degrees(math.atan2(ux[1], ux[0]))
                mouth_axis = m_right - m_left
                mouth_w = max(float(np.hypot(*mouth_axis)), span * 0.6)
                mouth_angle = math.degrees(math.atan2(mouth_axis[1], mouth_axis[0]))
                mouth_c = (m_left + m_right) / 2 + uy * span * 0.06
                # En caras giradas los ojos se ven más juntos que el ancho real.
                unit = max(span, face.w * 0.36)

                specs = [
                    ("eye", left, (unit * 0.34, unit * 0.19), angle),
                    ("eye", right, (unit * 0.34, unit * 0.19), angle),
                    ("mouth", mouth_c, (mouth_w * 0.62, max(mouth_w * 0.40, unit * 0.28)), mouth_angle),
                    ("brow", left - uy * unit * 0.40, (unit * 0.38, unit * 0.15), angle),
                    ("brow", right - uy * unit * 0.40, (unit * 0.38, unit * 0.15), angle),
                    ("nose", nose + uy * unit * 0.06, (unit * 0.28, unit * 0.13), angle),
                ]
                for kind, c, axes, a in specs:
                    if not (0 <= c[0] < w and 0 <= c[1] < h):
                        continue
                    center = (float(c[0]), float(c[1]))
                    window = _ellipse_mask(shape, center, axes, a)
                    if kind in ("brow", "nose"):
                        window &= ~local_union
                    if window.sum() < 6:
                        continue
                    features.append(Feature(kind, index, center, axes, a, window))
                    local_union |= window
        union |= local_union
        skin.append(face_mask(shape, [face]) & ~local_union)

    return FaceFeatures(features=features, mask=union, skin=skin)


def _inscribed_radius(mask: np.ndarray) -> float:
    padded = np.pad(mask.astype(np.uint8), 1)
    return float(cv2.distanceTransform(padded, cv2.DIST_L2, 5).max())


def _disk(radius: float) -> np.ndarray:
    r = max(1, int(round(radius)))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def _largest(mask: np.ndarray, weight: np.ndarray | None = None) -> np.ndarray | None:
    count, comp, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=4)
    if count <= 1:
        return None
    if weight is None:
        scores = stats[1:, cv2.CC_STAT_AREA].astype(np.float64)
    else:
        scores = np.bincount(comp.ravel(), weights=weight.ravel(), minlength=count)[1:]
    return comp == int(np.argmax(scores)) + 1


def _fill_holes(mask: np.ndarray) -> np.ndarray:
    contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    out = np.zeros(mask.shape, dtype=np.uint8)
    cv2.drawContours(out, contours, -1, 1, -1)
    return out.astype(bool)


def _thicken(mask: np.ndarray, min_radius: float, limit: np.ndarray, max_growth: int) -> np.ndarray:
    """Engrosa un rasgo lo justo para que quepa su número."""
    out = mask
    cross = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    for _ in range(max_growth):
        if _inscribed_radius(out) >= min_radius:
            break
        grown = cv2.dilate(out.astype(np.uint8), cross).astype(bool) & (limit | out)
        if np.array_equal(grown, out):
            break
        out = grown
    return out


def _clean_shape(mask: np.ndarray, size: float) -> np.ndarray:
    k = _disk(max(1.0, size))
    u8 = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE, k)
    u8 = cv2.morphologyEx(u8, cv2.MORPH_OPEN, _disk(1))
    return u8.astype(bool)


def _shape(mask: np.ndarray, size: float) -> np.ndarray:
    """Redondea el contorno de un rasgo sin perder su forma general."""
    soft = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), max(0.7, size))
    return soft > 0.5


def _mouth_parts(
    crop: np.ndarray,
    soft: np.ndarray,
    window: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    ref: np.ndarray,
    size: float,
    min_radius_px: float,
) -> list[tuple[np.ndarray, np.ndarray]]:
    """Divide la boca en pocas zonas coherentes: labios, dientes y abertura."""
    light = soft[:, :, 0]
    redness = soft[:, :, 1] - float(ref[1])
    chroma = np.hypot(soft[:, :, 1] - 128, soft[:, :, 2] - 128)
    ref_c = float(np.hypot(ref[1] - 128, ref[2] - 128))
    dark = float(ref[0]) - light
    prior = np.clip(1.35 - 0.9 * (u * u + 1.5 * v * v), 0.2, 1.35)

    teeth_score = (light - float(ref[0]) + 25) + 1.5 * (ref_c - chroma) - 2 * np.maximum(redness, 0)
    score = np.maximum(dark, 0) + 3.0 * np.maximum(redness - 2, 0)
    weighted = score * prior
    values = weighted[window]
    peak = float(np.percentile(values, 96))
    if peak < 12:
        return []

    threshold = max(float(np.quantile(values, 0.62)), peak * 0.45)
    body = _clean_shape(window & (weighted >= threshold), size * 0.08) & window
    # Quitar pliegues finos que suben desde las comisuras hacia la nariz.
    width = max(3, int(round(size * 0.22)) | 1)
    solid = cv2.morphologyEx(body.astype(np.uint8), cv2.MORPH_OPEN, np.ones((1, width), np.uint8)).astype(bool)
    if solid.sum() > body.sum() * 0.5:
        body = solid
    core = _largest(body, np.maximum(weighted, 0))
    if core is None or core.sum() < 4:
        return []

    near = cv2.dilate(core.astype(np.uint8), _disk(max(1, size * 0.25))).astype(bool) & window
    teeth = near & (teeth_score > 15) & (light > float(ref[0]) - 25) & (np.abs(u) < 0.85)
    teeth = _largest(_clean_shape(teeth, size * 0.05))
    region = core
    if teeth is not None and teeth.sum() > window.sum() * 0.04:
        region = _clean_shape(core | teeth, size * 0.12) & window
        region = _largest(region)
        if region is None:
            region, teeth = core, None
    else:
        teeth = None
    region = _fill_holes(region)
    rounded = _shape(region, size * 0.07)
    if rounded.sum() > region.sum() * 0.6:
        region = _largest(rounded)

    def tone_of(mask: np.ndarray) -> np.ndarray:
        return np.median(crop[mask], axis=0).astype(np.float32)

    def lip_tone(mask: np.ndarray) -> np.ndarray:
        # La mitad más roja o más oscura representa mejor los labios.
        strength = redness[mask] * 3.0 + np.maximum(dark[mask], 0)
        return np.median(crop[mask][strength >= np.median(strength)], axis=0).astype(np.float32)

    def fits(mask: np.ndarray | None) -> bool:
        return mask is not None and _inscribed_radius(mask) >= min_radius_px

    parts: list[np.ndarray] = []
    rest = region.copy()
    if teeth is not None:
        t = _largest(_shape(teeth & region, size * 0.05) & region)
        if fits(t):
            parts.append(t)
            rest &= ~t
    if rest.sum() > 20:
        values_in = light[rest]
        split = float(np.percentile(values_in, 40))
        if float(np.percentile(values_in, 85)) - float(np.percentile(values_in, 15)) > 40:
            opening = _largest(_shape(rest & (light <= split), size * 0.05) & rest)
            if fits(opening):
                parts.append(opening)
                rest &= ~opening

    main = _largest(rest)
    if not fits(main):
        if parts:
            # La zona principal es demasiado fina: conservar solo la más sólida.
            best = max(parts, key=lambda m: m.sum())
            others = [m for m in parts if m is not best]
            return [(m, tone_of(m)) for m in [best, *others]]
        growth = max(1, int(math.ceil(min_radius_px * 0.8)))
        whole = _thicken(region, min_radius_px, window, growth)
        return [(whole, lip_tone(core))]

    kept = [main]
    for m in parts:
        kept.append(m)
    # Los restos sueltos se reparten a la parte vecina más cercana.
    leftover = region.copy()
    for m in kept:
        leftover &= ~m
    if leftover.any():
        dists = np.stack([cv2.distanceTransform((~m).astype(np.uint8), cv2.DIST_L2, 3) for m in kept])
        owner = np.argmin(dists, axis=0)
        kept = [m | (leftover & (owner == i)) for i, m in enumerate(kept)]
    return [(kept[0], lip_tone(kept[0]))] + [(m, tone_of(m)) for m in kept[1:]]


def extract_feature_cores(
    bgr: np.ndarray,
    features: FaceFeatures,
    faces: list[Face],
    min_radius_px: float,
) -> None:
    """Recorta la forma real de cada rasgo según su contraste local."""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    h, w = lab.shape[:2]
    taken = np.zeros((h, w), dtype=bool)

    skin_ref: list[np.ndarray | None] = []
    for skin in features.skin:
        pts = _skin_pixels(lab, skin)
        skin_ref.append(np.median(pts, axis=0) if len(pts) >= 12 else None)

    for f in features.features:
        x, y, bw, bh = cv2.boundingRect(f.window.astype(np.uint8))
        pad = int(max(4, max(bw, bh) * 0.35))
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1, y1 = min(w, x + bw + pad), min(h, y + bh + pad)
        crop = lab[y0:y1, x0:x1]
        window = f.window[y0:y1, x0:x1] & ~taken[y0:y1, x0:x1]
        if window.sum() < 6:
            continue
        size = max(f.axes)
        sigma = max(0.6, size * 0.035)
        soft = cv2.GaussianBlur(crop, (0, 0), sigma)
        light = soft[:, :, 0]

        ring = cv2.dilate(window.astype(np.uint8), _disk(pad * 0.8)).astype(bool) & ~window
        ring &= ~features.mask[y0:y1, x0:x1]
        face_ref = skin_ref[f.face]
        ref = np.median(crop[ring], axis=0) if ring.sum() >= 8 else face_ref
        if ref is None:
            ref = np.median(crop[window], axis=0)
        ref_l = float(np.percentile(light[window], 80))
        ref_l = max(ref_l, float(ref[0]))
        ref_l = min(ref_l, float(np.percentile(light[window], 92)))

        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        a = math.radians(f.angle)
        dx, dy = xx - f.center[0], yy - f.center[1]
        u = (dx * math.cos(a) + dy * math.sin(a)) / max(f.axes[0], 1)
        v = (-dx * math.sin(a) + dy * math.cos(a)) / max(f.axes[1], 1)
        prior = np.clip(1.3 - 0.75 * (u * u + v * v), 0.35, 1.3)

        if f.kind == "mouth":
            mouth_ref = ref.copy()
            if face_ref is not None:
                mouth_ref[1:] = face_ref[1:]
            full = np.zeros((h, w), dtype=bool)
            for part, tone in _mouth_parts(crop, soft, window, u, v, mouth_ref, size, min_radius_px):
                whole = np.zeros((h, w), dtype=bool)
                whole[y0:y1, x0:x1] = part
                f.parts.append((whole, tone))
                full |= whole
            if f.parts:
                f.core = full
                f.tone = f.parts[0][1]
                taken |= cv2.dilate(full.astype(np.uint8), _disk(max(1, min_radius_px))).astype(bool)
            continue

        score = ref_l - light
        weighted = score * prior
        values = weighted[window]
        peak = float(np.percentile(values, 97))
        min_peak = {"eye": 10.0, "brow": 30.0, "nose": 30.0}[f.kind]
        if peak < min_peak:
            continue

        share = {"eye": 0.30, "brow": 0.35, "nose": 0.22}[f.kind]
        floor = {"eye": 0.5, "brow": 0.6, "nose": 0.65}[f.kind]
        threshold = max(float(np.quantile(values, 1 - share)), peak * floor)
        candidate = window & (weighted >= threshold)
        candidate = _clean_shape(candidate, size * 0.07) & window
        core = _largest(candidate, np.maximum(weighted, 0))
        if core is None or core.sum() < 4:
            continue
        core = _fill_holes(core)

        inner = None
        smoothed = _shape(core, size * 0.06)
        core = _largest(smoothed) if smoothed.sum() > core.sum() * 0.6 else core

        if f.kind == "eye":
            # En ojos grandes se distingue la pupila del resto del ojo.
            values_in = light[core]
            split = float(np.percentile(values_in, 40))
            pupil = _largest(_shape(core & (light <= split), size * 0.05) & core)
            if (
                pupil is not None
                and _inscribed_radius(pupil) >= min_radius_px
                and float(np.percentile(values_in, 80)) - split > 25
                and (core & ~pupil).sum() > pupil.sum() * 0.6
            ):
                inner = pupil

        if inner is not None:
            inner = _largest(_shape(inner, size * 0.05) & core)
            if inner is not None:
                body = _largest(core & ~inner)
                if body is None or _inscribed_radius(inner) < min_radius_px or _inscribed_radius(body) < min_radius_px:
                    inner = None
                else:
                    core = body | inner
                    core = _largest(core)
                    inner = inner & core

        body_px = crop[core & ~inner] if inner is not None else crop[core]
        if len(body_px) == 0:
            continue
        if f.kind == "eye" and inner is None:
            tone = np.median(body_px[body_px[:, 0] <= np.percentile(body_px[:, 0], 70)], axis=0)
        else:
            tone = np.median(body_px, axis=0)

        if f.essential:
            if inner is None:
                growth = max(1, int(math.ceil(min_radius_px * 0.8)))
                core = _thicken(core, min_radius_px, window, growth)
        else:
            # Cejas y nariz solo si contrastan con la piel y no son pelo.
            border = window & ~cv2.erode(window.astype(np.uint8), _disk(1)).astype(bool)
            touches = (core & border).sum() / max(1, border.sum())
            if _inscribed_radius(core) < min_radius_px or touches > 0.3:
                continue
            if face_ref is not None and face_ref[0] - tone[0] < 30:
                continue

        full = np.zeros((h, w), dtype=bool)
        full[y0:y1, x0:x1] = core
        f.core = full
        f.tone = tone.astype(np.float32)
        if inner is not None:
            f.inner = np.zeros((h, w), dtype=bool)
            f.inner[y0:y1, x0:x1] = inner
            f.inner_tone = np.median(crop[inner], axis=0).astype(np.float32)
        taken |= cv2.dilate(full.astype(np.uint8), _disk(max(1, min_radius_px))).astype(bool)


def _distinct(candidate: np.ndarray, palette: np.ndarray) -> bool:
    if len(palette) == 0:
        return True
    d = ciede2000(to_real_lab(candidate)[None, :], to_real_lab(palette))
    if float(d.min()) < MIN_COLOR_DELTA + 0.3:
        return False
    r = ciede2000(
        to_real_lab(rounded_centers_lab(candidate[None, :])),
        to_real_lab(rounded_centers_lab(palette)),
    )
    return float(r.min()) >= MIN_FINAL_COLOR_DELTA + 0.3


def _skin_pixels(lab: np.ndarray, skin: np.ndarray) -> np.ndarray:
    """Píxeles de piel: descarta pelo, sombras duras y fondo dentro del óvalo."""
    pts = lab[skin]
    if len(pts) < 30:
        return pts[:0]
    if len(pts) > 6000:
        pts = pts[np.random.default_rng(7).choice(len(pts), 6000, replace=False)]
    med = np.median(pts, axis=0)
    chroma_d = np.hypot(pts[:, 1] - med[1], pts[:, 2] - med[2])
    keep = (chroma_d < 16) & (np.abs(pts[:, 0] - med[0]) < 75)
    return pts[keep]


def _insert_color(
    palette: np.ndarray,
    candidate: np.ndarray,
    target: int,
    usage: np.ndarray,
    locked: set[int],
    max_usage: float = 0.06,
) -> tuple[np.ndarray, np.ndarray, int | None]:
    """Añade un tono o sustituye el menos útil. Devuelve paleta, uso e índice."""
    if _distinct(candidate, palette) and len(palette) < target:
        return (
            np.concatenate((palette, candidate[None, :])).astype(np.float32),
            np.append(usage, 0.0),
            len(palette),
        )
    real = to_real_lab(palette)
    d = ciede2000(to_real_lab(candidate)[None, :], real)
    near = int(np.argmin(d))
    if d[near] < MIN_COLOR_DELTA + 0.3:
        # El tono cercano se acerca al rasgo si no domina el resto de la foto.
        if near not in locked and usage[near] < max(0.08, max_usage):
            rest = np.delete(palette, near, axis=0)
            for t in (1.0, 0.6, 0.35):
                moved = (palette[near] * (1 - t) + candidate * t).astype(np.float32)
                if _distinct(moved, rest):
                    out = palette.copy()
                    out[near] = moved
                    return out, usage, near
        return palette, usage, near

    if not _distinct(candidate, palette):
        return palette, usage, near
    for i in np.argsort(usage):
        i = int(i)
        if i in locked:
            continue
        if usage[i] > max_usage:
            break
        out = palette.copy()
        out[i] = candidate
        new_usage = usage.copy()
        new_usage[i] = 0.0
        return out, new_usage, i
    return palette, usage, near


def reserve_face_colors(
    bgr: np.ndarray,
    labels: np.ndarray,
    centers: np.ndarray,
    features: FaceFeatures,
    target_colors: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Reserva tonos para ojos, boca y piel, y corrige la piel rosada o gris."""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    palette = centers.astype(np.float32).copy()
    usage = np.bincount(labels.ravel(), minlength=len(palette)) / labels.size
    locked: set[int] = set()

    def reserve(tones: list[np.ndarray]) -> None:
        nonlocal palette, usage
        if not tones:
            return
        tone = np.median(np.array(tones), axis=0).astype(np.float32)
        palette, usage, idx = _insert_color(palette, tone, target_colors, usage, locked)
        if idx is not None:
            locked.add(idx)

    eyes = [
        f.inner_tone if f.inner_tone is not None else f.tone
        for f in features.features
        if f.kind == "eye" and f.tone is not None
    ]
    if eyes:
        eye_tone = np.median(np.array(eyes), axis=0)
        nearest = ciede2000(to_real_lab(eye_tone)[None, :], to_real_lab(palette)).min()
        if palette[:, 0].min() > eye_tone[0] + 15 or nearest > 12:
            reserve(eyes)
    mouth_tones = [t for f in features.features for _, t in f.parts]
    if mouth_tones:
        reddest = max(mouth_tones, key=lambda t: float(t[1])).copy()
        # Separar un poco el tono de labios para que no se funda con la piel.
        reddest[1] = 128 + (reddest[1] - 128) * 0.85
        for _ in range(3):
            d = ciede2000(to_real_lab(reddest)[None, :], to_real_lab(palette))
            near = int(np.argmin(d))
            if d[near] >= MIN_COLOR_DELTA + 0.3 or usage[near] < 0.12 and near not in locked:
                break
            reddest = reddest + np.array([-7.0, 1.5, 0.0], dtype=np.float32)
        before = palette.copy()
        palette, usage, idx = _insert_color(
            palette, reddest.astype(np.float32), target_colors, usage, locked, max_usage=0.12
        )
        if idx is not None:
            locked.add(idx)
            if idx >= len(before) or not np.array_equal(before[idx], palette[idx]):
                features.lip_colors.add(idx)
        lightest = max(mouth_tones, key=lambda t: float(t[0]))
        if lightest[0] > reddest[0] + 30:
            reserve([lightest])

    skins = [_skin_pixels(lab, s) for s in features.skin]
    skin_all = np.concatenate(skins) if skins else np.zeros((0, 3), np.float32)
    if len(skin_all) >= 60:
        # Sombra, tono medio y luz de la piel.
        cuts = [8, 40, 72, 96] if target_colors < 16 else [5, 28, 52, 78, 97]
        limits = np.percentile(skin_all[:, 0], cuts)
        for lo, hi in zip(limits[:-1], limits[1:]):
            band = skin_all[(skin_all[:, 0] >= lo) & (skin_all[:, 0] <= hi)]
            if len(band) < 10:
                continue
            tone = np.median(band, axis=0).astype(np.float32)
            d = ciede2000(to_real_lab(tone)[None, :], to_real_lab(palette))
            near = int(np.argmin(d))
            if d[near] < MIN_COLOR_DELTA + 0.3:
                if near not in locked:
                    # Acercar matiz y saturación a los de la piel real.
                    rest = np.delete(palette, near, axis=0)
                    share = 0.8 if usage[near] < 0.15 else 0.45
                    for t in (share, share / 2):
                        moved = palette[near].copy()
                        moved[1:] += (tone[1:] - moved[1:]) * t
                        if _distinct(moved, rest):
                            palette[near] = moved
                            break
                locked.add(near)
            else:
                palette, usage, idx = _insert_color(palette, tone, target_colors, usage, locked)
                if idx is not None:
                    locked.add(idx)

    # El tono de labios solo se usa al fijar la boca.
    usable = np.array([i for i in range(len(palette)) if i not in features.lip_colors])
    if usable.size == 0:
        usable = np.arange(len(palette))
    assigned = usable[assign_labels(lab.reshape(-1, 3), palette[usable])]
    return assigned.astype(np.int32).reshape(labels.shape), palette


def constrain_skin_labels(
    bgr: np.ndarray,
    labels: np.ndarray,
    centers: np.ndarray,
    features: FaceFeatures,
) -> np.ndarray:
    """Evita que la piel tome grises, verdes o rosas del fondo."""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    out = labels.copy()
    real = to_real_lab(centers)
    c_chroma = np.hypot(real[:, 1], real[:, 2])
    c_hue = np.degrees(np.arctan2(real[:, 2], real[:, 1]))

    for skin in features.skin:
        pts = _skin_pixels(lab, skin)
        if len(pts) < 60:
            continue
        med = to_real_lab(np.median(pts, axis=0))
        chroma = float(np.hypot(med[1], med[2]))
        if chroma < 8:  # foto en blanco y negro o luz neutra
            continue
        hue = math.degrees(math.atan2(med[2], med[1]))
        hue_d = np.abs((c_hue - hue + 180) % 360 - 180)
        allowed = (hue_d < 25) & (c_chroma > chroma * 0.5) & (c_chroma < chroma * 2.0 + 8)
        # Brillos casi blancos y sombras profundas sí pueden ser neutros.
        allowed |= (real[:, 0] > 93) | (real[:, 0] < 25)
        if allowed.sum() < 2:
            continue
        options = np.flatnonzero(allowed)

        crop = lab[skin]
        pix = to_real_lab(crop)
        p_chroma = np.hypot(pix[:, 1], pix[:, 2])
        p_hue = np.degrees(np.arctan2(pix[:, 2], pix[:, 1]))
        p_hue_d = np.abs((p_hue - hue + 180) % 360 - 180)
        is_skin = (p_hue_d < 30) & (p_chroma > chroma * 0.45)
        # Dentro del rostro, los reflejos apagados también son piel.
        inner_face = cv2.erode(
            _fill_holes(skin).astype(np.uint8), _disk(max(2, math.sqrt(skin.sum()) * 0.07))
        ).astype(bool)[skin]
        is_skin |= inner_face & (p_chroma < chroma * 0.8) & (pix[:, 0] > med[0] - 15)
        current = out[skin]
        fix = is_skin & ~allowed[current]
        if not fix.any():
            continue
        choice = options[assign_labels(crop[fix], centers[options])]
        # Solo cambiar si el tono de piel conserva una luz parecida.
        ok = np.abs(real[choice, 0] - pix[fix, 0]) < 10
        idx = np.flatnonzero(fix)[ok]
        current[idx] = choice[ok]
        out[skin] = current
    return out


def _pick_color(
    tone: np.ndarray, centers: np.ndarray, around_l: float, kind: str, excluded: set[int]
) -> int:
    real = to_real_lab(centers)
    d = ciede2000(to_real_lab(tone)[None, :], real)
    light = centers[:, 0]
    needed = 45.0 if kind == "eye" else 30.0
    cost = d + np.maximum(0.0, needed - (around_l - light)) * 1.0
    # Evitar negros planos cuando el ojo es castaño.
    cost += np.maximum(0.0, tone[0] - light - 25) * 0.4
    # Preferir tonos neutros o cálidos para ojos y cejas.
    cost += np.maximum(0.0, -real[:, 2] - 2) * 1.5
    if len(excluded) < len(centers):
        cost[list(excluded)] = np.inf
    return int(np.argmin(cost))


def _stamp_mouth(
    out: np.ndarray, centers: np.ndarray, f: Feature, around: int, protected: np.ndarray
) -> None:
    real = to_real_lab(centers)
    used = {around}
    for i, (mask, tone) in enumerate(f.parts):
        t = to_real_lab(tone)
        d = ciede2000(t[None, :], real)
        # Castigar tonos mucho más saturados que los labios reales.
        excess = np.hypot(real[:, 1], real[:, 2]) - np.hypot(t[1], t[2])
        d = d + np.maximum(0.0, excess - 2) * 1.2
        # Ni grises verdosos ni azules en labios y dientes.
        d = d + np.maximum(0.0, t[1] - real[:, 1] - 4) * 1.2 + np.maximum(0.0, -real[:, 2]) * 1.0
        if t[1] > 8:
            d = d + np.maximum(0.0, 6.0 - real[:, 1]) * 3.0
        # Cada parte debe distinguirse de la piel y de las demás.
        for c in used:
            d = d + np.maximum(0.0, 9.0 - ciede2000(real[c][None, :], real)) * 1.5
            d[c] = np.inf
        color = int(np.argmin(d))
        if d[color] > 22 and (i > 0 or len(used) > 1):
            continue
        if not np.isfinite(d[color]):
            continue
        out[mask] = color
        protected |= mask
        used.add(color)


def _protect_existing_eye(
    out: np.ndarray, centers: np.ndarray, f: Feature, around: int, protected: np.ndarray
) -> None:
    """Protege un ojo que ya forma una zona oscura mayor que su núcleo."""
    x, y, bw, bh = cv2.boundingRect(f.window.astype(np.uint8))
    h, w = out.shape
    box = (slice(max(0, y - bh), min(h, y + 2 * bh)), slice(max(0, x - bw // 2), min(w, x + bw + bw // 2)))
    local = out[box]
    core = f.core[box]
    _, comp = cv2.connectedComponents((local == around).astype(np.uint8), connectivity=4)
    ids = np.unique(comp[cv2.dilate(core.astype(np.uint8), _disk(1)).astype(bool)])
    region = np.isin(comp, ids[ids > 0]) | core
    # Si la sombra sigue fuera del ojo (pelo, gafas oscuras) no se toca.
    if (region & ~f.window[box]).sum() > region.sum() * 0.25:
        return
    outer = cv2.dilate(region.astype(np.uint8), _disk(2)).astype(bool) & ~region
    if not outer.any():
        return
    if centers[around, 0] > float(np.median(centers[local[outer], 0])) - 15:
        return
    local[core] = around
    protected[box] |= region


def stamp_features(
    labels: np.ndarray,
    centers: np.ndarray,
    features: FaceFeatures,
) -> tuple[np.ndarray, np.ndarray]:
    """Fija cada rasgo como una zona propia y devuelve la máscara protegida."""
    out = labels.copy()
    protected = np.zeros(labels.shape, dtype=bool)
    real = to_real_lab(centers)
    for f in features.features:
        if f.core is None or f.tone is None:
            continue
        ring = cv2.dilate(f.core.astype(np.uint8), _disk(2)).astype(bool) & ~f.core
        if not ring.any():
            continue
        around = int(np.bincount(out[ring], minlength=len(centers)).argmax())
        if f.kind == "mouth":
            _stamp_mouth(out, centers, f, around, protected)
            continue
        around_l = float(np.median(centers[out[ring], 0]))
        color = _pick_color(f.tone, centers, around_l, f.kind, features.lip_colors)
        if color == around or centers[color, 0] > around_l - 15:
            if f.kind == "eye":
                _protect_existing_eye(out, centers, f, around, protected)
            continue
        out[f.core] = color
        if f.inner is not None and f.inner_tone is not None:
            d = ciede2000(to_real_lab(f.inner_tone)[None, :], real)
            valid = centers[:, 0] - centers[color, 0] < -20
            if valid.any():
                out[f.inner] = int(np.argmin(np.where(valid, d, np.inf)))
        protected |= f.core
    return out, protected


def warm_skin_colors(
    bgr: np.ndarray,
    labels: np.ndarray,
    centers: np.ndarray,
    features: FaceFeatures,
) -> np.ndarray:
    """Devuelve calidez a los tonos finales que la piel usa y quedaron apagados."""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    out = centers.astype(np.float32).copy()
    total = np.bincount(labels.ravel(), minlength=len(out))
    skin_any = np.zeros(labels.shape, dtype=bool)
    for skin in features.skin:
        pts = _skin_pixels(lab, skin)
        if len(pts) < 60:
            continue
        med = to_real_lab(np.median(pts, axis=0))
        if np.hypot(med[1], med[2]) >= 8:
            skin_any |= skin
    if not skin_any.any():
        return out
    inside = np.bincount(labels[skin_any], minlength=len(out))
    for c in np.flatnonzero(inside > 0):
        if inside[c] < total[c] * 0.2:
            continue
        pix = lab[skin_any & (labels == c)]
        target = np.median(pix, axis=0)
        t_real, c_real = to_real_lab(target), to_real_lab(out[c])
        t_chroma = float(np.hypot(t_real[1], t_real[2]))
        c_chroma = float(np.hypot(c_real[1], c_real[2]))
        if t_chroma < 7 or t_real[1] < 2:
            continue
        if c_chroma >= t_chroma * 0.8 and c_real[1] >= t_real[1] * 0.7:
            continue
        rest = np.delete(out, c, axis=0)
        for t in (0.9, 0.6, 0.35):
            moved = out[c].copy()
            moved[1:] += (target[1:] - moved[1:]) * t
            if _distinct(moved, rest):
                out[c] = moved
                break
    return out
