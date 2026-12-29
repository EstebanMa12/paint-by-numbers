import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { pdfHref } from '../../api/client'
import type { GenerateResponse, PaperFormat } from '../../types/api'
import { formatMm } from '../../utils/format'
import { pngDataUrl } from '../../utils/image'
import { Icon } from '../Icon'

type GenerateResultProps = {
  result: GenerateResponse
  paperFormat: PaperFormat
  generating: boolean
  error: string | null
  onClose: () => void
  onUpdateUrl: (baseUrl: string) => void
}

function parseBaseUrl(value: string, result: GenerateResponse): string | null {
  const trimmed = value.trim()
  try {
    const url = new URL(trimmed)
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.search ||
      url.hash
    ) {
      return null
    }
  } catch {
    return null
  }
  let base = trimmed.replace(/\/+$/, '')
  if (base.endsWith(result.assistant_path)) {
    base = base.slice(0, -result.assistant_path.length)
  }
  return base.replace(/\/+$/, '')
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
  generating,
  error,
  onClose,
  onUpdateUrl,
}: GenerateResultProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState(result.assistant_url)
  const [shownResult, setShownResult] = useState(result.project_id)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const copyTimer = useRef<number | null>(null)

  if (shownResult !== result.project_id) {
    setShownResult(result.project_id)
    setUrl(result.assistant_url)
    setValidationError(null)
  }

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

  const dirty = url.trim() !== result.assistant_url
  const blocked = dirty || generating
  const { width_mm: width, height_mm: height } = result.stats
  const landscape = width > height
  const sheetStyle = { aspectRatio: `${width} / ${height}` }
  const base = parseBaseUrl(result.assistant_url, result)
  const isLocal = base !== null && ['localhost', '127.0.0.1', '[::1]'].includes(
    new URL(base).hostname,
  )

  function handleUpdate() {
    const nextBase = parseBaseUrl(url, result)
    if (!nextBase) {
      setValidationError('Escribe una dirección válida, por ejemplo http://192.168.1.15:5173.')
      return
    }
    setValidationError(null)
    onUpdateUrl(nextBase)
  }

  async function handleCopy() {
    try {
      await copyText(url)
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
              {paperFormat} {landscape ? 'horizontal' : 'vertical'} ·{' '}
              <span className="mono">
                {formatMm(width)} × {formatMm(height)} mm
              </span>{' '}
              · {result.palette.length} colores ·{' '}
              {result.stats.region_count.toLocaleString('es-ES')} regiones
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar modal"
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
                  <span className="mono">{paperFormat}</span>
                </div>
                <div className="export-sheet-template">
                  <img
                    src={pngDataUrl(result.template_png_b64)}
                    alt="Página 1: plantilla numerada"
                    style={sheetStyle}
                  />
                </div>
                <div className="export-sheet-foot">
                  <span className="mono">
                    {result.stats.region_count.toLocaleString('es-ES')} reg ·{' '}
                    {result.palette.length} col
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
                    <li key={color.index} title={`#${color.index} ${color.hex}`}>
                      <span style={{ background: color.hex }} />
                      <span className="mono">{color.index}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {blocked ? (
              <button type="button" className="btn btn-primary export-action" disabled>
                <Icon name="download" />
                Descargar PDF imprimible
              </button>
            ) : (
              <a
                className="btn btn-primary export-action"
                href={pdfHref(result.pdf_url)}
                download
              >
                <Icon name="download" />
                Descargar PDF imprimible
              </a>
            )}
          </section>

          <section className="export-card export-qr-card" aria-label="Asistente móvil">
            <div className="export-qr-block">
              <div className={`export-qr-frame${blocked ? ' is-stale' : ''}`}>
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

            <form
              className="export-url"
              onSubmit={(event) => {
                event.preventDefault()
                if (dirty && !generating) {
                  handleUpdate()
                }
              }}
            >
              <label htmlFor="export-local-url">URL para el celular (red local)</label>
              <div className="export-url-input">
                <input
                  id="export-local-url"
                  className="text-input"
                  type="text"
                  inputMode="url"
                  value={url}
                  disabled={generating}
                  spellCheck={false}
                  onChange={(event) => {
                    setUrl(event.target.value)
                    setValidationError(null)
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title={copyState === 'copied' ? 'URL copiada' : 'Copiar URL'}
                  aria-label="Copiar URL"
                  onClick={() => void handleCopy()}
                >
                  <Icon name={copyState === 'copied' ? 'check' : 'copy'} size={15} />
                </button>
              </div>
              <span className="sr-only" aria-live="polite">
                {copyState === 'copied' ? 'URL copiada' : ''}
              </span>
              {copyState === 'error' ? (
                <p className="export-hint">No se pudo copiar. Selecciona la URL y cópiala.</p>
              ) : null}
              {dirty ? (
                <div className="export-update">
                  <p className="export-hint">
                    Actualiza el QR y el PDF para usar la nueva dirección.
                  </p>
                  <button
                    type="submit"
                    className="btn btn-primary export-action"
                    disabled={generating}
                  >
                    {generating ? 'Actualizando…' : 'Actualizar QR y PDF'}
                  </button>
                </div>
              ) : isLocal ? (
                <p className="export-hint">
                  Para abrirlo desde el celular, cambia esta dirección por la IP de tu
                  computadora en la red local.
                </p>
              ) : null}
              {validationError || error ? (
                <p className="error-banner" role="alert">
                  {validationError ?? error}
                </p>
              ) : null}
            </form>

            <Link className="btn export-action" to={result.assistant_path}>
              Abrir asistente aquí →
            </Link>
          </section>
        </div>
      </div>
    </dialog>
  )
}
