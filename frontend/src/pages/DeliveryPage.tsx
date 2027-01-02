import { useEffect, useRef, useState } from 'react'
import { ApiRequestError, deleteProject, getErrorDetail, pdfHref, readOwnerToken } from '../api/client'
import { BrandMark, Icon } from '../components/Icon'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { clearStoredProgress } from '../hooks/usePaintProgress'
import type { GenerateResponse, PdfSection, StudioParams } from '../types/api'
import {
  formatCm,
  formatDate,
  formatDetailLabel,
  formatMm,
  formatPaperLabel,
  formatStyleLabel,
  formatZones,
} from '../utils/format'
import { pngDataUrl } from '../utils/image'
import { canShowAssistantUrl, visibleAssistantUrl } from '../utils/publicAppUrl'
import { isCanvasFormat, type StudioIntention } from '../utils/studioModes'
import '../styles/delivery.css'

type DeliveryPageProps = {
  result: GenerateResponse
  params: StudioParams
  intention: StudioIntention
  error: string | null
  debug: boolean
  onEdit: () => void
  onDeleted: () => void
  onKit: () => void
}

const DEFAULT_SECTIONS: PdfSection[] = ['template', 'color_guide']
const KIT_ORDERING_ENABLED = !import.meta.env.PROD

async function copyText(value: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value)
      return
    } catch {
      // Probamos con la selección de texto.
    }
  }
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  try {
    if (!document.execCommand('copy')) {
      throw new Error('No se pudo copiar')
    }
  } finally {
    textarea.remove()
  }
}

