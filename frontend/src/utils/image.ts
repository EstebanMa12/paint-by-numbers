import { themeColor } from '../theme/themeColor'
import type { CropBox, ImageDimensions } from '../types/api'

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png'])
const PREVIEW_MAX_SIDE = 1000
const PREVIEW_JPEG_QUALITY = 0.72
const MAX_FILE_MB = 25
const MAX_MEGAPIXELS = 100

export function pngDataUrl(b64: string): string {
  return `data:image/png;base64,${b64}`
}

export function isAcceptedImage(file: File): boolean {
  if (ACCEPTED_TYPES.has(file.type)) {
    return true
  }
  if (file.type) {
    return false
  }
  const name = file.name.toLowerCase()
  return name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.png')
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer la imagen.'))
    }
    image.src = url
  })
}

function canvasToJpegFile(
  canvas: HTMLCanvasElement,
  originalName: string,
): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('No se pudo crear la copia de vista previa.'))
          return
        }
        const base = originalName.replace(/\.[^.]+$/, '') || 'preview'
        resolve(new File([blob], `${base}-preview.jpg`, { type: 'image/jpeg' }))
      },
      'image/jpeg',
      PREVIEW_JPEG_QUALITY,
    )
  })
}

export async function readImageDimensions(file: File): Promise<ImageDimensions | null> {
  try {
    const image = await loadImageFromFile(file)
    return { width: image.naturalWidth, height: image.naturalHeight }
  } catch {
    return null
  }
}

export type ImageValidation =
  | { ok: true; dimensions: ImageDimensions }
  | { ok: false; message: string }

const TOO_LARGE_MESSAGE = `Esta foto es demasiado pesada. Elige una imagen de hasta ${MAX_FILE_MB} MB.`

export async function validateImage(file: File): Promise<ImageValidation> {
  if (!isAcceptedImage(file)) {
    return { ok: false, message: 'Este formato no es compatible. Elige una foto JPG o PNG.' }
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    return { ok: false, message: TOO_LARGE_MESSAGE }
  }
  const dimensions = file.size > 0 ? await readImageDimensions(file) : null
  if (!dimensions || dimensions.width === 0 || dimensions.height === 0) {
    return {
      ok: false,
      message: 'No pudimos abrir esta foto. Puede que el archivo esté dañado; prueba con otra.',
    }
  }
  if (dimensions.width * dimensions.height > MAX_MEGAPIXELS * 1_000_000) {
    return {
      ok: false,
      message: 'Esta foto es demasiado grande para procesarla. Elige una versión más liviana.',
    }
  }
  return { ok: true, dimensions }
}

export type PreparedPreview = {
  file: File
  cropApplied: boolean
}

export async function makePreviewFile(
  file: File,
  crop: CropBox | null = null,
): Promise<PreparedPreview> {
  try {
    const image = await loadImageFromFile(file)
    const sourceX = crop ? image.naturalWidth * crop.x : 0
    const sourceY = crop ? image.naturalHeight * crop.y : 0
    const sourceWidth = crop ? image.naturalWidth * crop.width : image.naturalWidth
    const sourceHeight = crop ? image.naturalHeight * crop.height : image.naturalHeight
    const maxSide = Math.max(sourceWidth, sourceHeight)
    const scale = maxSide > PREVIEW_MAX_SIDE ? PREVIEW_MAX_SIDE / maxSide : 1
    const width = Math.max(1, Math.round(sourceWidth * scale))
    const height = Math.max(1, Math.round(sourceHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return { file, cropApplied: false }
    }
    ctx.fillStyle = themeColor('canvas')
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(
      image,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      0,
      0,
      width,
      height,
    )
    return {
      file: await canvasToJpegFile(canvas, file.name),
      cropApplied: crop !== null,
    }
  } catch {
    return { file, cropApplied: false }
  }
}
