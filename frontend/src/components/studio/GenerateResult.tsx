import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { pdfHref } from '../../api/client'
import type { GenerateResponse, PaperFormat } from '../../types/api'
import { formatMm, formatNumber, formatPaperLabel } from '../../utils/format'
import { pngDataUrl } from '../../utils/image'
import { visibleAssistantUrl } from '../../utils/publicAppUrl'
import { Icon } from '../Icon'

type GenerateResultProps = {
  result: GenerateResponse
  paperFormat: PaperFormat
  error: string | null
  debug: boolean
  onClose: () => void
}

async function copyText(value: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(value)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  const host = document.querySelector('dialog[open]') ?? document.body
  host.appendChild(textarea)
  textarea.select()
  try {
    if (!document.execCommand('copy')) {
      throw new Error('No se pudo copiar')
    }
  } finally {
    textarea.remove()
  }
}

export function GenerateResult({
  result,
  paperFormat,
  error,
  debug,
  onClose,
}: GenerateResultProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const downloadRef = useRef<HTMLAnchorElement>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const copyTimer = useRef<number | null>(null)
  const assistantUrl = visibleAssistantUrl(result.assistant_path, result.assistant_url)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) {
      return
    }
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    if (!dialog.open) {
      dialog.showModal()
    }
    downloadRef.current?.focus({ preventScroll: true })
    document.body.style.overflow = 'hidden'
    return () => {
      if (dialog.open) {
        dialog.close()
      }
      document.body.style.overflow = previousOverflow
      if (copyTimer.current !== null) {
        window.clearTimeout(copyTimer.current)
      }
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [])

  const { width_mm: width, height_mm: height } = result.stats
  const landscape = width > height
  const sheetStyle = { aspectRatio: `${width} / ${height}` }

  async function handleCopy() {
    try {
      await copyText(assistantUrl)
      setCopyState('copied')
    } catch {
      setCopyState('error')
    }
    if (copyTimer.current !== null) {
      window.clearTimeout(copyTimer.current)
    }
    copyTimer.current = window.setTimeout(() => setCopyState('idle'), 1800)
  }

  return (
    <dialog
      ref={dialogRef}
      className="export-dialog"
      aria-labelledby="export-title"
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
      <div className="export-modal">
        <div className="export-header">
          <div>
            <h2 id="export-title">Plantilla lista para imprimir</h2>
            <p className="muted export-subtitle">
              {formatPaperLabel(paperFormat)} {landscape ? 'horizontal' : 'vertical'} ·{' '}
              {result.palette.length} colores
              {debug ? (
                <span className="tabular">
                  {' '}· {formatMm(width)} × {formatMm(height)} mm ·{' '}
                  {formatNumber(result.stats.region_count)} zonas
                </span>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="export-grid">
          <section className="export-card" aria-label="Vista previa del PDF">
            <div className={`export-sheets${landscape ? ' is-landscape' : ''}`}>
              <div className="export-sheet" style={sheetStyle}>
                <div className="export-sheet-head">
                  <span>Pág. 1 · Plantilla</span>
                  <span className="tabular">{formatPaperLabel(paperFormat)}</span>
                </div>
                <div className="export-sheet-template">
                  <img
                    src={pngDataUrl(result.template_png_b64)}
                    alt="Página 1: plantilla numerada"
                    style={sheetStyle}
                  />
                </div>
                <div className="export-sheet-foot">
                  <span className="tabular">
                    {result.palette.length} colores
                  </span>
                  <img src={pngDataUrl(result.qr_png_b64)} alt="" />
                </div>
              </div>

              <div className="export-sheet" style={sheetStyle}>
                <div className="export-sheet-head">
                  <span>Pág. 2 · Guía de colores</span>
                </div>
                <div className="export-sheet-reference">
                  <img
                    src={pngDataUrl(result.simulated_png_b64)}
                    alt="Página 2: guía de colores"
                    style={sheetStyle}
                  />
                </div>
                <ul className="export-sheet-palette">
                  {result.palette.map((color) => (
                    <li
                      key={color.index}
                      title={
                        debug
                          ? `#${color.index} ${color.hex.toUpperCase()}`
                          : `Color ${color.index}`
                      }
                    >
                      <span style={{ background: color.hex }} />
                      <span className="tabular">{color.index}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <a
              ref={downloadRef}
              className="btn btn-primary export-action"
              href={pdfHref(result.pdf_url)}
              download
            >
              <Icon name="download" />
              Descargar PDF
            </a>
          </section>

          <section className="export-card export-qr-card" aria-label="Asistente móvil">
            <div className="export-qr-block">
              <div className="export-qr-frame">
                <img
                  className="studio-qr"
                  src={pngDataUrl(result.qr_png_b64)}
                  alt="Código QR para abrir el asistente"
                />
              </div>
              <p className="muted export-qr-text">
                Escanea con tu celular para abrir el asistente sin iniciar sesión.
              </p>
            </div>

            <div className="export-url">
              <label htmlFor="export-assistant-url">Enlace del asistente</label>
              <div className="export-url-input">
                <input
                  id="export-assistant-url"
                  className="text-input"
                  type="text"
                  value={assistantUrl}
                  readOnly
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title={copyState === 'copied' ? 'Enlace copiado' : 'Copiar enlace'}
                  aria-label="Copiar enlace del asistente"
                  onClick={() => void handleCopy()}
                >
                  <Icon name={copyState === 'copied' ? 'check' : 'copy'} size={15} />
                </button>
              </div>
              <span className="sr-only" aria-live="polite">
                {copyState === 'copied' ? 'Enlace copiado' : ''}
              </span>
              {copyState === 'error' ? (
                <p className="export-hint">No se pudo copiar. Selecciona el enlace y cópialo.</p>
              ) : null}
              {error ? (
                <p className="error-banner" role="alert">
                  {error}
                </p>
              ) : null}
            </div>

            <Link className="btn export-action" to={result.assistant_path}>
              Abrir asistente
            </Link>
          </section>
        </div>
      </div>
    </dialog>
  )
}
