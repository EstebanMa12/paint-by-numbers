import { useState } from 'react'
import type { DetailLevel, PaletteColor, PipelineStats } from '../../types/api'
import { formatDetailLabel, formatPct, formatZones } from '../../utils/format'
import { Icon } from '../Icon'
import { PaletteFilters } from '../palette/PaletteFilters'
import { PaletteGrid } from '../palette/PaletteGrid'
import { PaletteLegend } from '../palette/PaletteLegend'
import { filterPalette, swatchTone, type PaletteFilter } from '../palette/paletteModel'

type PalettePanelProps = {
  palette: PaletteColor[] | null
  stats: PipelineStats | null
  requestedColors: number
  loading: boolean
  error: string | null
  onRetry?: () => void
  debug: boolean
  detailLevel: DetailLevel
  selected: number | null
  onSelect: (index: number) => void
  completed: ReadonlySet<number>
  hasProject: boolean
}

const SKELETON = Array.from({ length: 12 }, (_, index) => index)

function filterMessage(filter: PaletteFilter, hasProject: boolean, visible: number): string | null {
  switch (filter) {
    case 'all':
      return null
    case 'pending':
      if (!hasProject) {
        return 'Todos los colores están pendientes. El avance se marca en el asistente cuando crees tu plantilla.'
      }
      return visible === 0 ? '¡Listo! Completaste todos los colores.' : null
    case 'completed':
      if (!hasProject) {
        return 'Todavía no hay colores completados. El avance se marca en el asistente cuando crees tu plantilla.'
      }
      return visible === 0
        ? 'Todavía no has completado ningún color. Marca tu avance en el asistente.'
        : null
    default: {
      const exhaustive: never = filter
      return exhaustive
    }
  }
}

export function PalettePanel({
  palette,
  stats,
  requestedColors,
  loading,
  error,
  onRetry,
  debug,
  detailLevel,
  selected,
  onSelect,
  completed,
  hasProject,
}: PalettePanelProps) {
  const [filter, setFilter] = useState<PaletteFilter>('all')
  const showPalette = palette !== null && palette.length > 0 && !loading && !error
  const current = showPalette ? (palette.find((color) => color.index === selected) ?? null) : null
  const visible = showPalette ? filterPalette(palette, filter, completed) : []
  const message = filterMessage(filter, hasProject, visible.length)

  return (
    <section className="studio-palette" aria-label="Tu paleta" aria-busy={loading && !error}>
      <div className="studio-palette-header">
        <div className="studio-palette-title">
          <h2>Tu paleta</h2>
          {showPalette ? (
            <span className="studio-palette-count tabular">
              {palette.length} {palette.length === 1 ? 'color' : 'colores'}
            </span>
          ) : null}
        </div>
        {showPalette ? (
          <>
            <p className="studio-palette-note">Toca un color para resaltarlo en la plantilla.</p>
            {stats ? (
              <p className="studio-stats">
                <span className="studio-stats-dot" aria-hidden="true" />
                <span>
                  <strong className="tabular">{formatZones(stats.region_count)}</strong> en total ·{' '}
                  {formatDetailLabel(detailLevel)}
                  {debug ? (
                    <span className="tabular"> · {formatPct(stats.readable_labels_pct)} legibles</span>
                  ) : null}
                </span>
              </p>
            ) : null}
            {palette.length < requestedColors ? (
              <p className="studio-palette-note">
                Tu foto necesita {palette.length} de los {requestedColors} colores elegidos.
              </p>
            ) : null}
            {current ? (
              <div className="studio-palette-current" role="status">
                <span
                  className={`studio-palette-chip is-${swatchTone(current.rgb)} tabular`}
                  style={{ backgroundColor: current.hex }}
                  aria-hidden="true"
                >
                  <span>{current.index}</span>
                </span>
                <span className="studio-palette-current-text">
                  <strong>Color {current.index}</strong>
                  {current.region_count != null ? (
                    <span className="tabular"> · {formatZones(current.region_count)}</span>
                  ) : null}
                  {completed.has(current.index) ? <span> · completado</span> : null}
                  {debug ? (
                    <span className="studio-palette-hex tabular">
                      {current.hex.toUpperCase()} · {formatPct(current.area_pct)}
                    </span>
                  ) : null}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Quitar resaltado"
                  title="Quitar resaltado"
                  onClick={() => onSelect(current.index)}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            ) : null}
            <PaletteFilters value={filter} onChange={setFilter} />
          </>
        ) : null}
      </div>

      {showPalette ? (
        <div className="studio-palette-body">
          {message ? (
            <p className="studio-palette-filter-note" role="status">
              {message}
            </p>
          ) : null}
          {visible.length > 0 ? (
            <PaletteGrid
              colors={visible}
              selected={current?.index ?? null}
              completed={completed}
              onSelect={onSelect}
            />
          ) : null}
          <PaletteLegend />
        </div>
      ) : error ? (
        <div className="studio-palette-empty is-error" role="alert">
          <strong>No pudimos preparar los colores.</strong>
          <p>{error}</p>
          {onRetry ? (
            <button type="button" className="btn" onClick={onRetry}>
              Reintentar
            </button>
          ) : null}
        </div>
      ) : loading ? (
        <div className="studio-palette-empty" role="status">
          <p>Preparando los colores de tu plantilla…</p>
          <div className="studio-palette-skeleton" aria-hidden="true">
            {SKELETON.map((index) => (
              <span key={index} />
            ))}
          </div>
        </div>
      ) : (
        <p className="studio-palette-empty" role="status">
          Todavía no hay colores para mostrar.
        </p>
      )}
    </section>
  )
}
