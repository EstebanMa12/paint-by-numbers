import type { ChangeEvent } from 'react'
import faithfulThumb from '../../assets/estilo-fiel.jpg'
import popArtThumb from '../../assets/estilo-pop-art.jpg'
import vibrantThumb from '../../assets/estilo-vibrante.jpg'
import { MIN_REGION_MM2, NUM_COLORS_MAX, NUM_COLORS_MIN, clampNumColors } from '../../types/api'
import type {
  DetailLevel,
  Orientation,
  PaletteStyle,
  PaperFormat,
  StudioParams,
} from '../../types/api'
import { formatCm, formatDetailLabel, formatMm, formatPaperLabel, formatZones } from '../../utils/format'
import { formatDetailScale } from '../../utils/labelMetrics'
import { PAPER_MM } from '../../utils/recommendations'
import { detailPresets, isCanvasFormat } from '../../utils/studioModes'
import type { DigitalSupport, StudioIntention, StudioOutput } from '../../utils/studioModes'
import { Icon } from '../Icon'

type StudioControlsProps = {
  params: StudioParams
  output: StudioOutput
  digitalSupport: DigitalSupport
  intention: StudioIntention
  onOutputChange: (output: StudioOutput) => void
  onDigitalSupportChange: (support: DigitalSupport) => void
  onIntentionChange: (intention: StudioIntention) => void
  onParamsChange: (partial: Partial<StudioParams>) => void
  onAdjustCrop: () => void
  technicalData: boolean
  debug?: boolean
  onTechnicalDataChange: (value: boolean) => void
  totalZones?: number | null
}

const PAPER_FORMATS: PaperFormat[] = ['A4', 'Carta', 'A3']
const CANVAS_FORMATS: PaperFormat[] = ['40x50', '60x75']
const ORIENTATIONS: Orientation[] = ['auto', 'portrait', 'landscape']
const DETAIL_LEVELS: DetailLevel[] = ['amplio', 'medio', 'fino']
const KIT_ORDERING_ENABLED = !import.meta.env.PROD

const STYLES: { value: PaletteStyle; label: string; thumb: string; hint: string }[] = [
  { value: 'fiel', label: 'Fiel a la foto', thumb: faithfulThumb, hint: 'Colores reales de tu foto.' },
  { value: 'vibrante', label: 'Vibrante', thumb: vibrantThumb, hint: 'Colores más vivos e intensos.' },
]

function orientationLabel(orientation: Orientation): string {
  switch (orientation) {
    case 'auto':
      return 'Auto'
    case 'portrait':
      return 'Vertical'
    case 'landscape':
      return 'Horizontal'
    default: {
      const exhaustive: never = orientation
      return exhaustive
    }
  }
}

function zoneLabel(level: DetailLevel): string {
  switch (level) {
    case 'amplio':
      return 'Grandes'
    case 'medio':
      return 'Medianas'
    case 'fino':
      return 'Pequeñas'
    default: {
      const exhaustive: never = level
      return exhaustive
    }
  }
}

function detailHint(level: DetailLevel): string {
  switch (level) {
    case 'amplio':
      return 'Son pocas zonas, fáciles de rellenar y rápidas de terminar.'
    case 'medio':
      return 'Conserva más rasgos de tu foto sin que pintar se vuelva difícil.'
    case 'fino':
      return 'Tiene muchas zonas pequeñas: se parece más a tu foto y toma más tiempo.'
    default: {
      const exhaustive: never = level
      return exhaustive
    }
  }
}

function paperSizeCm(format: PaperFormat): string {
  const [width, height] = PAPER_MM[format]
  return `${formatCm(width)} × ${formatCm(height)} cm`
}

function printNote(format: PaperFormat, output: StudioOutput): string {
  if (output === 'kit') {
    return `Recibes un lienzo de ${formatPaperLabel(format)} listo para pintar.`
  }
  if (isCanvasFormat(format)) {
    return `Se imprime en una hoja de ${formatPaperLabel(format)} a tamaño real.`
  }
  return `Se imprime en una hoja ${formatPaperLabel(format)} de ${paperSizeCm(format)}, con margen alrededor.`
}

