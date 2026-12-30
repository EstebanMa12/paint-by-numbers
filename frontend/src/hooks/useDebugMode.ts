import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'pbn_debug_technical'

function queryDebugEnabled(): boolean {
  return new URLSearchParams(window.location.search).get('debug') === '1'
}

function storedDebugEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export type DebugModeState = {
  debug: boolean
  technicalData: boolean
  setTechnicalData: (value: boolean) => void
}

export function useDebugMode(): DebugModeState {
  const [queryDebug, setQueryDebug] = useState(queryDebugEnabled)
  const [technicalData, setTechnicalDataState] = useState(storedDebugEnabled)

  useEffect(() => {
    function syncQuery() {
      setQueryDebug(queryDebugEnabled())
    }

    window.addEventListener('popstate', syncQuery)
    return () => {
      window.removeEventListener('popstate', syncQuery)
    }
  }, [])

  const setTechnicalData = useCallback((value: boolean) => {
    setTechnicalDataState(value)
    try {
      window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
    } catch {
      // El almacenamiento local puede estar bloqueado.
    }
  }, [])

  return {
    debug: queryDebug || technicalData,
    technicalData,
    setTechnicalData,
  }
}
