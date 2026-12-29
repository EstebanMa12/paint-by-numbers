import { useState } from 'react'
import { useModalDialog } from '../../hooks/useModalDialog'
import type { CropBox, KitFinish, PaperFormat } from '../../types/api'
import { cropImageStyle } from '../../utils/crop'
import { formatFinishLabel, formatPaperLabel } from '../../utils/format'
import { pngDataUrl } from '../../utils/image'
import type { KitOrderDraft } from '../../utils/kitOrder'
import type { StudioIntention } from '../../utils/studioModes'
import { Icon, type IconName } from '../Icon'
import { IntentionSwitch } from './IntentionSwitch'
import '../../styles/kit.css'

type KitSummaryProps = {
  originalUrl: string
  simulatedB64: string | null
  simulationLoading: boolean
  crop: CropBox
  widthMm: number
  heightMm: number
  paperFormat: PaperFormat
  finish: KitFinish
  numColors: number
  intention: StudioIntention
  draft: KitOrderDraft
  onFinishChange: (finish: KitFinish) => void
  onIntentionChange: (intention: StudioIntention) => void
  onClose: () => void
  onRequest: () => void
}

type PreviewKind = 'painted' | 'photo'

const FINISHES: KitFinish[] = ['enrollado', 'bastidor']

function finishDetail(finish: KitFinish): string {
  switch (finish) {
    case 'enrollado':
      return 'Llega en un tubo. Lo montas tú en un bastidor o marco.'
    case 'bastidor':
      return 'Ya viene montado en madera, listo para pintar y colgar.'
    default: {
      const exhaustive: never = finish
      return exhaustive
    }
  }
}

function FinishDiagram({ finish }: { finish: KitFinish }) {
  return (
    <svg className="kit-diagram" viewBox="0 0 56 48" aria-hidden="true">
      {finish === 'enrollado' ? (
        <>
          <path d="M14 12h30a6 12 0 0 1 0 24H14" style={{ fill: 'var(--color-surface)', stroke: 'var(--color-text-muted)' }} />
          <ellipse cx="14" cy="24" rx="6" ry="12" style={{ fill: 'var(--color-surface-subtle)', stroke: 'var(--color-text-muted)' }} />
          <ellipse cx="14" cy="24" rx="2.5" ry="5" style={{ fill: 'none', stroke: 'var(--color-text-muted)' }} />
          <path d="M24 20h16M24 28h12" style={{ fill: 'none', stroke: 'var(--color-primary)' }} />
        </>
      ) : (
        <>
          <path d="M14 6h28l6 5v32H20l-6-5Z" style={{ fill: 'var(--color-accent-soft)', stroke: 'var(--color-accent-ink)' }} />
          <rect x="14" y="6" width="28" height="32" style={{ fill: 'var(--color-surface)', stroke: 'var(--color-text-muted)' }} />
          <path d="M42 38l6 5" style={{ fill: 'none', stroke: 'var(--color-accent-ink)' }} />
          <path d="M19 30l6-8 5 5 3-3 4 6" style={{ fill: 'none', stroke: 'var(--color-primary)' }} />
          <circle cx="34" cy="14" r="2.5" style={{ fill: 'var(--color-accent)', stroke: 'none' }} />
        </>
      )}
    </svg>
  )
}

