from __future__ import annotations

import math
from dataclasses import dataclass

from app.schemas import DetailLevel

# Reglas físicas de pintabilidad en A4: (área mínima mm², radio mínimo de pincel mm).
# Por debajo de ~12 mm² manda el espacio que necesita el número impreso.
DETAIL_RULES: dict[DetailLevel, tuple[float, float]] = {
    "amplio": (60.0, 2.5),
    "medio": (30.0, 1.9),
    "fino": (12.0, 1.4),
}

# Tope de zonas por nivel en A4. Las fotos sencillas pueden tener menos.
REGION_BUDGET: dict[DetailLevel, int] = {
    "amplio": 140,
    "medio": 240,
    "fino": 400,
}

# Los rasgos faciales admiten zonas más pequeñas para conservar la expresión.
FACE_DETAIL_RULES: dict[DetailLevel, tuple[float, float]] = {
    "amplio": (8.0, 0.7),
    "medio": (2.5, 0.4),
    "fino": (1.5, 0.3),
}

# Rango del ajuste avanzado, expresado en mm² de referencia A4.
MIN_REGION_MM2 = 10.0
MAX_REGION_MM2 = 120.0

A4_MAJOR_SIDE_MM = 297.0
A4_AREA_MM2 = 210.0 * 297.0


def format_detail_scale(width_mm: float, height_mm: float) -> float:
    """Escala lineal respecto a A4 para conservar el mismo detalle relativo."""
    return max(1.0, max(width_mm, height_mm) / A4_MAJOR_SIDE_MM)


def is_valid_min_region(value: float) -> bool:
    return math.isfinite(value) and MIN_REGION_MM2 <= value <= MAX_REGION_MM2


@dataclass(frozen=True)
class RegionRules:
    """Reglas ya escaladas al formato físico."""

    min_area_mm2: float
    min_radius_mm: float
    face_area_mm2: float
    face_radius_mm: float
    max_regions: int
    format_scale: float


def resolve_region_rules(
    detail_level: DetailLevel,
    format_scale: float = 1.0,
    min_region_mm2: float | None = None,
    sheet_area_mm2: float | None = None,
) -> RegionRules:
    """Resuelve tamaño mínimo y tope de zonas para un nivel y un formato."""
    area, radius = DETAIL_RULES[detail_level]
    budget = float(REGION_BUDGET[detail_level])
    if min_region_mm2 is not None:
        if not is_valid_min_region(min_region_mm2):
            raise ValueError(min_region_error())
        ratio = min_region_mm2 / area
        area = float(min_region_mm2)
        radius *= math.sqrt(ratio)
        budget /= math.sqrt(ratio)

    area_scale = format_scale * format_scale
    if sheet_area_mm2 is not None:
        budget *= sheet_area_mm2 / (A4_AREA_MM2 * area_scale)

    face_area, face_radius = FACE_DETAIL_RULES[detail_level]
    return RegionRules(
        min_area_mm2=area * area_scale,
        min_radius_mm=radius * format_scale,
        face_area_mm2=min(face_area, area) * area_scale,
        face_radius_mm=min(face_radius, radius) * format_scale,
        max_regions=max(1, int(round(budget))),
        format_scale=format_scale,
    )


def min_region_error() -> str:
    return (
        f"El tamaño mínimo de las zonas debe estar entre "
        f"{MIN_REGION_MM2:g} y {MAX_REGION_MM2:g} mm²."
    )
