from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, model_validator

from app.formats import CanvasFormat, KitFinish

PaperFormat = Literal["A4", "Carta", "A3", "40x50", "60x75"]
Orientation = Literal["auto", "portrait", "landscape"]
DetailLevel = Literal["amplio", "medio", "fino"]
PaletteStyle = Literal["fiel", "vibrante"]
OrderIntention = Literal["self", "gift"]
OrderPackaging = Literal["neutral"]
PdfSection = Literal["template", "color_guide", "face_detail", "assembly"]


class PaletteColor(BaseModel):
    index: int          # 1..N (número que verá el usuario)
    hex: str            # "#RRGGBB"
    rgb: list[int]      # [R, G, B]
    area_pct: float     # % del área total
    region_count: int | None = None  # Zonas de este color; ausente en proyectos anteriores


class RegionVector(BaseModel):
    id: int
    color_index: int    # 1..N
    path: str           # SVG path en mm
    label_x: float      # mm
    label_y: float      # mm
    label_radius: float # radio máximo inscrito en mm
    readable: bool      # True si el número cabe cómodo
    # Rasgo facial diminuto: su número va en la hoja de detalle de los rostros.
    small_feature: bool | None = None


class PipelineStats(BaseModel):
    width_mm: float
    height_mm: float
    region_count: int
    readable_labels_pct: float
    processing_ms: int


class CropBox(BaseModel):
    # Coordenadas normalizadas (0..1) respecto a la foto original
    x: float
    y: float
    width: float
    height: float


class DetectedFace(BaseModel):
    # Coordenadas normalizadas respecto a la imagen ya recortada
    x: float
    y: float
    width: float
    height: float
    width_mm: float
    height_mm: float
    confidence: float
    shadowed: bool


class ImageAnalysis(BaseModel):
    detection_available: bool
    faces_enhanced: bool
    faces: list[DetectedFace]
    faces_outside_crop: int
    crop: CropBox                 # Recorte efectivo respecto a la foto original
    suggested_crop: CropBox | None
    reframed_crop: CropBox | None
    blurry: bool
    dark_area_pct: float


class PreviewResponse(BaseModel):
    palette: list[PaletteColor]
    stats: PipelineStats
    simulated_png_b64: str
    template_png_b64: str
    analysis: ImageAnalysis | None = None
    # Colores exactos de la paleta por zona, para resaltarlas en la plantilla.
    flat_png_b64: str | None = None
    
class ProjectPayload(BaseModel):
    project_id: str
    paper_format: PaperFormat
    width_mm: float
    height_mm: float
    palette: list[PaletteColor]
    regions: list[RegionVector]
    stats: PipelineStats
    created_at: str
    boundary_paths: list[str] | None = None


class PdfLayout(BaseModel):
    sections: list[PdfSection]
    page_count: int
    printed_width_mm: float
    printed_height_mm: float


class GenerateResponse(BaseModel):
    project_id: str
    assistant_path: str
    assistant_url: str
    pdf_url: str
    qr_png_b64: str
    palette: list[PaletteColor]
    stats: PipelineStats
    simulated_png_b64: str
    template_png_b64: str
    analysis: ImageAnalysis | None = None
    created_at: str | None = None
    pdf_layout: PdfLayout | None = None
    owner_token: str


class OrderRecipient(BaseModel):
    name: str
    city: str
    address: str
    whatsapp: str | None = None


class OrderRecord(BaseModel):
    order_id: str
    created_at: str
    name: str
    email: str
    whatsapp: str
    city: str
    address: str
    paper_format: CanvasFormat
    finish: KitFinish
    orientation: Orientation
    num_colors: int
    crop: CropBox | None = None
    price: str = "por definir"
    intention: OrderIntention | None = None
    packaging: OrderPackaging | None = None
    gift_message: str | None = None
    recipient: OrderRecipient | None = None
    data_consent: bool | None = None
    data_consent_at: str | None = None
    privacy_policy_version: str | None = None

    @model_validator(mode="after")
    def reject_bastidor_on_large_canvas(self) -> OrderRecord:
        if self.finish == "bastidor" and self.paper_format == "60x75":
            raise ValueError(
                "El formato 60x75 solo se puede pedir enrollado; el bastidor no está disponible para ese tamaño."
            )
        return self


class OrderResponse(BaseModel):
    order_id: str
    created_at: str