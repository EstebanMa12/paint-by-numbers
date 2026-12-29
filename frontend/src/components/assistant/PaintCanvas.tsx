import {
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import type { PaletteColor, ProjectPayload, RegionVector } from '../../types/api'
import type { SvgViewport } from '../../hooks/useSvgViewport'
import { formatDetailScale } from '../../utils/labelMetrics'
import { RegionLabel } from './RegionLabel'
import { RegionPath } from './RegionPath'

type PaintCanvasProps = {
  project: ProjectPayload
  selectedColor: number | null
  paintedIds: Set<number>
  paintMode: boolean
  finished?: boolean
  viewport: SvgViewport
  containerRef: RefObject<HTMLDivElement | null>
  isTapGesture: (event: ReactPointerEvent) => boolean
  onToggleRegion: (regionId: number) => void
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void
  onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void
}

type RegionAppearance = {
  fill: string
  opacity: number
  stroke: string
  strokeWidth: number
}

const TEMPLATE_FILL = 'var(--color-canvas)'
const TEMPLATE_STROKE = 'var(--color-canvas-line)'
const HIGHLIGHT_STROKE = 'var(--color-primary)'
const LABEL_INK = 'var(--color-canvas-ink)'
const LABEL_INK_DARK = 'var(--color-canvas-ink-dark)'
const LABEL_INK_LIGHT = 'var(--color-canvas-ink-light)'
const ARTWORK_FRAME = { fill: TEMPLATE_FILL, stroke: 'var(--color-border)' }

function hasDrawablePath(region: RegionVector): boolean {
  return region.path.trim().length > 0
}

function paletteHex(palette: PaletteColor[], colorIndex: number): string {
  const match = palette.find((color) => color.index === colorIndex)
  return match?.hex ?? 'var(--color-canvas-fallback)'
}

function hexLuminance(hex: string): number {
  const raw = hex.startsWith('#') ? hex.slice(1) : hex
  if (raw.length !== 6) {
    return 1
  }
  const r = Number.parseInt(raw.slice(0, 2), 16)
  const g = Number.parseInt(raw.slice(2, 4), 16)
  const b = Number.parseInt(raw.slice(4, 6), 16)
  if (![r, g, b].every((channel) => Number.isFinite(channel))) {
    return 1
  }
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

function contrastingInk(hex: string): string {
  return hexLuminance(hex) > 0.62 ? LABEL_INK_DARK : LABEL_INK_LIGHT
}

function regionAppearance(
  region: RegionVector,
  painted: boolean,
  selectedColor: number | null,
  hex: string,
): RegionAppearance {
  if (painted) {
    return {
      fill: hex,
      opacity: 1,
      stroke: hex,
      strokeWidth: 0.22,
    }
  }
  if (selectedColor === null) {
    return {
      fill: TEMPLATE_FILL,
      opacity: 1,
      stroke: TEMPLATE_STROKE,
      strokeWidth: 0.28,
    }
  }
  if (region.color_index === selectedColor) {
    return {
      fill: hex,
      opacity: 1,
      stroke: HIGHLIGHT_STROKE,
      strokeWidth: 0.55,
    }
  }
  return {
    fill: TEMPLATE_FILL,
    opacity: 1,
    stroke: TEMPLATE_STROKE,
    strokeWidth: 0.22,
  }
}

function labelFill(
  region: RegionVector,
  painted: boolean,
  selectedColor: number | null,
  hex: string,
): string {
  if (!painted && selectedColor === region.color_index) {
    return contrastingInk(hex)
  }
  return LABEL_INK
}

export function PaintCanvas({
  project,
  selectedColor,
  paintedIds,
  paintMode,
  finished = false,
  viewport,
  containerRef,
  isTapGesture,
  onToggleRegion,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: PaintCanvasProps) {
  const [canvasSize, setCanvasSize] = useState({ width: 1, height: 1 })
  const shadowId = `artwork-shadow-${useId().replace(/:/g, '')}`

  const drawableRegions = useMemo(
    () => project.regions.filter(hasDrawablePath),
    [project.regions],
  )
  const sharedBoundaries = useMemo(() => {
    const paths = project.boundary_paths
    if (!paths || paths.length === 0) {
      return null
    }
    return paths.filter((path) => path.trim().length > 0)
  }, [project.boundary_paths])
  const useSharedBoundaries = sharedBoundaries !== null && sharedBoundaries.length > 0
  const formatScale = formatDetailScale(project.width_mm, project.height_mm)

  const hexByColor = useMemo(() => {
    const map = new Map<number, string>()
    for (const color of project.palette) {
      map.set(color.index, color.hex)
    }
    return map
  }, [project.palette])

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    const updateSize = () => {
      setCanvasSize({
        width: Math.max(1, container.clientWidth),
        height: Math.max(1, container.clientHeight),
      })
    }

    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(container)
    return () => {
      observer.disconnect()
    }
  }, [containerRef])

  const handleRegionsPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (finished || !paintMode || (event.pointerType === 'mouse' && event.button !== 0)) {
      return
    }
    if (!isTapGesture(event)) {
      return
    }
    const target = event.target
    if (!(target instanceof Element)) {
      return
    }
    const hit = target.closest('[data-region-id]')
    if (!hit) {
      return
    }
    const regionId = Number(hit.getAttribute('data-region-id'))
    if (!Number.isFinite(regionId)) {
      return
    }
    onToggleRegion(regionId)
  }

  return (
    <div
      ref={containerRef}
      className={paintMode && !finished ? 'paint-canvas is-paint-mode' : 'paint-canvas'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <svg
        className="paint-svg"
        viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        role="img"
        aria-label="Plantilla para pintar por números"
        onPointerUp={handleRegionsPointerUp}
      >
        <g
          className="paint-world"
          transform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})`}
        >
          {finished ? (
            <>
              <defs>
                <filter id={shadowId} x="-10%" y="-10%" width="120%" height="120%">
                  <feDropShadow dx="0" dy="1.2" stdDeviation="2.2" style={{ floodColor: 'var(--shadow-color)' }} floodOpacity="0.12" />
                </filter>
              </defs>
              <rect
                x={-4}
                y={-4}
                width={project.width_mm + 8}
                height={project.height_mm + 8}
                rx={1.5}
                style={ARTWORK_FRAME}
                strokeWidth={0.4}
                filter={`url(#${shadowId})`}
                pointerEvents="none"
              />
            </>
          ) : null}
          <rect
            x={0}
            y={0}
            width={project.width_mm}
            height={project.height_mm}
            style={ARTWORK_FRAME}
            strokeWidth={0.4}
          />
          <g className="region-layer">
            {drawableRegions.map((region) => {
              const painted = paintedIds.has(region.id)
              const hex =
                hexByColor.get(region.color_index) ??
                paletteHex(project.palette, region.color_index)
              const appearance = regionAppearance(
                region,
                painted,
                selectedColor,
                hex,
              )
              return (
                <RegionPath
                  key={region.id}
                  region={region}
                  fill={appearance.fill}
                  opacity={appearance.opacity}
                  stroke={appearance.stroke}
                  strokeWidth={appearance.strokeWidth}
                  hideStroke={useSharedBoundaries}
                />
              )
            })}
          </g>
          {useSharedBoundaries && !finished && sharedBoundaries ? (
            <g
              className="boundary-layer"
              style={{ stroke: TEMPLATE_STROKE }}
              pointerEvents="none"
              aria-hidden="true"
            >
              {sharedBoundaries.map((path, index) => (
                <path
                  key={`boundary-${index}`}
                  d={path}
                  fill="none"
                  strokeWidth={0.28}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
            </g>
          ) : null}
          {!finished && selectedColor !== null ? (
            <g
              className="highlight-layer"
              style={{ stroke: HIGHLIGHT_STROKE }}
              pointerEvents="none"
              aria-hidden="true"
            >
              {drawableRegions
                .filter(
                  (region) =>
                    region.color_index === selectedColor && !paintedIds.has(region.id),
                )
                .map((region) => (
                  <path
                    key={region.id}
                    d={region.path}
                    fill="none"
                    fillRule="evenodd"
                    strokeWidth={1.8}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
            </g>
          ) : null}
          {!finished ? (
          <g className="label-layer" pointerEvents="none" aria-hidden="true">
            {drawableRegions.map((region) => {
              const painted = paintedIds.has(region.id)
              const dimmed =
                selectedColor !== null &&
                region.color_index !== selectedColor &&
                !painted
              const hex =
                hexByColor.get(region.color_index) ??
                paletteHex(project.palette, region.color_index)
              return (
                <RegionLabel
                  key={region.id}
                  region={region}
                  painted={painted}
                  dimmed={dimmed}
                  fill={labelFill(region, painted, selectedColor, hex)}
                  formatScale={formatScale}
                />
              )
            })}
          </g>
          ) : null}
        </g>
      </svg>
    </div>
  )
}
