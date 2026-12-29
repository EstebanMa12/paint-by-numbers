import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createOrder, getErrorDetail, isConnectionError } from '../../api/client'
import type {
  CanvasFormat,
  CropBox,
  KitFinish,
  OrderResponse,
  Orientation,
} from '../../types/api'
import { formatFinishLabel, formatPaperLabel } from '../../utils/format'
import { Icon } from '../Icon'

type KitOrderFormProps = {
  originalFile: File
  paperFormat: CanvasFormat
  finish: KitFinish
  orientation: Orientation
  numColors: number
  crop: CropBox | null
  onClose: () => void
}

type FormStatus = 'idle' | 'submitting' | 'ready' | 'error'

function isCanvasFormat(format: string): format is CanvasFormat {
  return format === '40x50' || format === '60x75'
}

export function KitOrderForm({
  originalFile,
  paperFormat,
  finish,
  orientation,
  numColors,
  crop,
  onClose,
}: KitOrderFormProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [status, setStatus] = useState<FormStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [canRetry, setCanRetry] = useState(false)
  const [order, setOrder] = useState<OrderResponse | null>(null)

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

  async function submitOrder() {
    if (status === 'submitting') {
      return
    }
    if (!isCanvasFormat(paperFormat)) {
      setError('El kit solo admite lienzos de 40 × 50 cm o 60 × 75 cm.')
      setCanRetry(false)
      setStatus('error')
      return
    }
    setStatus('submitting')
    setError(null)
    setCanRetry(false)
    try {
      const result = await createOrder(originalFile, {
        name,
        email,
        whatsapp,
        city,
        address,
        paper_format: paperFormat,
        finish,
        orientation,
        num_colors: numColors,
        crop,
      })
      setOrder(result)
      setStatus('ready')
    } catch (submitError: unknown) {
      setStatus('error')
      setError(getErrorDetail(submitError))
      setCanRetry(isConnectionError(submitError))
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitOrder()
  }

  return (
    <dialog
      ref={dialogRef}
      className="export-dialog"
      aria-labelledby="kit-order-title"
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
            <h2 id="kit-order-title">
              {status === 'ready' ? 'Pedido guardado' : 'Solicitar este kit'}
            </h2>
            <p className="muted export-subtitle">
              {formatPaperLabel(paperFormat)} · {formatFinishLabel(finish)} ·{' '}
              <span className="tabular">{numColors}</span> colores
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar pedido"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {status === 'ready' && order ? (
          <div className="kit-order-confirm">
            <p>
              Recibimos tu solicitud. El pedido quedó guardado con el identificador{' '}
              <span className="tabular">{order.order_id}</span>.
            </p>
            <p className="muted studio-small">
              Fecha de registro:{' '}
              <span className="tabular">{new Date(order.created_at).toLocaleString('es-CO')}</span>
            </p>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Cerrar
            </button>
          </div>
        ) : (
          <form className="kit-order-form" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="kit-order-name">Nombre</label>
              <input
                id="kit-order-name"
                className="text-input kit-text-input"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="kit-order-email">Email</label>
              <input
                id="kit-order-email"
                className="text-input kit-text-input"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="kit-order-whatsapp">WhatsApp</label>
              <input
                id="kit-order-whatsapp"
                className="text-input kit-text-input"
                type="tel"
                autoComplete="tel"
                required
                value={whatsapp}
                onChange={(event) => setWhatsapp(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="kit-order-city">Ciudad</label>
              <input
                id="kit-order-city"
                className="text-input kit-text-input"
                type="text"
                autoComplete="address-level2"
                required
                value={city}
                onChange={(event) => setCity(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="kit-order-address">Dirección</label>
              <textarea
                id="kit-order-address"
                className="text-input kit-text-input kit-textarea"
                autoComplete="street-address"
                required
                rows={3}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            </div>
            {error ? (
              <p className="error-banner" role="alert">
                No se pudo guardar el pedido. {error}
              </p>
            ) : null}
            {canRetry ? (
              <button
                type="button"
                className="btn"
                disabled={status === 'submitting'}
                onClick={() => void submitOrder()}
              >
                Reintentar
              </button>
            ) : null}
            <button
              type="submit"
              className="btn btn-primary export-action"
              disabled={status === 'submitting'}
            >
              {status === 'submitting' ? 'Enviando pedido…' : 'Confirmar pedido'}
            </button>
          </form>
        )}
      </div>
    </dialog>
  )
}
