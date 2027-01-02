import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties } from 'react'
import { ApiRequestError, generateProject, getErrorDetail, isConnectionError, isLimitStatus } from '../api/client'
import { BrandMark, Icon } from '../components/Icon'
import { CropEditor } from '../components/studio/CropEditor'
import { KitOrderForm } from '../components/studio/KitOrderForm'
import { KitSummary } from '../components/studio/KitSummary'
import { PalettePanel } from '../components/studio/PalettePanel'
import { PanelResizer } from '../components/studio/PanelResizer'
import { PreviewViewer, ViewSwitch } from '../components/studio/PreviewViewer'
import type { ViewMode } from '../components/studio/PreviewViewer'
import { Recommendations } from '../components/studio/Recommendations'
import { RegionEditToolbar } from '../components/studio/RegionEditToolbar'
import { StudioControls } from '../components/studio/StudioControls'
import { StudioHome } from '../components/studio/StudioHome'
import { useDebugMode } from '../hooks/useDebugMode'
import { useDebouncedPreview } from '../hooks/useDebouncedPreview'
import { useEditHistory } from '../hooks/useEditHistory'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { useProjectProgress } from '../hooks/useProjectProgress'
import { useResizablePanels } from '../hooks/useResizablePanels'
import type {
  CanvasFormat,
  CropBox,
  GenerateResponse,
  ImageDimensions,
  KitFinish,
  PreviewResponse,
  RegionVector,
  StudioParams,
} from '../types/api'
import { outputAspect, refitCropToAspect } from '../utils/crop'
import { formatMs, formatNumber } from '../utils/format'
import { makePreviewFile, validateImage } from '../utils/image'
import { EMPTY_KIT_DRAFT, type KitOrderDraft } from '../utils/kitOrder'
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
import { DeliveryPage } from './DeliveryPage'
import '../styles/studio.css'
import '../styles/recommendations.css'
import '../styles/home.css'

type GenerateStatus = 'idle' | 'loading' | 'ready' | 'error'

type ExportEntry = {
  result: GenerateResponse
  file: File
  params: StudioParams
}

type ColorSelection = {
  source: PreviewResponse
  index: number
}

const NO_REGION_EDITS: RegionVector[] = []
const KIT_ORDERING_ENABLED = !import.meta.env.PROD

function canvasFormatOf(format: StudioParams['paper_format']): CanvasFormat {
  if (format === '60x75') return '60x75'
  return '40x50'
}

function friendlyError(
  detail: string | null,
  canRetry: boolean,
  debug: boolean,
  fallback: string,
  status: number | null = null,
): string {
  if (status !== null && isLimitStatus(status) && detail) return detail
  if (debug && detail) return `${fallback} ${detail}`
  if (canRetry) return `${fallback} Revisa tu conexión e inténtalo de nuevo.`
  return `${fallback} Inténtalo de nuevo o prueba con otra foto.`
}

