import type { PaletteColor } from '../../types/api'
import { PaletteSwatch } from './PaletteSwatch'

interface PaletteGridProps {
  colors: PaletteColor[]
  selected: number | null
  completed: ReadonlySet<number>
  onSelect: (index: number) => void
  label?: string
  describe?: (color: PaletteColor) => string
}

export function PaletteGrid({ colors, selected, completed, onSelect, label = 'Colores de la paleta', describe }: PaletteGridProps) {
  return (
    <ul className="palette-grid" aria-label={label}>
      {colors.map((color) => (
        <li key={color.index}>
          <PaletteSwatch
            color={color}
            selected={color.index === selected}
            completed={completed.has(color.index)}
            onSelect={onSelect}
            description={describe?.(color)}
          />
        </li>
      ))}
    </ul>
  )
}
