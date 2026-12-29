import { memo } from 'react'
import type { RegionVector } from '../../types/api'

type RegionLabelProps = {
  region: RegionVector
  painted: boolean
  dimmed: boolean
  fill: string
}

function labelFontSize(radius: number): number {
  return Math.max(1.2, radius * 0.92)
}

function RegionLabelComponent({
  region,
  painted,
  dimmed,
  fill,
}: RegionLabelProps) {
  if (region.label_radius < 0.7) {
    return null
  }

  const opacity = painted ? 0.16 : dimmed ? 0.28 : 0.92

  return (
    <text
      x={region.label_x}
      y={region.label_y}
      fontSize={labelFontSize(region.label_radius)}
      textAnchor="middle"
      dominantBaseline="central"
      fill={fill}
      opacity={opacity}
    >
      {region.color_index}
    </text>
  )
}

export const RegionLabel = memo(RegionLabelComponent)
