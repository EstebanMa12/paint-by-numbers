import type { KitFinish, PaperFormat } from '../types/api'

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

export function formatPaperLabel(format: PaperFormat): string {
  switch (format) {
    case 'A4':
      return 'A4'
    case 'Carta':
      return 'Carta'
    case 'A3':
      return 'A3'
    case '40x50':
      return '40 × 50 cm'
    case '60x75':
      return '60 × 75 cm'
    default: {
      const exhaustive: never = format
      return exhaustive
    }
  }
}

export function formatFinishLabel(finish: KitFinish): string {
  switch (finish) {
    case 'enrollado':
      return 'Enrollado'
    case 'bastidor':
      return 'En bastidor'
    default: {
      const exhaustive: never = finish
      return exhaustive
    }
  }
}
