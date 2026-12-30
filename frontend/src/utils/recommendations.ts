import type {
  CropBox,
  ImageDimensions,
  Orientation,
  PaperFormat,
  StudioParams,
} from '../types/api'
import { isCanvasFormat } from './studioModes'

export const PAPER_MM: Record<PaperFormat, [number, number]> = {
  A4: [210, 297],
  Carta: [215.9, 279.4],
  A3: [297, 420],
  '40x50': [400, 500],
  '60x75': [600, 750],
}

export const FULL_IMAGE: CropBox = { x: 0, y: 0, width: 1, height: 1 }

export const CANVAS_TARGET_PX: Record<'40x50' | '60x75', { width: number; height: number }> = {
  '40x50': { width: 1890, height: 2360 },
  '60x75': { width: 2835, height: 3543 },
}

export function paperSize(
  imageWidth: number,
  imageHeight: number,
  paper: PaperFormat,
  orientation: Orientation,
): [number, number] {
  const [w, h] = PAPER_MM[paper]
  if (orientation === 'landscape' || (orientation === 'auto' && imageWidth > imageHeight)) {
    return [h, w]
  }
  return [w, h]
}

export function printedScale(
  widthMm: number,
  heightMm: number,
  paper?: PaperFormat,
): number {
  if (paper && isCanvasFormat(paper)) {
    return 1
  }
  return Math.min((widthMm - 20) / widthMm, (heightMm - 40) / heightMm)
}

export function effectiveCrop(
  dimensions: ImageDimensions,
  params: StudioParams,
): { crop: CropBox; widthMm: number; heightMm: number } {
  const base = params.crop ?? FULL_IMAGE
  const w = dimensions.width * base.width
  const h = dimensions.height * base.height
  const [widthMm, heightMm] = paperSize(w, h, params.paper_format, params.orientation)
  const aspect = widthMm / heightMm
  let cw = w
  let ch = h
  if (Math.abs(w / h - aspect) >= 1e-3) {
    if (w / h > aspect) {
      cw = h * aspect
    } else {
      ch = w / aspect
    }
  }
  const width = cw / dimensions.width
  const height = ch / dimensions.height
  return {
    crop: {
      x: base.x + (base.width - width) / 2,
      y: base.y + (base.height - height) / 2,
      width,
      height,
    },
    widthMm,
    heightMm,
  }
}

export function resolutionDpi(
  dimensions: ImageDimensions,
  crop: CropBox,
  widthMm: number,
  heightMm: number,
  paper?: PaperFormat,
): number {
  const scale = printedScale(widthMm, heightMm, paper)
  const dx = (dimensions.width * crop.width) / ((widthMm * scale) / 25.4)
  const dy = (dimensions.height * crop.height) / ((heightMm * scale) / 25.4)
  return Math.min(dx, dy)
}

export function canvasTargetPixels(
  format: PaperFormat,
  widthMm: number,
  heightMm: number,
): { width: number; height: number } | null {
  if (!isCanvasFormat(format)) {
    return null
  }
  const portrait = CANVAS_TARGET_PX[format]
  if (widthMm > heightMm) {
    return { width: portrait.height, height: portrait.width }
  }
  return portrait
}

export function bestSmallerPaper(
  dimensions: ImageDimensions,
  params: StudioParams,
  candidates: PaperFormat[],
): PaperFormat | null {
  const current = effectiveCrop(dimensions, params)
  const currentDpi = resolutionDpi(
    dimensions,
    current.crop,
    current.widthMm,
    current.heightMm,
    params.paper_format,
  )
  let best: PaperFormat | null = null
  let bestDpi = currentDpi
  for (const paper of candidates) {
    if (paper === params.paper_format) continue
    const next = effectiveCrop(dimensions, { ...params, paper_format: paper })
    const dpi = resolutionDpi(
      dimensions,
      next.crop,
      next.widthMm,
      next.heightMm,
      paper,
    )
    if (dpi > bestDpi + 1) {
      best = paper
      bestDpi = dpi
    }
  }
  return bestDpi >= currentDpi * 1.08 ? best : null
}

// Amplía el recorte sugerido si hace falta para conservar una resolución adecuada.
export function adjustCropForResolution(
  dimensions: ImageDimensions,
  suggested: CropBox,
  current: CropBox,
  widthMm: number,
  heightMm: number,
  paper?: PaperFormat,
): CropBox {
  const dpi = resolutionDpi(dimensions, suggested, widthMm, heightMm, paper)
  if (dpi >= 120) return suggested
  const currentDpi = resolutionDpi(dimensions, current, widthMm, heightMm, paper)
  const target = Math.min(125, currentDpi)
  if (target <= dpi) return suggested

  const factor = Math.min(
    target / dpi,
    current.width / suggested.width,
    1 / suggested.width,
    1 / suggested.height,
  )
  const width = suggested.width * factor
  const height = suggested.height * factor
  const cx = suggested.x + suggested.width / 2
  const cy = suggested.y + suggested.height / 2
  return {
    x: Math.min(Math.max(cx - width / 2, 0), 1 - width),
    y: Math.min(Math.max(cy - height / 2, 0), 1 - height),
    width,
    height,
  }
}
