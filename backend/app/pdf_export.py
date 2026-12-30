from __future__ import annotations

import io

import cv2
import qrcode
from reportlab.lib.colors import HexColor, Color
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app.colors import color_name
from app.config import is_public_host
from app.formats import CANVAS_SAFE_MARGIN_MM, is_canvas_format
from app.pipeline import FACE_READABLE_RADIUS_MM, PipelineResult, format_detail_scale
from app.schemas import PaperFormat, PaletteColor, PdfLayout
from app.theme import THEME


PAPER_MARGIN_MM = 10.0
PAPER_FOOTER_MM = 20.0


def _format_label(paper_format: PaperFormat) -> str:
    if is_canvas_format(paper_format):
        width, height = paper_format.split("x")
        return f"Lienzo {width} × {height} cm"
    return f"Formato {paper_format}"


def _paper_scale(width_mm: float, height_mm: float) -> float:
    avail_w = width_mm - 2 * PAPER_MARGIN_MM
    avail_h = height_mm - 2 * PAPER_MARGIN_MM - PAPER_FOOTER_MM
    return min(avail_w / width_mm, avail_h / height_mm)


def describe_pdf(result: PipelineResult, paper_format: PaperFormat) -> PdfLayout:
    scale = 1.0 if is_canvas_format(paper_format) else _paper_scale(result.width_mm, result.height_mm)
    return PdfLayout(
        sections=["template", "color_guide"],
        page_count=2,
        printed_width_mm=round(result.width_mm * scale, 1),
        printed_height_mm=round(result.height_mm * scale, 1),
    )


def make_qr_png(url: str) -> bytes:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=1,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color=THEME.primary, back_color=THEME.canvas).convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _draw_region_path(
    c: canvas.Canvas,
    path_d: str,
    offset_x: float,
    offset_y: float,
    height_mm: float,
    scale_pt: float,
) -> None:
    if not path_d:
        return
    p = c.beginPath()
    tokens = path_d.split()
    started = False
    for tok in tokens:
        if tok == "M":
            started = False
            continue
        if tok == "L":
            continue
        if tok == "Z":
            if started:
                p.close()
            started = False
            continue
        x_str, y_str = tok.split(",")
        px = offset_x + float(x_str) * scale_pt
        py = offset_y + (height_mm - float(y_str)) * scale_pt
        if not started:
            p.moveTo(px, py)
            started = True
        else:
            p.lineTo(px, py)
    c.drawPath(p, stroke=1, fill=0)


def _draw_template(
    c: canvas.Canvas,
    result: PipelineResult,
    offset_x: float,
    offset_y: float,
    scale_pt: float,
    draw_w: float,
    draw_h: float,
) -> None:
    c.setStrokeColor(HexColor(THEME.border_strong))
    c.setLineWidth(0.5)
    c.rect(offset_x, offset_y, draw_w, draw_h, stroke=1, fill=0)

    c.setStrokeColor(HexColor(THEME.canvas_line))
    c.setLineWidth(0.35)
    c.setLineCap(1)
    c.setLineJoin(1)
    paths = (
        result.boundary_paths
        if result.boundary_paths is not None
        else [r.path for r in result.regions]
    )
    for path_d in paths:
        _draw_region_path(c, path_d, offset_x, offset_y, result.height_mm, scale_pt)

    format_scale = format_detail_scale(result.width_mm, result.height_mm)
    min_font_mm = 1.25 * format_scale
    max_font_mm = 3.6 * format_scale
    c.setFillColor(HexColor(THEME.canvas_ink))
    for r in result.regions:
        if not r.readable:
            continue
        floor_mm = min_font_mm
        if r.label_radius < FACE_READABLE_RADIUS_MM * format_scale:
            floor_mm = 1.05 * format_scale
        font_mm = max(floor_mm, min(max_font_mm, r.label_radius * 0.92))
        font_size = font_mm * scale_pt
        c.setFont("Helvetica", font_size)
        lx = offset_x + r.label_x * scale_pt
        ly = offset_y + (result.height_mm - r.label_y) * scale_pt - font_size * 0.35
        c.drawCentredString(lx, ly, str(r.color_index))


