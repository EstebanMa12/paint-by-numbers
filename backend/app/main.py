from datetime import datetime, timezone
import base64

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse

from app.pdf_export import build_printable_pdf, make_qr_png
from app.pipeline import encode_png_b64, run_pipeline
from app.schemas import (
    CropBox,
    DetailLevel,
    GenerateResponse,
    Orientation,
    PaletteStyle,
    PaperFormat,
    PreviewResponse,
    ProjectPayload,
)
from app.storage import get_pdf_path, load_project, new_project_id, save_project

app = FastAPI(title="Paint by Numbers API", version="0.1.0")

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_origin_regex=r"^http://192\.168\.\d+\.\d+:5173$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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


@app.post("/api/preview", response_model=PreviewResponse)
async def preview_image(
    file: UploadFile = File(...),
    paper_format: PaperFormat = Form("A4"),
    orientation: Orientation = Form("auto"),
    num_colors: int = Form(18),
    detail_level: DetailLevel = Form("medio"),
    palette_style: PaletteStyle = Form("fiel"),
    enhance_faces: bool = Form(True),
    crop: str | None = Form(None),
    crop_applied: bool = Form(False),
):
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")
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
    )


@app.post("/api/generate", response_model=GenerateResponse)
async def generate_project(
    file: UploadFile = File(...),
    paper_format: PaperFormat = Form("A4"),
    orientation: Orientation = Form("auto"),
    num_colors: int = Form(18),
    detail_level: DetailLevel = Form("medio"),
    palette_style: PaletteStyle = Form("fiel"),
    assistant_base_url: str = Form("http://localhost:5173"),
    enhance_faces: bool = Form(True),
    crop: str | None = Form(None),
):
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")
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
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    project_id = new_project_id()
    assistant_path = f"/p/{project_id}"
    assistant_url = f"{assistant_base_url.rstrip('/')}{assistant_path}"

    qr_png_bytes = make_qr_png(assistant_url)
    pdf_bytes = build_printable_pdf(result, paper_format, assistant_url, qr_png_bytes)

    payload = ProjectPayload(
        project_id=project_id,
        paper_format=paper_format,
        width_mm=result.width_mm,
        height_mm=result.height_mm,
        palette=result.palette,
        regions=result.regions,
        stats=result.stats,
        created_at=datetime.now(timezone.utc).isoformat(),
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
    )


@app.get("/api/projects/{project_id}", response_model=ProjectPayload)
def get_project(project_id: str):
    payload = load_project(project_id)
    if payload is None:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado.")
    return payload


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