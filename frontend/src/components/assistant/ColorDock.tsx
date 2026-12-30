import { useEffect, useRef, useState } from 'react'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import type { PaletteColor } from '../../types/api'
import { formatPct } from '../../utils/format'
import { Icon } from '../Icon'
import { PaletteFilters } from '../palette/PaletteFilters'
import { PaletteGrid } from '../palette/PaletteGrid'
import { PaletteLegend } from '../palette/PaletteLegend'
import { PaletteSwatch } from '../palette/PaletteSwatch'
import { filterPalette, type PaletteFilter } from '../palette/paletteModel'

export type ColorProgress = {
  painted: number
  total: number
}

type ColorDockProps = {
  palette: PaletteColor[]
  selectedColor: number | null
  progressByColor: Record<number, ColorProgress>
  completed: ReadonlySet<number>
  onSelectColor: (colorIndex: number) => void
  onMarkColorComplete: () => void
  onReset: () => void
  canReset: boolean
  paintMode: boolean
  debug: boolean
}

const EMPTY: ColorProgress = { painted: 0, total: 0 }

function emptyFilterMessage(filter: PaletteFilter): string {
  switch (filter) {
    case 'all':
      return 'Este cuadro no tiene colores.'
    case 'pending':
      return '¡Listo! Completaste todos los colores.'
    case 'completed':
      return 'Todavía no has completado ningún color.'
    default: {
      const exhaustive: never = filter
      return exhaustive
    }
  }
}

export function ColorDock({
  palette,
  selectedColor,
  progressByColor,
  completed,
  onSelectColor,
  onMarkColorComplete,
  onReset,
  canReset,
  paintMode,
  debug,
}: ColorDockProps) {
  const desktop = useMediaQuery('(min-width: 900px)')
  const [filter, setFilter] = useState<PaletteFilter>('all')
  const [gridOpen, setGridOpen] = useState(false)
  const [more, setMore] = useState({ left: false, right: false })
  const stripRef = useRef<HTMLUListElement>(null)

  const visible = filterPalette(palette, filter, completed)
  const active = palette.find((color) => color.index === selectedColor) ?? null
  const activeProgress = active ? (progressByColor[active.index] ?? EMPTY) : null
  const activeDone = active !== null && completed.has(active.index)
  const expanded = desktop || gridOpen

  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const update = () => {
      const left = strip.scrollLeft > 4
      const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 4
      setMore((current) => (current.left === left && current.right === right ? current : { left, right }))
    }
    update()
    strip.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(strip)
    return () => {
      strip.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [expanded, filter, visible.length])

  function describe(color: PaletteColor): string {
    const progress = progressByColor[color.index] ?? EMPTY
    const text = `${progress.painted} de ${progress.total} zonas`
    return debug ? `${text}, ${color.hex.toUpperCase()}` : text
  }

  function selectFromGrid(index: number) {
    onSelectColor(index)
    if (!desktop) setGridOpen(false)
  }

  const hint = paintMode
    ? 'Toca una zona para marcarla o desmarcarla.'
    : 'Activa «Marcar avance» para ir marcando zonas.'

  const markButton = (
    <button
      type="button"
      className="btn mark-color-btn"
      disabled={!active || activeDone || !activeProgress?.total}
      onClick={onMarkColorComplete}
    >
      <Icon name="check" size={15} />
      {activeDone ? 'Color completado' : 'Marcar todo el color'}
    </button>
  )

  return (
    <aside className={`color-dock${expanded ? ' is-expanded' : ''}`} aria-label="Selector de colores">
      {desktop ? (
        <div className="color-dock-heading">
          <h2>Colores</h2>
          <span className="color-dock-count tabular">{palette.length} colores</span>
        </div>
      ) : null}
      <PaletteFilters value={filter} onChange={setFilter} />

      <div className="color-dock-active">
        <p className="assistant-hint">
          <strong>{active ? `Color ${active.index} elegido` : 'Elige un color'}</strong>
          {debug && active ? (
            <span className="tabular"> · {active.hex.toUpperCase()} · {formatPct(active.area_pct)}</span>
          ) : null}
          <span className="muted"> · {hint}</span>
        </p>
        {desktop ? null : (
          <button
            type="button"
            className="color-dock-toggle"
            aria-expanded={gridOpen}
            aria-controls="color-dock-palette"
            onClick={() => setGridOpen((current) => !current)}
          >
            {gridOpen ? 'Ver menos' : `Ver todos (${visible.length})`}
          </button>
        )}
      </div>

      {desktop ? markButton : null}

      <div id="color-dock-palette" className="color-dock-palette">
        {visible.length === 0 ? (
          <p className="color-dock-empty" role="status">
            {emptyFilterMessage(filter)}
          </p>
        ) : expanded ? (
          <PaletteGrid
            colors={visible}
            selected={selectedColor}
            completed={completed}
            onSelect={selectFromGrid}
            describe={describe}
          />
        ) : (
          <div className={`color-strip-wrap${more.left ? ' has-left' : ''}${more.right ? ' has-right' : ''}`}>
            <ul ref={stripRef} className="color-strip" aria-label="Colores de la paleta">
              {visible.map((color) => (
                <li key={color.index}>
                  <PaletteSwatch
                    color={color}
                    selected={color.index === selectedColor}
                    completed={completed.has(color.index)}
                    onSelect={onSelectColor}
                    description={describe(color)}
                  />
                </li>
              ))}
            </ul>
            {more.right ? (
              <span className="color-strip-more" aria-hidden="true">
                <Icon name="chevron" size={16} />
              </span>
            ) : null}
          </div>
        )}
      </div>

      {expanded ? (
        <div className="color-dock-footer">
          {desktop ? null : markButton}
          <PaletteLegend />
          <button type="button" className="btn btn-ghost assistant-reset" disabled={!canReset} onClick={onReset}>
            <Icon name="reset" size={15} />
            Reiniciar avance
          </button>
        </div>
      ) : null}
    </aside>
  )
}
