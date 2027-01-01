import { useEffect, useRef, useState } from 'react'
import type { FormEvent, InputHTMLAttributes } from 'react'
import { ApiRequestError, createOrder, getErrorDetail, isConnectionError, isLimitStatus } from '../../api/client'
import { useModalDialog } from '../../hooks/useModalDialog'
import type { CanvasFormat, CropBox, KitFinish, OrderResponse, Orientation } from '../../types/api'
import { formatDate, formatFinishLabel, formatPaperLabel } from '../../utils/format'
import {
  GIFT_MESSAGE_MAX,
  formatWhatsapp,
  validateKitOrder,
  type KitOrderDraft,
  type KitOrderErrors,
  type KitOrderValues,
} from '../../utils/kitOrder'
import type { StudioIntention } from '../../utils/studioModes'
import { Icon } from '../Icon'
import { IntentionSwitch } from './IntentionSwitch'
import '../../styles/kit.css'

type KitOrderFormProps = {
  originalFile: File
  paperFormat: CanvasFormat
  finish: KitFinish
  orientation: Orientation
  numColors: number
  crop: CropBox | null
  intention: StudioIntention
  draft: KitOrderDraft
  onIntentionChange: (intention: StudioIntention) => void
  onDraftChange: (draft: KitOrderDraft) => void
  onBack: () => void
  onClose: () => void
  onDone: () => void
}

type FormStatus = 'idle' | 'submitting' | 'ready' | 'error'

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id'> & {
  field: keyof KitOrderValues
  label: string
  value: string
  error?: string
  prefix?: string
  onValue: (field: keyof KitOrderValues, value: string) => void
}

