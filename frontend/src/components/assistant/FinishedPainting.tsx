import { useState } from 'react'
import { themeColor } from '../../theme/themeColor'
import type { ProjectPayload } from '../../types/api'
import { formatZones } from '../../utils/format'
import { Icon } from '../Icon'

type FinishedPaintingProps = {
  project: ProjectPayload
  debug: boolean
  onEdit: () => void
}

async function downloadPainting(project: ProjectPayload): Promise<void> {
  const scale = 2000 / Math.max(project.width_mm, project.height_mm)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(project.width_mm * scale)
  canvas.height = Math.round(project.height_mm * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('No se pudo crear la imagen.')
  }
  ctx.fillStyle = themeColor('canvas')
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(canvas.width / project.width_mm, canvas.height / project.height_mm)
  ctx.lineJoin = 'round'
  ctx.lineWidth = 0.22

  const colors = new Map(project.palette.map((color) => [color.index, color.hex]))
  const fallback = themeColor('canvas-fallback')
  for (const region of project.regions) {
    if (!region.path.trim()) continue
    const color = colors.get(region.color_index) ?? fallback
    const path = new Path2D(region.path)
    ctx.fillStyle = color
    ctx.strokeStyle = color
    ctx.fill(path, 'evenodd')
    ctx.stroke(path)
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result)
      else reject(new Error('No se pudo crear la imagen.'))
    }, 'image/png')
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `mi-pintura-${project.project_id}.png`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function FinishedPainting({ project, debug, onEdit }: FinishedPaintingProps) {
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDownload() {
    setDownloading(true)
    setError(null)
    try {
      await downloadPainting(project)
    } catch {
      setError('No se pudo descargar la imagen. Inténtalo de nuevo.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <aside className="finished-panel" aria-label="Pintura terminada">
      <div className="finished-copy" role="status">
        <span className="finished-badge" aria-hidden="true">
          <Icon name="check" size={18} />
        </span>
        <div>
          <span className="finished-kicker">Terminada · 100 %</span>
          <h2>¡Terminaste tu pintura!</h2>
          <p>
            Completaste las {formatZones(project.regions.length)} con {project.palette.length} colores.
          </p>
        </div>
      </div>
      <div className="finished-palette" aria-hidden="true">
        {project.palette.map((color) => (
          <span
            key={color.index}
            style={{ background: color.hex }}
            title={
              debug
                ? `#${color.index} · ${color.hex.toUpperCase()}`
                : `Color ${color.index}`
            }
          />
        ))}
      </div>
      <div className="finished-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleDownload()}
          disabled={downloading}
        >
          <Icon name="download" size={16} />
          {downloading ? 'Descargando…' : 'Descargar imagen'}
        </button>
        <button type="button" className="btn" onClick={onEdit}>
          Editar avance
        </button>
      </div>
      {error ? <p className="error-banner" role="alert">{error}</p> : null}
    </aside>
  )
}
