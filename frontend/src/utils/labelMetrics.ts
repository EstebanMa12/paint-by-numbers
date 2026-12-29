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

export function shouldShowRegionLabel(
  readable: boolean,
  labelRadius: number,
  colorIndex: number,
  formatScale: number,
): boolean {
  if (readable) {
    return true
  }
  return labelRadius >= readableRadiusMm(colorIndex, formatScale)
}