function Field({ field, label, value, error, prefix, onValue, ...input }: FieldProps) {
  const id = `kit-order-${field}`
  return (
    <div className={`kit-field${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="kit-input">
        {prefix ? <span className="kit-prefix">{prefix}</span> : null}
        <input
          {...input}
          id={id}
          name={field}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onValue(field, event.target.value)}
        />
      </div>
      {error ? (
        <p className="kit-error" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function KitOrderForm({
  originalFile,
  paperFormat,
  finish,
  orientation,
  numColors,
  crop,
  intention,
  draft,
  onIntentionChange,
  onDraftChange,
  onBack,
  onClose,
  onDone,
}: KitOrderFormProps) {
  const dialogRef = useModalDialog()
  const formRef = useRef<HTMLFormElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const [consent, setConsent] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const [status, setStatus] = useState<FormStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [limitError, setLimitError] = useState(false)
  const [order, setOrder] = useState<OrderResponse | null>(null)

  const gift = intention === 'gift'
  const shipToRecipient = gift && draft.shipToRecipient
  const { values } = draft
  const errors: KitOrderErrors = attempted ? validateKitOrder(values, { shipToRecipient, consent }) : {}
  const summary = `Lienzo ${formatPaperLabel(paperFormat)} · ${formatFinishLabel(finish)} · ${numColors} colores · Empaque neutro · Envío nacional`
  const done = status === 'ready' && order !== null
  const close = done ? onDone : onClose

  useEffect(() => {
    if (done) doneRef.current?.focus()
  }, [done])

  function setValue(field: keyof KitOrderValues, value: string) {
    onDraftChange({ ...draft, values: { ...values, [field]: value } })
  }

  function fieldProps(field: keyof KitOrderValues) {
    return { field, value: values[field], error: errors[field], onValue: setValue }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'submitting') return
    setAttempted(true)
    const found = validateKitOrder(values, { shipToRecipient, consent })
    const first = Object.keys(found)[0]
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      return
    }
    setStatus('submitting')
    setError(null)
    setLimitError(false)
    const websiteField = event.currentTarget.elements.namedItem('website')
    const website = websiteField instanceof HTMLInputElement ? websiteField.value : ''
    try {
      const result = await createOrder(originalFile, {
        name: values.name,
        email: values.email,
        whatsapp: formatWhatsapp(values.whatsapp),
        city: values.city,
        address: values.address,
        paper_format: paperFormat,
        finish,
        orientation,
        num_colors: numColors,
        crop,
        intention,
        packaging: 'neutral',
        gift_message: gift ? draft.giftMessage : undefined,
        recipient: shipToRecipient
          ? {
              name: values.recipientName,
              city: values.recipientCity,
              address: values.recipientAddress,
              whatsapp: values.recipientWhatsapp.trim() ? formatWhatsapp(values.recipientWhatsapp) : null,
            }
          : undefined,
        data_consent: true,
        website,
      })
      setOrder(result)
      setStatus('ready')
    } catch (submitError: unknown) {
      setStatus('error')
      if (submitError instanceof ApiRequestError && isLimitStatus(submitError.status)) {
        setLimitError(true)
        setError(submitError.detail)
        return
      }
      setError(
        isConnectionError(submitError)
          ? 'Revisa tu conexión e inténtalo de nuevo.'
          : getErrorDetail(submitError),
      )
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="export-dialog"
      aria-labelledby="kit-order-title"
      onCancel={(event) => {
        event.preventDefault()
        if (status !== 'submitting') close()
      }}
    >
      <div className="kit-modal kit-modal-form">
        <div className="kit-header">
          <h2 id="kit-order-title">{done ? '¡Recibimos tu solicitud!' : 'Solicita tu kit físico'}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar pedido"
            disabled={status === 'submitting'}
            onClick={close}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {done ? (
          <div className="kit-confirm" role="status">
            <p>
              Gracias, {values.name.trim().split(/\s+/)[0]}. Guardamos tu solicitud el{' '}
              {formatDate(order.created_at)} con el número <strong className="tabular">{order.order_id}</strong>.
            </p>
            <dl className="kit-gift-summary">
              <div>
                <dt>Kit</dt>
                <dd>{summary}</dd>
              </div>
              <div>
                <dt>Para</dt>
                <dd>{gift ? 'Regalo' : 'Ti'}</dd>
              </div>
              {gift && draft.giftMessage.trim() ? (
                <div>
                  <dt>Mensaje</dt>
                  <dd>{draft.giftMessage.trim()}</dd>
                </div>
              ) : null}
              <div>
                <dt>Entrega</dt>
                <dd>
                  {shipToRecipient
                    ? `${values.recipientName.trim()} · ${values.recipientAddress.trim()}, ${values.recipientCity.trim()}`
                    : `${values.address.trim()}, ${values.city.trim()}`}
                </dd>
              </div>
            </dl>
            <h3>¿Qué sigue?</h3>
            <ol className="kit-next-steps">
              <li>Revisamos tu foto y los detalles del kit.</li>
              <li>
                Te escribimos por WhatsApp al <span className="tabular">{formatWhatsapp(values.whatsapp)}</span>{' '}
                para confirmar el precio, el envío y el tiempo de entrega.
              </li>
              <li>Cuando aceptes, coordinamos el pago y empezamos a preparar tu kit.</li>
            </ol>
            <button ref={doneRef} type="button" className="btn btn-primary" onClick={onDone}>
              Volver al estudio
            </button>
          </div>
        ) : (
          <form ref={formRef} className="kit-order-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
            <input
              className="kit-honeypot"
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              defaultValue=""
              aria-hidden="true"
            />
            <p className="kit-summary-pill">{summary}</p>

            <Field {...fieldProps('name')} label="Nombre completo" type="text" autoComplete="name" placeholder="Ej. Camila Torres" required />
            <Field {...fieldProps('email')} label="Correo electrónico" type="email" inputMode="email" autoComplete="email" placeholder="camila@correo.com" required />
            <Field {...fieldProps('whatsapp')} label="WhatsApp" prefix="+57" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="300 123 4567" required />
            <div className="kit-field-row">
              <Field {...fieldProps('city')} label={shipToRecipient ? 'Tu ciudad' : 'Ciudad'} type="text" autoComplete="address-level2" placeholder="Medellín" required />
              <Field {...fieldProps('address')} label={shipToRecipient ? 'Tu dirección' : 'Dirección de entrega'} type="text" autoComplete="street-address" placeholder="Cra 43A # 14-20" required />
            </div>

            <div className="kit-gift-box">
              <div className="kit-gift-head">
                <span id="kit-order-intention">¿Para quién es?</span>
                <IntentionSwitch value={intention} onChange={onIntentionChange} labelledBy="kit-order-intention" />
              </div>
              {gift ? (
                <>
                  <div className="kit-field">
                    <label htmlFor="kit-order-message">
                      Mensaje para la tarjeta de regalo <span className="muted">(opcional)</span>
                    </label>
                    <textarea
                      id="kit-order-message"
                      className="kit-textarea"
                      rows={2}
                      maxLength={GIFT_MESSAGE_MAX}
                      placeholder="Ej. ¡Feliz cumpleaños, mamá! Con amor, Camila"
                      aria-describedby="kit-order-message-hint"
                      value={draft.giftMessage}
                      onChange={(event) => onDraftChange({ ...draft, giftMessage: event.target.value })}
                    />
                    <p className="kit-hint kit-counter" id="kit-order-message-hint">
                      <span>Va en una tarjeta dentro del empaque neutro.</span>
                      <span className="tabular">
                        {draft.giftMessage.length}/{GIFT_MESSAGE_MAX}
                      </span>
                    </p>
                  </div>
                  <label className="kit-check">
                    <input
                      type="checkbox"
                      checked={draft.shipToRecipient}
                      onChange={(event) => onDraftChange({ ...draft, shipToRecipient: event.target.checked })}
                    />
                    <span>Enviar directamente a quien recibe el regalo</span>
                  </label>
                  {shipToRecipient ? (
                    <fieldset className="kit-recipient">
                      <legend>Datos de quien recibe</legend>
                      <Field {...fieldProps('recipientName')} label="Nombre de quien recibe" type="text" autoComplete="off" required />
                      <Field
                        {...fieldProps('recipientWhatsapp')}
                        label="WhatsApp de quien recibe (opcional)"
                        prefix="+57"
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        placeholder="300 123 4567"
                      />
                      <div className="kit-field-row">
                        <Field {...fieldProps('recipientCity')} label="Ciudad de entrega" type="text" autoComplete="off" required />
                        <Field {...fieldProps('recipientAddress')} label="Dirección de entrega" type="text" autoComplete="off" required />
                      </div>
                    </fieldset>
                  ) : null}
                </>
              ) : null}
            </div>

            <div className="kit-consent">
              <label className="kit-check">
                <input
                  type="checkbox"
                  name="consent"
                  checked={consent}
                  required
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? 'kit-order-consent-error' : undefined}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                <span>
                  Autorizo el tratamiento de mis datos personales y de mi foto para gestionar este pedido,
                  según la Ley 1581 de 2012.
                </span>
              </label>
              <button
                type="button"
                className="kit-link"
                aria-expanded={privacyOpen}
                aria-controls="kit-privacy"
                onClick={() => setPrivacyOpen((open) => !open)}
              >
                {privacyOpen ? 'Ocultar cómo usamos tus datos' : 'Ver cómo usamos tus datos'}
              </button>
              {privacyOpen ? (
                <div className="kit-privacy" id="kit-privacy">
                  <p>
                    Guardamos tu nombre, correo, WhatsApp, dirección y los datos del regalo para
                    contactarte, cotizar y entregar tu kit.
                  </p>
                  <p>
                    Tu foto se guarda con el pedido y se comparte con el aliado que prepara el lienzo.
                    No usamos estos datos para publicidad.
                  </p>
                  <p>
                    Puedes pedir que consultemos, corrijamos o borremos tus datos escribiéndonos por el
                    mismo WhatsApp con el que te contactemos.
                  </p>
                </div>
              ) : null}
              {errors.consent ? (
                <p className="kit-error" id="kit-order-consent-error">
                  {errors.consent}
                </p>
              ) : null}
            </div>

            <p className="kit-shipping">
              <Icon name="shield" size={17} />
              <span>Sin pago en línea todavía. Te escribimos por WhatsApp para confirmar el precio y el envío.</span>
            </p>

            {error ? (
              <p className="error-banner" role="alert">
                {limitError ? error : `No pudimos enviar tu solicitud. ${error}`}
              </p>
            ) : null}

            <div className="kit-form-actions">
              <button type="button" className="btn" disabled={status === 'submitting'} onClick={onBack}>
                Volver
              </button>
              <button type="submit" className="btn btn-primary" disabled={status === 'submitting'}>
                {status === 'submitting' ? 'Enviando…' : error ? 'Reintentar envío' : 'Enviar solicitud'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  )
}
