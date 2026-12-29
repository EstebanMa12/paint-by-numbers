import type { ChangeEvent } from 'react'
import {
  NUM_COLORS_MAX,
  NUM_COLORS_MIN,
  clampNumColors,
} from '../../types/api'
import type {
  DetailLevel,
  KitFinish,
  Orientation,
  PaletteStyle,
  PaperFormat,
  StudioParams,
} from '../../types/api'
import { formatFinishLabel, formatPaperLabel } from '../../utils/format'
import type { DigitalSupport, StudioOutput } from '../../utils/studioModes'

type StudioControlsProps = {
  params: StudioParams
  output: StudioOutput
  digitalSupport: DigitalSupport
  kitFinish: KitFinish
  onOutputChange: (output: StudioOutput) => void
  onDigitalSupportChange: (support: DigitalSupport) => void
  onKitFinishChange: (finish: KitFinish) => void
  onParamsChange: (partial: Partial<StudioParams>) => void
  technicalData: boolean
  onTechnicalDataChange: (value: boolean) => void
  part?: 'all' | 'output' | 'settings'
}

const PAPER_FORMATS: PaperFormat[] = ['A4', 'Carta', 'A3']
const CANVAS_FORMATS: PaperFormat[] = ['40x50', '60x75']
const ORIENTATIONS: Orientation[] = ['auto', 'portrait', 'landscape']
const DETAIL_LEVELS: DetailLevel[] = ['amplio', 'medio', 'fino']
const PALETTE_STYLES: PaletteStyle[] = ['fiel', 'vibrante']
const PAPER_COLOR_PRESETS = [
  { value: 12, label: 'Fácil' },
  { value: 18, label: 'Equilibrado' },
  { value: 24, label: 'Detallado' },
] as const
const CANVAS_COLOR_PRESETS = [
  { value: 24, label: '24 · Estándar' },
  { value: 36, label: '36 · Detallado' },
  { value: 48, label: '48 · Muy detallado' },
] as const
const KIT_FINISHES: KitFinish[] = ['enrollado', 'bastidor']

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

function detailLevelLabel(level: DetailLevel): string {
  switch (level) {
    case 'amplio':
      return 'Amplio'
    case 'medio':
      return 'Medio'
    case 'fino':
      return 'Fino'
    default: {
      const exhaustive: never = level
      return exhaustive
    }
  }
}

function paletteStyleLabel(style: PaletteStyle): string {
  switch (style) {
    case 'fiel':
      return 'Fiel a la foto'
    case 'vibrante':
      return 'Vibrante'
    default: {
      const exhaustive: never = style
      return exhaustive
    }
  }
}

function outputLabel(output: StudioOutput): string {
  switch (output) {
    case 'digital':
      return 'Plantilla digital PDF'
    case 'kit':
      return 'Kit físico en lienzo'
    default: {
      const exhaustive: never = output
      return exhaustive
    }
  }
}

function supportLabel(support: DigitalSupport): string {
  switch (support) {
    case 'paper':
      return 'Papel'
    case 'canvas':
      return 'Lienzo'
    default: {
      const exhaustive: never = support
      return exhaustive
    }
  }
}

function canvasHint(format: PaperFormat): string {
  switch (format) {
    case '40x50':
      return 'Recomendado'
    case '60x75':
      return 'Más grande'
    case 'A4':
    case 'Carta':
    case 'A3':
      return ''
    default: {
      const exhaustive: never = format
      return exhaustive
    }
  }
}

