from __future__ import annotations

import io
import cv2
import numpy as np
import qrcode
from reportlab.lib.colors import HexColor, Color
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app.pipeline import PipelineResult
from app.schemas import PaperFormat


def make_qr_png(url: str) -> bytes:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=1,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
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


def build_printable_pdf(
    result: PipelineResult,
    paper_format: PaperFormat,
    assistant_url: str,
    qr_png_bytes: bytes,
) -> bytes:
    buf = io.BytesIO()
    page_w = result.width_mm * mm
    page_h = result.height_mm * mm
    c = canvas.Canvas(buf, pagesize=(page_w, page_h))

    margin = 10 * mm
    footer_h = 20 * mm

    # --- PÁGINA 1: Plantilla numerada 100% vectorial + QR en pie de página ---
    avail_w = page_w - 2 * margin
    avail_h = page_h - 2 * margin - footer_h
    scale_pt = min(avail_w / result.width_mm, avail_h / result.height_mm)

    draw_w = result.width_mm * scale_pt
    draw_h = result.height_mm * scale_pt
    offset_x = (page_w - draw_w) / 2.0
    offset_y = margin + footer_h + (avail_h - draw_h) / 2.0

    # Marco exterior gris suave
    c.setStrokeColor(HexColor("#BDBDBD"))
    c.setLineWidth(0.5)
    c.rect(offset_x, offset_y, draw_w, draw_h, stroke=1, fill=0)

    # Contornos vectoriales en gris suave (#A3A3A3) para cubrir fácil con pintura clara
    c.setStrokeColor(HexColor("#A3A3A3"))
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

    # Números vectoriales en el polo de inaccesibilidad
    c.setFillColor(HexColor("#787878"))
    for r in result.regions:
        if r.label_radius < 0.7:
            continue
        font_size = max(4.2, min(8.5, r.label_radius * scale_pt * 0.95))
        c.setFont("Helvetica", font_size)
        lx = offset_x + r.label_x * scale_pt
        ly = offset_y + (result.height_mm - r.label_y) * scale_pt - font_size * 0.35
        c.drawCentredString(lx, ly, str(r.color_index))

    # Pie de página con info + QR al asistente móvil (sin tapar el dibujo)
    qr_size = 16 * mm
    qr_x = page_w - margin - qr_size
    qr_y = margin
    c.drawImage(ImageReader(io.BytesIO(qr_png_bytes)), qr_x, qr_y, width=qr_size, height=qr_size)

    c.setFillColor(HexColor("#333333"))
    c.setFont("Helvetica-Bold", 9)
    c.drawString(margin, margin + 10 * mm, f"Paint by Numbers · Formato {paper_format} · {len(result.palette)} colores")
    c.setFillColor(HexColor("#666666"))
    c.setFont("Helvetica", 7.5)
    c.drawString(
        margin,
        margin + 5 * mm,
        "Escanea el QR con tu celular para abrir el asistente interactivo sin login y resaltar cada color.",
    )
    c.drawString(margin, margin + 1 * mm, assistant_url)

    c.showPage()

    # --- PÁGINA 2: Referencia a color + tabla de paleta numerada ---
    c.setFillColor(HexColor("#222222"))
    c.setFont("Helvetica-Bold", 12)
    c.drawString(margin, page_h - margin - 4 * mm, "Guía de color y paleta numerada")

    # Imagen de referencia pintada (mitad superior)
    ok, sim_buf = cv2.imencode(".png", result.simulated_bgr, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not ok:
        raise ValueError("No se pudo codificar la referencia de color.")
    rows_per_col = max(1, (len(result.palette) + 2) // 3)
    reserved_table_h = (
        5 * mm
        + (rows_per_col - 1) * 6.5 * mm
        + 5.5 * mm
    )
    ref_max_h = min(
        (page_h - 2 * margin) * 0.48,
        page_h - 2 * margin - 10 * mm - reserved_table_h,
    )
    ref_max_w = page_w - 2 * margin
    ref_scale = min(ref_max_w / result.width_mm, ref_max_h / result.height_mm)
    ref_w = result.width_mm * ref_scale
    ref_h = result.height_mm * ref_scale
    ref_x = (page_w - ref_w) / 2.0
    ref_y = page_h - margin - 10 * mm - ref_h
    c.drawImage(ImageReader(io.BytesIO(sim_buf.tobytes())), ref_x, ref_y, width=ref_w, height=ref_h)

    # Tabla de paleta en 3 columnas debajo de la referencia
    cols = max(1, (len(result.palette) + rows_per_col - 1) // rows_per_col)
    available_h = max(1.0, ref_y - margin)
    row_h = 8.5 * mm
    gap_above_table = 5 * mm

    # Ajustar la tabla al espacio disponible debajo de la referencia.
    if rows_per_col > 1:
        row_h = min(
            row_h,
            (available_h - gap_above_table - 5.5 * mm) / (rows_per_col - 1),
        )
    start_y = ref_y - gap_above_table - 5.5 * mm

    entries = [
        (f"#{color.index}", f"{color.hex}  ({color.area_pct:.1f}%)")
        for color in result.palette
    ]
    number_width = max(
        (c.stringWidth(number, "Helvetica-Bold", 8.5) for number, _ in entries),
        default=0.0,
    )
    details_offset = max(17 * mm, 9 * mm + number_width + 2 * mm)

    col_widths = [0.0] * cols
    for idx, (_, details) in enumerate(entries):
        col = idx // rows_per_col
        width = details_offset + c.stringWidth(details, "Helvetica", 7.5)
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

    for idx, color in enumerate(result.palette):
        col = idx // rows_per_col
        row = idx % rows_per_col
        x = col_x[col]
        y = start_y - row * row_h

        # Muestra de color
        r, g, b = color.rgb
        c.setFillColor(Color(r / 255.0, g / 255.0, b / 255.0))
        c.setStrokeColor(HexColor("#CCCCCC"))
        c.setLineWidth(0.4)
        c.roundRect(x, y, 7 * mm, 5.5 * mm, 1 * mm, stroke=1, fill=1)

        # Número + HEX + % área
        number, details = entries[idx]
        c.setFillColor(HexColor("#222222"))
        c.setFont("Helvetica-Bold", 8.5)
        c.drawString(x + 9 * mm, y + 1.8 * mm, number)
        c.setFillColor(HexColor("#555555"))
        c.setFont("Helvetica", 7.5)
        c.drawString(x + details_offset, y + 1.8 * mm, details)

    c.showPage()
    c.save()
    return buf.getvalue()