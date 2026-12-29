import { useCallback, useEffect, useState } from 'react'

type StoredProgress = {
  paintedRegionIds: number[]
}

export function progressStorageKey(projectId: string): string {
  return `pbn_progress_${projectId}`
}

function isStoredProgress(value: unknown): value is StoredProgress {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  if (!('paintedRegionIds' in value)) {
    return false
  }
  const ids = value.paintedRegionIds
  return Array.isArray(ids) && ids.every((id) => typeof id === 'number')
}

export function readStoredIds(projectId: string): number[] {
  try {
    const raw = localStorage.getItem(progressStorageKey(projectId))
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isStoredProgress(parsed)) {
      return []
    }
    return parsed.paintedRegionIds
  } catch {
    return []
  }
}

function writeStoredIds(projectId: string, paintedRegionIds: number[]): void {
  const payload: StoredProgress = { paintedRegionIds }
  localStorage.setItem(progressStorageKey(projectId), JSON.stringify(payload))
}

export function clearStoredProgress(projectId: string): void {
  try {
    localStorage.removeItem(progressStorageKey(projectId))
  } catch {
    // Sin acceso al almacenamiento local no hay avance que limpiar.
  }
}

function idsForProject(projectId: string | undefined): Set<number> {
  if (!projectId) {
    return new Set()
  }
  return new Set(readStoredIds(projectId))
}

export function usePaintProgress(projectId: string | undefined) {
  const [activeId, setActiveId] = useState(projectId)
  const [paintedIds, setPaintedIds] = useState<Set<number>>(() => idsForProject(projectId))

  if (projectId !== activeId) {
    setActiveId(projectId)
    setPaintedIds(idsForProject(projectId))
  }

  useEffect(() => {
    if (!projectId || projectId !== activeId) {
      return
    }
    writeStoredIds(projectId, [...paintedIds])
  }, [paintedIds, projectId, activeId])

  const toggleRegion = useCallback((regionId: number) => {
    setPaintedIds((current) => {
      const next = new Set(current)
      if (next.has(regionId)) {
        next.delete(regionId)
      } else {
        next.add(regionId)
      }
      return next
    })
  }, [])

  const markRegions = useCallback((regionIds: number[]) => {
    setPaintedIds((current) => {
      const next = new Set(current)
      for (const regionId of regionIds) {
        next.add(regionId)
      }
      return next
    })
  }, [])

  const resetProgress = useCallback(() => {
    setPaintedIds(new Set())
  }, [])

  return {
    paintedIds,
    toggleRegion,
    markRegions,
    resetProgress,
  }
}
