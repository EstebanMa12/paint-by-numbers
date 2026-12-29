import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ApiRequestError,
  getErrorDetail,
  getProject,
  isAbortError,
  isConnectionError,
} from '../api/client'
import { Icon } from '../components/Icon'
import { formatMm, formatPaperLabel } from '../utils/format'
import { ColorDock, type ColorProgress } from '../components/assistant/ColorDock'
import { FinishedPainting } from '../components/assistant/FinishedPainting'
import { PaintCanvas } from '../components/assistant/PaintCanvas'
import { ProgressBar } from '../components/assistant/ProgressBar'
import { ZoomControls } from '../components/assistant/ZoomControls'
import { useDebugMode } from '../hooks/useDebugMode'
import { usePaintProgress } from '../hooks/usePaintProgress'
import { useSvgViewport } from '../hooks/useSvgViewport'
import type { ProjectPayload } from '../types/api'
import '../styles/assistant.css'

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error'

function colorProgressMap(
  project: ProjectPayload,
  paintedIds: Set<number>,
): Record<number, ColorProgress> {
  const progress: Record<number, ColorProgress> = {}
  for (const color of project.palette) {
    progress[color.index] = { painted: 0, total: 0 }
  }
  for (const region of project.regions) {
    const current = progress[region.color_index] ?? { painted: 0, total: 0 }
    current.total += 1
    if (paintedIds.has(region.id)) {
      current.painted += 1
    }
    progress[region.color_index] = current
  }
  return progress
}

