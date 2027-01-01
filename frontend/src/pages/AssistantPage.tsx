import { useEffect, useMemo, useRef, useState } from 'react'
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
import { completedColors } from '../components/palette/paletteModel'
import { useDebugMode } from '../hooks/useDebugMode'
import { useOnline } from '../hooks/useOnline'
import { usePaintProgress } from '../hooks/usePaintProgress'
import { useSvgViewport } from '../hooks/useSvgViewport'
import type { ProjectPayload } from '../types/api'
import { formatDetailScale, typicalLabelMm } from '../utils/labelMetrics'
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
  const [highContrast, setHighContrast] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)
  const noticeTimer = useRef<number | null>(null)
  const online = useOnline()

  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]')
    const created = meta === null
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'robots')
      document.head.appendChild(meta)
    }
    const previous = meta.getAttribute('content')
    meta.setAttribute('content', 'noindex, nofollow')
    return () => {
      if (created) {
        meta.remove()
        return
      }
      if (previous) {
        meta.setAttribute('content', previous)
      }
    }
  }, [])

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

  const { paintedIds, canUndo, saveFailed, toggleRegion, markRegions, resetProgress, undo } =
    usePaintProgress(id)
  const { debug } = useDebugMode()
  const isCompleted =
    project !== null &&
    project.regions.length > 0 &&
    project.regions.every((region) => paintedIds.has(region.id))

  const labelMm = useMemo(
    () =>
      project
        ? typicalLabelMm(
            project.regions.map((region) => region.label_radius),
            formatDetailScale(project.width_mm, project.height_mm),
          )
        : 0,
    [project],
  )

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
    labelMm,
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

  const doneColors = useMemo(
    () => (project ? completedColors(project.regions, paintedIds) : new Set<number>()),
    [project, paintedIds],
  )

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    },
    [],
  )

  function showSaved() {
    setSavedNotice(true)
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setSavedNotice(false), 2200)
  }

  function handleToggleRegion(regionId: number) {
    toggleRegion(regionId)
    showSaved()
  }

  function handleUndo() {
    undo()
    showSaved()
  }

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
    showSaved()
  }

  const handleReset = () => {
    const confirmed = window.confirm(
      '¿Seguro que quieres reiniciar el avance de este proyecto?',
    )
    if (confirmed) {
      resetProgress()
      showSaved()
    }
  }

  const status = saveFailed ? (
    <p className="save-status is-error">
      <Icon name="info" size={15} />
      No pudimos guardar el avance en este dispositivo
    </p>
  ) : !online ? (
    <p className="save-status is-offline">
      <Icon name="offline" size={15} />
      Sin conexión · tu avance sigue guardado aquí
    </p>
  ) : savedNotice ? (
    <p className="save-status">
      <Icon name="checkCircle" size={15} />
      Avance guardado
    </p>
  ) : null

  const renderBody = () => {
    switch (loadStatus) {
      case 'loading':
        return <p className="assistant-status" role="status">Cargando tu cuadro…</p>
      case 'not-found':
        return (
          <div className="assistant-status assistant-error">
            <h2>No encontramos este cuadro</h2>
            <p className="muted">Puede que el enlace esté incompleto o que el proyecto se haya borrado.</p>
            <Link className="btn btn-primary" to="/">
              Ir al estudio
            </Link>
          </div>
        )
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
          return <p className="assistant-status" role="status">Cargando tu cuadro…</p>
        }
        return (
          <div className="assistant-stage">
            <div className={`assistant-canvas-wrap${finished ? ' is-finished' : ''}`}>
              <PaintCanvas
                project={project}
                selectedColor={selectedColor}
                paintedIds={paintedIds}
                paintMode={paintMode}
                finished={finished}
                highContrast={highContrast}
                viewport={viewport}
                containerRef={containerRef}
                isTapGesture={isTapGesture}
                onToggleRegion={handleToggleRegion}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
              />
              <div className="assistant-overlay">
                <div role="status" aria-live="polite">
                  {status}
                </div>
                {canUndo && !finished ? (
                  <button type="button" className="assistant-undo" onClick={handleUndo}>
                    <Icon name="undo" size={16} />
                    Deshacer
                  </button>
                ) : null}
              </div>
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
                completed={doneColors}
                onSelectColor={handleSelectColor}
                onMarkColorComplete={handleMarkColorComplete}
                onReset={handleReset}
                canReset={paintedCount > 0}
                paintMode={paintMode}
                debug={debug}
              />
            )}
          </div>
        )
      default: {
        const exhaustive: never = loadStatus
        return exhaustive
      }
    }
  }

  return (
    <main className={`assistant-page${highContrast ? ' is-high-contrast' : ''}`}>
      <header className="assistant-header">
        <div className="assistant-bar">
          <Link
            className="icon-btn assistant-back"
            to="/"
            aria-label="Volver al estudio"
            title="Volver al estudio"
          >
            <Icon name="arrowLeft" size={20} />
          </Link>
          <div className="assistant-title">
            <h1>{project ? 'Tu cuadro' : 'Paint by Numbers'}</h1>
            {project ? (
              <span className="assistant-subtitle">
                {formatPaperLabel(project.paper_format)} · {project.palette.length} colores
                {debug ? (
                  <span className="tabular">
                    {' '}· {formatMm(project.width_mm)} × {formatMm(project.height_mm)} mm
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
          {project ? (
            <div className="assistant-actions">
              {finished ? null : (
                <button
                  type="button"
                  className="contrast-toggle"
                  aria-pressed={highContrast}
                  aria-label="Alto contraste"
                  title="Alto contraste"
                  onClick={() => setHighContrast((current) => !current)}
                >
                  <Icon name="contrast" size={20} />
                  <span className="contrast-label">Alto contraste</span>
                </button>
              )}
              {completed && editingFinished ? (
                <button
                  type="button"
                  className="paint-toggle"
                  onClick={() => setEditingFinished(false)}
                >
                  Ver pintura
                </button>
              ) : null}
              {!completed ? (
                <button
                  type="button"
                  className="paint-toggle"
                  aria-pressed={paintMode}
                  onClick={() => setPaintMode((current) => !current)}
                >
                  <span className="paint-toggle-mark" aria-hidden="true">
                    {paintMode ? <Icon name="check" size={12} /> : null}
                  </span>
                  Marcar avance
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {project ? (
          <ProgressBar
            paintedCount={paintedCount}
            totalCount={project.regions.length}
            completedColors={doneColors.size}
            totalColors={project.palette.length}
            activeColor={finished ? null : selectedColor}
            activeProgress={selectedColor !== null ? (progressByColor[selectedColor] ?? null) : null}
          />
        ) : null}
      </header>
      {renderBody()}
    </main>
  )
}
