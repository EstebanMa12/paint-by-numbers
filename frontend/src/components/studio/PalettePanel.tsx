import { useState } from 'react'
import type { PaletteColor, PipelineStats } from '../../types/api'
import { formatPct } from '../../utils/format'

type PalettePanelProps = {
  palette: PaletteColor[] | null
  stats: PipelineStats | null
  requestedColors: number
  hasFile: boolean
  loading: boolean
  error: string | null
  debug: boolean
}

function emptyMessage(
  hasFile: boolean,
  loading: boolean,
  error: string | null,
): string {
  if (error) {
    return error
  }
  if (loading) {
    return 'Preparando los colores de tu plantilla…'
  }
  if (hasFile) {
    return 'Todavía no hay colores para mostrar.'
  }
  return 'Sube una foto para ver los colores de tu plantilla.'
}

export function PalettePanel({
  palette,
  stats,
  requestedColors,
  hasFile,
  loading,
  error,
  debug,
}: PalettePanelProps) {
  const [selected, setSelected] = useState<number | null>(null)
  const maxArea = palette ? Math.max(1, ...palette.map((color) => color.area_pct)) : 1
  const showPalette = palette !== null && palette.length > 0 && !loading && !error

  function toggleColor(index: number) {
    setSelected((current) => (current === index ? null : index))
  }

  return (
    <section className="studio-palette" aria-label="Paleta y calidad">
      <div className="studio-palette-header">
        <div className="studio-palette-title">
          <h2>Paleta</h2>
          {showPalette ? (
            <span className="muted">
              {palette.length} {palette.length === 1 ? 'color' : 'colores'}
            </span>
          ) : null}
        </div>
        {showPalette && stats ? (
          <div className="studio-stats">
            <span>
              <span className="tabular">{stats.region_count.toLocaleString('es-ES')}</span>{' '}
              regiones ·{' '}
              <span className="tabular">{formatPct(stats.readable_labels_pct)}</span> legibles
            </span>
            <span className="studio-stats-dot" aria-hidden="true" />
          </div>
        ) : (
          <p className="muted studio-small">
            {error
              ? 'No se pudieron calcular las estadísticas.'
              : loading
                ? 'Las estadísticas aparecen cuando termine la vista previa.'
                : 'Las estadísticas aparecen con la vista previa.'}
          </p>
        )}
        {showPalette && palette.length < requestedColors ? (
          <p className="studio-palette-note">
            hasta {requestedColors} colores
          </p>
        ) : null}
      </div>

      {showPalette ? (
        <>
          <ul className="studio-palette-list">
            {palette.map((color) => (
              <li key={color.index}>
                <button
                  type="button"
                  className={`studio-palette-row${debug ? ' is-debug' : ''}`}
                  aria-pressed={selected === color.index}
                  onClick={() => toggleColor(color.index)}
                >
                  <span className="studio-swatch" style={{ background: color.hex }} />
                  <span className="studio-palette-index tabular">#{color.index}</span>
                  {debug ? (
                    <span className="studio-palette-hex tabular">{color.hex.toUpperCase()}</span>
                  ) : null}
                  <span className="studio-palette-bar" aria-hidden="true">
                    <span style={{ width: `${(color.area_pct / maxArea) * 100}%` }} />
                  </span>
                  <span className="studio-palette-area tabular">{formatPct(color.area_pct)}</span>
                </button>
              </li>
            ))}
          </ul>
          <ul className="studio-palette-grid" aria-label="Muestras numeradas">
            {palette.map((color) => (
              <li key={color.index}>
                <button
                  type="button"
                  className="studio-palette-swatch"
                  style={{ background: color.hex }}
                  aria-pressed={selected === color.index}
                  aria-label={
                    debug
                      ? `Color ${color.index}, ${color.hex.toUpperCase()}, ${formatPct(color.area_pct)}`
                      : `Color ${color.index}, ${formatPct(color.area_pct)}`
                  }
                  onClick={() => toggleColor(color.index)}
                >
                  <span className="studio-palette-swatch-number tabular">{color.index}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p
          className={`muted studio-palette-empty${error ? ' is-error' : ''}`}
          role={error ? 'alert' : 'status'}
        >
          {emptyMessage(hasFile, loading, error)}
        </p>
      )}
    </section>
  )
}