export function AssistantPage() {
  const { id } = useParams()
  const [requestId, setRequestId] = useState(id)
  const [project, setProject] = useState<ProjectPayload | null>(null)
  const [loadStatus, setLoadStatus] = useState<LoadStatus>(id ? 'loading' : 'not-found')
  const [errorDetail, setErrorDetail] = useState(id ? '' : 'Proyecto no encontrado.')
  const [loadCanRetry, setLoadCanRetry] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [selectedColor, setSelectedColor] = useState<number | null>(null)
  const [paintMode, setPaintMode] = useState(false)
  const [editingFinished, setEditingFinished] = useState(false)

  if (id !== requestId) {
    setRequestId(id)
    setProject(null)
    setSelectedColor(null)
    setPaintMode(false)
    setEditingFinished(false)
    if (!id) {
      setLoadStatus('not-found')
      setErrorDetail('Proyecto no encontrado.')
      setLoadCanRetry(false)
    } else {
      setLoadStatus('loading')
      setErrorDetail('')
      setLoadCanRetry(false)
    }
  }

  const { paintedIds, toggleRegion, markRegions, resetProgress } = usePaintProgress(id)
  const { debug } = useDebugMode()
  const isCompleted =
    project !== null &&
    project.regions.length > 0 &&
    project.regions.every((region) => paintedIds.has(region.id))

  const {
    containerRef,
    viewport,
    fit,
    zoomIn,
    zoomOut,
    isTapGesture,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  } = useSvgViewport(
    project?.width_mm ?? 0,
    project?.height_mm ?? 0,
    loadStatus === 'ready' && project !== null,
    isCompleted && !editingFinished,
  )

  useEffect(() => {
    if (!id) {
      return
    }

    const controller = new AbortController()

    getProject(id, controller.signal)
      .then((payload) => {
        setProject(payload)
        setSelectedColor(payload.palette[0]?.index ?? null)
        setLoadStatus('ready')
        setLoadCanRetry(false)
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) {
          return
        }
        if (error instanceof ApiRequestError && error.status === 404) {
          setLoadStatus('not-found')
          setErrorDetail('Proyecto no encontrado.')
          setLoadCanRetry(false)
          return
        }
        setLoadStatus('error')
        setErrorDetail(getErrorDetail(error))
        setLoadCanRetry(isConnectionError(error))
      })

    return () => {
      controller.abort()
    }
  }, [id, loadAttempt])

  const progressByColor = useMemo(() => {
    if (!project) {
      return {}
    }
    return colorProgressMap(project, paintedIds)
  }, [project, paintedIds])

  const paintedCount = useMemo(() => {
    if (!project) {
      return 0
    }
    return project.regions.reduce(
      (count, region) => count + (paintedIds.has(region.id) ? 1 : 0),
      0,
    )
  }, [project, paintedIds])

  const completed =
    project !== null && project.regions.length > 0 && paintedCount === project.regions.length
  const finished = completed && !editingFinished

  if (editingFinished && !completed) {
    setEditingFinished(false)
  }

  const handleSelectColor = (colorIndex: number) => {
    setSelectedColor((current) => (current === colorIndex ? null : colorIndex))
  }

  const handleMarkColorComplete = () => {
    if (!project || selectedColor === null) {
      return
    }
    const ids = project.regions
      .filter((region) => region.color_index === selectedColor)
      .map((region) => region.id)
    markRegions(ids)
  }

  const handleReset = () => {
    const confirmed = window.confirm(
      '¿Seguro que quieres reiniciar el avance de este proyecto?',
    )
    if (confirmed) {
      resetProgress()
    }
  }

  const renderBody = () => {
    switch (loadStatus) {
      case 'loading':
        return <p className="assistant-status">Cargando proyecto…</p>
      case 'not-found':
        return <p className="assistant-status error-banner">{errorDetail}</p>
      case 'error':
        return (
          <div className="assistant-status assistant-error">
            <p className="error-banner" role="alert">
              {errorDetail}
            </p>
            {loadCanRetry ? (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setLoadStatus('loading')
                  setErrorDetail('')
                  setLoadCanRetry(false)
                  setLoadAttempt((count) => count + 1)
                }}
              >
                Reintentar
              </button>
            ) : null}
          </div>
        )
      case 'ready':
        if (!project) {
          return <p className="assistant-status">Cargando proyecto…</p>
        }
        return (
          <>
            <div className="assistant-stage">
              <div className={`assistant-canvas-wrap${finished ? ' is-finished' : ''}`}>
                <PaintCanvas
                  project={project}
                  selectedColor={selectedColor}
                  paintedIds={paintedIds}
                  paintMode={paintMode}
                  finished={finished}
                  viewport={viewport}
                  containerRef={containerRef}
                  isTapGesture={isTapGesture}
                  onToggleRegion={toggleRegion}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerCancel}
                />
                <ZoomControls onZoomIn={zoomIn} onZoomOut={zoomOut} onFit={fit} />
              </div>
              {finished ? (
                <FinishedPainting
                  project={project}
                  debug={debug}
                  onEdit={() => {
                    setEditingFinished(true)
                    setPaintMode(true)
                  }}
                />
              ) : (
                <ColorDock
                  palette={project.palette}
                  selectedColor={selectedColor}
                  progressByColor={progressByColor}
                  onSelectColor={handleSelectColor}
                  onMarkColorComplete={handleMarkColorComplete}
                  paintMode={paintMode}
                  debug={debug}
                />
              )}
            </div>
          </>
        )
      default: {
        const exhaustive: never = loadStatus
        return exhaustive
      }
    }
  }

  return (
    <main className="assistant-page">
      <header className="assistant-header">
        <Link
          className="icon-btn assistant-back"
          to="/"
          aria-label="Volver al estudio"
          title="Volver al estudio"
        >
          <Icon name="back" size={18} />
        </Link>
        <div className="assistant-title">
          <h1>
            {project ? (
              <>
                {formatPaperLabel(project.paper_format)}
                <span className="assistant-title-colors">
                  {' '}· {project.palette.length} colores
                </span>
              </>
            ) : (
              'Paint by Numbers'
            )}
          </h1>
          {project ? (
            <span className="assistant-dimensions tabular">
              {formatMm(project.width_mm)} × {formatMm(project.height_mm)} mm
            </span>
          ) : null}
        </div>
        {project ? (
          <>
            <ProgressBar
              paintedCount={paintedCount}
              totalCount={project.regions.length}
            />
            <div className="assistant-actions">
              {completed && editingFinished ? (
                <button
                  type="button"
                  className="paint-toggle"
                  onClick={() => setEditingFinished(false)}
                >
                  Ver pintura terminada
                </button>
              ) : null}
              {!completed ? (
                <button
                  type="button"
                  className="paint-toggle"
                  aria-pressed={paintMode}
                  onClick={() => setPaintMode((current) => !current)}
                >
                  <span className="paint-toggle-dot" aria-hidden="true" />
                  Marcar avance
                </button>
              ) : null}
              <button
                type="button"
                className="icon-btn assistant-reset"
                onClick={handleReset}
                aria-label="Reiniciar avance"
                title="Reiniciar avance"
              >
                <Icon name="reset" size={16} />
              </button>
            </div>
          </>
        ) : null}
      </header>
      {renderBody()}
    </main>
  )
}
