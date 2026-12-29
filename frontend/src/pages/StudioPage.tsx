import { useEffect, useRef, useState } from 'react'
import { generateProject, getErrorDetail, isConnectionError } from '../api/client'
import { BrandMark, Icon } from '../components/Icon'
import { CropEditor } from '../components/studio/CropEditor'
import { GenerateResult } from '../components/studio/GenerateResult'
import { ImageDropzone } from '../components/studio/ImageDropzone'
import { KitOrderForm } from '../components/studio/KitOrderForm'
import { KitSummary } from '../components/studio/KitSummary'
import { PalettePanel } from '../components/studio/PalettePanel'
import { PreviewViewer } from '../components/studio/PreviewViewer'
import type { ViewMode } from '../components/studio/PreviewViewer'
import { Recommendations } from '../components/studio/Recommendations'
import { StudioControls } from '../components/studio/StudioControls'
import { useDebugMode } from '../hooks/useDebugMode'
import { useDebouncedPreview } from '../hooks/useDebouncedPreview'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useObjectUrl } from '../hooks/useObjectUrl'
import type {
  CanvasFormat,
  CropBox,
  GenerateResponse,
  ImageDimensions,
  KitFinish,
  StudioParams,
} from '../types/api'
import { outputAspect, refitCropToAspect } from '../utils/crop'
import { formatMs } from '../utils/format'
import { isAcceptedImage, makePreviewFile, readImageDimensions } from '../utils/image'
import { effectiveCrop } from '../utils/recommendations'
import {
  DEFAULT_STUDIO_SESSION,
  activeMemory,
  activeModeId,
  allowedKitFinish,
  clearAllCrops,
  deriveStudioParams,
  isCanvasFormat,
  patchActiveMemory,
  studioParamsEqual,
} from '../utils/studioModes'
import type { DigitalSupport, StudioOutput, StudioSession } from '../utils/studioModes'
import '../styles/studio.css'
import '../styles/recommendations.css'

type GenerateStatus = 'idle' | 'loading' | 'ready' | 'error'

type ExportEntry = {
  result: GenerateResponse
  file: File
  params: StudioParams
}

function canvasFormatOf(format: StudioParams['paper_format']): CanvasFormat {
  if (format === '60x75') return '60x75'
  return '40x50'
}

