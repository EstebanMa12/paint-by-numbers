import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import type { CropBox, ImageDimensions, Orientation, PaperFormat } from '../../types/api'
import {
  CROP_ZOOM_MAX,
  CROP_ZOOM_MIN,
  SAFE_BORDER_MM,
  cropCenter,
  cropFromZoom,
  ensureAspectCrop,
  maxCropForAspect,
  outputAspect,
  panCrop,
  zoomFromCrop,
} from '../../utils/crop'
import { paperSize } from '../../utils/recommendations'
import { isCanvasFormat } from '../../utils/studioModes'
import { Icon } from '../Icon'

type CropEditorProps = {
  originalUrl: string
  dimensions: ImageDimensions
  paperFormat: PaperFormat
  orientation: Orientation
  crop: CropBox | null
  onApply: (crop: CropBox) => void
  onClose: () => void
}

export function CropEditor({
  originalUrl,
  dimensions,
  paperFormat,
  orientation,
  crop,
  onApply,
  onClose,
}: CropEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerId: number
    x: number
    y: number
    crop: CropBox
  } | null>(null)

  const aspect = outputAspect(dimensions, paperFormat, orientation, crop)
  const [draft, setDraft] = useState(() => ensureAspectCrop(dimensions, crop, aspect))
  const zoom = zoomFromCrop(dimensions, aspect, draft)
  const [widthMm, heightMm] = paperSize(
    dimensions.width * draft.width,
    dimensions.height * draft.height,
    paperFormat,
    orientation,
  )
  const canvas = isCanvasFormat(paperFormat)
  const safeX = canvas ? (SAFE_BORDER_MM / widthMm) * 100 : 0
  const safeY = canvas ? (SAFE_BORDER_MM / heightMm) * 100 : 0

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) {
      return
    }
    const previousOverflow = document.body.style.overflow
    if (!dialog.open) {
      dialog.showModal()
    }
    document.body.style.overflow = 'hidden'
    return () => {
      if (dialog.open) {
        dialog.close()
      }
      document.body.style.overflow = previousOverflow
    }
  }, [])

  function applyZoom(nextZoom: number) {
    const center = cropCenter(draft)
    setDraft(cropFromZoom(dimensions, aspect, nextZoom, center.x, center.y))
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.pointerType === 'mouse') {
      return
    }
    event.preventDefault()
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      crop: draft,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // El arrastre continúa aunque no haya captura.
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    const frame = frameRef.current
    if (!drag || !frame || drag.pointerId !== event.pointerId) {
      return
    }
    const rect = frame.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      return
    }
    const deltaX = -((event.clientX - drag.x) / rect.width) * drag.crop.width
    const deltaY = -((event.clientY - drag.y) / rect.height) * drag.crop.height
    setDraft(panCrop(drag.crop, deltaX, deltaY))
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) {
      return
    }
    dragRef.current = null
  }

  return (
    <dialog
      ref={dialogRef}
      className="export-dialog crop-dialog"
      aria-labelledby="crop-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="crop-modal">
        <div className="export-header">
          <div>
            <h2 id="crop-title">Ajustar encuadre</h2>
            <p className="muted export-subtitle">
              Arrastra la foto y acércala para dejar lo más importante dentro.
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar encuadre"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="crop-body">
          <div
            ref={frameRef}
            className="crop-frame"
            style={
              {
                aspectRatio: `${aspect}`,
                '--crop-aspect': String(aspect),
              } as CSSProperties
            }
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
          >
            <img
              src={originalUrl}
              alt="Foto original para encuadrar"
              draggable={false}
              style={{
                width: `${100 / draft.width}%`,
                height: `${100 / draft.height}%`,
                left: `${(-draft.x / draft.width) * 100}%`,
                top: `${(-draft.y / draft.height) * 100}%`,
              }}
            />
            {canvas ? (
              <div
                className="crop-safe-border"
                style={{
                  inset: `${safeY}% ${safeX}%`,
                }}
                aria-hidden="true"
              />
            ) : null}
          </div>

          <div className="crop-controls">
            <label className="crop-zoom" htmlFor="crop-zoom">
              <span>Acercar</span>
              <input
                id="crop-zoom"
                type="range"
                min={CROP_ZOOM_MIN}
                max={CROP_ZOOM_MAX}
                step={0.01}
                value={zoom}
                onChange={(event) => applyZoom(Number(event.target.value))}
              />
              <span className="tabular">{Math.round(zoom * 100)} %</span>
            </label>
            {canvas ? (
              <p className="muted studio-small">
                Deja lo más importante dentro de la línea punteada para que no quede en el borde del lienzo.
              </p>
            ) : null}
            <div className="crop-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setDraft(maxCropForAspect(dimensions, aspect))}
              >
                Restablecer
              </button>
              <button type="button" className="btn" onClick={onClose}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onApply(draft)}
              >
                Aplicar encuadre
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  )
}
