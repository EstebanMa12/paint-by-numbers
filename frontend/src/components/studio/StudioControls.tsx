import type { ChangeEvent } from 'react'
import {
  NUM_COLORS_MAX,
  NUM_COLORS_MIN,
  clampNumColors,
} from '../../types/api'
import type {
  DetailLevel,
  Orientation,
  PaletteStyle,
  PaperFormat,
  StudioParams,
} from '../../types/api'

type StudioControlsProps = {
  params: StudioParams
  onChange: (params: StudioParams) => void
  assistantBaseUrl: string
  onAssistantBaseUrlChange: (value: string) => void
}

const PAPER_FORMATS: PaperFormat[] = ['A4', 'Carta', 'A3']
const ORIENTATIONS: Orientation[] = ['auto', 'portrait', 'landscape']
const DETAIL_LEVELS: DetailLevel[] = ['amplio', 'medio', 'fino']
const PALETTE_STYLES: PaletteStyle[] = ['fiel', 'vibrante']
const COLOR_PRESETS = [
  { value: 12, label: 'Fácil' },
  { value: 18, label: 'Equilibrado' },
  { value: 24, label: 'Detallado' },
] as const

function paperFormatLabel(format: PaperFormat): string {
  switch (format) {
    case 'A4':
      return 'A4'
    case 'Carta':
      return 'Carta'
    case 'A3':
      return 'A3'
    default: {
      const exhaustive: never = format
      return exhaustive
    }
  }
}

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

export function StudioControls({
  params,
  onChange,
  assistantBaseUrl,
  onAssistantBaseUrlChange,
}: StudioControlsProps) {
  function patch(partial: Partial<StudioParams>) {
    onChange({ ...params, ...partial })
  }

  function handleColors(event: ChangeEvent<HTMLInputElement>) {
    patch({ num_colors: clampNumColors(Number(event.target.value)) })
  }

  return (
    <section className="studio-controls" aria-label="Ajustes de la plantilla">
      <div className="field">
        <span className="field-label">Formato físico</span>
        <div className="segmented" role="group" aria-label="Formato de papel">
          {PAPER_FORMATS.map((format) => (
            <button
              key={format}
              type="button"
              aria-pressed={params.paper_format === format}
              onClick={() => patch({ paper_format: format })}
            >
              {paperFormatLabel(format)}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="field-label">Orientación</span>
        <div className="segmented segmented-orientation" role="group" aria-label="Orientación">
          {ORIENTATIONS.map((orientation) => (
            <button
              key={orientation}
              type="button"
              aria-pressed={params.orientation === orientation}
              onClick={() => patch({ orientation })}
            >
              {orientationLabel(orientation)}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <div className="field-heading">
          <label htmlFor="studio-color-count">Cantidad de colores</label>
          <output className="color-count mono" htmlFor="studio-color-count">
            {params.num_colors}
          </output>
        </div>
        <div className="color-presets" role="group" aria-label="Presets de colores">
          {COLOR_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              className="color-preset"
              aria-pressed={params.num_colors === preset.value}
              onClick={() => patch({ num_colors: preset.value })}
            >
              {preset.label} {preset.value}
            </button>
          ))}
        </div>
        <div className="studio-slider">
          <span className="mono">{NUM_COLORS_MIN}</span>
          <input
            id="studio-color-count"
            type="range"
            min={NUM_COLORS_MIN}
            max={NUM_COLORS_MAX}
            step={1}
            value={params.num_colors}
            onChange={handleColors}
          />
          <span className="mono">{NUM_COLORS_MAX}</span>
        </div>
      </div>

      <div className="field">
        <span className="field-label">Nivel de detalle</span>
        <div className="segmented" role="group" aria-label="Nivel de detalle">
          {DETAIL_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={params.detail_level === level}
              onClick={() => patch({ detail_level: level })}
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
              onClick={() => patch({ palette_style: style })}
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
            onChange={(event) => patch({ enhance_faces: event.target.checked })}
          />
          <span>Mejorar rostros</span>
        </label>
        <p className="muted studio-small">
          Conserva mejor los rasgos y aclara suavemente las caras en sombra.
        </p>
      </div>

      <details className="studio-lan-field">
        <summary>Conexión del celular</summary>
        <div className="field">
          <label htmlFor="assistant-base-url">URL del asistente en la red local</label>
          <input
            id="assistant-base-url"
            className="text-input"
            type="url"
            value={assistantBaseUrl}
            placeholder="http://192.168.x.x:5173"
            onChange={(event) => onAssistantBaseUrlChange(event.target.value)}
          />
          <p className="muted studio-lan-hint">
            Usa la IP de tu computadora para escanear el QR desde otro dispositivo.
          </p>
        </div>
      </details>
    </section>
  )
}