def _draw_qr_footer(
    c: canvas.Canvas,
    page_w: float,
    margin: float,
    paper_format: PaperFormat,
    palette_count: int,
    assistant_url: str,
    qr_png_bytes: bytes | None,
) -> None:
    if qr_png_bytes is not None:
        qr_size = 16 * mm
        qr_x = page_w - margin - qr_size
        c.drawImage(ImageReader(io.BytesIO(qr_png_bytes)), qr_x, margin, width=qr_size, height=qr_size)

    c.setFillColor(HexColor(THEME.primary))
    c.setFont("Helvetica-Bold", 9)
    c.drawString(
        margin,
        margin + 10 * mm,
        f"Paint by Numbers · {_format_label(paper_format)} · {palette_count} colores",
    )
    c.setFillColor(HexColor(THEME.text_muted))
    c.setFont("Helvetica", 7.5)
    if qr_png_bytes is None:
        c.drawString(margin, margin + 5 * mm, "Disfruta pintar a tu ritmo. ¡Tu obra va a quedar preciosa!")
        return
    c.drawString(
        margin,
        margin + 5 * mm,
        "Escanea el código QR con tu celular y pinta paso a paso con el asistente.",
    )
    if is_public_host(assistant_url):
        c.setFillColor(HexColor(THEME.primary))
        c.drawString(margin, margin + 1 * mm, assistant_url)


