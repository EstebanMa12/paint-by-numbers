import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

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

let saveFailedState = false
const saveListeners = new Set<() => void>()

function subscribeSave(listener: () => void): () => void {
  saveListeners.add(listener)
  return () => saveListeners.delete(listener)
}

function writeStoredIds(projectId: string, paintedRegionIds: number[]): void {
  const payload: StoredProgress = { paintedRegionIds }
  let failed = false
  try {
    localStorage.setItem(progressStorageKey(projectId), JSON.stringify(payload))
  } catch {
    failed = true
  }
  if (failed !== saveFailedState) {
    saveFailedState = failed
    for (const listener of saveListeners) listener()
  }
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

type ProgressState = {
  ids: Set<number>
  history: Set<number>[]
}

const UNDO_LIMIT = 30

function initialState(projectId: string | undefined): ProgressState {
  return { ids: idsForProject(projectId), history: [] }
}

function commit(state: ProgressState, ids: Set<number>): ProgressState {
  return { ids, history: [...state.history, state.ids].slice(-UNDO_LIMIT) }
}

export function usePaintProgress(projectId: string | undefined) {
  const [activeId, setActiveId] = useState(projectId)
  const [state, setState] = useState<ProgressState>(() => initialState(projectId))
  const saveFailed = useSyncExternalStore(subscribeSave, () => saveFailedState)

  if (projectId !== activeId) {
    setActiveId(projectId)
    setState(initialState(projectId))
  }

  const paintedIds = state.ids

  useEffect(() => {
    if (!projectId || projectId !== activeId) {
      return
    }
    writeStoredIds(projectId, [...paintedIds])
  }, [paintedIds, projectId, activeId])

  const toggleRegion = useCallback((regionId: number) => {
    setState((current) => {
      const next = new Set(current.ids)
      if (next.has(regionId)) {
        next.delete(regionId)
      } else {
        next.add(regionId)
      }
      return commit(current, next)
    })
  }, [])

  const markRegions = useCallback((regionIds: number[]) => {
    setState((current) => {
      if (regionIds.every((regionId) => current.ids.has(regionId))) return current
      const next = new Set(current.ids)
      for (const regionId of regionIds) {
        next.add(regionId)
      }
      return commit(current, next)
    })
  }, [])

  const resetProgress = useCallback(() => {
    setState((current) => (current.ids.size === 0 ? current : commit(current, new Set())))
  }, [])

  const undo = useCallback(() => {
    setState((current) => {
      const previous = current.history.at(-1)
      if (!previous) return current
      return { ids: previous, history: current.history.slice(0, -1) }
    })
  }, [])

  return {
    paintedIds,
    canUndo: state.history.length > 0,
    saveFailed,
    toggleRegion,
    markRegions,
    resetProgress,
    undo,
  }
}
