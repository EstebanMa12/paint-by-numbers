import type { CropBox, ImageDimensions, Orientation, PaperFormat } from '../types/api'
import { FULL_IMAGE, paperSize } from './recommendations'

export const CROP_ZOOM_MIN = 1
export const CROP_ZOOM_MAX = 3
export const SAFE_BORDER_MM = 20

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function cropPixelAspect(crop: CropBox, dimensions: ImageDimensions): number {
  return (crop.width * dimensions.width) / (crop.height * dimensions.height)
}

export function outputAspect(
  dimensions: ImageDimensions,
  paper: PaperFormat,
  orientation: Orientation,
  crop: CropBox | null,
): number {
  const base = crop ?? FULL_IMAGE
  const width = dimensions.width * base.width
  const height = dimensions.height * base.height
  const [widthMm, heightMm] = paperSize(width, height, paper, orientation)
  return widthMm / heightMm
}

export function maxCropForAspect(
  dimensions: ImageDimensions,
  aspect: number,
): CropBox {
  const imageAspect = dimensions.width / dimensions.height
  if (imageAspect > aspect) {
    const width = (aspect * dimensions.height) / dimensions.width
    return {
      x: (1 - width) / 2,
      y: 0,
      width,
      height: 1,
    }
  }
  const height = dimensions.width / (aspect * dimensions.height)
  return {
    x: 0,
    y: (1 - height) / 2,
    width: 1,
    height,
  }
}

export function clampCrop(crop: CropBox): CropBox {
  const width = clamp(crop.width, 0.04, 1)
  const height = clamp(crop.height, 0.04, 1)
  return {
    x: clamp(crop.x, 0, 1 - width),
    y: clamp(crop.y, 0, 1 - height),
    width,
    height,
  }
}

export function cropFromZoom(
  dimensions: ImageDimensions,
  aspect: number,
  zoom: number,
  centerX: number,
  centerY: number,
): CropBox {
  const maxCrop = maxCropForAspect(dimensions, aspect)
  const scale = 1 / clamp(zoom, CROP_ZOOM_MIN, CROP_ZOOM_MAX)
  const width = maxCrop.width * scale
  const height = maxCrop.height * scale
  return clampCrop({
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  })
}

export function zoomFromCrop(
  dimensions: ImageDimensions,
  aspect: number,
  crop: CropBox,
): number {
  const maxCrop = maxCropForAspect(dimensions, aspect)
  if (maxCrop.width <= 0) return CROP_ZOOM_MIN
  return clamp(maxCrop.width / crop.width, CROP_ZOOM_MIN, CROP_ZOOM_MAX)
}

export function cropCenter(crop: CropBox): { x: number; y: number } {
  return {
    x: crop.x + crop.width / 2,
    y: crop.y + crop.height / 2,
  }
}

export function refitCropToAspect(
  dimensions: ImageDimensions,
  crop: CropBox,
  aspect: number,
): CropBox {
  const center = cropCenter(crop)
  const currentAspect = cropPixelAspect(crop, dimensions)
  let width = crop.width
  let height = crop.height
  if (Math.abs(currentAspect - aspect) >= 1e-4) {
    if (currentAspect > aspect) {
      width = (crop.height * dimensions.height * aspect) / dimensions.width
    } else {
      height = (crop.width * dimensions.width) / (aspect * dimensions.height)
    }
  }
  const maxCrop = maxCropForAspect(dimensions, aspect)
  if (width > maxCrop.width + 1e-6 || height > maxCrop.height + 1e-6) {
    width = maxCrop.width
    height = maxCrop.height
  }
  return clampCrop({
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
  })
}

export function ensureAspectCrop(
  dimensions: ImageDimensions,
  crop: CropBox | null,
  aspect: number,
): CropBox {
  if (!crop) {
    return maxCropForAspect(dimensions, aspect)
  }
  return refitCropToAspect(dimensions, crop, aspect)
}

export function panCrop(
  crop: CropBox,
  deltaX: number,
  deltaY: number,
): CropBox {
  return clampCrop({
    ...crop,
    x: crop.x + deltaX,
    y: crop.y + deltaY,
  })
}

export function cropImageStyle(crop: CropBox): {
  width: string
  height: string
  left: string
  top: string
} {
  return {
    width: `${100 / crop.width}%`,
    height: `${100 / crop.height}%`,
    left: `${(-crop.x / crop.width) * 100}%`,
    top: `${(-crop.y / crop.height) * 100}%`,
  }
}
