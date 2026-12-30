import { Icon } from '../Icon'

type ZoomControlsProps = {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
}

export function ZoomControls({ onZoomIn, onZoomOut, onFit }: ZoomControlsProps) {
  return (
    <div className="zoom-controls" role="group" aria-label="Acercamiento del lienzo">
      <button type="button" className="zoom-btn" onClick={onZoomIn} aria-label="Acercar" title="Acercar">
        <Icon name="plus" size={20} />
      </button>
      <button type="button" className="zoom-btn" onClick={onZoomOut} aria-label="Alejar" title="Alejar">
        <Icon name="minus" size={20} />
      </button>
      <button type="button" className="zoom-btn zoom-fit-btn" onClick={onFit} title="Ver la obra completa">
        Ajustar
      </button>
    </div>
  )
}