export function StudioControls({
  params,
  output,
  digitalSupport,
  kitFinish,
  onOutputChange,
  onDigitalSupportChange,
  onKitFinishChange,
  onParamsChange,
  technicalData,
  onTechnicalDataChange,
  part = 'all',
}: StudioControlsProps) {
  const canvasMode = output === 'kit' || digitalSupport === 'canvas'
  const showProcessing = output === 'digital'
  const showOutput = part !== 'settings'
  const showSettings = part !== 'output'

  function handleColors(event: ChangeEvent<HTMLInputElement>) {
    onParamsChange({ num_colors: clampNumColors(Number(event.target.value)) })
  }

  return (
    <section
      className={`studio-controls${part === 'output' ? ' studio-controls-output' : ''}`}
      aria-label={part === 'output' ? 'Tipo de salida' : 'Ajustes de la plantilla'}
    >
      {showOutput ? (
        <div className="field">
          <span className="field-label">Salida</span>
          <div className="segmented segmented-two segmented-output" role="group" aria-label="Tipo de salida">
            {(['digital', 'kit'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={output === value}
                onClick={() => onOutputChange(value)}
              >
                {outputLabel(value)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {showSettings && output === 'digital' ? (
        <div className="field">
          <span className="field-label">Soporte</span>
          <div className="segmented segmented-two" role="group" aria-label="Soporte digital">
            {(['paper', 'canvas'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={digitalSupport === value}
                onClick={() => onDigitalSupportChange(value)}
              >
                {supportLabel(value)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {showSettings && canvasMode ? (
        <div className="field">
          <span className="field-label">Tamaño del lienzo</span>
          <div className="size-cards" role="group" aria-label="Tamaño del lienzo">
            {CANVAS_FORMATS.map((format) => (
              <button
                key={format}
                type="button"
                className="size-card"
                aria-pressed={params.paper_format === format}
                onClick={() => onParamsChange({ paper_format: format })}
              >
                <strong>{formatPaperLabel(format)}</strong>
                <span>{canvasHint(format)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {showSettings && !canvasMode ? (
        <div className="field">
          <span className="field-label">Formato físico</span>
          <div className="segmented" role="group" aria-label="Formato de papel">
            {PAPER_FORMATS.map((format) => (
              <button
                key={format}
                type="button"
                aria-pressed={params.paper_format === format}
                onClick={() => onParamsChange({ paper_format: format })}
              >
                {formatPaperLabel(format)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {showSettings && output === 'kit' ? (
        <div className="field">
          <span className="field-label">Acabado</span>
          <div className="segmented segmented-two" role="group" aria-label="Acabado del kit">
            {KIT_FINISHES.map((finish) => {
              const blocked = params.paper_format === '60x75' && finish === 'bastidor'
              return (
                <button
                  key={finish}
                  type="button"
                  aria-pressed={kitFinish === finish}
                  disabled={blocked}
                  onClick={() => onKitFinishChange(finish)}
                >
                  {formatFinishLabel(finish)}
                </button>
              )
            })}
          </div>
          {params.paper_format === '60x75' ? (
            <p className="muted studio-small">
              En 60 × 75 cm el kit se envía solo enrollado. Por su tamaño, el envío en
              bastidor es voluminoso y frágil.
            </p>
          ) : null}
        </div>
      ) : null}

      {showSettings ? (
        <div className="field">
          <span className="field-label">Orientación</span>
          <div className="segmented segmented-orientation" role="group" aria-label="Orientación">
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
          {canvasMode ? (
            <p className="muted studio-small">
              Vertical es 4:5 y horizontal es 5:4.
            </p>
          ) : null}
        </div>
      ) : null}

      {showSettings ? (
        <div className="field">
          <div className="field-heading">
            <span className="field-label">Cantidad de colores</span>
            <output className="color-count tabular">{params.num_colors}</output>
          </div>
          {canvasMode ? (
            <div className="canvas-color-presets" role="group" aria-label="Presets de colores del lienzo">
              {CANVAS_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className="color-preset"
                  aria-pressed={params.num_colors === preset.value}
                  onClick={() => onParamsChange({ num_colors: preset.value })}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="color-presets" role="group" aria-label="Presets de colores">
                {PAPER_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className="color-preset"
                    aria-pressed={params.num_colors === preset.value}
                    onClick={() => onParamsChange({ num_colors: preset.value })}
                  >
                    {preset.label} {preset.value}
                  </button>
                ))}
              </div>
              <details className="studio-advanced">
                <summary>Ajustes avanzados</summary>
                <div className="field-heading">
                  <label htmlFor="studio-color-count">Control libre</label>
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
                <label className="studio-face-toggle studio-debug-toggle">
                  <input
                    type="checkbox"
                    checked={technicalData}
                    onChange={(event) => onTechnicalDataChange(event.target.checked)}
                  />
                  <span>Mostrar datos técnicos</span>
                </label>
              </details>
            </>
          )}
        </div>
      ) : null}

      {showSettings && showProcessing ? (
        <>
          <div className="field">
            <span className="field-label">Nivel de detalle</span>
            <div className="segmented" role="group" aria-label="Nivel de detalle">
              {DETAIL_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={params.detail_level === level}
                  onClick={() => onParamsChange({ detail_level: level })}
                >
                  {detailLevelLabel(level)}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Estilo de paleta</span>
            <div className="segmented segmented-two" role="group" aria-label="Estilo de paleta">
              {PALETTE_STYLES.map((style) => (
                <button
                  key={style}
                  type="button"
                  aria-pressed={params.palette_style === style}
                  onClick={() => onParamsChange({ palette_style: style })}
                >
                  {paletteStyleLabel(style)}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="studio-face-toggle">
              <input
                type="checkbox"
                checked={params.enhance_faces}
                onChange={(event) => onParamsChange({ enhance_faces: event.target.checked })}
              />
              <span>Mejorar rostros</span>
            </label>
            <p className="muted studio-small">
              Conserva mejor los rasgos y aclara suavemente las caras en sombra.
            </p>
          </div>

        </>
      ) : null}

      {showSettings && canvasMode ? (
        <details className="studio-advanced">
          <summary>Ajustes avanzados</summary>
          <label className="studio-face-toggle studio-debug-toggle">
            <input
              type="checkbox"
              checked={technicalData}
              onChange={(event) => onTechnicalDataChange(event.target.checked)}
            />
            <span>Mostrar datos técnicos</span>
          </label>
        </details>
      ) : null}
    </section>
  )
}
