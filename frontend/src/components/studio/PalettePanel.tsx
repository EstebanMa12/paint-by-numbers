import { useState } from 'react'
import type { PaletteColor, PipelineStats } from '../../types/api'
import { formatPct } from '../../utils/format'

type PalettePanelProps = {
  palette: PaletteColor[] | null
  stats: PipelineStats | null
  requestedColors: number
}

export function PalettePanel({
  palette,
  stats,
  requestedColors,
}: PalettePanelProps) {
  const [selected, setSelected] = useState<number | null>(null)
  const maxArea = palette ? Math.max(1, ...palette.map((color) => color.area_pct)) : 1

  return (
    <section className="studio-palette" aria-label="Paleta y calidad">
      <div className="studio-palette-header">
        <div className="studio-palette-title">
          <h2>Paleta</h2>
          {palette ? (
            <span className="muted">
              {palette.length} {palette.length === 1 ? 'color' : 'colores'}
            </span>
          ) : null}
        </div>
        {stats ? (
          <div className="studio-stats">
            <span>
              <span className="mono">{stats.region_count.toLocaleString('es-ES')}</span>{' '}
              regiones ·{' '}
              <span className="mono">{formatPct(stats.readable_labels_pct)}</span> legibles
            </span>
            <span className="studio-stats-dot" aria-hidden="true" />
          </div>
        ) : (
          <p className="muted studio-small">
            Las estadísticas aparecen con la vista previa.
          </p>
        )}
        {palette && palette.length < requestedColors ? (
          <p className="studio-palette-note">
            La paleta quedó con {palette.length} colores de los {requestedColors} pedidos,
            porque algunos tonos se agruparon.
          </p>
        ) : null}
      </div>

      {palette && palette.length > 0 ? (
        <ul className="studio-palette-list">
          {palette.map((color) => (
            <li key={color.index}>
              <button
                type="button"
                className="studio-palette-row"
                aria-pressed={selected === color.index}
                onClick={() =>
                  setSelected((current) => (current === color.index ? null : color.index))
                }
              >
                <span className="studio-swatch" style={{ background: color.hex }} />
                <span className="studio-palette-index mono">#{color.index}</span>
                <span className="studio-palette-hex mono">{color.hex.toUpperCase()}</span>
                <span className="studio-palette-bar" aria-hidden="true">
                  <span style={{ width: `${(color.area_pct / maxArea) * 100}%` }} />
                </span>
                <span className="studio-palette-area mono">{formatPct(color.area_pct)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted studio-palette-empty">
          Sube una foto para ver los colores de tu plantilla.
        </p>
      )}
    </section>
  )
}
