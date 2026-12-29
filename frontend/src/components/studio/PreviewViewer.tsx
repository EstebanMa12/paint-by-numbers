import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DragEvent, PointerEvent } from 'react'
import { pngDataUrl } from '../../utils/image'
import { formatMm, formatPaperLabel } from '../../utils/format'
import type { PaperFormat, PreviewResponse } from '../../types/api'
import { Icon } from '../Icon'
import { CompareSlider } from './CompareSlider'

export type ViewMode = 'compare' | 'simulated' | 'template'

type PreviewViewerProps = {
  originalUrl: string | null
  preview: PreviewResponse | null
  paperFormat: PaperFormat
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  zoom: number
  onZoomChange: (zoom: number) => void
  loading: boolean
  preparing: boolean
  previewError: string | null
  previewCanRetry?: boolean
  onRetryPreview?: () => void
  onDropFile: (file: File) => void
  showFaces?: boolean
  cropped?: boolean
}

const VIEW_MODES: ViewMode[] = ['compare', 'simulated', 'template']
const ZOOM_MIN = 0.5
const ZOOM_MAX = 4
const ZOOM_STEP = 0.25

function viewModeLabel(mode: ViewMode): string {
  switch (mode) {
    case 'compare':
      return 'Comparar'
    case 'simulated':
      return 'Simulación'
    case 'template':
      return 'Plantilla numerada'
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

function viewerSource(
  mode: ViewMode,
  originalUrl: string | null,
  preview: PreviewResponse | null,
): string | null {
  if (!preview) {
    return originalUrl
  }
  switch (mode) {
    case 'compare':
    case 'simulated':
      return pngDataUrl(preview.simulated_png_b64)
    case 'template':
      return pngDataUrl(preview.template_png_b64)
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

function clampZoom(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100))
}

export function PreviewViewer({
  originalUrl,
  preview,
  paperFormat,
  viewMode,
  onViewModeChange,
  zoom,
  onZoomChange,
  loading,
  preparing,
  previewError,
  previewCanRetry = false,
  onRetryPreview,
  onDropFile,
  showFaces = false,
  cropped = false,
}: PreviewViewerProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [originalRatio, setOriginalRatio] = useState<{ url: string; ratio: number } | null>(null)
  const [splitPct, setSplitPct] = useState(50)
  const [draggingFile, setDraggingFile] = useState(false)
  const panRef = useRef<{
    id: number
    x: number
    y: number
    left: number
    top: number
  } | null>(null)

  const src = viewerSource(viewMode, originalUrl, preview)
  const stats = preview?.stats ?? null

  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) {
      return
    }
    const update = () => {
      setStageSize({ width: stage.clientWidth, height: stage.clientHeight })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!originalUrl) {
      return
    }
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (!cancelled && image.naturalWidth && image.naturalHeight) {
        setOriginalRatio({
          url: originalUrl,
          ratio: image.naturalWidth / image.naturalHeight,
        })
      }
    }
    image.src = originalUrl
    return () => {
      cancelled = true
    }
  }, [originalUrl])

  const ratio = stats
    ? stats.width_mm / stats.height_mm
    : originalRatio && originalRatio.url === originalUrl
      ? originalRatio.ratio
      : 210 / 297

  const compact = stageSize.width < 520
  const frame = compact ? 6 : 12
  const topSpace = compact ? 64 : 80
  const bottomSpace = stageSize.width < 350 ? 100 : compact ? 60 : 72
  const sideSpace = compact ? 16 : 32
  const availableWidth = Math.max(80, stageSize.width - sideSpace * 2 - frame * 2)
  const availableHeight = Math.max(
    80,
    stageSize.height - topSpace - bottomSpace - frame * 2,
  )
  const fittedWidth = Math.min(availableWidth, availableHeight * ratio)
  const imageWidth = fittedWidth * zoom
  const imageHeight = imageWidth / ratio

  function changeZoom(next: number) {
    const stage = stageRef.current
    const value = clampZoom(next)
    if (!stage || value === zoom) {
      onZoomChange(value)
      return
    }
    const centerX = stage.scrollLeft + stage.clientWidth / 2
    const centerY = stage.scrollTop + stage.clientHeight / 2
    const oldWidth = stage.scrollWidth
    const oldHeight = stage.scrollHeight
    onZoomChange(value)
    window.requestAnimationFrame(() => {
      if (value === 1) {
        stage.scrollTo({ left: 0, top: 0 })
        return
      }
      stage.scrollLeft = (centerX / Math.max(1, oldWidth)) * stage.scrollWidth - stage.clientWidth / 2
      stage.scrollTop = (centerY / Math.max(1, oldHeight)) * stage.scrollHeight - stage.clientHeight / 2
    })
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    const stage = stageRef.current
    if (!stage || zoom <= 1 || event.pointerType === 'touch') {
      return
    }
    if (event.button !== 0) {
      return
    }
    if (event.target instanceof Element && event.target.closest('.compare-divider')) {
      return
    }
    panRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: stage.scrollLeft,
      top: stage.scrollTop,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // El arrastre continúa aunque no haya captura.
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const pan = panRef.current
    const stage = stageRef.current
    if (!pan || !stage || pan.id !== event.pointerId) {
      return
    }
    stage.scrollLeft = pan.left - (event.clientX - pan.x)
    stage.scrollTop = pan.top - (event.clientY - pan.y)
  }

  function handlePointerEnd() {
    panRef.current = null
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setDraggingFile(true)
    }
  }

  return (
    <section
      className={`studio-viewer${draggingFile ? ' is-dragging' : ''}`}
      aria-label="Visor de la plantilla"
      onDragOver={handleDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDraggingFile(false)
        }
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDraggingFile(false)
        const file = event.dataTransfer.files[0]
        if (file) {
          onDropFile(file)
        }
      }}
    >
      {preview ? (
        <div className="studio-view-switch" role="group" aria-label="Modo de vista">
          {VIEW_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={viewMode === mode}
              onClick={() => onViewModeChange(mode)}
            >
              {viewModeLabel(mode)}
            </button>
          ))}
        </div>
      ) : null}

      {previewError ? (
        <div className="studio-viewer-error" role="alert">
          <p className="error-banner">
            No se pudo actualizar la vista previa. {previewError}
          </p>
          {previewCanRetry && onRetryPreview ? (
            <button type="button" className="btn" onClick={onRetryPreview}>
              Reintentar
            </button>
          ) : null}
        </div>
      ) : null}

      <div
        ref={stageRef}
        className={`studio-stage${zoom > 1 ? ' is-zoomed' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        {src ? (
          <div
            className="studio-stage-inner"
            style={{
              padding: `${topSpace}px ${sideSpace}px ${bottomSpace}px`,
            }}
          >
            <div className="studio-artboard" style={{ padding: frame }}>
              <div
                className="studio-artboard-image"
                style={{
                  width: imageWidth,
                  height: imageHeight,
                  aspectRatio: stats
                    ? `${stats.width_mm} / ${stats.height_mm}`
                    : String(ratio),
                }}
              >
                {preview && originalUrl && viewMode === 'compare' ? (
                  <CompareSlider
                    originalUrl={originalUrl}
                    simulatedUrl={pngDataUrl(preview.simulated_png_b64)}
                    stats={preview.stats}
                    splitPct={splitPct}
                    onSplitChange={setSplitPct}
                    crop={cropped ? preview.analysis?.crop : null}
                  />
                ) : (
                  <img
                    className="studio-single-image"
                    src={src}
                    alt={
                      !preview
                        ? 'Original'
                        : viewMode === 'template'
                          ? 'Plantilla numerada'
                          : 'Simulación pintada'
                    }
                    draggable={false}
                  />
                )}
                {showFaces && preview?.analysis ? (
                  <svg
                    className="studio-face-overlay"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    {preview.analysis.faces.map((face, index) => (
                      <rect
                        key={index}
                        x={face.x * 100}
                        y={face.y * 100}
                        width={face.width * 100}
                        height={face.height * 100}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                  </svg>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="studio-stage-empty">
            <span className="studio-empty-icon">
              <Icon name="image" size={28} />
            </span>
            <h2>Convierte tu foto en una plantilla</h2>
            <p>Elegir foto en el panel o arrástrala aquí.</p>
          </div>
        )}
      </div>

      {stats ? (
        <div className="studio-dimensions tabular">
          {formatMm(stats.width_mm)} × {formatMm(stats.height_mm)} mm · {formatPaperLabel(paperFormat)}
        </div>
      ) : null}

      {loading || preparing ? (
        <p className="studio-loading" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          {preparing ? 'Preparando la foto…' : 'Actualizando vista…'}
        </p>
      ) : null}

      {src ? (
        <div className="zoom-pill studio-zoom" role="group" aria-label="Zoom">
          <button
            type="button"
            className="icon-btn"
            aria-label="Alejar"
            title="Alejar"
            onClick={() => changeZoom(zoom - ZOOM_STEP)}
            disabled={zoom <= ZOOM_MIN}
          >
            <Icon name="minus" />
          </button>
          <span className="studio-zoom-value tabular">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Acercar"
            title="Acercar"
            onClick={() => changeZoom(zoom + ZOOM_STEP)}
            disabled={zoom >= ZOOM_MAX}
          >
            <Icon name="plus" />
          </button>
          <span className="zoom-divider" aria-hidden="true" />
          <button type="button" className="zoom-fit" onClick={() => changeZoom(1)}>
            Ajustar
          </button>
        </div>
      ) : null}
    </section>
  )
}
