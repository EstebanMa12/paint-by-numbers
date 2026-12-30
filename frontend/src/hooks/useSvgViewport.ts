import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'

export type SvgViewport = {
  scale: number
  tx: number
  ty: number
}

type Point = {
  x: number
  y: number
}

type GestureState = {
  pointers: Map<number, Point>
  startX: number
  startY: number
  maxDistance: number
  pinched: boolean
  panning: boolean
  lastPinchDistance: number
  lastPinchMidX: number
  lastPinchMidY: number
}

const TAP_THRESHOLD_PX = 6
const MIN_SCALE_FACTOR = 0.45
const MAX_SCALE_FACTOR = 18
const ZOOM_STEP = 1.22
const FIT_PADDING = 12
const MOBILE_MAX_WIDTH = 900
const LEGIBLE_LABEL_PX = 9

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by)
}

function emptyGesture(): GestureState {
  return {
    pointers: new Map(),
    startX: 0,
    startY: 0,
    maxDistance: 0,
    pinched: false,
    panning: false,
    lastPinchDistance: 0,
    lastPinchMidX: 0,
    lastPinchMidY: 0,
  }
}

function pinchMetrics(pointers: Map<number, Point>): {
  distance: number
  midX: number
  midY: number
} | null {
  if (pointers.size < 2) {
    return null
  }
  const points = [...pointers.values()]
  const first = points[0]
  const second = points[1]
  if (!first || !second) {
    return null
  }
  return {
    distance: distance(first.x, first.y, second.x, second.y),
    midX: (first.x + second.x) / 2,
    midY: (first.y + second.y) / 2,
  }
}

