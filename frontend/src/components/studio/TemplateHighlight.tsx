import { useEffect, useRef, useState } from 'react'
import { themeColor } from '../../theme/themeColor'
import type { PaletteColor } from '../../types/api'
import { pngDataUrl } from '../../utils/image'

type Pixels = { source: string; image: ImageData }

type TemplateHighlightProps = {
  simulatedB64: string
  color: PaletteColor
}

/** Resalta sobre la plantilla las zonas que en el mapa de colores planos tienen el color elegido. */
export function TemplateHighlight({ simulatedB64, color }: TemplateHighlightProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [pixels, setPixels] = useState<Pixels | null>(null)
  const [r, g, b] = color.rgb

  useEffect(() => {
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (cancelled) return
      const scratch = document.createElement('canvas')
      scratch.width = image.naturalWidth
      scratch.height = image.naturalHeight
      const context = scratch.getContext('2d', { willReadFrequently: true })
      if (!context) return
      context.drawImage(image, 0, 0)
      setPixels({
        source: simulatedB64,
        image: context.getImageData(0, 0, scratch.width, scratch.height),
      })
    }
    image.src = pngDataUrl(simulatedB64)
    return () => {
      cancelled = true
    }
  }, [simulatedB64])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    if (!pixels || pixels.source !== simulatedB64) {
      context.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    const { width, height, data } = pixels.image
    canvas.width = width
    canvas.height = height
    const mask = context.createImageData(width, height)
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset] === r && data[offset + 1] === g && data[offset + 2] === b) {
        mask.data[offset + 3] = 255
      }
    }
    context.putImageData(mask, 0, 0)
    context.globalCompositeOperation = 'source-in'
    context.fillStyle = themeColor('primary')
    context.fillRect(0, 0, width, height)
    context.globalCompositeOperation = 'source-over'
  }, [pixels, simulatedB64, r, g, b])

  return <canvas ref={canvasRef} className="studio-highlight" aria-hidden="true" />
}
