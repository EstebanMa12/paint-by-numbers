import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { CropBox, PipelineStats } from '../../types/api'
import { cropImageStyle } from '../../utils/crop'
import { Icon } from '../Icon'

type CompareSliderProps = {
  originalUrl: string
  simulatedUrl: string
  stats: PipelineStats
  splitPct: number
  onSplitChange: (value: number) => void
  crop?: CropBox | null
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value))
}

export function CompareSlider({
  originalUrl,
  simulatedUrl,
  stats,
  splitPct,
  onSplitChange,
  crop = null,
}: CompareSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; offset: number } | null>(null)

  function updateFromPointer(clientX: number, offset: number) {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) {
      return
    }
    onSplitChange(clamp(((clientX - offset - rect.left) / rect.width) * 100))
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }
    if (dragRef.current) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) {
      return
    }
    const dividerX = rect.left + (rect.width * splitPct) / 100
    dragRef.current = {
      pointerId: event.pointerId,
      offset: event.clientX - dividerX,
    }
    event.currentTarget.focus({ preventScroll: true })
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // La captura puede fallar con punteros sintéticos.
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }
    event.stopPropagation()
    updateFromPointer(event.clientX, drag.offset)
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) {
      return
    }
    event.stopPropagation()
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 10 : 2
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = splitPct - step
        break
      case 'ArrowRight':
      case 'ArrowUp':
        next = splitPct + step
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = 100
        break
      default:
        return
    }
    event.preventDefault()
    onSplitChange(clamp(next))
  }

  return (
    <div
      ref={containerRef}
      className="compare-view"
      style={{ aspectRatio: `${stats.width_mm} / ${stats.height_mm}` }}
    >
      <div className="compare-layers">
        <img src={simulatedUrl} alt="Así se verá pintado" draggable={false} />
        {crop ? (
          <div
            className="compare-original-cropped"
            role="img"
            aria-label="Foto original"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            <img src={originalUrl} alt="" draggable={false} style={cropImageStyle(crop)} />
          </div>
        ) : (
          <img
            className="compare-original"
            src={originalUrl}
            alt="Foto original"
            draggable={false}
            style={{
              objectFit: 'cover',
              objectPosition: 'center',
              clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
            }}
          />
        )}
      </div>
      <span className="compare-label compare-label-left">Foto original</span>
      <span className="compare-label compare-label-right">Así se verá</span>
      <div
        className="compare-divider"
        style={{ left: `${splitPct}%` }}
        role="slider"
        tabIndex={0}
        aria-label="Comparar la foto original con la simulación"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(splitPct)}
        aria-valuetext={`${Math.round(splitPct)} % de la foto original`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={() => {
          dragRef.current = null
        }}
        onKeyDown={handleKeyDown}
      >
        <span className="compare-line" />
        <span className="compare-handle">
          <Icon name="compare" size={18} />
        </span>
      </div>
    </div>
  )
}
