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

# Radio inscrito mínimo (mm en A4) para que un rasgo lleve su número dentro.
FEATURE_READABLE_RADIUS_MM = 0.95
FEATURE_READABLE_RADIUS_TWO_DIGIT_MM = 1.25
# Radio mínimo de un rasgo fino: cerca de 1 mm de grosor real.
FEATURE_MIN_RADIUS_MM = 0.5
MAX_FACE_REGION_GROWTH = 1.15
# Por debajo de este ancho de cara (mm en A4) no se marcan cejas ni nariz.
SMALL_FACE_MM = 40.0
MAX_LIP_CHROMA = 34.0

Found = list[tuple[str, np.ndarray, np.ndarray]]


def feature_scale(format_scale: float) -> float:
    """En formatos grandes los rasgos crecen menos que la hoja y ganan detalle."""
    return math.sqrt(max(1.0, format_scale))


def feature_readable_radius_mm(color_index: int, format_scale: float = 1.0) -> float:
    base = (
        FEATURE_READABLE_RADIUS_TWO_DIGIT_MM
        if color_index >= 10
        else FEATURE_READABLE_RADIUS_MM
    )
    return base * feature_scale(format_scale)


@dataclass
class Part:
    role: str  # "dark", "teeth", "lip", "opening"
    mask: np.ndarray
    tone: np.ndarray  # CIELAB estándar


@dataclass
class Feature:
    kind: str  # "eye", "mouth", "brow", "nose"
    face: int
    center: tuple[float, float]
    axes: tuple[float, float]
    angle: float
    unit: float  # distancia entre ojos, en píxeles
    window: np.ndarray
    parts: list[Part] = field(default_factory=list)

    @property
    def essential(self) -> bool:
        return self.kind in ("eye", "mouth")

    @property
    def core(self) -> np.ndarray | None:
        if not self.parts:
            return None
        out = np.zeros_like(self.window)
        for part in self.parts:
            out |= part.mask
        return out


@dataclass
class FaceFeatures:
    features: list[Feature]
    mask: np.ndarray  # ventanas de todos los rasgos
    skin: list[np.ndarray] = field(default_factory=list)
    small: list[bool] = field(default_factory=list)


def _to_cv(real: np.ndarray) -> np.ndarray:
    out = np.asarray(real, dtype=np.float32).copy()
    out[..., 0] *= 2.55
    out[..., 1:] += 128.0
    return np.clip(out, 0, 255)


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


def build_face_features(
    shape: tuple[int, int], faces: list[Face], mm_per_px: float | None = None
) -> FaceFeatures:
    """Máscaras de ojos, boca, cejas y nariz a partir de los 5 puntos de YuNet."""
    h, w = shape
    features: list[Feature] = []
    union = np.zeros(shape, dtype=bool)
    skin: list[np.ndarray] = []
    small: list[bool] = []

    for index, face in enumerate(faces):
        local_union = np.zeros(shape, dtype=bool)
        is_small = mm_per_px is not None and face.w * mm_per_px < SMALL_FACE_MM
        small.append(is_small)
        points = face.landmarks
        if points is not None and len(points) >= 5:
            points = np.asarray(points, dtype=np.float64)
            left, right = sorted(points[:2], key=lambda p: p[0])
            nose = points[2]
            m_left, m_right = sorted(points[3:5], key=lambda p: p[0])
            axis = right - left
            span = float(np.hypot(*axis))
            if span >= 6:
                ux = axis / span
                uy = np.array([-ux[1], ux[0]])
                angle = math.degrees(math.atan2(ux[1], ux[0]))
                mouth_axis = m_right - m_left
                # En caras giradas los ojos se ven más juntos que el ancho real.
                unit = max(span, face.w * 0.36)
                mouth_w = max(float(np.hypot(*mouth_axis)), unit * 0.7)
                mouth_angle = math.degrees(math.atan2(mouth_axis[1], mouth_axis[0]))
                mouth_c = (m_left + m_right) / 2 + uy * unit * 0.08

                specs = [
                    ("eye", left, (unit * 0.30, unit * 0.17), angle),
                    ("eye", right, (unit * 0.30, unit * 0.17), angle),
                    ("mouth", mouth_c, (mouth_w * 0.68, max(mouth_w * 0.42, unit * 0.30)), mouth_angle),
                ]
                if not is_small:
                    specs += [
                        ("brow", left - uy * unit * 0.40, (unit * 0.36, unit * 0.13), angle),
                        ("brow", right - uy * unit * 0.40, (unit * 0.36, unit * 0.13), angle),
                        ("nose", nose + uy * unit * 0.06, (unit * 0.26, unit * 0.11), angle),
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
                    features.append(Feature(kind, index, center, axes, a, unit, window))
                    local_union |= window
        union |= local_union
        skin.append(face_mask(shape, [face]) & ~local_union)

    return FaceFeatures(features=features, mask=union, skin=skin, small=small)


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


def _shape(mask: np.ndarray, size: float) -> np.ndarray:
    """Redondea el contorno de un rasgo sin perder su forma general."""
    soft = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), max(0.6, size))
    out = soft > 0.5
    return out if out.sum() > mask.sum() * 0.6 else mask