export function KitSummary({
  originalUrl,
  simulatedB64,
  simulationLoading,
  crop,
  widthMm,
  heightMm,
  paperFormat,
  finish,
  numColors,
  intention,
  draft,
  onFinishChange,
  onIntentionChange,
  onClose,
  onRequest,
}: KitSummaryProps) {
  const dialogRef = useModalDialog()
  const [kind, setKind] = useState<PreviewKind>('painted')
  const showPainted = kind === 'painted' && simulatedB64 !== null
  const size = formatPaperLabel(paperFormat)
  const colors = `${numColors} colores`
  const framed = finish === 'bastidor'
  const gift = intention === 'gift'
  const message = draft.giftMessage.trim()

  const included: { icon: IconName; text: string }[] = [
    { icon: 'image', text: `Lienzo de ${size} con tu foto impresa y numerada` },
    { icon: 'palette', text: `Pinturas numeradas (${colors})` },
    { icon: 'brush', text: 'Pinceles' },
    { icon: 'file', text: 'Guía impresa de colores' },
    ...(framed ? [{ icon: 'frame' as const, text: 'Bastidor de madera' }] : []),
    { icon: 'box', text: 'Empaque neutro, sin marcas' },
  ]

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
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="kit-modal kit-modal-wide">
        <div className="kit-header">
          <div>
            <h2 id="kit-summary-title">Revisa tu kit físico</h2>
            <p className="muted">Confirma los detalles antes de enviar tu solicitud.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Cerrar resumen" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="kit-body">
          <div className="kit-summary">
            <div className="kit-summary-left">
              <div className="kit-stage">
                <div
                  className={`kit-canvas${framed ? ' is-framed' : ''}`}
                  style={{
                    aspectRatio: `${widthMm} / ${heightMm}`,
                    width: `min(100%, calc(300px * ${widthMm / heightMm}))`,
                  }}
                >
                  {showPainted ? (
                    <img className="kit-canvas-sim" src={pngDataUrl(simulatedB64)} alt="Así se vería tu lienzo pintado" />
                  ) : (
                    <img src={originalUrl} alt="Tu foto en el lienzo" draggable={false} style={cropImageStyle(crop)} />
                  )}
                </div>
                {simulatedB64 ? (
                  <div className="pill-switch" role="group" aria-label="Vista del lienzo">
                    <button type="button" aria-pressed={kind === 'painted'} onClick={() => setKind('painted')}>
                      Pintado
                    </button>
                    <button type="button" aria-pressed={kind === 'photo'} onClick={() => setKind('photo')}>
                      Foto
                    </button>
                  </div>
                ) : (
                  <p className="kit-hint" role="status">
                    {simulationLoading
                      ? 'Preparando la vista pintada…'
                      : 'No pudimos preparar la vista pintada. Te mostramos tu foto.'}
                  </p>
                )}
              </div>

              <div className="kit-section">
                <h3 id="kit-intention-label">¿Para quién es?</h3>
                <IntentionSwitch value={intention} onChange={onIntentionChange} labelledBy="kit-intention-label" />
                {gift ? (
                  <dl className="kit-gift-summary">
                    <div>
                      <dt>Empaque</dt>
                      <dd>Neutro, incluido. Es el único disponible por ahora.</dd>
                    </div>
                    <div>
                      <dt>Mensaje</dt>
                      <dd>{message || 'Opcional. Puedes escribirlo en el siguiente paso.'}</dd>
                    </div>
                    <div>
                      <dt>Entrega</dt>
                      <dd>
                        {draft.shipToRecipient
                          ? `Directo a ${draft.values.recipientName.trim() || 'quien recibe el regalo'}`
                          : 'A tu dirección. En el siguiente paso puedes enviarlo directo a quien lo recibe.'}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="kit-hint">Si es un regalo, podrás escribir un mensaje en el siguiente paso.</p>
                )}
              </div>
            </div>

            <div className="kit-summary-right">
              <dl className="kit-facts">
                <div>
                  <dt>Tamaño</dt>
                  <dd>{size}</dd>
                </div>
                <div>
                  <dt>Colores</dt>
                  <dd className="tabular">{numColors}</dd>
                </div>
                <div>
                  <dt>Acabado</dt>
                  <dd>{formatFinishLabel(finish)}</dd>
                </div>
                <div>
                  <dt>Precio</dt>
                  <dd className="kit-price">Por definir</dd>
                </div>
              </dl>

              <div className="kit-section">
                <h3>Qué incluye</h3>
                <ul className="kit-includes">
                  {included.map((item) => (
                    <li key={item.icon}>
                      <Icon name={item.icon} size={16} />
                      {item.text}
                    </li>
                  ))}
                </ul>
                <p className="kit-hint">
                  No incluye: {framed ? '' : 'bastidor ni marco, '}el asistente QR ni el costo del envío.
                </p>
              </div>

              <div className="kit-section">
                <h3 id="kit-finish-label">Acabado del lienzo</h3>
                <div className="kit-finishes" role="group" aria-labelledby="kit-finish-label">
                  {FINISHES.map((value) => {
                    const unavailable = paperFormat === '60x75' && value === 'bastidor'
                    return (
                      <button
                        key={value}
                        type="button"
                        className="kit-finish"
                        aria-pressed={finish === value}
                        disabled={unavailable}
                        onClick={() => onFinishChange(value)}
                      >
                        <FinishDiagram finish={value} />
                        <span>
                          <strong>{formatFinishLabel(value)}</strong>
                          <span>
                            {unavailable
                              ? 'No disponible en 60 × 75 cm. Ese tamaño solo se envía enrollado.'
                              : finishDetail(value)}
                          </span>
                        </span>
                        {finish === value ? (
                          <span className="kit-finish-check" aria-hidden="true">
                            <Icon name="check" size={11} />
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="kit-shipping">
                <Icon name="truck" size={18} />
                <div>
                  <p>
                    <strong>Envío nacional</strong> · Tiempo estimado: <strong>por confirmar</strong>
                  </p>
                  <p className="muted">
                    Te confirmamos el precio y el envío por WhatsApp. El costo y el tiempo de producción y
                    transporte varían según tu ciudad, el tamaño y el acabado.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <p className="kit-note">
            <Icon name="info" size={16} />
            <span>
              <strong>Vista previa de referencia.</strong> Nuestro aliado prepara el lienzo a partir de tu
              foto, por lo que los colores y las zonas pueden variar. El asistente QR no está incluido en
              este kit.
            </span>
          </p>

        </div>

        <div className="kit-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Volver
          </button>
          <button type="button" className="btn btn-primary" onClick={onRequest}>
            Solicitar este kit
          </button>
        </div>
      </div>
    </dialog>
  )
}
