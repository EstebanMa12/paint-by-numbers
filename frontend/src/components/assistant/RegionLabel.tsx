import { memo } from 'react'
import type { RegionVector } from '../../types/api'
import { screenLabelSizeMm, shouldShowRegionLabel } from '../../utils/labelMetrics'

type RegionLabelProps = {
  region: RegionVector
  painted: boolean
  active: boolean
  fill: string
  formatScale: number
  pxPerMm: number
  highContrast: boolean
}

function RegionLabelComponent({
  region,
  painted,
  active,
  fill,
  formatScale,
  pxPerMm,
  highContrast,
}: RegionLabelProps) {
  const smallFeature = Boolean(region.small_feature)
  if (
    !shouldShowRegionLabel(
      region.readable,
      region.label_radius,
      region.color_index,
      formatScale,
      smallFeature ? { active, pxPerMm } : undefined,
    )
  ) {
    return null
  }

  const size = screenLabelSizeMm(region.label_radius, formatScale, pxPerMm, active, smallFeature)
  const outlined = highContrast && !painted
  const style = outlined
    ? {
        fill: 'var(--color-canvas-ink-dark)',
        stroke: 'var(--color-canvas-ink-light)',
        strokeWidth: size * 0.32,
        strokeLinejoin: 'round' as const,
        paintOrder: 'stroke',
      }
    : active
      ? {
          fill,
          stroke: fill === 'var(--color-canvas-ink-light)' ? 'var(--color-canvas-ink-dark)' : 'var(--color-canvas-ink-light)',
          strokeWidth: size * 0.18,
          strokeLinejoin: 'round' as const,
          paintOrder: 'stroke',
        }
      : smallFeature
        ? {
            fill,
            stroke: 'var(--color-canvas-ink-light)',
            strokeWidth: size * 0.25,
            strokeLinejoin: 'round' as const,
            paintOrder: 'stroke',
          }
        : { fill }

  return (
    <text
      x={region.label_x}
      y={region.label_y}
      fontSize={size}
      fontWeight={active || highContrast ? 800 : 600}
      textAnchor="middle"
      dominantBaseline="central"
      style={style}
      opacity={painted ? 0.25 : 1}
    >
      {region.color_index}
    </text>
  )
}

export const RegionLabel = memo(RegionLabelComponent)