export function StudioControls({
  params,
  output,
  digitalSupport,
  intention,
  onOutputChange,
  onDigitalSupportChange,
  onIntentionChange,
  onParamsChange,
  onAdjustCrop,
  technicalData,
  debug = false,
  onTechnicalDataChange,
  totalZones = null,
}: StudioControlsProps) {
  const digital = !KIT_ORDERING_ENABLED || output === 'digital'
  const canvasMode = !digital || digitalSupport === 'canvas'
  const presets = detailPresets(params.paper_format)
  const activePreset = presets.find(
    (preset) =>
      preset.detail_level === params.detail_level &&
      preset.num_colors === params.num_colors &&
      params.min_region_mm2 === null,
  )
  const customZone = DETAIL_LEVELS.find((level) => MIN_REGION_MM2[level] === params.min_region_mm2)
  const zoneLevel = customZone ?? params.detail_level
  const [sheetWidth, sheetHeight] = PAPER_MM[params.paper_format]
  const minRegionMm2 =
    (params.min_region_mm2 ?? MIN_REGION_MM2[params.detail_level]) *
    formatDetailScale(sheetWidth, sheetHeight) ** 2
  const style = STYLES.find((item) => item.value === params.palette_style) ?? STYLES[0]

  function handleColors(event: ChangeEvent<HTMLInputElement>) {
    onParamsChange({ num_colors: clampNumColors(Number(event.target.value)) })
  }

  return (
    <div className="studio-controls">
      {KIT_ORDERING_ENABLED ? (
        <section className="control-group" aria-labelledby="control-output">
          <h2 id="control-output">¿Qué quieres?</h2>
          <div className="choice-grid" role="group" aria-labelledby="control-output">
            <button
              type="button"
              className="choice-card output-card"
              aria-pressed={digital}
              onClick={() => onOutputChange('digital')}
            >
              <Icon name="file" size={18} />
              <span>Plantilla digital PDF</span>
            </button>
            <button
              type="button"
              className="choice-card output-card"
              aria-pressed={!digital}
              onClick={() => onOutputChange('kit')}
            >
              <Icon name="brush" size={18} />
              <span>Kit físico en lienzo</span>
            </button>
          </div>
        </section>
      ) : null}

      {digital ? (
        <section className="control-group" aria-labelledby="control-style">
          <h2 id="control-style">Estilo</h2>
          <div className="style-grid" role="group" aria-labelledby="control-style">
            {STYLES.map((item) => (
              <button
                key={item.value}
                type="button"
                className="choice-card style-card"
                aria-pressed={params.palette_style === item.value}
                onClick={() => onParamsChange({ palette_style: item.value })}
              >
                <img src={item.thumb} alt="" width={160} height={160} />
                <span>{item.label}</span>
                {params.palette_style === item.value ? (
                  <span className="style-check" aria-hidden="true">
                    <Icon name="check" size={10} />
                  </span>
                ) : null}
              </button>
            ))}
            <button type="button" className="choice-card style-card is-soon" disabled>
              <img src={popArtThumb} alt="" width={160} height={160} />
              <span>Pop art</span>
              <span className="style-soon">Próximamente</span>
            </button>
          </div>
          <p className="control-hint">{style.hint}</p>
        </section>
      ) : null}

      <section className="control-group" aria-labelledby="control-size">
        <div className="control-heading">
          <h2 id="control-size">Tamaño de la obra</h2>
          {digital ? (
            <div className="pill-switch" role="group" aria-label="¿Dónde lo imprimes?">
              <button
                type="button"
                aria-pressed={digitalSupport === 'paper'}
                onClick={() => onDigitalSupportChange('paper')}
              >
                Papel
              </button>
              <button
                type="button"
                aria-pressed={digitalSupport === 'canvas'}
                onClick={() => onDigitalSupportChange('canvas')}
              >
                Lienzo
              </button>
            </div>
          ) : null}
        </div>
        <div
          className={`choice-grid${canvasMode ? '' : ' is-three'}`}
          role="group"
          aria-labelledby="control-size"
        >
          {(canvasMode ? CANVAS_FORMATS : PAPER_FORMATS).map((format) => (
            <button
              key={format}
              type="button"
              className="choice-card size-card"
              aria-pressed={params.paper_format === format}
              onClick={() => onParamsChange({ paper_format: format })}
            >
              {format === '40x50' ? <span className="size-badge">Recomendado</span> : null}
              <strong>{formatPaperLabel(format)}</strong>
            </button>
          ))}
        </div>
        <p className="control-hint control-note">
          <Icon name="grid" size={14} />
          <span>{printNote(params.paper_format, output)}</span>
        </p>
      </section>

      <section className="control-group" aria-labelledby="control-detail">
        <h2 id="control-detail">Nivel de detalle</h2>
        <div className="choice-grid is-three" role="group" aria-labelledby="control-detail">
          {presets.map((preset) => (
            <button
              key={preset.detail_level}
              type="button"
              className="choice-card detail-card"
              aria-pressed={activePreset === preset}
              title={detailHint(preset.detail_level)}
              onClick={() => onParamsChange({ ...preset })}
            >
              <span>{formatDetailLabel(preset.detail_level)}</span>
              <span className="detail-count tabular">{preset.num_colors} colores</span>
            </button>
          ))}
        </div>
        <p className="control-hint" aria-live="polite">
          <strong>
            {activePreset ? formatDetailLabel(params.detail_level) : 'Personalizado'} ·{' '}
            {params.num_colors} colores · zonas {zoneLabel(zoneLevel).toLowerCase()}
          </strong>
          . {detailHint(zoneLevel)}
          {totalZones !== null ? (
            <span className="detail-total tabular"> Tu plantilla tiene {formatZones(totalZones)}.</span>
          ) : null}
        </p>
      </section>

      <div className="control-secondary">
        <button type="button" className="btn studio-crop-btn" onClick={onAdjustCrop}>
          <Icon name="crop" size={16} />
          Ajustar encuadre
        </button>
        {params.crop ? (
          <button
            type="button"
            className="btn btn-ghost studio-restore-btn"
            onClick={() => onParamsChange({ crop: null })}
          >
            Restaurar foto completa
          </button>
        ) : null}

        <details className="studio-advanced">
          <summary>
            <Icon name="chevron" size={14} />
            Ajustes avanzados
          </summary>
          <div className="studio-advanced-body">
            <div className="field">
              <span className="field-label" id="control-orientation">Orientación</span>
              <div
                className="segmented segmented-orientation"
                role="group"
                aria-labelledby="control-orientation"
              >
                {ORIENTATIONS.map((orientation) => (
                  <button
                    key={orientation}
                    type="button"
                    aria-pressed={params.orientation === orientation}
                    onClick={() => onParamsChange({ orientation })}
                  >
                    {orientationLabel(orientation)}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <div className="field-heading">
                <label htmlFor="studio-color-count">Cantidad de colores</label>
                <output className="color-count tabular" htmlFor="studio-color-count">
                  {params.num_colors}
                </output>
              </div>
              <div className="studio-slider">
                <span className="tabular">{NUM_COLORS_MIN}</span>
                <input
                  id="studio-color-count"
                  type="range"
                  min={NUM_COLORS_MIN}
                  max={NUM_COLORS_MAX}
                  step={1}
                  value={params.num_colors}
                  onChange={handleColors}
                />
                <span className="tabular">{NUM_COLORS_MAX}</span>
              </div>
            </div>

            <div className="field">
              <span className="field-label" id="control-zones">Tamaño de zonas</span>
              <div className="segmented" role="group" aria-labelledby="control-zones">
                {DETAIL_LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={params.detail_level === level}
                    onClick={() => onParamsChange({ detail_level: level })}
                  >
                    {zoneLabel(level)}
                  </button>
                ))}
              </div>
            </div>

            {digital ? (
              <div className="field">
                <span className="field-label" id="control-min-zone">Tamaño mínimo de las zonas</span>
                <div
                  className="segmented segmented-grid"
                  role="group"
                  aria-labelledby="control-min-zone"
                >
                  <button
                    type="button"
                    aria-pressed={params.min_region_mm2 === null}
                    onClick={() => onParamsChange({ min_region_mm2: null })}
                  >
                    Según el nivel
                  </button>
                  {DETAIL_LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={params.min_region_mm2 === MIN_REGION_MM2[level]}
                      onClick={() => onParamsChange({ min_region_mm2: MIN_REGION_MM2[level] })}
                    >
                      {zoneLabel(level)}
                    </button>
                  ))}
                </div>
                <p className="control-hint">
                  Las zonas más pequeñas que esto se unen con la de al lado.
                  {debug ? (
                    <span className="tabular"> Mínimo: {formatMm(minRegionMm2)} mm².</span>
                  ) : null}
                </p>
              </div>
            ) : null}

            <div className="field">
              <label className="studio-face-toggle">
                <input
                  type="checkbox"
                  checked={params.enhance_faces}
                  onChange={(event) => onParamsChange({ enhance_faces: event.target.checked })}
                />
                <span>Mejorar rostros</span>
              </label>
              <p className="control-hint">
                Cuida los ojos, la boca y el tono de piel, y aclara suavemente las caras en sombra.
              </p>
            </div>

            <div className="field">
              <span className="field-label" id="control-intention">¿Para quién es?</span>
              <div
                className="segmented segmented-two"
                role="group"
                aria-labelledby="control-intention"
              >
                <button
                  type="button"
                  aria-pressed={intention === 'self'}
                  onClick={() => onIntentionChange('self')}
                >
                  Para mí
                </button>
                <button
                  type="button"
                  aria-pressed={intention === 'gift'}
                  onClick={() => onIntentionChange('gift')}
                >
                  Es un regalo
                </button>
              </div>
              {intention === 'gift' && !digital ? (
                <p className="control-hint">
                  El kit llega en empaque neutro. Confirmamos los detalles contigo antes del pedido.
                </p>
              ) : null}
            </div>

            <label className="studio-face-toggle">
              <input
                type="checkbox"
                checked={technicalData}
                onChange={(event) => onTechnicalDataChange(event.target.checked)}
              />
              <span>Mostrar datos técnicos</span>
            </label>
          </div>
        </details>
      </div>
    </div>
  )
}
