import type { PaletteColor } from '../../types/api'
import { formatZones } from '../../utils/format'
import { Icon } from '../Icon'
import { swatchTone } from './paletteModel'
import '../../styles/palette.css'

interface PaletteSwatchProps {
  color: PaletteColor
  selected: boolean
  completed: boolean
  onSelect: (index: number) => void
  description?: string
}

export function PaletteSwatch({ color, selected, completed, onSelect, description }: PaletteSwatchProps) {
  const zones = color.region_count != null ? `, ${formatZones(color.region_count)}` : ''
  const status = completed ? ', completado' : ''
  const detail = description ? `, ${description}` : zones
  const label = `Color ${color.index}${detail}${status}`
  return (
    <button
      type="button"
      className={`palette-swatch is-${swatchTone(color.rgb)}${selected ? ' is-selected' : ''}${completed ? ' is-completed' : ''}`}
      style={{ backgroundColor: color.hex }}
      aria-pressed={selected}
      aria-label={label}
      title={label}
      onClick={() => onSelect(color.index)}
    >
      <span className="palette-swatch-number tabular" aria-hidden="true">
        {color.index}
      </span>
      {completed ? (
        <span className="palette-swatch-check" aria-hidden="true">
          <Icon name="check" size={10} />
        </span>
      ) : null}
    </button>
  )
}