export function useSvgViewport(
  paperWidth: number,
  paperHeight: number,
  active: boolean,
  framed: boolean = false,
  typicalLabelMm: number = 0,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<SvgViewport>({ scale: 1, tx: 0, ty: 0 })
  const fitScaleRef = useRef(1)
  const gestureRef = useRef<GestureState>(emptyGesture())
  const userAdjustedRef = useRef(false)
  const initialRef = useRef(true)
  const [viewport, setViewport] = useState<SvgViewport>({ scale: 1, tx: 0, ty: 0 })

  const applyViewport = useCallback((next: SvgViewport) => {
    viewportRef.current = next
    setViewport(next)
  }, [])

  const scaleLimits = useCallback(() => {
    const fit = fitScaleRef.current
    return {
      min: fit * MIN_SCALE_FACTOR,
      max: fit * MAX_SCALE_FACTOR,
    }
  }, [])

  const zoomAt = useCallback(
    (clientX: number, clientY: number, nextScale: number) => {
      const container = containerRef.current
      if (!container) {
        return
      }
      const rect = container.getBoundingClientRect()
      const localX = clientX - rect.left
      const localY = clientY - rect.top
      const current = viewportRef.current
      const { min, max } = scaleLimits()
      const scale = clamp(nextScale, min, max)
      const worldX = (localX - current.tx) / current.scale
      const worldY = (localY - current.ty) / current.scale
      userAdjustedRef.current = true
      applyViewport({
        scale,
        tx: localX - worldX * scale,
        ty: localY - worldY * scale,
      })
    },
    [applyViewport, scaleLimits],
  )

  const layout = useCallback((initial: boolean) => {
    const container = containerRef.current
    if (!container || paperWidth <= 0 || paperHeight <= 0) {
      return
    }
    const width = container.clientWidth
    const height = container.clientHeight
    if (width <= 0 || height <= 0) {
      return
    }
    const padding = framed ? 32 : FIT_PADDING
    const bottom = framed && width < 600 ? 48 : 0
    const availableHeight = height - bottom
    const scale = Math.min(
      (width - padding * 2) / paperWidth,
      (availableHeight - padding * 2) / paperHeight,
    )
    const safeScale = scale > 0 ? scale : 1
    fitScaleRef.current = safeScale
    userAdjustedRef.current = false
    initialRef.current = initial
    let next = safeScale
    if (
      initial &&
      !framed &&
      width < MOBILE_MAX_WIDTH &&
      typicalLabelMm > 0 &&
      typicalLabelMm * safeScale < LEGIBLE_LABEL_PX
    ) {
      next = Math.max(safeScale, (availableHeight - padding * 2) / paperHeight)
    }
    applyViewport({
      scale: next,
      tx: (width - paperWidth * next) / 2,
      ty: (availableHeight - paperHeight * next) / 2,
    })
  }, [applyViewport, paperHeight, paperWidth, framed, typicalLabelMm])

  const fit = useCallback(() => layout(false), [layout])

  const zoomIn = useCallback(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const rect = container.getBoundingClientRect()
    zoomAt(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      viewportRef.current.scale * ZOOM_STEP,
    )
  }, [zoomAt])

  const zoomOut = useCallback(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const rect = container.getBoundingClientRect()
    zoomAt(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      viewportRef.current.scale / ZOOM_STEP,
    )
  }, [zoomAt])

  const isTapGesture = useCallback((event: ReactPointerEvent) => {
    const gesture = gestureRef.current
    if (gesture.pinched || gesture.panning) {
      return false
    }
    if (gesture.pointers.size > 1) {
      return false
    }
    const moved = distance(event.clientX, event.clientY, gesture.startX, gesture.startY)
    return moved < TAP_THRESHOLD_PX && gesture.maxDistance < TAP_THRESHOLD_PX
  }, [])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }
    const gesture = gestureRef.current
    gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (gesture.pointers.size === 1) {
      gesture.startX = event.clientX
      gesture.startY = event.clientY
      gesture.maxDistance = 0
      gesture.pinched = false
      gesture.panning = false
    }

    if (gesture.pointers.size >= 2) {
      gesture.pinched = true
      gesture.panning = true
      const metrics = pinchMetrics(gesture.pointers)
      if (metrics) {
        gesture.lastPinchDistance = metrics.distance
        gesture.lastPinchMidX = metrics.midX
        gesture.lastPinchMidY = metrics.midY
      }
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Algunos punteros sintéticos no admiten captura; el gesto sigue igual.
      }
    }
  }, [])

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      const previousPoint = gesture.pointers.get(event.pointerId)
      if (!previousPoint) {
        return
      }
      gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

      if (gesture.pointers.size >= 2) {
        gesture.pinched = true
        gesture.panning = true
        const metrics = pinchMetrics(gesture.pointers)
        if (!metrics || gesture.lastPinchDistance <= 0) {
          return
        }
        const container = containerRef.current
        if (!container) {
          return
        }
        const rect = container.getBoundingClientRect()
        const current = viewportRef.current
        const { min, max } = scaleLimits()
        const nextScale = clamp(
          current.scale * (metrics.distance / gesture.lastPinchDistance),
          min,
          max,
        )
        const localMidX = metrics.midX - rect.left
        const localMidY = metrics.midY - rect.top
        const prevLocalMidX = gesture.lastPinchMidX - rect.left
        const prevLocalMidY = gesture.lastPinchMidY - rect.top
        const worldX = (prevLocalMidX - current.tx) / current.scale
        const worldY = (prevLocalMidY - current.ty) / current.scale
        userAdjustedRef.current = true
        applyViewport({
          scale: nextScale,
          tx: localMidX - worldX * nextScale,
          ty: localMidY - worldY * nextScale,
        })
        gesture.lastPinchDistance = metrics.distance
        gesture.lastPinchMidX = metrics.midX
        gesture.lastPinchMidY = metrics.midY
        return
      }

      const moved = distance(event.clientX, event.clientY, gesture.startX, gesture.startY)
      if (moved > gesture.maxDistance) {
        gesture.maxDistance = moved
      }
      if (moved < TAP_THRESHOLD_PX && !gesture.panning) {
        return
      }

      gesture.panning = true
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // El arrastre puede continuar aunque la captura no esté disponible.
        }
      }
      const previous = viewportRef.current
      userAdjustedRef.current = true
      applyViewport({
        scale: previous.scale,
        tx: previous.tx + (event.clientX - previousPoint.x),
        ty: previous.ty + (event.clientY - previousPoint.y),
      })
    },
    [applyViewport, scaleLimits],
  )

  const endPointer = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    gesture.pointers.delete(event.pointerId)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        // Ignorar si el puntero ya se liberó.
      }
    }
    if (gesture.pointers.size === 1) {
      const remaining = [...gesture.pointers.values()][0]
      if (remaining) {
        gesture.startX = remaining.x
        gesture.startY = remaining.y
      }
    }
  }, [])

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      endPointer(event)
    },
    [endPointer],
  )

  const onPointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      gesture.panning = true
      gesture.pinched = gesture.pinched || gesture.pointers.size > 1
      endPointer(event)
    },
    [endPointer],
  )

  useEffect(() => {
    if (!active) {
      return
    }
    layout(true)
  }, [active, layout])

  useEffect(() => {
    if (!active) {
      return
    }
    const container = containerRef.current
    if (!container) {
      return
    }
    const observer = new ResizeObserver(() => {
      if (!userAdjustedRef.current) {
        layout(initialRef.current)
      }
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
    }
  }, [active, layout])

  useEffect(() => {
    if (!active) {
      return
    }
    const container = containerRef.current
    if (!container) {
      return
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP
      zoomAt(event.clientX, event.clientY, viewportRef.current.scale * factor)
    }
    container.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      container.removeEventListener('wheel', onWheel)
    }
  }, [active, zoomAt])

  return {
    containerRef,
    viewport,
    fit,
    zoomIn,
    zoomOut,
    isTapGesture,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  }
}
