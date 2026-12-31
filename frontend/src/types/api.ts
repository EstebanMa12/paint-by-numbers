export type PaperFormat = 'A4' | 'Carta' | 'A3' | '40x50' | '60x75'
export type CanvasFormat = '40x50' | '60x75'
export type KitFinish = 'enrollado' | 'bastidor'
export type Orientation = 'auto' | 'portrait' | 'landscape'
export type DetailLevel = 'amplio' | 'medio' | 'fino'
export type PaletteStyle = 'fiel' | 'vibrante'

export type PaletteColor = {
  index: number
  hex: string
  rgb: [number, number, number]
  area_pct: number
  region_count?: number | null
}

export type RegionVector = {
  id: number
  color_index: number
  path: string
  label_x: number
  label_y: number
  label_radius: number
  readable: boolean
  small_feature?: boolean | null
}

export type PipelineStats = {
  width_mm: number
  height_mm: number
  region_count: number
  readable_labels_pct: number
  processing_ms: number
}

export type CropBox = {
  x: number
  y: number
  width: number
  height: number
}

export type DetectedFace = {
  x: number
  y: number
  width: number
  height: number
  width_mm: number
  height_mm: number
  confidence: number
  shadowed: boolean
}

export type ImageAnalysis = {
  detection_available: boolean
  faces_enhanced: boolean
  faces: DetectedFace[]
  faces_outside_crop: number
  crop: CropBox
  suggested_crop: CropBox | null
  reframed_crop: CropBox | null
  blurry: boolean
  dark_area_pct: number
}

export type ImageDimensions = {
  width: number
  height: number
}

export type PreviewResponse = {
  palette: PaletteColor[]
  stats: PipelineStats
  simulated_png_b64: string
  template_png_b64: string
  analysis?: ImageAnalysis | null
  flat_png_b64?: string | null
}

export type PdfSection = 'template' | 'color_guide' | 'face_detail' | 'assembly'

export type PdfLayout = {
  sections: PdfSection[]
  page_count: number
  printed_width_mm: number
  printed_height_mm: number
}

export type GenerateResponse = {
  project_id: string
  owner_token: string
  assistant_path: string
  assistant_url: string
  pdf_url: string
  qr_png_b64: string
  palette: PaletteColor[]
  stats: PipelineStats
  simulated_png_b64: string
  template_png_b64: string
  analysis?: ImageAnalysis | null
  created_at?: string | null
  pdf_layout?: PdfLayout | null
}

export type ProjectPayload = {
  project_id: string
  paper_format: PaperFormat
  width_mm: number
  height_mm: number
  palette: PaletteColor[]
  regions: RegionVector[]
  stats: PipelineStats
  created_at: string
  boundary_paths?: string[] | null
}

export type StudioParams = {
  paper_format: PaperFormat
  orientation: Orientation
  num_colors: number
  detail_level: DetailLevel
  palette_style: PaletteStyle
  enhance_faces: boolean
  /** Área mínima en mm² de referencia A4; null usa la del nivel. */
  min_region_mm2: number | null
  crop: CropBox | null
}

export type OrderResponse = {
  order_id: string
  created_at: string
}

export type OrderIntention = 'self' | 'gift'
export type OrderPackaging = 'neutral'

export type OrderRecipient = {
  name: string
  city: string
  address: string
  whatsapp?: string | null
}

export type KitOrderInput = {
  name: string
  email: string
  whatsapp: string
  city: string
  address: string
  paper_format: CanvasFormat
  finish: KitFinish
  orientation: Orientation
  num_colors: number
  crop: CropBox | null
  intention?: OrderIntention
  packaging?: OrderPackaging
  gift_message?: string
  recipient?: OrderRecipient
  data_consent: boolean
  website?: string
}

export type ApiError = {
  status: number
  detail: string
}

export const DEFAULT_STUDIO_PARAMS: StudioParams = {
  paper_format: 'A4',
  orientation: 'auto',
  num_colors: 18,
  detail_level: 'medio',
  palette_style: 'fiel',
  enhance_faces: true,
  min_region_mm2: null,
  crop: null,
}

/** Debe coincidir con DETAIL_RULES de backend/app/difficulty.py. */
export const MIN_REGION_MM2: Record<DetailLevel, number> = {
  amplio: 60,
  medio: 30,
  fino: 12,
}

export const NUM_COLORS_MIN = 6
export const NUM_COLORS_MAX = 48

export function clampNumColors(value: number): number {
  return Math.min(NUM_COLORS_MAX, Math.max(NUM_COLORS_MIN, Math.round(value)))
}
