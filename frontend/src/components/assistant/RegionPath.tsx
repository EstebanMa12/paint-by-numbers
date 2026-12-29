import { memo } from 'react'
import type { RegionVector } from '../../types/api'

type RegionPathProps = {
  region: RegionVector
  fill: string
  opacity: number
  stroke: string
  strokeWidth: number
  hideStroke?: boolean
}

function RegionPathComponent({
  region,
  fill,
  opacity,
  stroke,
  strokeWidth,
  hideStroke = false,
}: RegionPathProps) {
  return (
    <path
      d={region.path}
      fill={fill}
      fillOpacity={opacity}
      fillRule="evenodd"
      stroke={hideStroke ? 'none' : stroke}
      strokeWidth={hideStroke ? 0 : strokeWidth}
      data-region-id={region.id}
    />
  )
}

export const RegionPath = memo(RegionPathComponent)