function downloadPng(b64: string, filename: string) {
  const bytes = Uint8Array.from(atob(b64), (char) => char.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function sizeCm(width: number, height: number): string {
  return `${formatCm(width)} × ${formatCm(height)} cm`
}

export function DeliveryPage({
  result,
  params,
  intention,
  error,
  debug,
  onEdit,
  onDeleted,
  onKit,
}: DeliveryPageProps) {
  const mobile = useMediaQuery('(max-width: 980px)')
  const downloadRef = useRef<HTMLAnchorElement>(null)
  const confirmRef = useRef<HTMLDialogElement>(null)
  const copyTimer = useRef<number | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const assistantUrl = visibleAssistantUrl(result.assistant_path, result.assistant_url)
  const showQr = assistantUrl !== null && canShowAssistantUrl(result.assistant_url)

  useEffect(() => {
    window.scrollTo(0, 0)
    downloadRef.current?.focus({ preventScroll: true })
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    }
  }, [])

  useEffect(() => {
    const dialog = confirmRef.current
    if (!confirming || !dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [confirming])

  const { width_mm: width, height_mm: height } = result.stats
  const canvas = isCanvasFormat(params.paper_format)
  const paper = formatPaperLabel(params.paper_format)
  const layout = result.pdf_layout ?? null
  const sections = layout?.sections ?? DEFAULT_SECTIONS
  const pages = layout?.page_count ?? sections.length
  const printed = layout
    ? sizeCm(layout.printed_width_mm, layout.printed_height_mm)
    : canvas
      ? sizeCm(width, height)
      : null
  const colors = `${result.palette.length} ${result.palette.length === 1 ? 'color' : 'colores'}`
  const artworkSize = canvas ? `Lienzo ${paper}` : `Papel ${paper} · ${sizeCm(width, height)}`
  const templateUrl = pngDataUrl(result.template_png_b64)
  const simulatedUrl = pngDataUrl(result.simulated_png_b64)
  const qrUrl = pngDataUrl(result.qr_png_b64)

  function sectionInfo(section: PdfSection): { title: string; detail: string } {
    switch (section) {
      case 'template':
        return {
          title: 'Plantilla numerada',
          detail: canvas
            ? `1 hoja de ${paper} · Tamaño real`
            : `1 hoja ${paper}${printed ? ` · Se imprime a ${printed}` : ' · Con margen alrededor'}`,
        }
      case 'color_guide':
        return {
          title: 'Guía de colores',
          detail: `1 hoja ${canvas ? `de ${paper}` : paper} · ${colors} numerados`,
        }
      case 'face_detail': {
        const extra = pages - (sections.length - 1)
        return {
          title: 'Detalle de los rostros',
          detail: `${extra} ${extra === 1 ? 'hoja' : 'hojas'} ${canvas ? `de ${paper}` : paper} · Rostros ampliados con sus números`,
        }
      }
      case 'assembly':
        return { title: 'Hojas de unión', detail: 'Mapa para unir las hojas de tu plantilla' }
      default: {
        const exhaustive: never = section
        return exhaustive
      }
    }
  }

  async function handleCopy() {
    if (!assistantUrl) return
    try {
      await copyText(assistantUrl)
      setCopyState('copied')
    } catch {
      setCopyState('error')
    }
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopyState('idle'), 2000)
  }

  async function handleShare() {
    if (!assistantUrl) return
    const text = 'Mira el asistente de pintura de mi cuadro.'
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Paint by Numbers', text, url: assistantUrl })
        return
      } catch (shareError: unknown) {
        if (shareError instanceof DOMException && shareError.name === 'AbortError') return
      }
    }
    window.open(
      `https://wa.me/?text=${encodeURIComponent(`${text} ${assistantUrl}`)}`,
      '_blank',
      'noopener,noreferrer',
    )
  }

  async function handleDelete() {
    if (deleting) return
    setDeleting(true)
    setDeleteError(null)
    if (!readOwnerToken(result.project_id)) {
      setDeleteError(
        'Solo puedes borrar este proyecto desde el mismo navegador donde lo creaste. Si recargaste o cambiaste de dispositivo, genera la plantilla de nuevo y bórrala desde ahí.',
      )
      setDeleting(false)
      return
    }
    try {
      await deleteProject(result.project_id)
    } catch (removeError: unknown) {
      if (!(removeError instanceof ApiRequestError && removeError.status === 404)) {
        setDeleteError(`No pudimos borrar el proyecto. ${getErrorDetail(removeError)}`)
        setDeleting(false)
        return
      }
    }
    clearStoredProgress(result.project_id)
    onDeleted()
  }

  const paletteDots = (
    <ul className="delivery-palette" aria-label={`Paleta de ${colors}`}>
      {result.palette.map((color) => (
        <li
          key={color.index}
          style={{ backgroundColor: color.hex }}
          title={debug ? `Color ${color.index} · ${color.hex.toUpperCase()}` : `Color ${color.index}`}
        />
      ))}
    </ul>
  )

  const linkField = assistantUrl ? (
    <div className="delivery-link">
      <label className="sr-only" htmlFor="delivery-assistant-url">
        Enlace del asistente
      </label>
      <div className="delivery-link-row">
        <input
          id="delivery-assistant-url"
          className="text-input"
          type="text"
          value={assistantUrl}
          readOnly
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
        <button type="button" className="delivery-copy" onClick={() => void handleCopy()}>
          {copyState === 'copied' ? (
            <>
              <Icon name="check" size={14} />
              Copiado
            </>
          ) : (
            'Copiar'
          )}
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {copyState === 'copied' ? 'Enlace copiado' : ''}
      </span>
      {copyState === 'error' ? (
        <p className="delivery-hint">No se pudo copiar. Selecciona el enlace y cópialo.</p>
      ) : null}
    </div>
  ) : null

  const openAssistant = (
    <a
      className="btn delivery-outline"
      href={result.assistant_path}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon name="palette" size={17} />
      {mobile ? 'Abrir asistente aquí' : 'Abrir asistente'}
    </a>
  )

  const shareButton = (
    <button type="button" className="btn delivery-secondary" onClick={() => void handleShare()}>
      <Icon name="share" size={15} />
      Compartir enlace
    </button>
  )

  return (
    <div className="delivery-page">
      <header className="delivery-header">
        <div className="delivery-header-inner">
          {mobile ? (
            <button type="button" className="delivery-back" onClick={onEdit}>
              <Icon name="arrowLeft" size={18} />
              Volver a editar
            </button>
          ) : (
            <div className="brand">
              <BrandMark />
              <span className="delivery-brand">Paint by Numbers</span>
            </div>
          )}
          <ol className="delivery-steps" aria-label="Pasos">
            {mobile ? null : (
              <>
                <li>1. Tu foto</li>
                <li>2. Tu cuadro</li>
              </>
            )}
            <li aria-current="step">3. Entrega</li>
          </ol>
        </div>
      </header>

      <main className="delivery-main">
        <div className="delivery-hero">
          <div className="delivery-hero-title">
            <span className="delivery-success" aria-hidden="true">
              <Icon name="check" size={20} />
            </span>
            <div>
              <h1>¡Tu plantilla está lista!</h1>
              <p className="muted">
                {mobile
                  ? `${artworkSize} · ${formatStyleLabel(params.palette_style)} · ${colors}`
                  : 'Revisa tu obra, descarga tus archivos y sigue pintando desde tu celular.'}
              </p>
            </div>
          </div>
          {mobile ? null : (
            <button type="button" className="btn delivery-edit" onClick={onEdit}>
              <Icon name="sliders" size={15} />
              Volver a editar
            </button>
          )}
        </div>

        {error ? (
          <p className="error-banner" role="alert">
            {error}
          </p>
        ) : null}

        <div className="delivery-grid">
          <section className="delivery-card delivery-artwork" aria-labelledby="delivery-artwork-title">
            <h2 id="delivery-artwork-title">Tu obra</h2>
            <div className="delivery-artwork-body">
              <div className="delivery-thumb">
                <img src={simulatedUrl} alt="Vista previa de tu obra pintada" />
              </div>
              <dl className="delivery-facts">
                <div>
                  <dt>Formato</dt>
                  <dd>Plantilla digital PDF</dd>
                </div>
                <div>
                  <dt>Tamaño de la obra</dt>
                  <dd>{artworkSize}</dd>
                </div>
                {printed ? (
                  <div>
                    <dt>Tamaño impreso</dt>
                    <dd className="tabular">{printed}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Estilo</dt>
                  <dd>{formatStyleLabel(params.palette_style)}</dd>
                </div>
                <div>
                  <dt>Nivel de detalle</dt>
                  <dd>
                    {formatDetailLabel(params.detail_level)} · {colors}
                  </dd>
                </div>
                <div>
                  <dt>Zonas</dt>
                  <dd className="tabular">{formatZones(result.stats.region_count)}</dd>
                </div>
                {result.created_at ? (
                  <div>
                    <dt>Fecha</dt>
                    <dd>{formatDate(result.created_at)}</dd>
                  </div>
                ) : null}
                {debug ? (
                  <div>
                    <dt>Medidas</dt>
                    <dd className="tabular">
                      {formatMm(width)} × {formatMm(height)} mm
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
            <div className="delivery-palette-block">
              <span className="muted">Paleta</span>
              {paletteDots}
            </div>
          </section>

          <section className="delivery-card delivery-files" aria-labelledby="delivery-files-title">
            <div className="delivery-card-head">
              <h2 id="delivery-files-title">Tus archivos</h2>
              <span className="delivery-badge">PDF · {pages} páginas</span>
            </div>
            <ul className="delivery-file-list">
              {sections.map((section) => {
                const info = sectionInfo(section)
                return (
                  <li key={section}>
                    <span className="delivery-file-thumb" aria-hidden="true">
                      {section === 'template' ? <img src={templateUrl} alt="" /> : null}
                      {section === 'color_guide' ? (
                        <span className="delivery-mini-palette">
                          {result.palette.slice(0, 12).map((color) => (
                            <span key={color.index} style={{ backgroundColor: color.hex }} />
                          ))}
                        </span>
                      ) : null}
                      {section === 'face_detail' ? <Icon name="user" size={22} /> : null}
                      {section === 'assembly' ? <Icon name="grid" size={22} /> : null}
                    </span>
                    <span className="delivery-file-text">
                      <strong>{info.title}</strong>
                      <span className="muted">{info.detail}</span>
                    </span>
                    <span className="delivery-file-check" aria-hidden="true">
                      <Icon name="checkCircle" size={18} />
                    </span>
                  </li>
                )
              })}
            </ul>
            <a
              ref={downloadRef}
              className="btn btn-primary delivery-download"
              href={pdfHref(result.pdf_url)}
              download
            >
              <Icon name="download" size={17} />
              Descargar PDF
            </a>
            <p className="delivery-hint delivery-center">
              {canvas
                ? 'Se imprime a tamaño real, sin recortes. Elige «Tamaño real» al imprimir.'
                : `La plantilla se reduce para dejar márgenes${printed ? ` y queda de ${printed}` : ''}. Elige «Tamaño real» al imprimir.`}
            </p>
            <button
              type="button"
              className="btn delivery-secondary"
              onClick={() => downloadPng(result.simulated_png_b64, `referencia-color-${result.project_id}.png`)}
            >
              <Icon name="image" size={15} />
              Descargar referencia a color (PNG)
            </button>
          </section>

          <div className="delivery-side">
            {assistantUrl ? (
              <section className="delivery-card delivery-assistant" aria-labelledby="delivery-assistant-title">
                <div>
                  <h2 id="delivery-assistant-title">
                    {mobile ? 'Sigue pintando en tu celular' : 'Asistente de pintura'}
                  </h2>
                  <p className="muted delivery-lead">
                    Pinta paso a paso desde tu celular, sin crear cuenta. Tu avance queda guardado.
                  </p>
                </div>
                {mobile ? (
                  <>
                    {openAssistant}
                    {linkField}
                    {shareButton}
                    {showQr ? (
                      <details className="delivery-qr-toggle">
                        <summary>
                          Mostrar código QR para otro celular
                          <Icon name="chevron" size={15} />
                        </summary>
                        <div className="delivery-qr">
                          <img src={qrUrl} alt="Código QR para abrir el asistente" />
                        </div>
                      </details>
                    ) : null}
                  </>
                ) : (
                  <>
                    {showQr ? (
                      <div className="delivery-qr">
                        <img src={qrUrl} alt="Código QR para abrir el asistente" />
                      </div>
                    ) : null}
                    {linkField}
                    {openAssistant}
                    {shareButton}
                  </>
                )}
                <p className="delivery-hint">
                  Este enlace da acceso a tu proyecto. Compártelo solo con quien quieras.
                </p>
              </section>
            ) : null}

            {KIT_ORDERING_ENABLED ? (
              <section className="delivery-card delivery-next" aria-labelledby="delivery-next-title">
                <h2 id="delivery-next-title">
                  {intention === 'gift' ? '¿Prefieres regalarlo en lienzo?' : '¿Lo quieres listo para pintar?'}
                </h2>
                <p className="muted delivery-lead">
                  {intention === 'gift'
                    ? 'Pide un kit físico con lienzo, pinturas y pinceles, y agrégale un mensaje para esa persona.'
                    : 'Pide un kit físico con tu foto en lienzo, pinturas y pinceles.'}
                </p>
                <button type="button" className="btn delivery-secondary" onClick={onKit}>
                  <Icon name={intention === 'gift' ? 'gift' : 'box'} size={15} />
                  Ver el kit físico
                </button>
              </section>
            ) : null}
          </div>
        </div>

        <section className="delivery-card delivery-privacy" aria-label="Privacidad del proyecto">
          <p className="muted">
            <Icon name="lock" size={16} />
            Guardamos tu plantilla para que puedas descargarla y usar el asistente. Puedes borrar el
            proyecto cuando quieras.
          </p>
          <button
            type="button"
            className="btn delivery-danger"
            onClick={() => {
              setDeleteError(null)
              setConfirming(true)
            }}
          >
            <Icon name="trash" size={15} />
            Borrar proyecto
          </button>
        </section>
      </main>

      {confirming ? (
        <dialog
          ref={confirmRef}
          className="delivery-confirm"
          aria-labelledby="delivery-confirm-title"
          onCancel={(event) => {
            event.preventDefault()
            if (!deleting) setConfirming(false)
          }}
        >
          <h2 id="delivery-confirm-title">¿Borrar este proyecto?</h2>
          <p className="muted">
            Se borrarán el PDF, el enlace del asistente y tu avance en este dispositivo. No se puede
            deshacer. Tu foto y tus ajustes seguirán en el estudio.
          </p>
          {deleteError ? (
            <p className="error-banner" role="alert">
              {deleteError}
            </p>
          ) : null}
          <div className="delivery-confirm-actions">
            <button
              type="button"
              className="btn"
              autoFocus
              disabled={deleting}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn delivery-danger is-solid"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? 'Borrando…' : 'Sí, borrar'}
            </button>
          </div>
        </dialog>
      ) : null}
    </div>
  )
}
