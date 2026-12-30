import { PALETTE_FILTERS, paletteFilterLabel, type PaletteFilter } from './paletteModel'
import '../../styles/palette.css'

interface PaletteFiltersProps {
  value: PaletteFilter
  onChange: (filter: PaletteFilter) => void
  label?: string
}

export function PaletteFilters({ value, onChange, label = 'Filtrar colores' }: PaletteFiltersProps) {
  return (
    <div className="palette-filters" role="group" aria-label={label}>
      {PALETTE_FILTERS.map((filter) => (
        <button
          key={filter}
          type="button"
          className={`palette-filter${value === filter ? ' is-active' : ''}`}
          aria-pressed={value === filter}
          onClick={() => onChange(filter)}
        >
          {paletteFilterLabel(filter)}
        </button>
      ))}
    </div>
  )
}
