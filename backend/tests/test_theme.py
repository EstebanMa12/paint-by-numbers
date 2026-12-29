from __future__ import annotations

import io
import re
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageColor
from reportlab.lib.colors import HexColor
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

from app.pdf_export import _draw_qr_footer, make_qr_png
from app.theme import THEME

TOKENS_CSS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "theme" / "tokens.css"


def _default_css_tokens() -> dict[str, str]:
    css = re.sub(r"/\*.*?\*/", "", TOKENS_CSS.read_text(encoding="utf-8"), flags=re.S)
    root = re.search(r":root\s*\{(.*?)\}", css, flags=re.S)
    assert root is not None
    return {
        name: value.upper()
        for name, value in re.findall(r"--color-([\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*;", root.group(1))
    }


def test_backend_theme_matches_css_tokens() -> None:
    css_tokens = _default_css_tokens()
    backend_tokens = {name: value.upper() for name, value in THEME.tokens().items()}
    assert css_tokens
    assert backend_tokens == css_tokens


def test_qr_uses_theme_colors_and_stays_readable() -> None:
    url = "http://pbn.test:5173/p/UcDCHfE0"
    image = Image.open(io.BytesIO(make_qr_png(url))).convert("RGB")
    colors = {color for _, color in image.getcolors()}
    assert colors == {ImageColor.getrgb(THEME.primary), ImageColor.getrgb(THEME.canvas)}

    padded = cv2.copyMakeBorder(np.array(image), 32, 32, 32, 32, cv2.BORDER_CONSTANT, value=(255, 255, 255))
    decoded, _, _ = cv2.QRCodeDetector().detectAndDecode(padded)
    assert decoded == url


def test_pdf_footer_uses_theme_colors() -> None:
    used: list[tuple[float, float, float]] = []

    class RecordingCanvas(canvas.Canvas):
        def setFillColor(self, color, alpha=None):  # noqa: N802
            used.append((color.red, color.green, color.blue))
            super().setFillColor(color, alpha)

    url = "http://pbn.test:5173/p/UcDCHfE0"
    pdf = RecordingCanvas(io.BytesIO())
    _draw_qr_footer(pdf, 210 * mm, 10 * mm, "A4", 18, url, make_qr_png(url))

    for value in (THEME.primary, THEME.text_muted):
        expected = HexColor(value)
        assert (expected.red, expected.green, expected.blue) in used
