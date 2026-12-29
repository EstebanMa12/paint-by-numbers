import type { PaletteColor, RegionVector } from '../../types/api'

export type PaletteFilter = 'all' | 'pending' | 'completed'

export const PALETTE_FILTERS: PaletteFilter[] = ['all', 'pending', 'completed']

export function paletteFilterLabel(filter: PaletteFilter): string {
  switch (filter) {
    case 'all':
      return 'Todos'
    case 'pending':
      return 'Pendientes'
    case 'completed':
      return 'Completados'
    default: {
      const exhaustive: never = filter
      return exhaustive
    }
  }
}

export function filterPalette(
  palette: PaletteColor[],
  filter: PaletteFilter,
  completed: ReadonlySet<number>,
): PaletteColor[] {
  switch (filter) {
    case 'all':
      return palette
    case 'pending':
      return palette.filter((color) => !completed.has(color.index))
    case 'completed':
      return palette.filter((color) => completed.has(color.index))
    default: {
      const exhaustive: never = filter
      return exhaustive
    }
  }
}

/** Índices de los colores cuyas zonas están todas pintadas. */
export function completedColors(
  regions: readonly Pick<RegionVector, 'id' | 'color_index'>[],
  paintedIds: ReadonlySet<number>,
): Set<number> {
  const seen = new Set<number>()
  const open = new Set<number>()
  for (const region of regions) {
    seen.add(region.color_index)
    if (!paintedIds.has(region.id)) {
      open.add(region.color_index)
    }
  }
  return new Set([...seen].filter((index) => !open.has(index)))
}

function channel(value: number): number {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

export type SwatchTone = 'light' | 'dark' | 'mid'

/** Tono de la muestra para elegir una tinta legible sobre ella. */
export function swatchTone([r, g, b]: PaletteColor['rgb']): SwatchTone {
  const luminance = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  if (luminance >= 0.23) return 'light'
  if (luminance <= 0.18) return 'dark'
  return 'mid'
}
