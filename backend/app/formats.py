from __future__ import annotations

from typing import Literal

# Tamaños físicos (ancho, alto) en mm, orientación vertical por defecto.
FORMAT_MM: dict[str, tuple[float, float]] = {
    "A4": (210.0, 297.0),
    "Carta": (215.9, 279.4),
    "A3": (297.0, 420.0),
    "40x50": (400.0, 500.0),
    "60x75": (600.0, 750.0),
}

PAPER_FORMATS: frozenset[str] = frozenset({"A4", "Carta", "A3"})
CANVAS_FORMATS: frozenset[str] = frozenset({"40x50", "60x75"})

# Borde seguro de 20 mm en lienzos (bastidor / enrollado).
CANVAS_SAFE_MARGIN_MM = 20.0

MIN_COLORS = 6
MAX_COLORS = 48

CanvasFormat = Literal["40x50", "60x75"]
KitFinish = Literal["enrollado", "bastidor"]


def is_canvas_format(paper_format: str) -> bool:
    return paper_format in CANVAS_FORMATS


def safe_margin_mm(paper_format: str) -> float:
    return CANVAS_SAFE_MARGIN_MM if is_canvas_format(paper_format) else 0.0


def clamp_num_colors(num_colors: int) -> int:
    return max(MIN_COLORS, min(MAX_COLORS, num_colors))
