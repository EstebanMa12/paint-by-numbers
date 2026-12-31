const A4_MAJOR_SIDE_MM = 297
const MIN_READABLE_RADIUS_MM = 1.4
const MIN_READABLE_RADIUS_TWO_DIGIT_MM = 1.9

export function formatDetailScale(widthMm: number, heightMm: number): number {
  return Math.max(1, Math.max(widthMm, heightMm) / A4_MAJOR_SIDE_MM)
}

export function readableRadiusMm(colorIndex: number, formatScale: number): number {
  const base =
    colorIndex >= 10 ? MIN_READABLE_RADIUS_TWO_DIGIT_MM : MIN_READABLE_RADIUS_MM
  return base * formatScale
}

export function labelFontSizeMm(radiusMm: number, formatScale: number): number {
  const minMm = 1.25 * formatScale
  const maxMm = 3.6 * formatScale
  return Math.min(maxMm, Math.max(minMm, radiusMm * 0.92))
}

/** Espacio en pantalla que necesita el número de un rasgo diminuto. */
const SMALL_FEATURE_ROOM_PX = 3.2

export function shouldShowRegionLabel(
  readable: boolean,
  labelRadius: number,
  colorIndex: number,
  formatScale: number,
  smallFeature?: { active: boolean; pxPerMm: number },
): boolean {
  if (readable) {
    return true
  }
  if (smallFeature) {
    // Se muestran al acercarse o al elegir su color.
    return smallFeature.active || labelRadius * smallFeature.pxPerMm >= SMALL_FEATURE_ROOM_PX
  }
  return labelRadius >= readableRadiusMm(colorIndex, formatScale)
}

export const LABEL_MIN_PX = 8
export const LABEL_ACTIVE_MIN_PX = 11
export const LABEL_MAX_PX = 18

/** Tamaño del número en mm, limitado a un rango legible en pantalla. */
export function screenLabelSizeMm(
  radiusMm: number,
  formatScale: number,
  pxPerMm: number,
  active: boolean,
  smallFeature = false,
): number {
  const natural = labelFontSizeMm(radiusMm, formatScale) * pxPerMm
  if (active) {
    return Math.min(LABEL_MAX_PX, Math.max(LABEL_ACTIVE_MIN_PX, natural)) / pxPerMm
  }
  if (smallFeature) {
    return Math.min(LABEL_MAX_PX, Math.max(LABEL_MIN_PX, radiusMm * pxPerMm * 1.4)) / pxPerMm
  }
  // Los números inactivos no desbordan demasiado su zona.
  const room = radiusMm * pxPerMm * 1.6
  const px = Math.min(LABEL_MAX_PX, Math.max(natural, Math.min(LABEL_MIN_PX, room)))
  return px / pxPerMm
}

/** Escala redondeada para no recalcular los números en cada movimiento. */
export function quantizeScale(scale: number): number {
  return 2 ** (Math.round(Math.log2(Math.max(scale, 0.01)) * 8) / 8)
}

export function typicalLabelMm(radii: number[], formatScale: number): number {
  if (radii.length === 0) return 0
  const sorted = [...radii].sort((a, b) => a - b)
  return labelFontSizeMm(sorted[Math.floor(sorted.length / 2)], formatScale)
}
