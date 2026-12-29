import { useState } from 'react'
import type { PaletteColor } from '../../types/api'
import { formatPct } from '../../utils/format'
import { Icon } from '../Icon'

export type ColorProgress = {
  painted: number
  total: number
}

type ColorDockProps = {
  palette: PaletteColor[]
  selectedColor: number | null
  progressByColor: Record<number, ColorProgress>
  onSelectColor: (colorIndex: number) => void
  onMarkColorComplete: () => void
  paintMode: boolean
  debug: boolean
}

function isComplete(progress: ColorProgress): boolean {
  return progress.total > 0 && progress.painted === progress.total
}

export function ColorDock({
  palette,
  selectedColor,
  progressByColor,
  onSelectColor,
  onMarkColorComplete,
  paintMode,
  debug,
}: ColorDockProps) {
  const [gridOpen, setGridOpen] = useState(false)
  const active = palette.find((color) => color.index === selectedColor) ?? null
  const activeProgress = active
    ? (progressByColor[active.index] ?? { painted: 0, total: 0 })
    : null

  return (
    <aside
      className={`color-dock${gridOpen ? ' is-grid-open' : ''}`}
      aria-label="Selector de colores"
    >
      <div className="color-dock-heading">
        <h2>Colores</h2>
        <span className="muted tabular">{palette.length}</span>
      </div>

      <div className="color-dock-active">
        {active ? (
          <div className="active-color">
            <span
              className="active-color-swatch"
              style={{ background: active.hex }}
              aria-hidden="true"
            />
            <span className="active-color-info tabular">
              #{active.index}
              {debug ? ` · ${active.hex.toUpperCase()}` : ''}
              {' · '}
              {formatPct(active.area_pct)}
            </span>
          </div>
        ) : (
          <div className="active-color muted">Elige un color</div>
        )}
        <button
          type="button"
          className="mark-color-btn"
          disabled={!active || (activeProgress !== null && isComplete(activeProgress))}
          onClick={onMarkColorComplete}
        >
          {activeProgress && isComplete(activeProgress) ? (
            <>
              <Icon name="check" size={13} />
              Color completado
            </>
          ) : (
            'Marcar color completo'
          )}
        </button>
        <button
          type="button"
          className="color-dock-grid-toggle"
          aria-expanded={gridOpen}
          aria-controls="color-dock-palette"
          onClick={() => setGridOpen((current) => !current)}
        >
          <Icon name="grid" size={16} />
          {gridOpen ? 'Ocultar cuadrícula' : 'Ver cuadrícula'}
        </button>
      </div>

      {activeProgress ? (
        <p className="color-dock-detail">
          <span className="tabular">
            {activeProgress.painted}/{activeProgress.total}
          </span>{' '}
          regiones pintadas con este color
        </p>
      ) : null}

      <nav
        id="color-dock-palette"
        className="color-dock-list"
        aria-label="Colores de la paleta"
      >
        {palette.map((color) => {
          const progress = progressByColor[color.index] ?? { painted: 0, total: 0 }
          const selected = selectedColor === color.index
          const complete = isComplete(progress)
          return (
            <button
              key={color.index}
              type="button"
              className={`color-chip${selected ? ' is-active' : ''}${complete ? ' is-complete' : ''}`}
              style={{ background: color.hex }}
              aria-pressed={selected}
              aria-label={
                debug
                  ? `Color ${color.index}, ${color.hex.toUpperCase()}, ${progress.painted} de ${progress.total} regiones${complete ? ', completado' : ''}`
                  : `Color ${color.index}, ${progress.painted} de ${progress.total} regiones${complete ? ', completado' : ''}`
              }
              title={
                debug
                  ? `#${color.index} · ${color.hex.toUpperCase()} · ${progress.painted}/${progress.total}`
                  : `#${color.index} · ${progress.painted}/${progress.total}`
              }
              onClick={() => {
                onSelectColor(color.index)
              }}
            >
              <span className="color-chip-number tabular">{color.index}</span>
              {complete ? (
                <span className="color-chip-check" aria-hidden="true">
                  <Icon name="check" size={10} />
                </span>
              ) : null}
            </button>
          )
        })}
      </nav>

      <p className="assistant-hint muted">
        {paintMode
          ? 'Toca una región para pintarla o despintarla. Arrastra o pellizca para mover el lienzo.'
          : 'Elige un color para resaltar sus regiones. Activa «Marcar avance» para ir pintando.'}
      </p>
    </aside>
  )
}