export function StudioPage() {
  const [originalFile, setOriginalFile] = useState<File | null>(null)
  const [previewFile, setPreviewFile] = useState<File | null>(null)
  const [previewCropApplied, setPreviewCropApplied] = useState(false)
  const [dimensions, setDimensions] = useState<ImageDimensions | null>(null)
  const [showFaces, setShowFaces] = useState(false)
  const [session, setSession] = useState<StudioSession>(DEFAULT_STUDIO_SESSION)
  const [viewMode, setViewMode] = useState<ViewMode>('compare')
  const [selection, setSelection] = useState<ColorSelection | null>(null)
  const [zoom, setZoom] = useState(1)
  const [generateStatus, setGenerateStatus] = useState<GenerateStatus>('idle')
  const [exportEntry, setExportEntry] = useState<ExportEntry | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [preparingPreview, setPreparingPreview] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [generateErrorStatus, setGenerateErrorStatus] = useState<number | null>(null)
  const [generateCanRetry, setGenerateCanRetry] = useState(false)
  const [cropEditorOpen, setCropEditorOpen] = useState(false)
  const [kitSummaryOpen, setKitSummaryOpen] = useState(false)
  const [kitOrderOpen, setKitOrderOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [kitDraft, setKitDraft] = useState<KitOrderDraft>(EMPTY_KIT_DRAFT)
  const mobile = useMediaQuery('(max-width: 980px)')
  const [validating, setValidating] = useState(false)
  const medium = useMediaQuery('(min-width: 981px) and (max-width: 1280px)')
  const panels = useResizablePanels()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const validationIdRef = useRef(0)
  const acceptIdRef = useRef(0)
  const generateControllerRef = useRef<AbortController | null>(null)
  const derivedParams = deriveStudioParams(session)
  const [params, setStableParams] = useState(derivedParams)
  if (!studioParamsEqual(params, derivedParams)) {
    setStableParams(derivedParams)
  }
  const mode = activeModeId(session)
  const kit = KIT_ORDERING_ENABLED && session.output === 'kit'

  const originalUrl = useObjectUrl(originalFile)
  const { debug, technicalData, setTechnicalData } = useDebugMode()
  const { preview, previewStatus, previewError, previewErrorStatus, previewCanRetry, retryPreview } =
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
    const previousFocus = document.activeElement
    document.body.style.overflow = 'hidden'
    sheetRef.current?.focus({ preventScroll: true })
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSettingsOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKey)
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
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

  function choosePhoto() {
    fileInputRef.current?.click()
  }

  function handleFileInput(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void handleFile(file)
  }

  async function handleFile(file: File) {
    const validationId = validationIdRef.current + 1
    validationIdRef.current = validationId
    setValidating(true)
    const validation = await validateImage(file)
    if (validationId !== validationIdRef.current) return
    setValidating(false)
    if (!validation.ok) {
      setFileError(validation.message)
      return
    }

    const acceptId = acceptIdRef.current + 1
    acceptIdRef.current = acceptId
    generateControllerRef.current?.abort()
    generateControllerRef.current = null
    setFileError(null)
    setOriginalFile(file)
    setPreviewFile(null)
    setPreviewCropApplied(false)
    setDimensions(validation.dimensions)
    setShowFaces(false)
    setSession((current) => clearAllCrops(current))
    setExportEntry(null)
    setExportOpen(false)
    setGenerateStatus('idle')
    setGenerateError(null)
    setGenerateErrorStatus(null)
    setGenerateCanRetry(false)
    setViewMode('compare')
    setZoom(1)
    setCropEditorOpen(false)
    setKitSummaryOpen(false)
    setKitOrderOpen(false)
    setKitDraft(EMPTY_KIT_DRAFT)
    setPreparingPreview(true)

    try {
      const lightCopy = await makePreviewFile(file)
      if (acceptId !== acceptIdRef.current) {
        return
      }
      setPreviewFile(lightCopy.file)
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
    if (!KIT_ORDERING_ENABLED && output === 'kit') return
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
      next = patchActiveMemory(next, {
        paper_format: nextFormat,
        orientation: nextOrientation,
        num_colors: partial.num_colors ?? memory.num_colors,
        detail_level: partial.detail_level ?? memory.detail_level,
        min_region_mm2:
          partial.min_region_mm2 !== undefined
            ? partial.min_region_mm2
            : partial.detail_level !== undefined
              ? null
              : memory.min_region_mm2,
        crop: nextCrop,
      })
      if (partial.palette_style !== undefined && current.output === 'digital') {
        next = { ...next, palette_style: partial.palette_style }
      }
      if (partial.enhance_faces !== undefined) {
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
    setGenerateErrorStatus(null)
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
      setGenerateErrorStatus(error instanceof ApiRequestError ? error.status : null)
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
    if (exportUpToDate) {
      setGenerateError(null)
      setGenerateErrorStatus(null)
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

  const exportUpToDate =
    exportEntry !== null &&
    exportEntry.file === originalFile &&
    studioParamsEqual(exportEntry.params, params)
  const createdProject = exportUpToDate ? exportEntry.result : null
  const progress = useProjectProgress(createdProject?.project_id ?? null)
  // El avance solo corresponde a la paleta del proyecto creado.
  const projectView =
    createdProject && (progress.started || !preview || previewStatus === 'error')
      ? createdProject
      : null
  const shown: PreviewResponse | null = projectView ?? preview
  const palette = shown?.palette ?? null
  const stats = shown?.stats ?? null
  const selectedColor =
    shown && selection?.source === shown
      ? (shown.palette.find((color) => color.index === selection.index) ?? null)
      : null
  const modalOpen = exportOpen || cropEditorOpen || kitSummaryOpen || kitOrderOpen || settingsOpen
  const editHistory = useEditHistory(NO_REGION_EDITS, viewMode === 'template' && !modalOpen)
  const generating = generateStatus === 'loading'
  const processing = preparingPreview || previewStatus === 'loading'
  const kitFrame =
    originalFile && dimensions ? effectiveCrop(dimensions, params) : null
  const kitCrop = kitFrame?.crop ?? null

  function toggleColor(index: number) {
    if (!shown) return
    if (selectedColor?.index === index) {
      setSelection(null)
      return
    }
    setSelection({ source: shown, index })
    setViewMode('template')
  }

  let primaryLabel = 'Crear mi plantilla'
  if (kit) {
    primaryLabel = 'Revisar kit'
  } else if (generating) {
    primaryLabel = exportEntry ? 'Actualizando plantilla…' : 'Creando tu plantilla…'
  } else if (exportUpToDate) {
    primaryLabel = 'Ver mi plantilla'
  } else if (exportEntry) {
    primaryLabel = 'Actualizar plantilla'
  }

  const fileInput = (
    <input
      ref={fileInputRef}
      className="studio-file-input"
      type="file"
      accept="image/jpeg,image/png"
      tabIndex={-1}
      aria-hidden="true"
      onChange={handleFileInput}
    />
  )

  if (!originalFile) {
    return (
      <>
        {fileInput}
        <StudioHome
          error={fileError}
          busy={validating}
          onChoose={choosePhoto}
          onFile={(file) => void handleFile(file)}
        />
      </>
    )
  }

  const primaryButton = (
    <button
      type="button"
      className="btn btn-primary studio-generate-btn"
      disabled={preparingPreview || generating}
      onClick={() => {
        setSettingsOpen(false)
        handlePrimaryAction()
      }}
    >
      <span>{primaryLabel}</span>
      {generating ? null : <Icon name="arrowRight" size={16} />}
    </button>
  )

  const openCrop = () => {
    setSettingsOpen(false)
    setCropEditorOpen(true)
  }

  const controls = (
    <StudioControls
      params={params}
      output={session.output}
      digitalSupport={session.digitalSupport}
      intention={session.intention}
      onOutputChange={(output) => void switchOutput(output)}
      onDigitalSupportChange={(support) => void switchDigitalSupport(support)}
      onIntentionChange={(intention) => setSession((current) => ({ ...current, intention }))}
      onParamsChange={(partial) => void applyParamsPatch(partial)}
      onAdjustCrop={openCrop}
      technicalData={technicalData}
      debug={debug}
      onTechnicalDataChange={setTechnicalData}
      totalZones={projectView || previewStatus === 'ready' ? (stats?.region_count ?? null) : null}
    />
  )

  const leftCollapsed = medium && panels.collapsed.left
  const rightCollapsed = medium && panels.collapsed.right
  const layoutStyle = {
    '--panel-left': leftCollapsed ? '0px' : `${panels.widths.left}px`,
    '--panel-right': rightCollapsed ? '0px' : `${panels.widths.right}px`,
  } as CSSProperties

  const previewProblem =
    previewStatus === 'error' && !projectView
      ? friendlyError(
          previewError,
          previewCanRetry,
          debug,
          'No pudimos preparar la vista previa.',
          previewErrorStatus,
        )
      : null

  if (exportOpen && exportEntry && !kit) {
    return (
      <DeliveryPage
        key={exportEntry.result.project_id}
        result={exportEntry.result}
        params={exportEntry.params}
        intention={session.intention}
        error={
          generateError
            ? friendlyError(
                generateError,
                generateCanRetry,
                debug,
                'No pudimos crear tu plantilla.',
                generateErrorStatus,
              )
            : null
        }
        debug={debug}
        onEdit={() => {
          setExportOpen(false)
          window.scrollTo(0, 0)
        }}
        onDeleted={() => {
          setExportOpen(false)
          setExportEntry(null)
          setGenerateStatus('idle')
          window.scrollTo(0, 0)
        }}
        onKit={() => {
          if (!KIT_ORDERING_ENABLED) return
          void switchOutput('kit')
          setKitSummaryOpen(true)
          window.scrollTo(0, 0)
        }}
      />
    )
  }

  const changeIntention = (intention: StudioSession['intention']) =>
    setSession((current) => ({ ...current, intention }))

  return (
    <div className="studio-page">
      {fileInput}
      <header className="studio-header">
        <div className="studio-header-start">
          <div className="brand">
            <BrandMark />
            <h1>Paint by Numbers</h1>
          </div>
          <span className="studio-header-divider" aria-hidden="true" />
          <div className="studio-photo">
            {originalUrl ? (
              <img className="studio-photo-thumb" src={originalUrl} alt="Tu foto" />
            ) : null}
            <button
              type="button"
              className="studio-change-photo"
              aria-label="Cambiar foto"
              onClick={choosePhoto}
            >
              <Icon name="image" size={16} />
              <span>{mobile ? 'Cambiar' : 'Cambiar foto'}</span>
            </button>
          </div>
        </div>
        <ViewSwitch value={viewMode} onChange={setViewMode} />
        {mobile ? null : <div className="studio-header-actions">{primaryButton}</div>}
      </header>

      {(generateError && !exportOpen) || fileError ? (
        <div className="studio-generate-error">
          <p className="error-banner" role="alert">
            {fileError ??
              friendlyError(
                generateError,
                generateCanRetry,
                debug,
                'No pudimos crear tu plantilla.',
                generateErrorStatus,
              )}
          </p>
          {!fileError && generateCanRetry ? (
            <button type="button" className="btn" onClick={retryGeneration}>
              Reintentar
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar aviso"
            onClick={() => {
              setFileError(null)
              setGenerateError(null)
              setGenerateErrorStatus(null)
              setGenerateCanRetry(false)
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      ) : null}

      <div className="studio-layout" style={layoutStyle}>
        {mobile ? null : (
          <>
            <aside
              id="studio-panel-left"
              className="studio-col studio-col-controls"
              aria-label="Ajustes"
              hidden={leftCollapsed}
            >
              {controls}
              {debug && dimensions ? (
                <p className="muted studio-small tabular studio-debug">
                  {originalFile.name} · {formatNumber(dimensions.width)} ×{' '}
                  {formatNumber(dimensions.height)} px
                  {stats ? ` · ${formatMs(stats.processing_ms)}` : ''}
                </p>
              ) : null}
            </aside>
            <PanelResizer
              side="left"
              label="ajustes"
              controls="studio-panel-left"
              width={panels.widths.left}
              collapsed={leftCollapsed}
              collapsible={medium}
              onResize={(width) => panels.resize('left', width)}
              onReset={() => panels.reset('left')}
              onToggle={() => panels.toggle('left')}
            />
          </>
        )}

        <main className="studio-col studio-col-viewer">
          <PreviewViewer
            key={originalUrl ?? 'empty'}
            originalUrl={originalUrl}
            preview={shown}
            highlight={selectedColor}
            toolbar={<RegionEditToolbar history={editHistory} />}
            paperFormat={params.paper_format}
            showFaces={debug && showFaces}
            cropped={params.crop !== null || isCanvasFormat(params.paper_format)}
            viewMode={viewMode}
            zoom={zoom}
            onZoomChange={setZoom}
            loading={previewStatus === 'loading' && !projectView}
            preparing={preparingPreview}
            previewError={previewProblem}
            previewCanRetry={previewProblem !== null && previewCanRetry}
            onRetryPreview={retryPreview}
            onDropFile={(file) => void handleFile(file)}
            debug={debug}
            notices={
              <Recommendations
                dimensions={dimensions}
                preview={preview}
                params={params}
                mode={mode}
                busy={processing}
                showFaces={showFaces}
                debug={debug}
                onToggleFaces={() => setShowFaces((value) => !value)}
                onAdjustCrop={openCrop}
                onChangePhoto={choosePhoto}
                onChange={(partial) => void applyParamsPatch(partial)}
              />
            }
          />
        </main>

        {mobile ? null : (
          <PanelResizer
            side="right"
            label="paleta"
            controls="studio-panel-right"
            width={panels.widths.right}
            collapsed={rightCollapsed}
            collapsible={medium}
            onResize={(width) => panels.resize('right', width)}
            onReset={() => panels.reset('right')}
            onToggle={() => panels.toggle('right')}
          />
        )}
        <aside
          id="studio-panel-right"
          className="studio-col studio-col-palette"
          aria-label="Paleta"
          hidden={rightCollapsed}
        >
          <PalettePanel
            key={originalUrl ?? 'empty'}
            palette={palette}
            stats={stats}
            requestedColors={params.num_colors}
            detailLevel={params.detail_level}
            loading={processing && !projectView}
            error={previewProblem}
            onRetry={previewCanRetry ? retryPreview : undefined}
            debug={debug}
            selected={selectedColor?.index ?? null}
            onSelect={toggleColor}
            completed={progress.completed}
            hasProject={createdProject !== null}
          />
        </aside>
      </div>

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

      {KIT_ORDERING_ENABLED && kitSummaryOpen && originalUrl && kitFrame ? (
        <KitSummary
          originalUrl={originalUrl}
          simulatedB64={previewStatus === 'ready' && !preparingPreview ? (preview?.simulated_png_b64 ?? null) : null}
          simulationLoading={processing}
          crop={kitFrame.crop}
          widthMm={kitFrame.widthMm}
          heightMm={kitFrame.heightMm}
          paperFormat={params.paper_format}
          finish={session.kitFinish}
          onFinishChange={handleKitFinish}
          numColors={params.num_colors}
          intention={session.intention}
          draft={kitDraft}
          onIntentionChange={changeIntention}
          onClose={() => setKitSummaryOpen(false)}
          onRequest={() => {
            setKitSummaryOpen(false)
            setKitOrderOpen(true)
          }}
        />
      ) : null}

      {KIT_ORDERING_ENABLED && kitOrderOpen && isCanvasFormat(params.paper_format) ? (
        <KitOrderForm
          originalFile={originalFile}
          paperFormat={canvasFormatOf(params.paper_format)}
          finish={allowedKitFinish(params.paper_format, session.kitFinish)}
          orientation={params.orientation}
          numColors={params.num_colors}
          crop={kitCrop}
          intention={session.intention}
          draft={kitDraft}
          onIntentionChange={changeIntention}
          onDraftChange={setKitDraft}
          onBack={() => {
            setKitOrderOpen(false)
            setKitSummaryOpen(true)
          }}
          onClose={() => setKitOrderOpen(false)}
          onDone={() => {
            setKitOrderOpen(false)
            setKitDraft(EMPTY_KIT_DRAFT)
          }}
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
          {primaryButton}
        </div>
      ) : null}

      {mobile && settingsOpen ? (
        <div className="studio-settings-overlay" onClick={() => setSettingsOpen(false)}>
          <div
            ref={sheetRef}
            id="studio-settings-sheet"
            className="studio-settings-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="studio-settings-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <span className="studio-sheet-grip" aria-hidden="true" />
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
              {controls}
              {debug && dimensions ? (
                <p className="muted studio-small tabular studio-debug">
                  {originalFile.name} · {formatNumber(dimensions.width)} ×{' '}
                  {formatNumber(dimensions.height)} px
                  {stats ? ` · ${formatMs(stats.processing_ms)}` : ''}
                </p>
              ) : null}
            </div>
            <div className="studio-settings-sheet-footer">{primaryButton}</div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