export function StudioPage() {
  const [originalFile, setOriginalFile] = useState<File | null>(null)
  const [previewFile, setPreviewFile] = useState<File | null>(null)
  const [previewCropApplied, setPreviewCropApplied] = useState(false)
  const [dimensions, setDimensions] = useState<ImageDimensions | null>(null)
  const [showFaces, setShowFaces] = useState(false)
  const [session, setSession] = useState<StudioSession>(DEFAULT_STUDIO_SESSION)
  const [viewMode, setViewMode] = useState<ViewMode>('compare')
  const [zoom, setZoom] = useState(1)
  const [generateStatus, setGenerateStatus] = useState<GenerateStatus>('idle')
  const [exportEntry, setExportEntry] = useState<ExportEntry | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [preparingPreview, setPreparingPreview] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [generateCanRetry, setGenerateCanRetry] = useState(false)
  const [cropEditorOpen, setCropEditorOpen] = useState(false)
  const [kitSummaryOpen, setKitSummaryOpen] = useState(false)
  const [kitOrderOpen, setKitOrderOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const mobile = useMediaQuery('(max-width: 980px)')
  const acceptIdRef = useRef(0)
  const generateControllerRef = useRef<AbortController | null>(null)
  const derivedParams = deriveStudioParams(session)
  const [params, setStableParams] = useState(derivedParams)
  if (!studioParamsEqual(params, derivedParams)) {
    setStableParams(derivedParams)
  }
  const mode = activeModeId(session)
  const kit = session.output === 'kit'

  const originalUrl = useObjectUrl(originalFile)
  const { debug, technicalData, setTechnicalData } = useDebugMode()
  const { preview, previewStatus, previewError, previewCanRetry, retryPreview } =
    useDebouncedPreview(previewFile, params, previewCropApplied)

  useEffect(() => {
    return () => {
      generateControllerRef.current?.abort()
    }
  }, [])

  if (!mobile && settingsOpen) {
    setSettingsOpen(false)
  }

  useEffect(() => {
    if (!settingsOpen) {
      return
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSettingsOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [settingsOpen])

  async function rebuildPreview(crop: CropBox | null) {
    if (!originalFile) return
    const acceptId = acceptIdRef.current + 1
    acceptIdRef.current = acceptId
    setPreparingPreview(true)
    try {
      const prepared = await makePreviewFile(originalFile, crop)
      if (acceptId !== acceptIdRef.current) return
      setPreviewFile(prepared.file)
      setPreviewCropApplied(prepared.cropApplied)
      setZoom(1)
    } finally {
      if (acceptId === acceptIdRef.current) {
        setPreparingPreview(false)
      }
    }
  }

  async function handleFile(file: File) {
    const acceptId = acceptIdRef.current + 1
    acceptIdRef.current = acceptId
    generateControllerRef.current?.abort()
    generateControllerRef.current = null
    setFileError(null)
    setOriginalFile(file)
    setPreviewFile(null)
    setPreviewCropApplied(false)
    setDimensions(null)
    setShowFaces(false)
    setSession((current) => clearAllCrops(current))
    setExportEntry(null)
    setExportOpen(false)
    setGenerateStatus('idle')
    setGenerateError(null)
    setGenerateCanRetry(false)
    setViewMode('compare')
    setZoom(1)
    setCropEditorOpen(false)
    setKitSummaryOpen(false)
    setKitOrderOpen(false)
    setPreparingPreview(true)

    try {
      const [lightCopy, size] = await Promise.all([
        makePreviewFile(file),
        readImageDimensions(file),
      ])
      if (acceptId !== acceptIdRef.current) {
        return
      }
      setPreviewFile(lightCopy.file)
      setDimensions(size)
    } finally {
      if (acceptId === acceptIdRef.current) {
        setPreparingPreview(false)
      }
    }
  }

  function alignedCrop(
    crop: CropBox | null,
    paperFormat: StudioParams['paper_format'],
    orientation: StudioParams['orientation'],
  ): CropBox | null {
    if (!crop || !dimensions) return crop
    const aspect = outputAspect(dimensions, paperFormat, orientation, crop)
    return refitCropToAspect(dimensions, crop, aspect)
  }

  function withCanvasMemory(
    sessionState: StudioSession,
    mode: 'digital-canvas' | 'kit',
  ): StudioSession {
    const memory = mode === 'kit' ? sessionState.kit : sessionState.digitalCanvas
    const paper_format = isCanvasFormat(memory.paper_format)
      ? memory.paper_format
      : '40x50'
    const crop = alignedCrop(memory.crop, paper_format, memory.orientation)
    const nextMemory = { ...memory, paper_format, crop }
    if (mode === 'kit') {
      return {
        ...sessionState,
        kit: nextMemory,
        kitFinish: allowedKitFinish(paper_format, sessionState.kitFinish),
      }
    }
    return { ...sessionState, digitalCanvas: nextMemory }
  }

  async function changeCrop(crop: CropBox | null) {
    if (!originalFile) return
    const nextCrop = alignedCrop(crop, params.paper_format, params.orientation)
    setSession((current) => patchActiveMemory(current, { crop: nextCrop }))
    await rebuildPreview(nextCrop)
  }

  async function switchOutput(output: StudioOutput) {
    if (output === session.output) return
    let next: StudioSession = { ...session, output }
    if (output === 'kit') {
      next = withCanvasMemory(next, 'kit')
    } else if (next.digitalSupport === 'canvas') {
      next = withCanvasMemory(next, 'digital-canvas')
    }
    setSession(next)
    setKitSummaryOpen(false)
    setKitOrderOpen(false)
    setExportOpen(false)
    await rebuildPreview(activeMemory(next).crop)
  }

  async function switchDigitalSupport(support: DigitalSupport) {
    if (support === session.digitalSupport) return
    let next: StudioSession = { ...session, digitalSupport: support }
    if (support === 'canvas') {
      next = withCanvasMemory(next, 'digital-canvas')
    }
    setSession(next)
    await rebuildPreview(activeMemory(next).crop)
  }

  function handleKitFinish(finish: KitFinish) {
    setSession((current) => ({
      ...current,
      kitFinish: allowedKitFinish(activeMemory(current).paper_format, finish),
    }))
  }

  async function applyParamsPatch(partial: Partial<StudioParams>) {
    if ('crop' in partial) {
      await changeCrop(partial.crop ?? null)
      return
    }

    const memory = activeMemory(session)
    const nextFormat = partial.paper_format ?? memory.paper_format
    const nextOrientation = partial.orientation ?? memory.orientation
    const formatChanged = nextFormat !== memory.paper_format
    const orientationChanged = nextOrientation !== memory.orientation
    let nextCrop = memory.crop

    if ((formatChanged || orientationChanged) && memory.crop) {
      nextCrop = alignedCrop(memory.crop, nextFormat, nextOrientation)
    }

    setSession((current) => {
      let next = current
      if (partial.paper_format !== undefined || partial.orientation !== undefined || partial.num_colors !== undefined) {
        next = patchActiveMemory(next, {
          paper_format: nextFormat,
          orientation: nextOrientation,
          num_colors: partial.num_colors ?? memory.num_colors,
          crop: nextCrop,
        })
      }
      if (partial.detail_level !== undefined && current.output === 'digital') {
        next = { ...next, detail_level: partial.detail_level }
      }
      if (partial.palette_style !== undefined && current.output === 'digital') {
        next = { ...next, palette_style: partial.palette_style }
      }
      if (partial.enhance_faces !== undefined && current.output === 'digital') {
        next = { ...next, enhance_faces: partial.enhance_faces }
      }
      if (current.output === 'kit') {
        next = {
          ...next,
          kitFinish: allowedKitFinish(nextFormat, next.kitFinish),
        }
      }
      return next
    })

    if ((formatChanged || orientationChanged) && memory.crop) {
      await rebuildPreview(nextCrop)
    }
  }

  async function runGeneration(file: File, generationParams: StudioParams) {
    generateControllerRef.current?.abort()
    const controller = new AbortController()
    generateControllerRef.current = controller
    setGenerateStatus('loading')
    setGenerateError(null)
    setGenerateCanRetry(false)

    try {
      const result = await generateProject(file, generationParams, controller.signal)
      if (controller.signal.aborted) {
        return
      }
      setExportEntry({ result, file, params: generationParams })
      setExportOpen(true)
      setGenerateStatus('ready')
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        return
      }
      setGenerateStatus('error')
      setGenerateError(getErrorDetail(error))
      setGenerateCanRetry(isConnectionError(error))
    } finally {
      if (generateControllerRef.current === controller) {
        generateControllerRef.current = null
      }
    }
  }

  function handlePrimaryAction() {
    if (!originalFile || preparingPreview || generateStatus === 'loading') {
      return
    }
    if (kit) {
      setKitSummaryOpen(true)
      return
    }
    if (
      exportEntry &&
      exportEntry.file === originalFile &&
      exportEntry.params === params
    ) {
      setGenerateError(null)
      setGenerateCanRetry(false)
      setExportOpen(true)
      return
    }
    void runGeneration(originalFile, params)
  }

  function retryGeneration() {
    if (!originalFile || preparingPreview || generateStatus === 'loading') {
      return
    }
    void runGeneration(originalFile, params)
  }

  const generateResult = exportEntry?.result ?? null
  const palette = preview?.palette ?? generateResult?.palette ?? null
  const stats = preview?.stats ?? generateResult?.stats ?? null
  const generating = generateStatus === 'loading'
  const processing = preparingPreview || previewStatus === 'loading'
  const kitFrame =
    originalFile && dimensions ? effectiveCrop(dimensions, params) : null
  const kitCrop = kitFrame?.crop ?? null

  let statusClass = 'status-pill'
  let statusContent
  if (generating) {
    statusClass += ' is-working'
    statusContent = 'Generando PDF…'
  } else if (processing) {
    statusClass += ' is-working'
    statusContent = 'Procesando…'
  } else if (previewStatus === 'error') {
    statusClass += ' is-error'
    statusContent = 'Error en la vista previa'
  } else if (stats) {
    statusClass += ' is-ready'
    statusContent = debug ? (
      <>
        Listo · <span className="tabular">{formatMs(stats.processing_ms)}</span>
      </>
    ) : (
      'Listo'
    )
  } else {
    statusContent = 'Esperando una foto'
  }

  let primaryLabel = 'Descargar PDF + QR'
  if (kit) {
    primaryLabel = 'Revisar kit'
  } else if (generating) {
    primaryLabel = 'Generando plantilla…'
  }

  return (
    <div className="studio-page">
      <header className="studio-header">
        <div className="brand">
          <BrandMark />
          <h1>Paint by Numbers</h1>
        </div>
        <div className="studio-header-actions">
          <div className={statusClass} role="status">
            <span className="status-dot" aria-hidden="true" />
            <span>{statusContent}</span>
          </div>
          {mobile ? null : (
            <button
              type="button"
              className="btn btn-primary studio-generate-btn"
              disabled={!originalFile || preparingPreview || generating}
              onClick={handlePrimaryAction}
            >
              <Icon name="file" size={17} />
              <span>{primaryLabel}</span>
            </button>
          )}
        </div>
      </header>

      {generateError && !exportOpen ? (
        <div className="studio-generate-error">
          <p className="error-banner" role="alert">
            No se pudo generar la plantilla. {generateError}
          </p>
          {generateCanRetry ? (
            <button type="button" className="btn" onClick={retryGeneration}>
              Reintentar
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar aviso"
            onClick={() => {
              setGenerateError(null)
              setGenerateCanRetry(false)
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      ) : null}

      <div className={`studio-layout${originalFile ? ' has-file' : ''}`}>
        <aside className="studio-col studio-col-controls" aria-label="Ajustes">
          <ImageDropzone
            originalUrl={originalUrl}
            fileName={originalFile?.name ?? null}
            error={fileError}
            preparing={preparingPreview}
            onFile={(file) => {
              void handleFile(file)
            }}
            onReject={setFileError}
          />
          {mobile ? (
            <StudioControls
              part="output"
              params={params}
              output={session.output}
              digitalSupport={session.digitalSupport}
              kitFinish={session.kitFinish}
              onOutputChange={(output) => {
                void switchOutput(output)
              }}
              onDigitalSupportChange={(support) => {
                void switchDigitalSupport(support)
              }}
              onKitFinishChange={handleKitFinish}
              onParamsChange={(partial) => {
                void applyParamsPatch(partial)
              }}
              technicalData={technicalData}
              onTechnicalDataChange={setTechnicalData}
            />
          ) : (
            <StudioControls
              params={params}
              output={session.output}
              digitalSupport={session.digitalSupport}
              kitFinish={session.kitFinish}
              onOutputChange={(output) => {
                void switchOutput(output)
              }}
              onDigitalSupportChange={(support) => {
                void switchDigitalSupport(support)
              }}
              onKitFinishChange={handleKitFinish}
              onParamsChange={(partial) => {
                void applyParamsPatch(partial)
              }}
              technicalData={technicalData}
              onTechnicalDataChange={setTechnicalData}
            />
          )}
          {!mobile && originalFile && dimensions ? (
            <Recommendations
              dimensions={dimensions}
              preview={preview}
              params={params}
              mode={mode}
              busy={processing}
              showFaces={showFaces}
              debug={debug}
              onToggleFaces={() => setShowFaces((value) => !value)}
              onAdjustCrop={() => setCropEditorOpen(true)}
              onChange={(partial) => {
                void applyParamsPatch(partial)
              }}
            />
          ) : null}
          {!mobile && exportEntry && !kit ? (
            <button
              type="button"
              className="btn studio-reopen"
              disabled={generating}
              onClick={() => setExportOpen(true)}
            >
              Ver último PDF + QR
            </button>
          ) : null}
        </aside>

        <main className="studio-col studio-col-viewer">
          <PreviewViewer
            key={originalUrl ?? 'empty'}
            originalUrl={originalUrl}
            preview={preview}
            paperFormat={params.paper_format}
            showFaces={showFaces}
            cropped={params.crop !== null || isCanvasFormat(params.paper_format)}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            zoom={zoom}
            onZoomChange={setZoom}
            loading={previewStatus === 'loading'}
            preparing={preparingPreview}
            previewError={previewStatus === 'error' ? previewError : null}
            previewCanRetry={previewStatus === 'error' && previewCanRetry}
            onRetryPreview={retryPreview}
            onDropFile={(file) => {
              if (!isAcceptedImage(file)) {
                setFileError('Solo se aceptan imágenes JPG o PNG.')
                return
              }
              void handleFile(file)
            }}
          />
        </main>

        <aside className="studio-col studio-col-palette" aria-label="Paleta">
          <PalettePanel
            key={originalUrl ?? 'empty'}
            palette={palette}
            stats={stats}
            requestedColors={params.num_colors}
            hasFile={originalFile !== null}
            loading={processing}
            error={previewStatus === 'error' ? previewError : null}
            debug={debug}
          />
        </aside>
      </div>

      {exportOpen && exportEntry && !kit ? (
        <GenerateResult
          result={exportEntry.result}
          paperFormat={exportEntry.params.paper_format}
          error={generateError}
          debug={debug}
          onClose={() => setExportOpen(false)}
        />
      ) : null}

      {cropEditorOpen && originalUrl && dimensions ? (
        <CropEditor
          originalUrl={originalUrl}
          dimensions={dimensions}
          paperFormat={params.paper_format}
          orientation={params.orientation}
          crop={params.crop}
          onClose={() => setCropEditorOpen(false)}
          onApply={(crop) => {
            setCropEditorOpen(false)
            void changeCrop(crop)
          }}
        />
      ) : null}

      {kitSummaryOpen && originalUrl && kitFrame ? (
        <KitSummary
          originalUrl={originalUrl}
          crop={kitFrame.crop}
          widthMm={kitFrame.widthMm}
          heightMm={kitFrame.heightMm}
          paperFormat={params.paper_format}
          finish={session.kitFinish}
          numColors={params.num_colors}
          onClose={() => setKitSummaryOpen(false)}
          onRequest={() => {
            setKitSummaryOpen(false)
            setKitOrderOpen(true)
          }}
        />
      ) : null}

      {kitOrderOpen && originalFile && isCanvasFormat(params.paper_format) ? (
        <KitOrderForm
          originalFile={originalFile}
          paperFormat={canvasFormatOf(params.paper_format)}
          finish={allowedKitFinish(params.paper_format, session.kitFinish)}
          orientation={params.orientation}
          numColors={params.num_colors}
          crop={kitCrop}
          onClose={() => setKitOrderOpen(false)}
        />
      ) : null}

      {mobile ? (
        <div className="studio-mobile-bar">
          <button
            type="button"
            className="btn studio-settings-btn"
            aria-expanded={settingsOpen}
            aria-controls="studio-settings-sheet"
            onClick={() => setSettingsOpen(true)}
          >
            <Icon name="sliders" size={17} />
            Ajustes
          </button>
          <button
            type="button"
            className="btn btn-primary studio-generate-btn"
            disabled={!originalFile || preparingPreview || generating}
            onClick={handlePrimaryAction}
          >
            <Icon name="file" size={17} />
            <span>{primaryLabel}</span>
          </button>
        </div>
      ) : null}

      {mobile && settingsOpen ? (
        <div
          className="studio-settings-overlay"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            id="studio-settings-sheet"
            className="studio-settings-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="studio-settings-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="studio-settings-sheet-header">
              <h2 id="studio-settings-title">Ajustes</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label="Cerrar ajustes"
                onClick={() => setSettingsOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="studio-settings-sheet-body">
              <StudioControls
                part="settings"
                params={params}
                output={session.output}
                digitalSupport={session.digitalSupport}
                kitFinish={session.kitFinish}
                onOutputChange={(output) => {
                  void switchOutput(output)
                }}
                onDigitalSupportChange={(support) => {
                  void switchDigitalSupport(support)
                }}
                onKitFinishChange={handleKitFinish}
                onParamsChange={(partial) => {
                  void applyParamsPatch(partial)
                }}
                technicalData={technicalData}
                onTechnicalDataChange={setTechnicalData}
              />
              {originalFile && dimensions ? (
                <Recommendations
                  dimensions={dimensions}
                  preview={preview}
                  params={params}
                  mode={mode}
                  busy={processing}
                  showFaces={showFaces}
                  debug={debug}
                  onToggleFaces={() => setShowFaces((value) => !value)}
                  onAdjustCrop={() => {
                    setSettingsOpen(false)
                    setCropEditorOpen(true)
                  }}
                  onChange={(partial) => {
                    void applyParamsPatch(partial)
                  }}
                />
              ) : null}
              {exportEntry && !kit ? (
                <button
                  type="button"
                  className="btn studio-reopen"
                  disabled={generating}
                  onClick={() => {
                    setSettingsOpen(false)
                    setExportOpen(true)
                  }}
                >
                  Ver último PDF + QR
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