def _close(mask: np.ndarray, size: float) -> np.ndarray:
    return cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE, _disk(size)).astype(bool)


def _shift(a: np.ndarray, d: int) -> np.ndarray:
    d = min(abs(d), len(a) - 1) * (1 if d > 0 else -1)
    if d > 0:
        return np.vstack([a[d:], np.repeat(a[-1:], d, 0)])
    return np.vstack([np.repeat(a[:1], -d, 0), a[:d]])


class _Patch:
    """Recorte enderezado alrededor de un rasgo, para medirlo por columnas."""

    def __init__(self, lab: np.ndarray, f: Feature):
        self.f = f
        self.shape = lab.shape[:2]
        self.k = float(np.clip(90.0 / f.unit, 1.0, 4.0))
        hw, hh = f.axes[0] * self.k, f.axes[1] * self.k
        self.w = int(math.ceil(hw * 1.4)) * 2 + 1
        self.h = int(math.ceil(hh * 1.9)) * 2 + 1
        m = cv2.getRotationMatrix2D(f.center, f.angle, self.k)
        m[0, 2] += self.w // 2 - f.center[0]
        m[1, 2] += self.h // 2 - f.center[1]
        self.m = m
        self.lab = cv2.warpAffine(
            lab, m, (self.w, self.h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
        )
        self.unit = f.unit * self.k
        self.soft = cv2.GaussianBlur(self.lab, (0, 0), max(0.8, self.unit * 0.012))
        yy, xx = np.mgrid[0 : self.h, 0 : self.w].astype(np.float32)
        self.u = (xx - self.w // 2) / hw
        self.v = (yy - self.h // 2) / hh
        self.window = self.u**2 + self.v**2 <= 1.0
        self.prior = np.clip(1.25 - 0.8 * (self.u**2 + self.v**2), 0.3, 1.25)
        # Tono de piel alrededor del rasgo, tomando la parte más clara.
        pts = self.soft[~self.window]
        self.skin = np.median(pts[pts[:, 0] >= np.percentile(pts[:, 0], 40)], axis=0).astype(np.float64)

    def back(self, mask: np.ndarray, level: float = 0.4) -> np.ndarray:
        h, w = self.shape
        out = cv2.warpAffine(
            mask.astype(np.float32),
            self.m,
            (w, h),
            flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
            borderMode=cv2.BORDER_CONSTANT,
        )
        return out > level

    def tone(self, mask: np.ndarray) -> np.ndarray:
        return np.median(self.lab[mask], axis=0).astype(np.float64)

    def peak(self, score: np.ndarray) -> float:
        return float(np.percentile(score[self.window], 97))


def _stroke(
    score: np.ndarray,
    allowed: np.ndarray,
    max_half: float,
    min_half: float,
    max_len: float,
    min_len: float,
    level: float = 0.55,
) -> np.ndarray | None:
    """Traza una franja alargada que sigue la línea de mayor contraste."""
    h, w = score.shape
    s = np.where(allowed, np.maximum(score, 0), 0).astype(np.float32)
    peak = float(np.percentile(s[allowed], 97))
    if peak <= 0:
        return None
    rows = s.max(axis=0)
    active = np.append(rows >= peak * 0.45, False)
    best, best_sum, start = None, 0.0, None
    for x, on in enumerate(active):
        if on and start is None:
            start = x
        elif not on and start is not None:
            total = float(rows[start:x].sum())
            if total > best_sum:
                best, best_sum = (start, x), total
            start = None
    if best is None:
        return None
    x0, x1 = best
    if x1 - x0 > max_len:
        csum = np.concatenate(([0.0], np.cumsum(rows)))
        n = int(max_len)
        x0 = max(range(x0, x1 - n + 1), key=lambda i: csum[i + n] - csum[i])
        x1 = x0 + n
    if x1 - x0 < min_len:
        mid = (x0 + x1) / 2
        x0, x1 = max(0, int(mid - min_len / 2)), min(w, int(mid + min_len / 2))
    cols = np.arange(x0, x1)
    if len(cols) < 3:
        return None

    centers, halves = [], []
    reach = int(max_half * 1.5) + 1
    for x in cols:
        col = s[:, x]
        c = int(np.argmax(col))
        lo = hi = c
        limit = max(col[c] * level, peak * 0.3)
        while lo > 0 and col[lo - 1] >= limit and c - lo < reach:
            lo -= 1
        while hi < h - 1 and col[hi + 1] >= limit and hi - c < reach:
            hi += 1
        centers.append((lo + hi) / 2)
        halves.append(min(max_half, (hi - lo + 1) / 2))
    centers = np.array(centers)
    t = (cols - cols.mean()) / max(1.0, len(cols) / 2)
    weight = rows[cols] + 1e-3
    fit = np.polyfit(t, centers, 2 if len(cols) > 8 else 1, w=weight)
    # Limitar la curvatura y la inclinación para evitar trazos en pico.
    limit = len(cols) * 0.12
    fit[:-1] = np.clip(fit[:-1], -limit, limit)
    curve = np.polyval(fit, t)
    k = max(3, len(cols) // 4 | 1)
    smooth = np.convolve(np.pad(halves, k // 2, mode="edge"), np.ones(k) / k, mode="valid")
    taper = np.sqrt(np.clip(1 - t**2, 0, 1))
    half = np.maximum(np.maximum(smooth, min_half) * (0.4 + 0.6 * taper), 0.6)

    out = np.zeros((h, w), dtype=bool)
    out[:, x0:x1] = np.abs(np.arange(h)[:, None] - curve[None, :]) <= half[None, :]
    return out


def _eye_parts(p: _Patch, min_half: float, small: bool) -> Found:
    light = p.soft[:, :, 0]
    # Contraste vertical: resalta la línea del ojo aunque haya sombra alrededor.
    reach = max(3, int(p.unit * 0.16))
    ref = float(np.percentile(light[p.window], 85))
    ridge = np.minimum(_shift(light, -reach), _shift(light, reach)) - light
    score = (np.maximum(ref - light, 0) * 0.6 + np.maximum(ridge, 0) * 1.2) * p.prior
    if p.peak(score) < 7:
        return []

    max_half = max(min_half, p.unit * (0.07 if small else 0.075))
    mask = _stroke(score, p.window, max_half, min_half, p.unit * 0.44, p.unit * 0.32)
    if mask is None or mask.sum() < 4:
        return []
    pts = p.lab[mask]
    tone = np.median(pts[pts[:, 0] <= np.percentile(pts[:, 0], 60)], axis=0).astype(np.float64)
    # Oscurecer lo justo para que se lea, sin llegar a un negro plano.
    drop = float(np.clip(p.skin[0] - tone[0], 42.0, 48.0 if small else 54.0))
    tone[0] = max(8.0, p.skin[0] - drop)
    tone[1] = float(np.clip(max(tone[1], p.skin[1] * 0.7), 0, 16))
    tone[2] = float(np.clip(max(tone[2], p.skin[2] * 0.7), 2, 18))
    return [("dark", mask, tone)]


def _lip_tone(tone: np.ndarray, skin: np.ndarray, max_drop: float) -> np.ndarray:
    out = tone.copy()
    out[0] = float(np.clip(out[0], max(10.0, skin[0] - max_drop), max(10.0, skin[0] - 16)))
    # Labios naturales: algo más rojos que la piel, sin exceso de saturación.
    out[1] = float(np.clip(out[1], max(0.0, skin[1]), max(skin[1] + 14, 12)))
    out[2] = float(np.clip(out[2], 0, max(skin[2] + 4, 8)))
    chroma = math.hypot(out[1], out[2])
    if chroma > MAX_LIP_CHROMA:
        out[1:] *= MAX_LIP_CHROMA / chroma
    return out


def _teeth_tone(tone: np.ndarray, skin: np.ndarray) -> np.ndarray:
    return np.array([
        float(np.clip(max(tone[0] + 4, skin[0] + 8), 84, 94)),
        float(np.clip(tone[1], 0, 5)),
        float(np.clip(tone[2], 3, 12)),
    ])


def _mouth_parts(p: _Patch, min_half: float, small: bool) -> Found:
    light, red, yellow = p.soft[:, :, 0], p.soft[:, :, 1], p.soft[:, :, 2]
    skin = p.skin
    chroma = np.hypot(red, yellow)
    skin_c = math.hypot(skin[1], skin[2])
    zone = p.window

    # Dientes: más claros y menos rojos que lo que tienen arriba y abajo.
    reach = max(3, int(p.unit * 0.13))
    bright = np.minimum(light - _shift(light, -reach), light - _shift(light, reach))
    less_red = np.minimum(_shift(red, -reach) - red, _shift(red, reach) - red)
    teeth_score = (
        np.maximum(bright, 0) + 1.5 * np.maximum(less_red, 0) + 0.5 * np.maximum(skin_c - chroma, 0)
    )
    teeth_score = np.where((light > skin[0] - 22) & (red < skin[1] + 2), teeth_score, 0) * p.prior

    teeth = None
    top = p.peak(teeth_score)
    if top > 14:
        cand = zone & (teeth_score > max(8.0, top * 0.35))
        cand = _largest(_close(cand, p.unit * 0.025), teeth_score)
        if cand is not None:
            _, _, bw, bh = cv2.boundingRect(cand.astype(np.uint8))
            if bw > p.unit * 0.25 and bw > bh * 1.3:
                grown = cv2.dilate(cand.astype(np.uint8), _disk(p.unit * 0.04)).astype(bool)
                ref = p.tone(cand)
                grown &= (np.abs(light - ref[0]) < 12) & (red < ref[1] + 5)
                teeth = _largest(_shape(_fill_holes(cand | (grown & zone)), p.unit * 0.015))
                if _inscribed_radius(teeth) < min_half:
                    teeth = _stroke(
                        np.where(_close(cand, p.unit * 0.03), teeth_score + 1, 0),
                        zone, max(min_half, p.unit * 0.10), min_half,
                        p.unit * 0.75, p.unit * 0.30, level=0.3,
                    )

    lip_score = (np.maximum(skin[0] - light, 0) + 2.2 * np.maximum(red - skin[1] - 1, 0)) * p.prior

    if teeth is not None and teeth.sum() >= 4:
        parts: Found = [("teeth", teeth, _teeth_tone(p.tone(teeth), skin))]
        if small:
            return parts
        # Solo la abertura oscura o unos labios claramente rojos acompañan a los dientes.
        around = cv2.dilate(teeth.astype(np.uint8), _disk(p.unit * 0.08)).astype(bool) & ~teeth
        strength = np.maximum(skin[0] - light - 30, 0) + 2.5 * np.maximum(red - skin[1] - 8, 0)
        body = around & (strength > 6) & zone
        piece = _largest(_shape(_close(body, p.unit * 0.02) & ~teeth, p.unit * 0.015) & ~teeth)
        if piece is not None and _inscribed_radius(piece) >= min_half * 1.1 and piece.sum() > teeth.sum() * 0.2:
            tone = p.tone(piece)
            if tone[1] - skin[1] > 7:
                parts.append(("lip", piece, _lip_tone(tone, skin, 30)))
            else:
                tone[0] = max(tone[0], skin[0] - 45, 10)
                parts.append(("opening", piece, tone))
        return parts

    peak = p.peak(lip_score)
    if peak < 10:
        return []
    reach = max(3, int(p.unit * 0.12))
    ridge = np.maximum(np.minimum(_shift(light, -reach), _shift(light, reach)) - light, 0)
    line_score = (0.5 * lip_score + 1.5 * ridge) * p.prior
    if small:
        line = _stroke(line_score, zone, max(min_half, p.unit * 0.045), min_half, p.unit * 0.55, p.unit * 0.32)
        if line is None or line.sum() < 4:
            return []
        return [("lip", line, _lip_tone(p.tone(line), skin, 28))]

    cand = zone & (lip_score > max(float(np.quantile(lip_score[zone], 0.7)), peak * 0.5))
    body = _largest(_close(cand, p.unit * 0.03) & zone, lip_score)
    if body is None:
        return []
    body = _largest(_shape(_fill_holes(body), p.unit * 0.025))
    _, _, bw, bh = cv2.boundingRect(body.astype(np.uint8))
    if bh > bw * 0.6 or _inscribed_radius(body) < min_half:
        body = _stroke(line_score, zone, max(min_half, p.unit * 0.07), min_half, p.unit * 0.7, p.unit * 0.35)
        if body is None or body.sum() < 4:
            return []
    parts = [("lip", body, _lip_tone(p.tone(body), skin, 26))]
    values = light[body]
    split = float(np.percentile(values, 35))
    if float(np.percentile(values, 85)) - float(np.percentile(values, 15)) > 18:
        opening = _largest(_shape(body & (light <= split), p.unit * 0.02) & body)
        if opening is not None and _inscribed_radius(opening) >= min_half * 1.2:
            tone = p.tone(opening)
            tone[0] = max(tone[0], 10)
            parts.append(("opening", opening, tone))
    return parts


def _minor_parts(p: _Patch, min_half: float) -> Found:
    light = p.soft[:, :, 0]
    score = np.maximum(p.skin[0] - light, 0) * p.prior
    if p.peak(score) < 18:
        return []
    brow = p.f.kind == "brow"
    mask = _stroke(
        score, p.window, max(min_half, p.unit * (0.05 if brow else 0.035)), min_half,
        p.unit * (0.55 if brow else 0.3), p.unit * (0.35 if brow else 0.2),
    )
    if mask is None or mask.sum() < 4:
        return []
    tone = p.tone(mask)
    if p.skin[0] - tone[0] < 14:
        return []
    tone[0] = max(tone[0], p.skin[0] - 30)
    return [("dark", mask, tone)]


def extract_feature_cores(bgr: np.ndarray, features: FaceFeatures, min_radius_px: float) -> None:
    """Recorta la forma real de cada rasgo según su contraste local."""
    lab = to_real_lab(cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)).astype(np.float32)
    taken = np.zeros(lab.shape[:2], dtype=bool)

    for f in features.features:
        p = _Patch(lab, f)
        small = features.small[f.face]
        min_half = max(1.0, min_radius_px) * p.k
        if f.kind == "eye":
            found = _eye_parts(p, min_half, small)
        elif f.kind == "mouth":
            found = _mouth_parts(p, min_half, small)
        else:
            found = _minor_parts(p, min_half)

        parts: list[Part] = []
        for role, mask, tone in found:
            full = _largest(p.back(mask, 0.3 if small else 0.4) & ~taken)
            if full is None or full.sum() < 4:
                continue
            if parts and (full & parts[0].mask).any():
                # Las partes interiores se restan de la principal.
                rest = _largest(parts[0].mask & ~full)
                if rest is None or rest.sum() < 4:
                    continue
                parts[0].mask = rest
            parts.append(Part(role, full, tone))
        f.parts = parts
        if parts:
            taken |= f.core

    # Los dos ojos de una cara comparten un tono parecido.
    for index in range(len(features.skin)):
        eyes = [f.parts[0] for f in features.features if f.face == index and f.kind == "eye" and f.parts]
        if len(eyes) == 2:
            mean = (eyes[0].tone + eyes[1].tone) / 2
            for eye in eyes:
                eye.tone = eye.tone * 0.3 + mean * 0.7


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
    if len(pts) > 4000:
        pts = pts[np.random.default_rng(7).choice(len(pts), 4000, replace=False)]
    med = np.median(pts, axis=0)
    chroma_d = np.hypot(pts[:, 1] - med[1], pts[:, 2] - med[2])
    keep = (chroma_d < 16) & (np.abs(pts[:, 0] - med[0]) < 75)
    return pts[keep]


def _add_color(
    palette: np.ndarray, candidate: np.ndarray, target: int, usage: np.ndarray, locked: set[int]
) -> tuple[np.ndarray, np.ndarray, int | None]:
    """Añade un tono solo si hay sitio o un color casi sin uso que ceder."""
    if not _distinct(candidate, palette):
        return palette, usage, None
    if len(palette) < target:
        return (
            np.concatenate((palette, candidate[None, :])).astype(np.float32),
            np.append(usage, 0.0),
            len(palette),
        )
    for i in np.argsort(usage):
        i = int(i)
        if i in locked:
            continue
        if usage[i] > 0.03:
            break
        out = palette.copy()
        out[i] = candidate
        new_usage = usage.copy()
        new_usage[i] = 0.0
        return out, new_usage, i
    return palette, usage, None


def reserve_face_colors(
    bgr: np.ndarray,
    labels: np.ndarray,
    centers: np.ndarray,
    features: FaceFeatures,
    target_colors: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Reserva un tono para ojos, dientes o labios solo cuando la paleta no lo tiene."""
    palette = centers.astype(np.float32).copy()
    usage = np.bincount(labels.ravel(), minlength=len(palette)) / labels.size
    locked: set[int] = set()
    replaced: list[int] = []

    def tones(role: str, kind: str | None = None) -> list[np.ndarray]:
        return [
            part.tone
            for f in features.features
            if kind is None or f.kind == kind
            for part in f.parts
            if part.role == role
        ]

    def add(tone: np.ndarray) -> None:
        nonlocal palette, usage
        before = len(palette)
        palette, usage, idx = _add_color(palette, _to_cv(tone), target_colors, usage, locked)
        if idx is not None:
            locked.add(idx)
            if idx < before:
                replaced.append(idx)

    eyes = tones("dark", "eye")
    if eyes:
        tone = np.median(np.array(eyes), axis=0)
        real = to_real_lab(palette)
        if not ((real[:, 0] < tone[0] + 6) & (np.hypot(real[:, 1], real[:, 2]) < 30)).any():
            add(tone)

    teeth = tones("teeth")
    if teeth:
        tone = np.median(np.array(teeth), axis=0)
        real = to_real_lab(palette)
        fits = (
            (real[:, 0] > tone[0] - 12) & (np.hypot(real[:, 1], real[:, 2]) < 18)
            & (real[:, 1] > -3) & (real[:, 2] > -3)
        )
        if not fits.any():
            add(tone)

    lips = [t for t in tones("lip") if t[1] > 20]
    if lips:
        tone = np.median(np.array(lips), axis=0)
        real = to_real_lab(palette)
        if not ((real[:, 1] > tone[1] - 7) & (np.abs(real[:, 0] - tone[0]) < 12)).any():
            before = len(locked)
            for shift in (0.0, 6.0, -6.0):
                if len(locked) == before:
                    add(tone + np.array([shift, 0.0, 0.0]))

    if not replaced:
        return labels, palette
    # Solo se reasignan los píxeles del color cedido.
    out = labels.copy()
    hit = np.isin(labels, replaced)
    usable = np.array([i for i in range(len(palette)) if i not in locked])
    if hit.any() and usable.size:
        lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
        out[hit] = usable[assign_labels(lab[hit], palette[usable])]
    return out, palette


def constrain_skin_labels(
    bgr: np.ndarray,
    labels: np.ndarray,
    centers: np.ndarray,
    features: FaceFeatures,
) -> np.ndarray:
    """Cambia manchas grises o verdosas de la piel por un tono de brillo parecido."""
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
        if chroma < 10:  # foto en blanco y negro o luz neutra
            continue
        hue = math.degrees(math.atan2(med[2], med[1]))
        hue_d = np.abs((c_hue - hue + 180) % 360 - 180)
        good = (hue_d < 25) & (c_chroma > chroma * 0.55) & (c_chroma < chroma * 1.8 + 6)
        bad = ((c_chroma < chroma * 0.4) | (real[:, 1] < 0)) & (real[:, 0] < 90) & (real[:, 0] > 28)
        if not good.any() or not bad.any():
            continue
        options = np.flatnonzero(good)

        x, y, bw, bh = cv2.boundingRect(skin.astype(np.uint8))
        box = (slice(y, y + bh), slice(x, x + bw))
        local = skin[box]
        current = out[box]
        hit = _fill_holes(local) & bad[current]
        if not hit.any():
            continue
        inner = cv2.erode(
            _fill_holes(local).astype(np.uint8), _disk(max(2, math.sqrt(skin.sum()) * 0.08))
        ).astype(bool)
        pix = to_real_lab(lab[box][hit])
        p_chroma = np.hypot(pix[:, 1], pix[:, 2])
        p_hue_d = np.abs((np.degrees(np.arctan2(pix[:, 2], pix[:, 1])) - hue + 180) % 360 - 180)
        is_skin = ((p_hue_d < 30) & (p_chroma > chroma * 0.45)) | (inner[hit] & (p_chroma < chroma))
        # Fuera de la piel (dientes, ojos) solo se corrige lo que de verdad es piel.
        is_skin &= local[hit] | ((p_hue_d < 30) & (p_chroma > chroma * 0.6))
        values = current[hit]
        for c in np.unique(values):
            gaps = np.abs(real[options, 0] - real[c, 0])
            j = int(np.argmin(gaps))
            if gaps[j] <= 14:
                values[(values == c) & is_skin] = options[j]
        current[hit] = values
    return out


def _ring(mask: np.ndarray, width: float, exclude: np.ndarray) -> np.ndarray:
    return cv2.dilate(mask.astype(np.uint8), _disk(width)).astype(bool) & ~mask & ~exclude


def _cheapest(cost: np.ndarray, banned: set[int], limit: float = np.inf) -> int | None:
    cost = cost.astype(np.float64)
    for c in banned:
        cost[c] = np.inf
    best = int(np.argmin(cost))
    return best if cost[best] < limit else None


def _pick_dark(tone: np.ndarray, real: np.ndarray, around_l: float, need: float, banned: set[int]) -> int | None:
    gap = around_l - real[:, 0]
    cost = ciede2000(tone[None, :], real) + np.maximum(0.0, need - gap) * 2.0
    cost += np.maximum(0.0, tone[0] - real[:, 0] - 10) * 0.8
    cost += np.maximum(0.0, real[:, 0] - tone[0] - 3) * 2.0
    cost += np.maximum(0.0, np.hypot(real[:, 1], real[:, 2]) - 24) * 1.0
    # Evitar verdes y azules; en tonos medios, preferir cafés a grises.
    cost += np.maximum(0.0, -real[:, 1] - 1) * 2.5 + np.maximum(0.0, -real[:, 2] - 2) * 2.5
    mid = real[:, 0] > 25
    cost += mid * np.maximum(0.0, tone[1] - real[:, 1] - 4) * 1.0
    cost[gap < need * 0.6] = np.inf
    return _cheapest(cost, banned)


def _pick_teeth(tone: np.ndarray, real: np.ndarray, around_l: float) -> int | None:
    chroma = np.hypot(real[:, 1], real[:, 2])
    gap = real[:, 0] - around_l
    cost = ciede2000(tone[None, :], real) + np.maximum(0.0, chroma - 12) * 1.5
    cost += np.maximum(0.0, -real[:, 1]) * 2 + np.maximum(0.0, -real[:, 2])
    cost += np.maximum(0.0, 24 - gap) * 1.5
    cost[gap < -2] = np.inf
    return _cheapest(cost, set())


def _pick_lip(tone: np.ndarray, real: np.ndarray, around_l: float, banned: set[int]) -> int | None:
    chroma = np.hypot(real[:, 1], real[:, 2])
    cost = ciede2000(tone[None, :], real)
    cost += np.maximum(0.0, chroma - max(MAX_LIP_CHROMA, math.hypot(tone[1], tone[2]) + 6)) * 1.5
    cost += np.maximum(0.0, tone[1] - real[:, 1] - 4) * 1.5 + np.maximum(0.0, -real[:, 2]) * 1.5
    cost += np.maximum(0.0, tone[0] - real[:, 0] - 12) * 0.7
    cost += np.maximum(0.0, 16 - (around_l - real[:, 0])) * 2.0
    cost[real[:, 0] > around_l - 8] = np.inf
    return _cheapest(cost, banned, 70.0)


def _separate(out: np.ndarray, real: np.ndarray, mask: np.ndarray, color: int, width: float, keep: np.ndarray) -> None:
    """Despega un rasgo de la sombra del mismo color que lo rodea."""
    ring = _ring(mask, width, keep)
    touching = ring & (out == color)
    if not touching.any():
        return
    others = out[_ring(mask, width * 3, keep | ring)]
    others = others[real[others, 0] > real[color, 0] + 8]
    if others.size:
        out[touching] = int(np.bincount(others).argmax())


def stamp_features(
    labels: np.ndarray,
    centers: np.ndarray,
    features: FaceFeatures,
) -> tuple[np.ndarray, np.ndarray]:
    """Fija cada rasgo como una zona propia y devuelve la máscara protegida."""
    out = labels.copy()
    protected = np.zeros(labels.shape, dtype=bool)
    real = to_real_lab(centers)
    h, w = labels.shape
    eye_color: dict[int, int] = {}
    first_eye: dict[int, tuple[np.ndarray, tuple[slice, slice]]] = {}

    for f in features.features:
        core = f.core
        if core is None:
            continue
        x, y, bw, bh = cv2.boundingRect(core.astype(np.uint8))
        pad = int(max(6, f.unit * 0.4))
        box = (slice(max(0, y - pad), min(h, y + bh + pad)), slice(max(0, x - pad), min(w, x + bw + pad)))
        local, guard, core_l = out[box], protected[box], core[box]
        width = max(1.5, f.unit * 0.06)
        ring = _ring(core_l, width * 1.5, guard)
        if not ring.any():
            continue
        around = int(np.bincount(local[ring], minlength=len(centers)).argmax())
        around_l = float(np.median(real[local[ring], 0]))
        small = features.small[f.face]

        if f.kind == "mouth":
            used: set[int] = set()
            for part in f.parts:
                mask = part.mask[box]
                inside_l = float(np.median(real[local[mask], 0]))
                if part.role == "teeth":
                    color = _pick_teeth(part.tone, real, around_l)
                    if color is not None:
                        # No apagar unos dientes que ya eran más claros.
                        now = int(np.bincount(local[mask]).argmax())
                        if real[now, 0] > real[color, 0] and math.hypot(real[now, 1], real[now, 2]) < 16:
                            color = now
                        # Conservar los dientes que ya estaban bien resueltos.
                        light = (real[local, 0] >= real[color, 0] - 10) & f.window[box]
                        _, comp = cv2.connectedComponents(light.astype(np.uint8), connectivity=4)
                        ids = np.unique(comp[mask & light])
                        kept = np.isin(comp, ids[ids > 0])
                        if kept.sum() < mask.sum() * 4:
                            mask = mask | kept
                elif inside_l < around_l - 15 and not small:
                    continue
                elif part.role == "lip":
                    wide_l = float(np.percentile(real[local[_ring(core_l, width * 3, guard)], 0], 70))
                    ref = around_l if around_l > inside_l + 8 else max(around_l, wide_l - 6)
                    color = _pick_lip(part.tone, real, ref, used | {around})
                    if color is None and len(f.parts) == 1:
                        color = _pick_dark(part.tone, real, around_l, 14.0, used | {around})
                else:
                    color = _pick_dark(part.tone, real, around_l, 12.0, used | {around})
                if color is None:
                    continue
                local[mask] = color
                guard |= mask
                used.add(color)
            continue

        inside_l = float(np.median(real[local[core_l], 0]))
        tone = f.parts[0].tone.copy()
        if f.kind != "eye":
            if around_l - inside_l > 10:
                continue
            color = _pick_dark(tone, real, around_l, 12.0, set())
            if color is not None:
                local[core_l] = color
                guard |= core_l
            continue

        need = 28.0
        # La piel clara de alrededor es mejor referencia que la sombra del propio ojo.
        wide = _ring(core_l, width * 3, guard)
        near_l = around_l
        around_l = max(around_l, float(np.percentile(real[local[wide], 0], 65)))
        tone[0] = max(12.0, min(tone[0], around_l - 36, max(inside_l, around_l - 56)))
        if not small and around_l - inside_l > 28 and near_l - inside_l > 12:
            # El ojo ya se distingue: conservar su forma original.
            shadow = real[local, 0] < min(around_l - 26, inside_l + 8)
            _, comp = cv2.connectedComponents(shadow.astype(np.uint8), connectivity=4)
            dark = core_l & shadow
            region = np.isin(comp, np.unique(comp[dark]))
            if dark.sum() > core_l.sum() * 0.5 and region.sum() < core_l.sum() * 3.5:
                guard |= region
                if f.face not in eye_color:
                    eye_color[f.face] = int(np.bincount(local[dark]).argmax())
                    first_eye[f.face] = (np.zeros_like(region), box)
                continue
        ref_l = min(around_l, near_l + 8)
        color = eye_color.get(f.face)
        if color is None or ref_l - real[color, 0] < 14:
            color = _pick_dark(tone, real, ref_l, need, set())
            if color is None:
                color = _pick_dark(tone, real, around_l, need, set())
        if color is None:
            continue
        if f.face in eye_color and eye_color[f.face] != color and real[eye_color[f.face], 0] - real[color, 0] <= 14:
            # Igualar el primer ojo con el tono más oscuro que pidió el segundo.
            first, first_box = first_eye[f.face]
            out[first_box][first] = color
        eye_color[f.face] = color
        first_eye[f.face] = (core_l, box)
        local[core_l] = color
        _separate(local, real, core_l, color, max(1.0, width * 0.6), guard)
        guard |= core_l
    return out, protected
