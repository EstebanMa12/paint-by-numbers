import { Icon } from '../Icon'
import '../../styles/palette.css'

export function PaletteLegend() {
  return (
    <ul className="palette-legend" aria-label="Leyenda de la paleta">
      <li>
        <span className="palette-legend-mark" aria-hidden="true" />
        Pendiente
      </li>
      <li>
        <span className="palette-legend-mark is-selected" aria-hidden="true" />
        Elegido
      </li>
      <li>
        <span className="palette-legend-mark is-completed" aria-hidden="true">
          <Icon name="check" size={9} />
        </span>
        Completado
      </li>
    </ul>
  )
}
