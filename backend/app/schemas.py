from typing import Literal
from pydantic import BaseModel

PaperFormat = Literal["A4", "Carta", "A3"]
Orientation = Literal["auto", "portrait", "landscape"]
DetailLevel = Literal["amplio", "medio", "fino"]
PaletteStyle = Literal["fiel", "vibrante"]


class PaletteColor(BaseModel):
    index: int          # 1..N (número que verá el usuario)
    hex: str            # "#RRGGBB"
    rgb: list[int]      # [R, G, B]
    area_pct: float     # % del área total


class RegionVector(BaseModel):
    id: int
    color_index: int    # 1..N
    path: str           # SVG path en mm
    label_x: float      # mm
    label_y: float      # mm
    label_radius: float # radio máximo inscrito en mm
    readable: bool      # True si el número cabe cómodo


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
    
class ProjectPayload(BaseModel):
    project_id: str
    paper_format: PaperFormat
    width_mm: float
    height_mm: float
    palette: list[PaletteColor]
    regions: list[RegionVector]
    stats: PipelineStats
    created_at: str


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