from datetime import datetime, timezone
import base64
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

from app.config import assistant_link_enabled, cors_allow_origins, require_public_app_url
from app.difficulty import is_valid_min_region, min_region_error
from app.faces import crop_pixels
from app.formats import MAX_COLORS, MIN_COLORS, CanvasFormat, KitFinish
from app.pdf_export import build_printable_pdf, describe_pdf, make_qr_png
from app.pipeline import encode_png_b64, resolve_effective_crop, run_pipeline
from app.schemas import (
    CropBox,
    DetailLevel,
    GenerateResponse,
    OrderIntention,
    OrderPackaging,
    OrderRecipient,
    OrderRecord,
    OrderResponse,
    Orientation,
    PaletteStyle,
    PaperFormat,
    PreviewResponse,
    ProjectPayload,
)
from app.storage import (
    delete_project,
    get_pdf_path,
    load_project,
    new_order_id,
    new_project_id,
    save_order,
    save_project,
)

GIFT_MESSAGE_MAX = 300

app = FastAPI(title="Paint by Numbers API", version="0.1.0")

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_allow_origins(),
    allow_origin_regex=r"^http://192\.168\.\d+\.\d+:5173$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    messages: list[str] = []
    for err in exc.errors():
        loc = err.get("loc", ())
        field = str(loc[-1]) if loc else ""
        err_type = err.get("type", "")
        if field == "num_colors" or err_type in {"greater_than_equal", "less_than_equal"}:
            if field == "num_colors":
                messages.append(
                    f"El número de colores debe estar entre {MIN_COLORS} y {MAX_COLORS}."
                )
                continue
        if err_type == "missing":
            messages.append(f"Falta el campo obligatorio «{field}».")
            continue
        if field == "min_region_mm2":
            messages.append(min_region_error())
            continue
        if field == "paper_format":
            messages.append("El formato indicado no es válido.")
            continue
        if field == "finish":
            messages.append("El acabado debe ser enrollado o bastidor.")
            continue
        if field == "orientation":
            messages.append("La orientación debe ser auto, portrait o landscape.")
            continue
        messages.append("Los datos enviados no son válidos.")
    detail = messages[0] if messages else "Los datos enviados no son válidos."
    return JSONResponse(status_code=422, content={"detail": detail})


@app.get("/api/health")
def health():
    return {"status": "ok"}


def _parse_crop(crop: str | None) -> CropBox | None:
    if crop is None or crop == "":
        return None
    try:
        return CropBox.model_validate_json(crop)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="El recorte de la imagen no es válido.") from exc


def _validate_num_colors(num_colors: int) -> None:
    if num_colors < MIN_COLORS or num_colors > MAX_COLORS:
        raise HTTPException(
            status_code=422,
            detail=f"El número de colores debe estar entre {MIN_COLORS} y {MAX_COLORS}.",
        )


def _validate_min_region(min_region_mm2: float | None) -> None:
    if min_region_mm2 is not None and not is_valid_min_region(min_region_mm2):
        raise HTTPException(status_code=422, detail=min_region_error())


def _require_text(value: str, label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail=f"{label} es obligatorio.")
    return cleaned


def _optional_text(value: str | None) -> str | None:
    cleaned = (value or "").strip()
    return cleaned or None


def _original_suffix(filename: str | None, image_bytes: bytes) -> str:
    suffix = Path(filename or "").suffix.lower()
    if suffix in {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}:
        return suffix
    if image_bytes.startswith(b"\x89PNG"):
        return ".png"
    if image_bytes.startswith(b"\xff\xd8"):
        return ".jpg"
    if image_bytes.startswith(b"RIFF") and image_bytes[8:12] == b"WEBP":
        return ".webp"
    return ".bin"


