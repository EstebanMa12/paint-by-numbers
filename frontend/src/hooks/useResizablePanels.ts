import { useCallback, useEffect, useState } from 'react'

export const PANEL_MIN = 240
export const PANEL_MAX = 440
export const PANEL_DEFAULTS = { left: 300, right: 280 } as const

export type PanelSide = keyof typeof PANEL_DEFAULTS
type PanelWidths = Record<PanelSide, number>

const STORAGE_KEY = 'pbn_studio_panels'

export function clampPanel(width: number): number {
  return Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.round(width)))
}

function readWidths(): PanelWidths {
  const widths: PanelWidths = { ...PANEL_DEFAULTS }
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (typeof stored === 'object' && stored !== null) {
      for (const side of ['left', 'right'] as const) {
        const value = (stored as Partial<PanelWidths>)[side]
        if (typeof value === 'number' && Number.isFinite(value)) {
          widths[side] = clampPanel(value)
        }
      }
    }
  } catch {
    // Si no se puede leer, se usan los anchos por defecto.
  }
  return widths
}

export function useResizablePanels() {
  const [widths, setWidths] = useState<PanelWidths>(readWidths)
  const [collapsed, setCollapsed] = useState<Record<PanelSide, boolean>>({
    left: false,
    right: false,
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(widths))
    } catch {
      // El almacenamiento local puede estar bloqueado.
    }
  }, [widths])

  const resize = useCallback((side: PanelSide, width: number) => {
    const next = clampPanel(width)
    setWidths((current) => (current[side] === next ? current : { ...current, [side]: next }))
  }, [])

  const reset = useCallback((side: PanelSide) => {
    resize(side, PANEL_DEFAULTS[side])
  }, [resize])

  const toggle = useCallback((side: PanelSide) => {
    setCollapsed((current) => ({ ...current, [side]: !current[side] }))
  }, [])

  return { widths, collapsed, resize, reset, toggle }
}
