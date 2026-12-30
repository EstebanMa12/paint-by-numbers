import { formatNumber } from '../../utils/format'
import { Icon } from '../Icon'
import type { ColorProgress } from './ColorDock'

type ProgressBarProps = {
  paintedCount: number
  totalCount: number
  completedColors: number
  totalColors: number
  activeColor: number | null
  activeProgress: ColorProgress | null
}

function formatProgressPercent(paintedCount: number, totalCount: number): string {
  if (totalCount <= 0 || paintedCount <= 0) {
    return '0 %'
  }
  if (paintedCount >= totalCount) {
    return '100 %'
  }

  const pct = (paintedCount / totalCount) * 100
  if (pct < 1) {
    const oneDecimal = Math.round(pct * 10) / 10
    if (oneDecimal <= 0) {
      return '<1 %'
    }
    return `${oneDecimal.toLocaleString('es-CO', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} %`
  }

  return `${Math.min(99, Math.round(pct)).toLocaleString('es-CO')} %`
}

function progressBarWidth(paintedCount: number, totalCount: number): string {
  if (totalCount <= 0 || paintedCount <= 0) {
    return '0%'
  }
  const pct = (paintedCount / totalCount) * 100
  if (pct < 1) {
    return `${Math.max(pct, 0.8)}%`
  }
  return `${pct}%`
}

export function ProgressBar({
  paintedCount,
  totalCount,
  completedColors,
  totalColors,
  activeColor,
  activeProgress,
}: ProgressBarProps) {
  const percentLabel = formatProgressPercent(paintedCount, totalCount)
  const ratio = totalCount > 0 ? paintedCount / totalCount : 0
  const ariaValue = Math.round(ratio * 1000) / 10

  return (
    <section
      className="progress-block"
      aria-label="Avance de tu cuadro"
      title={`${paintedCount} de ${totalCount} zonas pintadas`}
    >
      <div
        className={`progress-track${paintedCount <= 0 ? ' is-empty' : ''}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ariaValue}
        aria-valuetext={`${percentLabel} pintado`}
        aria-label="Porcentaje de zonas pintadas"
      >
        <div
          className="progress-fill"
          style={{ width: progressBarWidth(paintedCount, totalCount) }}
        />
      </div>
      <div className="progress-meta tabular">
        <span>
          <strong>{percentLabel}</strong> pintado · {completedColors} de {totalColors} colores
        </span>
        {activeColor !== null && activeProgress ? (
          <strong className="progress-color">
            Color {activeColor}: {formatNumber(activeProgress.painted)} de{' '}
            {formatNumber(activeProgress.total)} {activeProgress.total === 1 ? 'zona' : 'zonas'}
          </strong>
        ) : null}
      </div>
      <p className="progress-storage">
        <Icon name="device" size={13} />
        Tu avance se guarda solo en este dispositivo.
      </p>
    </section>
  )
}
