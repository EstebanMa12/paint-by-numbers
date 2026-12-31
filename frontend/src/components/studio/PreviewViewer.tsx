import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DragEvent, PointerEvent, ReactNode } from 'react'
import { pngDataUrl } from '../../utils/image'
import { formatMm, formatPaperLabel } from '../../utils/format'
import { isCanvasFormat } from '../../utils/studioModes'
import type { PaletteColor, PaperFormat, PreviewResponse } from '../../types/api'
import { Icon } from '../Icon'
import { CompareSlider } from './CompareSlider'
import { TemplateHighlight } from './TemplateHighlight'
import '../../styles/kit.css'

export type ViewMode = 'compare' | 'simulated' | 'template'

type PreviewViewerProps = {
  originalUrl: string | null
  preview: PreviewResponse | null
  paperFormat: PaperFormat
  viewMode: ViewMode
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
  debug?: boolean
  notices?: ReactNode
  highlight?: PaletteColor | null
  toolbar?: ReactNode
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
      return 'Plantilla'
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

export function ViewSwitch({
  value,
  onChange,
}: {
  value: ViewMode
  onChange: (mode: ViewMode) => void
}) {
  return (
    <div className="studio-view-switch" role="group" aria-label="Vista de la obra">
      {VIEW_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
        >
          {viewModeLabel(mode)}
        </button>
      ))}
    </div>
  )
}

type Mockup = 'paper' | 'canvas'

function frameInsets(mockup: Mockup | null, compact: boolean): { molding: number; mat: number } {
  switch (mockup) {
    case null:
      return { molding: 0, mat: compact ? 6 : 12 }
    case 'paper':
      return compact ? { molding: 8, mat: 14 } : { molding: 14, mat: 28 }
    case 'canvas':
      return { molding: 0, mat: 0 }
    default: {
      const exhaustive: never = mockup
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
  debug = false,
  notices,
  highlight = null,
  toolbar,
}: PreviewViewerProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [originalRatio, setOriginalRatio] = useState<{ url: string; ratio: number } | null>(null)
  const [splitPct, setSplitPct] = useState(50)
  const [draggingFile, setDraggingFile] = useState(false)
  const [framed, setFramed] = useState(false)
  const panRef = useRef<{
    id: number
    x: number
    y: number
    left: number
    top: number
  } | null>(null)

  const src = viewerSource(viewMode, originalUrl, preview)
  const stats = preview?.stats ?? null
  const highlighted = viewMode === 'template' && preview && !loading && !preparing ? highlight : null
  const showToolbar = viewMode === 'template' && preview !== null && !previewError && Boolean(toolbar)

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
  const onCanvas = isCanvasFormat(paperFormat)
  const canFrame = viewMode === 'simulated' && preview !== null && !previewError
  const mockup: Mockup | null = canFrame && framed ? (onCanvas ? 'canvas' : 'paper') : null
  const { molding, mat: frame } = frameInsets(mockup, compact)
  const wall = mockup ? (compact ? 8 : 20) : 0
  const topSpace = (compact ? 12 : 24) + wall
  const bottomSpace = (compact ? 64 : 76) + wall
  const sideSpace = (compact ? 16 : 32) + wall
  const availableWidth = Math.max(80, stageSize.width - (sideSpace + frame + molding) * 2)
  const availableHeight = Math.max(
    80,
    stageSize.height - topSpace - bottomSpace - (frame + molding) * 2,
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
      aria-label="Vista previa de tu obra"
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
      {previewError ? null : notices}
      {showToolbar ? toolbar : null}

      {previewError ? (
        <div className="studio-viewer-error" role="alert">
          <p className="error-banner">
            {previewError}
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
        className={`studio-stage${zoom > 1 ? ' is-zoomed' : ''}${mockup ? ' is-wall' : ''}`}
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
            <div
              className={`studio-artboard${mockup ? ` is-mockup-${mockup}` : ''}`}
              style={{ padding: frame, borderWidth: molding }}
            >
              <div
                className={`studio-artboard-image${mockup === 'canvas' ? ' kit-canvas is-framed' : ''}`}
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
                    className={mockup === 'canvas' ? 'kit-canvas-sim' : 'studio-single-image'}
                    src={src}
                    alt={
                      !preview
                        ? 'Foto original'
                        : viewMode === 'template'
                          ? 'Plantilla numerada'
                          : mockup === 'canvas'
                            ? 'Así se vería tu lienzo colgado'
                            : mockup === 'paper'
                              ? 'Así se vería tu obra enmarcada'
                              : 'Así se verá pintado'
                    }
                    draggable={false}
                  />
                )}
                {highlighted && preview ? (
                  <TemplateHighlight
                    simulatedB64={preview.flat_png_b64 ?? preview.simulated_png_b64}
                    color={highlighted}
                  />
                ) : null}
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
        ) : null}
      </div>


      {loading || preparing ? (
        <p className="studio-loading" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          {preparing ? 'Preparando tu foto…' : 'Preparando la vista previa…'}
        </p>
      ) : null}

      {src ? (
        <div className="zoom-pill studio-zoom" role="group" aria-label="Acercamiento">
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
          <span className="studio-zoom-value tabular">{Math.round(zoom * 100)} %</span>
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
          {canFrame ? (
            <>
              <span className="zoom-divider" aria-hidden="true" />
              <button
                type="button"
                className="zoom-fit studio-frame-toggle"
                aria-pressed={framed}
                title={onCanvas ? 'Ver el lienzo colgado en la pared' : 'Ver la obra enmarcada en la pared'}
                onClick={() => {
                  setFramed(!framed)
                  changeZoom(1)
                }}
              >
                <Icon name="frame" size={15} />
                {onCanvas ? 'En la pared' : 'Enmarcada'}
              </button>
            </>
          ) : null}
          {highlighted ? (
            <>
              <span className="zoom-divider" aria-hidden="true" />
              <span className="studio-highlight-status" role="status">
                <span className="studio-highlight-dot" aria-hidden="true" />
                Resaltando color {highlighted.index}
              </span>
            </>
          ) : stats && (!compact || (debug && !canFrame)) ? (
            <>
              <span className="zoom-divider" aria-hidden="true" />
              <span className="studio-dimensions tabular">
                {debug
                  ? `${formatMm(stats.width_mm)} × ${formatMm(stats.height_mm)} mm`
                  : `${onCanvas ? 'Lienzo' : 'Papel'} ${formatPaperLabel(paperFormat)}`}
              </span>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
