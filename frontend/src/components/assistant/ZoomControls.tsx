import { Icon } from '../Icon'

type ZoomControlsProps = {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
}

export function ZoomControls({ onZoomIn, onZoomOut, onFit }: ZoomControlsProps) {
  return (
    <div className="zoom-pill zoom-controls" role="group" aria-label="Zoom del lienzo">
      <button
        type="button"
        className="icon-btn zoom-btn"
        onClick={onZoomOut}
        aria-label="Alejar"
        title="Alejar"
      >
        <Icon name="minus" size={17} />
      </button>
      <button
        type="button"
        className="icon-btn zoom-btn"
        onClick={onZoomIn}
        aria-label="Acercar"
        title="Acercar"
      >
        <Icon name="plus" size={17} />
      </button>
      <span className="zoom-divider" aria-hidden="true" />
      <button type="button" className="zoom-fit" onClick={onFit}>
        Ajustar
      </button>
    </div>
  )
}
