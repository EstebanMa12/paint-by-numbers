import { themeColor } from '../theme/themeColor'
import type { CropBox, ImageDimensions } from '../types/api'

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png'])
const PREVIEW_MAX_SIDE = 1000
const PREVIEW_JPEG_QUALITY = 0.72

export function pngDataUrl(b64: string): string {
  return `data:image/png;base64,${b64}`
}

export function isAcceptedImage(file: File): boolean {
  if (ACCEPTED_TYPES.has(file.type)) {
    return true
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
