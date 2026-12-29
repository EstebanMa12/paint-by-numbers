export function formatPct(value: number): string {
  return `${value.toLocaleString('es-ES', { maximumFractionDigits: 1 })}%`
}

export function formatMm(value: number): string {
  return value.toLocaleString('es-ES', { maximumFractionDigits: 1 })
}

export function formatMs(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toLocaleString('es-ES', {
      maximumFractionDigits: 1,
      minimumFractionDigits: 1,
    })} s`
  }
  return `${Math.round(value).toLocaleString('es-ES')} ms`
}