def _draw_palette_table(
    c: canvas.Canvas,
    palette: list[PaletteColor],
    page_w: float,
    top_y: float,
    bottom_y: float,
    margin: float,
) -> None:
    if not palette:
        return

    cols = 4 if len(palette) > 36 else 3
    rows_per_col = max(1, (len(palette) + cols - 1) // cols)
    available_h = max(1.0, top_y - bottom_y)
    row_h = 8.5 * mm
    gap_above_table = 5 * mm
    swatch_h = 5.5 * mm

    if rows_per_col > 1:
        row_h = min(
            row_h,
            (available_h - gap_above_table - swatch_h) / (rows_per_col - 1),
        )
    row_h = max(row_h, 4.2 * mm)
    start_y = top_y - gap_above_table - swatch_h

    entries = [
        (str(color.index), color_name(color.rgb))
        for color in palette
    ]
    number_width = max(
        (c.stringWidth(number, "Helvetica-Bold", 8.5) for number, _ in entries),
        default=0.0,
    )
    details_offset = max(17 * mm, 9 * mm + number_width + 2 * mm)

    col_widths = [0.0] * cols
    for idx, (_, details) in enumerate(entries):
        col = idx // rows_per_col
        width = details_offset + c.stringWidth(details, "Helvetica", 8.5)
        col_widths[col] = max(col_widths[col], width)

    available_w = page_w - 2 * margin
    content_w = sum(col_widths)
    gap = 10 * mm
    if cols > 1:
        gap = min(gap, max(0.0, (available_w - content_w) / (cols - 1)))
    block_w = content_w + gap * (cols - 1)

    col_x: list[float] = []
    cursor_x = (page_w - block_w) / 2.0
    for width in col_widths:
        col_x.append(cursor_x)
        cursor_x += width + gap

    font_number = 8.5 if row_h >= 6 * mm else 7.0
    font_details = 8.5 if row_h >= 6 * mm else 7.0
    swatch_w = 7 * mm if row_h >= 6 * mm else 5.5 * mm
    swatch_draw_h = min(swatch_h, row_h - 0.8 * mm)

    for idx, color in enumerate(palette):
        col = idx // rows_per_col
        row = idx % rows_per_col
        x = col_x[col]
        y = start_y - row * row_h

        r, g, b = color.rgb
        c.setFillColor(Color(r / 255.0, g / 255.0, b / 255.0))
        c.setStrokeColor(HexColor(THEME.border_strong))
        c.setLineWidth(0.4)
        c.roundRect(x, y, swatch_w, swatch_draw_h, 1 * mm, stroke=1, fill=1)

        number, details = entries[idx]
        c.setFillColor(HexColor(THEME.text))
        c.setFont("Helvetica-Bold", font_number)
        c.drawString(x + swatch_w + 2 * mm, y + 1.4 * mm, number)
        c.setFont("Helvetica", font_details)
        c.drawString(x + details_offset, y + 1.4 * mm, details)


def _encode_reference_png(result: PipelineResult) -> bytes:
    ok, sim_buf = cv2.imencode(".png", result.simulated_bgr, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not ok:
        raise ValueError("No se pudo codificar la referencia de color.")
    return sim_buf.tobytes()


def _draw_color_guide_page(
    c: canvas.Canvas,
    result: PipelineResult,
    page_w: float,
    page_h: float,
    margin: float,
    paper_format: PaperFormat,
    assistant_url: str | None = None,
    qr_png_bytes: bytes | None = None,
) -> None:
    c.setFillColor(HexColor(THEME.primary))
    c.setFont("Helvetica-Bold", 12)
    c.drawString(margin, page_h - margin - 4 * mm, "Guía de color y paleta numerada")
    c.setFillColor(HexColor(THEME.accent))
    c.rect(margin, page_h - margin - 6 * mm, 18 * mm, 0.8 * mm, stroke=0, fill=1)

    sim_bytes = _encode_reference_png(result)
    cols = 4 if len(result.palette) > 36 else 3
    rows_per_col = max(1, (len(result.palette) + cols - 1) // cols)
    reserved_table_h = (
        5 * mm
        + (rows_per_col - 1) * 5.2 * mm
        + 5.5 * mm
    )
    footer_reserve = 22 * mm if assistant_url is not None else 0.0
    ref_max_h = min(
        (page_h - 2 * margin) * 0.48,
        page_h - 2 * margin - 10 * mm - reserved_table_h - footer_reserve,
    )
    ref_max_w = page_w - 2 * margin
    ref_scale = min(ref_max_w / result.width_mm, ref_max_h / result.height_mm)
    ref_w = result.width_mm * ref_scale
    ref_h = result.height_mm * ref_scale
    ref_x = (page_w - ref_w) / 2.0
    ref_y = page_h - margin - 10 * mm - ref_h
    c.drawImage(ImageReader(io.BytesIO(sim_bytes)), ref_x, ref_y, width=ref_w, height=ref_h)

    palette_bottom = margin + footer_reserve
    _draw_palette_table(
        c,
        result.palette,
        page_w,
        ref_y,
        palette_bottom,
        margin,
    )

    if assistant_url is not None:
        _draw_qr_footer(
            c,
            page_w,
            margin,
            paper_format,
            len(result.palette),
            assistant_url,
            qr_png_bytes,
        )


def _build_paper_pdf(
    result: PipelineResult,
    paper_format: PaperFormat,
    assistant_url: str,
    qr_png_bytes: bytes | None,
) -> bytes:
    buf = io.BytesIO()
    page_w = result.width_mm * mm
    page_h = result.height_mm * mm
    c = canvas.Canvas(buf, pagesize=(page_w, page_h))

    margin = PAPER_MARGIN_MM * mm
    footer_h = PAPER_FOOTER_MM * mm

    avail_h = page_h - 2 * margin - footer_h
    scale_pt = _paper_scale(result.width_mm, result.height_mm) * mm

    draw_w = result.width_mm * scale_pt
    draw_h = result.height_mm * scale_pt
    offset_x = (page_w - draw_w) / 2.0
    offset_y = margin + footer_h + (avail_h - draw_h) / 2.0

    _draw_template(c, result, offset_x, offset_y, scale_pt, draw_w, draw_h)
    _draw_qr_footer(
        c, page_w, margin, paper_format, len(result.palette), assistant_url, qr_png_bytes
    )
    c.showPage()

    _draw_color_guide_page(c, result, page_w, page_h, margin, paper_format)
    c.showPage()
    c.save()
    return buf.getvalue()


def _build_canvas_pdf(
    result: PipelineResult,
    paper_format: PaperFormat,
    assistant_url: str,
    qr_png_bytes: bytes | None,
) -> bytes:
    buf = io.BytesIO()
    page_w = result.width_mm * mm
    page_h = result.height_mm * mm
    c = canvas.Canvas(buf, pagesize=(page_w, page_h))

    # Página 1: plantilla a escala 1:1, sin QR para no reducir el dibujo.
    scale_pt = mm
    _draw_template(c, result, 0.0, 0.0, scale_pt, page_w, page_h)

    inset = CANVAS_SAFE_MARGIN_MM * mm
    c.setStrokeColor(HexColor(THEME.border_strong))
    c.setDash(2, 2)
    c.setLineWidth(0.4)
    c.rect(inset, inset, page_w - 2 * inset, page_h - 2 * inset, stroke=1, fill=0)
    c.setDash()

    c.showPage()

    margin = 12 * mm
    _draw_color_guide_page(
        c,
        result,
        page_w,
        page_h,
        margin,
        paper_format,
        assistant_url=assistant_url,
        qr_png_bytes=qr_png_bytes,
    )
    c.showPage()
    c.save()
    return buf.getvalue()


def build_printable_pdf(
    result: PipelineResult,
    paper_format: PaperFormat,
    assistant_url: str,
    qr_png_bytes: bytes | None,
) -> bytes:
    if is_canvas_format(paper_format):
        return _build_canvas_pdf(result, paper_format, assistant_url, qr_png_bytes)
    return _build_paper_pdf(result, paper_format, assistant_url, qr_png_bytes)
