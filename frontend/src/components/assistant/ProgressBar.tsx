type ProgressBarProps = {
  paintedCount: number
  totalCount: number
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
    return `${oneDecimal.toLocaleString('es-ES', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} %`
  }

  return `${Math.min(99, Math.round(pct)).toLocaleString('es-ES')} %`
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

export function ProgressBar({ paintedCount, totalCount }: ProgressBarProps) {
  const percentLabel = formatProgressPercent(paintedCount, totalCount)
  const ratio = totalCount > 0 ? paintedCount / totalCount : 0
  const ariaValue = Math.round(ratio * 1000) / 10

  return (
    <div
      className="progress-block"
      title={`${paintedCount} de ${totalCount} regiones pintadas`}
    >
      <div
        className={`progress-track${paintedCount <= 0 ? ' is-empty' : ''}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ariaValue}
        aria-label="Porcentaje de regiones pintadas"
      >
        <div
          className="progress-fill"
          style={{ width: progressBarWidth(paintedCount, totalCount) }}
        />
      </div>
      <span className="progress-value tabular">{percentLabel.replace(' ', '')}</span>
    </div>
  )
}
