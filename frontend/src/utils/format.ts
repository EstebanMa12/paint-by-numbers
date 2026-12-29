import type { DetailLevel, KitFinish, PaletteStyle, PaperFormat } from '../types/api'

export const LOCALE = 'es-CO'

export function formatNumber(value: number, maximumFractionDigits = 0): string {
  return value.toLocaleString(LOCALE, { maximumFractionDigits })
}

export function formatCm(mm: number): string {
  return formatNumber(mm / 10, 1)
}

export function formatDetailLabel(level: DetailLevel): string {
  switch (level) {
    case 'amplio':
      return 'Fácil'
    case 'medio':
      return 'Detallado'
    case 'fino':
      return 'Muy detallado'
    default: {
      const exhaustive: never = level
      return exhaustive
    }
  }
}

export function formatPct(value: number): string {
  return `${value.toLocaleString(LOCALE, { maximumFractionDigits: 1 })}%`
}

export function formatMm(value: number): string {
  return value.toLocaleString(LOCALE, { maximumFractionDigits: 1 })
}

export function formatMs(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toLocaleString(LOCALE, {
      maximumFractionDigits: 1,
      minimumFractionDigits: 1,
    })} s`
  }
  return `${Math.round(value).toLocaleString(LOCALE)} ms`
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

export function formatZones(count: number): string {
  return `${formatNumber(count)} ${count === 1 ? 'zona' : 'zonas'}`
}

export function formatStyleLabel(style: PaletteStyle): string {
  switch (style) {
    case 'fiel':
      return 'Fiel a la foto'
    case 'vibrante':
      return 'Vibrante'
    default: {
      const exhaustive: never = style
      return exhaustive
    }
  }
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })
}
