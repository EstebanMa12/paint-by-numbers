"""Colores de marca para el PDF y el QR.

Deben coincidir con el tema por defecto de frontend/src/theme/tokens.css.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Theme:
    primary: str = "#2355D6"
    primary_hover: str = "#1A43B0"
    primary_soft: str = "#EEF4FF"
    on_primary: str = "#FFFFFF"
    accent: str = "#F5A623"
    accent_soft: str = "#FFF5DB"
    accent_ink: str = "#7A4B00"
    bg: str = "#F8F9FB"
    surface: str = "#FFFFFF"
    surface_subtle: str = "#F1F3F7"
    border: str = "#E2E6EE"
    border_strong: str = "#C9D0DC"
    text: str = "#181C24"
    text_muted: str = "#555E6D"
    success: str = "#16803C"
    success_soft: str = "#F0F9F3"
    warning: str = "#B45309"
    warning_soft: str = "#FFF8EB"
    danger: str = "#DC2626"
    danger_soft: str = "#FFF6F6"
    danger_border: str = "#F5C2C2"
    canvas: str = "#FFFFFF"
    canvas_line: str = "#9AA6BA"
    canvas_ink: str = "#333A47"
    canvas_ink_dark: str = "#181C24"
    canvas_ink_light: str = "#FFFFFF"
    canvas_fallback: str = "#C8BFB2"

    def tokens(self) -> dict[str, str]:
        return {name.replace("_", "-"): value for name, value in asdict(self).items()}


THEME = Theme()
