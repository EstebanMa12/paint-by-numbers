import { useEffect, useMemo, useState } from 'react'
import { getProject } from '../api/client'
import { completedColors } from '../components/palette/paletteModel'
import type { RegionVector } from '../types/api'
import { progressStorageKey, readStoredIds } from './usePaintProgress'

type Painted = { projectId: string; ids: ReadonlySet<number> }
type Regions = { projectId: string; regions: RegionVector[] }

const NONE: ReadonlySet<number> = new Set()

function readPainted(projectId: string): Painted {
  return { projectId, ids: new Set(readStoredIds(projectId)) }
}

/** Avance local de un proyecto, solo lectura. */
export function useProjectProgress(projectId: string | null) {
  const [painted, setPainted] = useState<Painted | null>(() =>
    projectId ? readPainted(projectId) : null,
  )
  const [loaded, setLoaded] = useState<Regions | null>(null)

  if (projectId && painted?.projectId !== projectId) {
    setPainted(readPainted(projectId))
  }

  useEffect(() => {
    if (!projectId) return
    const key = progressStorageKey(projectId)
    const refresh = () => setPainted(readPainted(projectId))
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === key) refresh()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', refresh)
    }
  }, [projectId])

  const ids = projectId && painted?.projectId === projectId ? painted.ids : NONE
  const regions = projectId && loaded?.projectId === projectId ? loaded.regions : null
  const needsRegions = projectId !== null && ids.size > 0 && regions === null

  useEffect(() => {
    if (!needsRegions || !projectId) return
    const controller = new AbortController()
    getProject(projectId, controller.signal)
      .then((project) => {
        if (!controller.signal.aborted) setLoaded({ projectId, regions: project.regions })
      })
      .catch(() => {
        // Sin las zonas del proyecto, la paleta se muestra sin completados.
      })
    return () => controller.abort()
  }, [needsRegions, projectId])

  const completed = useMemo(
    () => (regions && ids.size > 0 ? completedColors(regions, ids) : NONE),
    [regions, ids],
  )
  return { completed, started: ids.size > 0 }
}
