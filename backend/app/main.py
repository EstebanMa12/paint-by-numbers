from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import NoReturn
import base64
import logging
import re

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, Response

from app.config import (
    PRIVACY_POLICY_VERSION,
    assistant_link_enabled,
    cors_allow_headers,
    cors_allow_methods,
    cors_allow_origin_regex,
    cors_allow_origins,
    fastapi_docs_kwargs,
    is_production,
    require_public_app_url,
    validate_production_settings,
)
from app.difficulty import is_valid_min_region, min_region_error
from app.formats import MAX_COLORS, MIN_COLORS, CanvasFormat, KitFinish
from app.limits import (
    GENERATE_TIMEOUT_SECONDS,
    ORDER_TIMEOUT_SECONDS,
    PREVIEW_TIMEOUT_SECONDS,
    enforce_generate_limit,
    enforce_missing_project_limit,
    enforce_orders_limit,
    enforce_preview_limit,
    ensure_storage_available,
    run_image_job,
)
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
from app.security_headers import SecurityHeadersMiddleware
from app.storage import (
    delete_project,
    get_pdf_bytes,
    hash_owner_token,
    is_valid_project_id,
    load_owner_token_hash,
    load_project,
    new_order_id,
    new_owner_token,
    new_project_id,
    owner_token_matches,
    save_order,
    save_project,
)
from app.uploads import (
    RequestSizeLimitMiddleware,
    read_and_validate_upload,
    reencode_jpeg,
)

logger = logging.getLogger(__name__)

GIFT_MESSAGE_MAX = 300
NAME_CITY_MAX = 80
ADDRESS_MAX = 200
EMAIL_MAX = 254
WHATSAPP_MIN_DIGITS = 7
WHATSAPP_MAX_DIGITS = 20

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
WHATSAPP_RE = re.compile(r"^[0-9+\s]+$")

GENERIC_ERROR_MESSAGE = "No se pudo completar la solicitud."
FORBIDDEN_DELETE_MESSAGE = "No tienes permiso para borrar este proyecto."
ORDER_GENERIC_MESSAGE = "No se pudo enviar el pedido. Revisa los datos e intenta de nuevo."
CONSENT_MESSAGE = "Necesitamos tu autorización para tratar tus datos y gestionar el pedido."
KIT_UNAVAILABLE_MESSAGE = (
    "El kit físico todavía no está disponible. Por ahora puedes crear tu plantilla digital."
)

PROJECT_RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_production_settings()
    yield


def create_app() -> FastAPI:
    application = FastAPI(
        title="Paint by Numbers API",
        version="0.1.0",
        lifespan=lifespan,
        **fastapi_docs_kwargs(),
    )

    application.add_middleware(GZipMiddleware, minimum_size=1000)
    application.add_middleware(RequestSizeLimitMiddleware)
    application.add_middleware(SecurityHeadersMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=cors_allow_origins(),
        allow_origin_regex=cors_allow_origin_regex(),
        allow_credentials=True,
        allow_methods=cors_allow_methods(),
        allow_headers=cors_allow_headers(),
    )

    register_exception_handlers(application)
    register_routes(application)
    return application


def register_exception_handlers(application: FastAPI) -> None:
    @application.exception_handler(RequestValidationError)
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

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, _exc: Exception):
        logger.exception("Error interno al atender %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": GENERIC_ERROR_MESSAGE})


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


def _require_bounded_text(value: str, label: str, max_length: int) -> str:
    cleaned = _require_text(value, label)
    if len(cleaned) > max_length:
        raise HTTPException(
            status_code=400,
            detail=f"{label} puede tener hasta {max_length} caracteres.",
        )
    return cleaned


def _validate_email(value: str) -> str:
    email = _require_text(value, "El email")
    if len(email) > EMAIL_MAX or EMAIL_RE.fullmatch(email) is None:
        raise HTTPException(status_code=400, detail="El email no es válido.")
    return email