def _cropped_jpeg(image_bytes: bytes, crop: CropBox | None) -> bytes | None:
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        return None
    if crop is not None:
        h, w = bgr.shape[:2]
        x0, y0, x1, y1 = crop_pixels(crop, w, h)
        bgr = bgr[y0:y1, x0:x1]
    ok, buf = cv2.imencode(".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    if not ok:
        return None
    return buf.tobytes()


@app.post("/api/preview", response_model=PreviewResponse)
async def preview_image(
    file: UploadFile = File(...),
    paper_format: PaperFormat = Form("A4"),
    orientation: Orientation = Form("auto"),
    num_colors: int = Form(18),
    detail_level: DetailLevel = Form("medio"),
    palette_style: PaletteStyle = Form("fiel"),
    enhance_faces: bool = Form(True),
    min_region_mm2: float | None = Form(None),
    crop: str | None = Form(None),
    crop_applied: bool = Form(False),
):
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")
    _validate_num_colors(num_colors)
    _validate_min_region(min_region_mm2)
    parsed_crop = _parse_crop(crop)
    try:
        result = run_pipeline(
            image_bytes=image_bytes,
            paper_format=paper_format,
            orientation=orientation,
            num_colors=num_colors,
            detail_level=detail_level,
            palette_style=palette_style,
            preview_mode=True,
            enhance_face_details=enhance_faces,
            crop=parsed_crop,
            min_region_mm2=min_region_mm2,
            crop_applied=crop_applied,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return PreviewResponse(
        palette=result.palette,
        stats=result.stats,
        simulated_png_b64=encode_png_b64(result.simulated_bgr),
        template_png_b64=encode_png_b64(result.template_bgr),
        analysis=result.analysis,
        flat_png_b64=encode_png_b64(result.flat_bgr) if result.flat_bgr is not None else None,
    )


@app.post("/api/generate", response_model=GenerateResponse)
async def generate_project(
    file: UploadFile = File(...),
    paper_format: PaperFormat = Form("A4"),
    orientation: Orientation = Form("auto"),
    num_colors: int = Form(18),
    detail_level: DetailLevel = Form("medio"),
    palette_style: PaletteStyle = Form("fiel"),
    enhance_faces: bool = Form(True),
    min_region_mm2: float | None = Form(None),
    crop: str | None = Form(None),
):
    public_url = require_public_app_url()
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")
    _validate_num_colors(num_colors)
    _validate_min_region(min_region_mm2)
    parsed_crop = _parse_crop(crop)
    try:
        result = run_pipeline(
            image_bytes=image_bytes,
            paper_format=paper_format,
            orientation=orientation,
            num_colors=num_colors,
            detail_level=detail_level,
            palette_style=palette_style,
            preview_mode=False,
            enhance_face_details=enhance_faces,
            crop=parsed_crop,
            min_region_mm2=min_region_mm2,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    project_id = new_project_id()
    assistant_path = f"/p/{project_id}"
    assistant_url = f"{public_url}{assistant_path}"

    qr_png_bytes = make_qr_png(assistant_url)
    pdf_qr = qr_png_bytes if assistant_link_enabled(assistant_url) else None
    pdf_bytes = build_printable_pdf(result, paper_format, assistant_url, pdf_qr)

    payload = ProjectPayload(
        project_id=project_id,
        paper_format=paper_format,
        width_mm=result.width_mm,
        height_mm=result.height_mm,
        palette=result.palette,
        regions=result.regions,
        stats=result.stats,
        created_at=datetime.now(timezone.utc).isoformat(),
        boundary_paths=result.boundary_paths,
    )
    save_project(payload, pdf_bytes)

    return GenerateResponse(
        project_id=project_id,
        assistant_path=assistant_path,
        assistant_url=assistant_url,
        pdf_url=f"/api/projects/{project_id}/pdf",
        qr_png_b64=base64.b64encode(qr_png_bytes).decode("ascii"),
        palette=result.palette,
        stats=result.stats,
        simulated_png_b64=encode_png_b64(result.simulated_bgr),
        template_png_b64=encode_png_b64(result.template_bgr),
        analysis=result.analysis,
        created_at=payload.created_at,
        pdf_layout=describe_pdf(result, paper_format),
    )


@app.post("/api/orders", response_model=OrderResponse)
async def create_order(
    file: UploadFile = File(...),
    name: str = Form(...),
    email: str = Form(...),
    whatsapp: str = Form(...),
    city: str = Form(...),
    address: str = Form(...),
    paper_format: CanvasFormat = Form(...),
    finish: KitFinish = Form(...),
    orientation: Orientation = Form("auto"),
    num_colors: int = Form(...),
    crop: str | None = Form(None),
    intention: OrderIntention | None = Form(None),
    packaging: OrderPackaging | None = Form(None),
    gift_message: str | None = Form(None),
    recipient_name: str | None = Form(None),
    recipient_city: str | None = Form(None),
    recipient_address: str | None = Form(None),
    recipient_whatsapp: str | None = Form(None),
    data_consent: bool | None = Form(None),
):
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")
    _validate_num_colors(num_colors)

    name = _require_text(name, "El nombre")
    email = _require_text(email, "El email")
    whatsapp = _require_text(whatsapp, "El WhatsApp")
    city = _require_text(city, "La ciudad")
    address = _require_text(address, "La dirección")

    if finish == "bastidor" and paper_format == "60x75":
        raise HTTPException(
            status_code=400,
            detail="El formato 60x75 solo se puede pedir enrollado; el bastidor no está disponible para ese tamaño.",
        )

    if data_consent is False:
        raise HTTPException(
            status_code=400,
            detail="Necesitamos tu autorización para tratar tus datos y gestionar el pedido.",
        )

    gift_message = _optional_text(gift_message)
    if gift_message is not None and len(gift_message) > GIFT_MESSAGE_MAX:
        raise HTTPException(
            status_code=400,
            detail=f"El mensaje de la tarjeta puede tener hasta {GIFT_MESSAGE_MAX} caracteres.",
        )

    recipient: OrderRecipient | None = None
    if any(_optional_text(v) for v in (recipient_name, recipient_city, recipient_address, recipient_whatsapp)):
        recipient = OrderRecipient(
            name=_require_text(recipient_name or "", "El nombre de quien recibe"),
            city=_require_text(recipient_city or "", "La ciudad de quien recibe"),
            address=_require_text(recipient_address or "", "La dirección de quien recibe"),
            whatsapp=_optional_text(recipient_whatsapp),
        )

    parsed_crop = _parse_crop(crop)
    try:
        effective_crop = resolve_effective_crop(
            image_bytes, paper_format, orientation, parsed_crop
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    cropped_bytes = _cropped_jpeg(image_bytes, effective_crop)
    created_at = datetime.now(timezone.utc).isoformat()
    order_id = new_order_id()
    record = OrderRecord(
        order_id=order_id,
        created_at=created_at,
        name=name,
        email=email,
        whatsapp=whatsapp,
        city=city,
        address=address,
        paper_format=paper_format,
        finish=finish,
        orientation=orientation,
        num_colors=num_colors,
        crop=effective_crop,
        price="por definir",
        intention=intention,
        packaging=packaging,
        gift_message=gift_message,
        recipient=recipient,
        data_consent=data_consent,
        data_consent_at=created_at if data_consent else None,
    )
    save_order(
        record,
        image_bytes,
        _original_suffix(file.filename, image_bytes),
        cropped_bytes,
    )
    return OrderResponse(order_id=order_id, created_at=created_at)


@app.get("/api/projects/{project_id}", response_model=ProjectPayload)
def get_project(project_id: str):
    payload = load_project(project_id)
    if payload is None:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado.")
    return payload


@app.delete("/api/projects/{project_id}", status_code=204)
def remove_project(project_id: str):
    if not delete_project(project_id):
        raise HTTPException(status_code=404, detail="Proyecto no encontrado.")
    return Response(status_code=204)


@app.get("/api/projects/{project_id}/pdf")
def download_pdf(project_id: str):
    pdf_path = get_pdf_path(project_id)
    if pdf_path is None:
        raise HTTPException(status_code=404, detail="PDF no encontrado.")
    return FileResponse(
        path=pdf_path,
        media_type="application/pdf",
        filename=f"paint-by-numbers-{project_id}.pdf",
    )
