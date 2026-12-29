import { memo } from 'react'
import type { RegionVector } from '../../types/api'

type RegionPathProps = {
  region: RegionVector
  fill: string
  opacity: number
  stroke: string
  strokeWidth: number
}

function RegionPathComponent({
  region,
  fill,
  opacity,
  stroke,
  strokeWidth,
}: RegionPathProps) {
  return (
    <path
      d={region.path}
      fill={fill}
      fillOpacity={opacity}
      fillRule="evenodd"
      stroke={stroke}
      strokeWidth={strokeWidth}
      data-region-id={region.id}
    />
  )
}

export const RegionPath = memo(RegionPathComponent)
