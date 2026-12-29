import { useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { PANEL_MAX, PANEL_MIN } from '../../hooks/useResizablePanels'
import type { PanelSide } from '../../hooks/useResizablePanels'
import { Icon } from '../Icon'

type PanelResizerProps = {
  side: PanelSide
  label: string
  controls: string
  width: number
  collapsed: boolean
  collapsible: boolean
  onResize: (width: number) => void
  onReset: () => void
  onToggle: () => void
}

const STEP = 16

export function PanelResizer({
  side,
  label,
  controls,
  width,
  collapsed,
  collapsible,
  onResize,
  onReset,
  onToggle,
}: PanelResizerProps) {
  const dragRef = useRef<{ id: number; x: number; width: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const direction = side === 'left' ? 1 : -1

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    dragRef.current = { id: event.pointerId, x: event.clientX, width }
    setDragging(true)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // El arrastre continúa aunque no haya captura.
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    onResize(drag.width + (event.clientX - drag.x) * direction)
  }

  function endDrag() {
    dragRef.current = null
    setDragging(false)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? STEP * 3 : STEP
    switch (event.key) {
      case 'ArrowLeft':
        onResize(width - step * direction)
        break
      case 'ArrowRight':
        onResize(width + step * direction)
        break
      case 'Home':
        onResize(PANEL_MIN)
        break
      case 'End':
        onResize(PANEL_MAX)
        break
      case 'Enter':
        onReset()
        break
      default:
        return
    }
    event.preventDefault()
  }

  const pointsLeft = (side === 'left') !== collapsed

  return (
    <div className={`panel-resizer is-${side}${dragging ? ' is-dragging' : ''}`}>
      {collapsed ? null : (
        <div
          className="panel-resizer-handle"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`Ancho del panel de ${label}`}
          aria-controls={controls}
          aria-valuemin={PANEL_MIN}
          aria-valuemax={PANEL_MAX}
          aria-valuenow={width}
          title="Arrastra para cambiar el ancho. Doble clic para restablecerlo."
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onDoubleClick={onReset}
          onKeyDown={handleKeyDown}
        />
      )}
      {collapsible ? (
        <button
          type="button"
          className={`panel-toggle${pointsLeft ? ' points-left' : ''}`}
          aria-expanded={!collapsed}
          aria-controls={controls}
          aria-label={`${collapsed ? 'Mostrar' : 'Ocultar'} panel de ${label}`}
          title={`${collapsed ? 'Mostrar' : 'Ocultar'} panel de ${label}`}
          onClick={onToggle}
        >
          <Icon name="chevron" size={14} />
        </button>
      ) : null}
    </div>
  )
}
