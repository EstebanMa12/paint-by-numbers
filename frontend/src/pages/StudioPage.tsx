import { useEffect, useRef, useState } from 'react'
import { generateProject, getErrorDetail } from '../api/client'
import { BrandMark, Icon } from '../components/Icon'
import { GenerateResult } from '../components/studio/GenerateResult'
import { ImageDropzone } from '../components/studio/ImageDropzone'
import { PalettePanel } from '../components/studio/PalettePanel'
import { PreviewViewer } from '../components/studio/PreviewViewer'
import type { ViewMode } from '../components/studio/PreviewViewer'
import { StudioControls } from '../components/studio/StudioControls'
import { useDebouncedPreview } from '../hooks/useDebouncedPreview'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { DEFAULT_STUDIO_PARAMS } from '../types/api'
import type { CropBox, GenerateResponse, ImageDimensions, StudioParams } from '../types/api'
import { formatMs } from '../utils/format'
import { isAcceptedImage, makePreviewFile, readImageDimensions } from '../utils/image'
import { Recommendations } from '../components/studio/Recommendations'
import '../styles/studio.css'
import '../styles/recommendations.css'

type GenerateStatus = 'idle' | 'loading' | 'ready' | 'error'

type ExportEntry = {
  result: GenerateResponse
  file: File
  params: StudioParams
  baseUrl: string
}

function defaultAssistantBaseUrl(): string {
  return window.location.origin
}

export function StudioPage() {
  const [originalFile, setOriginalFile] = useState<File | null>(null)
  const [previewFile, setPreviewFile] = useState<File | null>(null)
  const [previewCropApplied, setPreviewCropApplied] = useState(false)
  const [dimensions, setDimensions] = useState<ImageDimensions | null>(null)
  const [showFaces, setShowFaces] = useState(false)
  const [params, setParams] = useState<StudioParams>(DEFAULT_STUDIO_PARAMS)
  const [viewMode, setViewMode] = useState<ViewMode>('compare')
  const [zoom, setZoom] = useState(1)
  const [assistantBaseUrl, setAssistantBaseUrl] = useState(defaultAssistantBaseUrl)
  const [generateStatus, setGenerateStatus] = useState<GenerateStatus>('idle')
  const [exportEntry, setExportEntry] = useState<ExportEntry | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [preparingPreview, setPreparingPreview] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const acceptIdRef = useRef(0)
  const generateControllerRef = useRef<AbortController | null>(null)

  const originalUrl = useObjectUrl(originalFile)
  const { preview, previewStatus, previewError } = useDebouncedPreview(
    previewFile,
    params,
    previewCropApplied,
  )

  useEffect(() => {
    return () => {
      generateControllerRef.current?.abort()
    }
  }, [])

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
    setParams((current) => (current.crop ? { ...current, crop: null } : current))
    setExportEntry(null)
    setExportOpen(false)
    setGenerateStatus('idle')
    setGenerateError(null)
    setViewMode('compare')
    setZoom(1)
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

  async function changeCrop(crop: CropBox | null) {
    if (!originalFile) return
    const acceptId = acceptIdRef.current + 1
    acceptIdRef.current = acceptId
    setPreparingPreview(true)
    try {
      const prepared = await makePreviewFile(originalFile, crop)
      if (acceptId !== acceptIdRef.current) return
      setPreviewFile(prepared.file)
      setPreviewCropApplied(prepared.cropApplied)
      setParams((current) => ({ ...current, crop }))
      setZoom(1)
    } finally {
      if (acceptId === acceptIdRef.current) {
        setPreparingPreview(false)
      }
    }
  }

  async function runGeneration(
    file: File,
    generationParams: StudioParams,
    baseUrl: string,
  ) {
    generateControllerRef.current?.abort()
    const controller = new AbortController()
    generateControllerRef.current = controller
    setGenerateStatus('loading')
    setGenerateError(null)

    try {
      const result = await generateProject(
        file,
        generationParams,
        baseUrl,
        controller.signal,
      )
      if (controller.signal.aborted) {
        return
      }
      setExportEntry({ result, file, params: generationParams, baseUrl })
      setExportOpen(true)
      setGenerateStatus('ready')
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        return
      }
      setGenerateStatus('error')
      setGenerateError(getErrorDetail(error))
    } finally {
      if (generateControllerRef.current === controller) {
        generateControllerRef.current = null
      }
    }
  }

  function handleGenerate() {
    if (!originalFile || preparingPreview || generateStatus === 'loading') {
      return
    }
    const baseUrl = assistantBaseUrl.trim() || defaultAssistantBaseUrl()
    if (
      exportEntry &&
      exportEntry.file === originalFile &&
      exportEntry.params === params &&
      exportEntry.baseUrl === baseUrl
    ) {
      setGenerateError(null)
      setExportOpen(true)
      return
    }
    void runGeneration(originalFile, params, baseUrl)
  }

  function handleUpdateUrl(baseUrl: string) {
    if (!exportEntry || generateStatus === 'loading') {
      return
    }
    setAssistantBaseUrl(baseUrl)
    void runGeneration(exportEntry.file, exportEntry.params, baseUrl)
  }

  const generateResult = exportEntry?.result ?? null
  const palette = preview?.palette ?? generateResult?.palette ?? null
  const stats = preview?.stats ?? generateResult?.stats ?? null
  const generating = generateStatus === 'loading'
  const processing = preparingPreview || previewStatus === 'loading'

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
    statusContent = (
      <>
        Listo · <span className="mono">{formatMs(stats.processing_ms)}</span>
      </>
    )
  } else {
    statusContent = 'Esperando una foto'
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
          <button
            type="button"
            className="btn btn-primary studio-generate-btn"
            disabled={!originalFile || preparingPreview || generating}
            onClick={handleGenerate}
          >
            <Icon name="file" size={17} />
            <span>{generating ? 'Generando plantilla…' : 'Generar PDF + Asistente QR'}</span>
          </button>
        </div>
      </header>

      {generateError && !exportOpen ? (
        <div className="studio-generate-error">
          <p className="error-banner" role="alert">
            No se pudo generar la plantilla. {generateError}
          </p>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar aviso"
            onClick={() => setGenerateError(null)}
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
          <StudioControls
            params={params}
            onChange={setParams}
            assistantBaseUrl={assistantBaseUrl}
            onAssistantBaseUrlChange={setAssistantBaseUrl}
          />
          {originalFile && dimensions ? (
            <Recommendations
              dimensions={dimensions}
              preview={preview}
              params={params}
              busy={processing}
              showFaces={showFaces}
              onToggleFaces={() => setShowFaces((value) => !value)}
              onChange={(partial) => {
                if ('crop' in partial) {
                  void changeCrop(partial.crop ?? null)
                } else {
                  setParams((current) => ({ ...current, ...partial }))
                }
              }}
            />
          ) : null}
          {exportEntry ? (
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
            cropped={params.crop !== null}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            zoom={zoom}
            onZoomChange={setZoom}
            loading={previewStatus === 'loading'}
            preparing={preparingPreview}
            previewError={previewStatus === 'error' ? previewError : null}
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
          />
        </aside>
      </div>

      {exportOpen && exportEntry ? (
        <GenerateResult
          result={exportEntry.result}
          paperFormat={exportEntry.params.paper_format}
          generating={generating}
          error={generateError}
          onClose={() => setExportOpen(false)}
          onUpdateUrl={handleUpdateUrl}
        />
      ) : null}
    </div>
  )
}
