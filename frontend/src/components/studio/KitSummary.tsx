import { useEffect, useRef } from 'react'
import type { CropBox, KitFinish, PaperFormat } from '../../types/api'
import { cropImageStyle } from '../../utils/crop'
import { formatFinishLabel, formatPaperLabel } from '../../utils/format'
import { Icon } from '../Icon'

type KitSummaryProps = {
  originalUrl: string
  crop: CropBox
  widthMm: number
  heightMm: number
  paperFormat: PaperFormat
  finish: KitFinish
  numColors: number
  onClose: () => void
  onRequest: () => void
}

export function KitSummary({
  originalUrl,
  crop,
  widthMm,
  heightMm,
  paperFormat,
  finish,
  numColors,
  onClose,
  onRequest,
}: KitSummaryProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) {
      return
    }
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
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="export-dialog"
      aria-labelledby="kit-summary-title"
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
      <div className="export-modal kit-modal">
        <div className="export-header">
          <div>
            <h2 id="kit-summary-title">Revisar kit</h2>
            <p className="muted export-subtitle">
              Confirma el lienzo antes de solicitarlo.
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar resumen"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="kit-summary">
          <div
            className="kit-summary-photo"
            style={{ aspectRatio: `${widthMm} / ${heightMm}` }}
          >
            <img
              src={originalUrl}
              alt="Foto recortada del kit"
              draggable={false}
              style={cropImageStyle(crop)}
            />
          </div>

          <dl className="kit-summary-list">
            <div>
              <dt>Tamaño</dt>
              <dd>{formatPaperLabel(paperFormat)}</dd>
            </div>
            <div>
              <dt>Acabado</dt>
              <dd>{formatFinishLabel(finish)}</dd>
            </div>
            <div>
              <dt>Colores</dt>
              <dd className="tabular">{numColors}</dd>
            </div>
            <div>
              <dt>Empaque</dt>
              <dd>Empaque neutro incluido</dd>
            </div>
            <div>
              <dt>Precio</dt>
              <dd>Por definir</dd>
            </div>
          </dl>

          <p className="kit-summary-note">
            Vista previa de referencia. Nuestro aliado prepara el lienzo a partir de tu foto, por lo que los colores y las zonas pueden variar. El asistente QR no está incluido en este kit.
          </p>

          <button type="button" className="btn btn-primary export-action" onClick={onRequest}>
            Solicitar este kit
          </button>
        </div>
      </div>
    </dialog>
  )
}
