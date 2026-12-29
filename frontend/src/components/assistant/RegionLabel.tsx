import { memo } from 'react'
import type { RegionVector } from '../../types/api'
import { labelFontSizeMm, shouldShowRegionLabel } from '../../utils/labelMetrics'

type RegionLabelProps = {
  region: RegionVector
  painted: boolean
  dimmed: boolean
  fill: string
  formatScale: number
}

function RegionLabelComponent({
  region,
  painted,
  dimmed,
  fill,
  formatScale,
}: RegionLabelProps) {
  if (
    !shouldShowRegionLabel(
      region.readable,
      region.label_radius,
      region.color_index,
      formatScale,
    )
  ) {
    return null
  }

  const opacity = painted ? 0.22 : dimmed ? 0.58 : 0.94

  return (
    <text
      x={region.label_x}
      y={region.label_y}
      fontSize={labelFontSizeMm(region.label_radius, formatScale)}
      textAnchor="middle"
      dominantBaseline="central"
      style={{ fill }}
      opacity={opacity}
    >
      {region.color_index}
    </text>
  )
}

export const RegionLabel = memo(RegionLabelComponent)