def _validate_whatsapp(value: str, label: str = "El WhatsApp") -> str:
    whatsapp = _require_text(value, label)
    if WHATSAPP_RE.fullmatch(whatsapp) is None:
        raise HTTPException(
            status_code=400,
            detail=f"{label} solo puede tener números, espacios y el signo +.",
        )
    digits = sum(1 for char in whatsapp if char.isdigit())
    if digits < WHATSAPP_MIN_DIGITS or digits > WHATSAPP_MAX_DIGITS:
        raise HTTPException(status_code=400, detail=f"{label} no es válido.")
    return whatsapp


def _project_missing(request: Request, detail: str) -> NoReturn:
    enforce_missing_project_limit(request)
    raise HTTPException(status_code=404, detail=detail, headers=PROJECT_RESPONSE_HEADERS)


def _run_preview_pipeline(**kwargs: object):
    return run_pipeline(**kwargs)


def _run_generate_pipeline(**kwargs: object):
    return run_pipeline(**kwargs)


def _prepare_order_images(
    image_bytes: bytes,
    paper_format: CanvasFormat,
    orientation: Orientation,
    parsed_crop: CropBox | None,
) -> tuple[bytes, bytes, CropBox]:
    try:
        effective_crop = resolve_effective_crop(
            image_bytes, paper_format, orientation, parsed_crop
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    original_jpeg = reencode_jpeg(image_bytes)
    cropped_jpeg = reencode_jpeg(image_bytes, effective_crop)
    return original_jpeg, cropped_jpeg, effective_crop


def register_routes(application: FastAPI) -> None:
    @application.get("/api/health")
    def health():
        return {"status": "ok"}

    @application.post("/api/preview", response_model=PreviewResponse)
    async def preview_image(
        request: Request,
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
        enforce_preview_limit(request)
        image_bytes = await read_and_validate_upload(file)
        _validate_num_colors(num_colors)
        _validate_min_region(min_region_mm2)
        parsed_crop = _parse_crop(crop)
        try:
            result = await run_image_job(
                PREVIEW_TIMEOUT_SECONDS,
                _run_preview_pipeline,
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

    @application.post("/api/generate", response_model=GenerateResponse)
    async def generate_project(
        request: Request,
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
        enforce_generate_limit(request)
        public_url = require_public_app_url()
        ensure_storage_available()
        image_bytes = await read_and_validate_upload(file)
        _validate_num_colors(num_colors)
        _validate_min_region(min_region_mm2)
        parsed_crop = _parse_crop(crop)
        try:
            result = await run_image_job(
                GENERATE_TIMEOUT_SECONDS,
                _run_generate_pipeline,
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
        owner_token = new_owner_token()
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
        ensure_storage_available()
        save_project(payload, pdf_bytes, hash_owner_token(owner_token))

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
            owner_token=owner_token,
        )

    @application.post("/api/orders", response_model=OrderResponse)
    async def create_order(
        request: Request,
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
        website: str | None = Form(None),
    ):
        enforce_orders_limit(request)
        if is_production():
            raise HTTPException(status_code=403, detail=KIT_UNAVAILABLE_MESSAGE)
        if (website or "").strip():
            raise HTTPException(status_code=400, detail=ORDER_GENERIC_MESSAGE)

        if data_consent is not True:
            raise HTTPException(status_code=400, detail=CONSENT_MESSAGE)

        name = _require_bounded_text(name, "El nombre", NAME_CITY_MAX)
        email = _validate_email(email)
        whatsapp = _validate_whatsapp(whatsapp)
        city = _require_bounded_text(city, "La ciudad", NAME_CITY_MAX)
        address = _require_bounded_text(address, "La dirección", ADDRESS_MAX)
        _validate_num_colors(num_colors)

        if finish == "bastidor" and paper_format == "60x75":
            raise HTTPException(
                status_code=400,
                detail="El formato 60x75 solo se puede pedir enrollado; el bastidor no está disponible para ese tamaño.",
            )

        gift_message = _optional_text(gift_message)
        if gift_message is not None and len(gift_message) > GIFT_MESSAGE_MAX:
            raise HTTPException(
                status_code=400,
                detail=f"El mensaje de la tarjeta puede tener hasta {GIFT_MESSAGE_MAX} caracteres.",
            )

        recipient: OrderRecipient | None = None
        if any(_optional_text(v) for v in (recipient_name, recipient_city, recipient_address, recipient_whatsapp)):
            recipient_whatsapp_value = _optional_text(recipient_whatsapp)
            recipient = OrderRecipient(
                name=_require_bounded_text(recipient_name or "", "El nombre de quien recibe", NAME_CITY_MAX),
                city=_require_bounded_text(recipient_city or "", "La ciudad de quien recibe", NAME_CITY_MAX),
                address=_require_bounded_text(
                    recipient_address or "", "La dirección de quien recibe", ADDRESS_MAX
                ),
                whatsapp=(
                    _validate_whatsapp(recipient_whatsapp_value, "El WhatsApp de quien recibe")
                    if recipient_whatsapp_value
                    else None
                ),
            )

        ensure_storage_available()
        image_bytes = await read_and_validate_upload(file)
        parsed_crop = _parse_crop(crop)
        original_jpeg, cropped_jpeg, effective_crop = await run_image_job(
            ORDER_TIMEOUT_SECONDS,
            _prepare_order_images,
            image_bytes,
            paper_format,
            orientation,
            parsed_crop,
        )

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
            data_consent=True,
            data_consent_at=created_at,
            privacy_policy_version=PRIVACY_POLICY_VERSION,
        )
        ensure_storage_available()
        save_order(record, original_jpeg, cropped_jpeg)
        logger.info("Pedido guardado.")
        return OrderResponse(order_id=order_id, created_at=created_at)

    @application.get("/api/projects/{project_id}", response_model=ProjectPayload)
    def get_project(request: Request, project_id: str):
        if not is_valid_project_id(project_id):
            _project_missing(request, "Proyecto no encontrado.")
        payload = load_project(project_id)
        if payload is None:
            _project_missing(request, "Proyecto no encontrado.")
        return JSONResponse(
            content=payload.model_dump(),
            headers=PROJECT_RESPONSE_HEADERS,
        )

    @application.delete("/api/projects/{project_id}", status_code=204)
    def remove_project(request: Request, project_id: str):
        if not is_valid_project_id(project_id):
            raise HTTPException(
                status_code=404,
                detail="Proyecto no encontrado.",
                headers=PROJECT_RESPONSE_HEADERS,
            )
        payload = load_project(project_id)
        if payload is None:
            raise HTTPException(
                status_code=404,
                detail="Proyecto no encontrado.",
                headers=PROJECT_RESPONSE_HEADERS,
            )
        token = request.headers.get("x-owner-token")
        stored_hash = load_owner_token_hash(project_id)
        if not owner_token_matches(stored_hash, token):
            raise HTTPException(
                status_code=403,
                detail=FORBIDDEN_DELETE_MESSAGE,
                headers=PROJECT_RESPONSE_HEADERS,
            )
        if not delete_project(project_id):
            raise HTTPException(
                status_code=404,
                detail="Proyecto no encontrado.",
                headers=PROJECT_RESPONSE_HEADERS,
            )
        return Response(status_code=204, headers=PROJECT_RESPONSE_HEADERS)

    @application.get("/api/projects/{project_id}/pdf")
    def download_pdf(request: Request, project_id: str):
        if not is_valid_project_id(project_id):
            _project_missing(request, "PDF no encontrado.")
        pdf_bytes = get_pdf_bytes(project_id)
        if pdf_bytes is None:
            _project_missing(request, "PDF no encontrado.")
        headers = {
            **PROJECT_RESPONSE_HEADERS,
            "Content-Disposition": f'attachment; filename="paint-by-numbers-{project_id}.pdf"',
        }
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers=headers,
        )


app = create_app()
