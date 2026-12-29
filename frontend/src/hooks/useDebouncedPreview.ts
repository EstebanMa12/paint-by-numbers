import { useEffect, useRef, useState } from 'react'
import { getErrorDetail, isAbortError, previewImage } from '../api/client'
import type { PreviewResponse, StudioParams } from '../types/api'

const PREVIEW_DEBOUNCE_MS = 350

export type PreviewStatus = 'idle' | 'loading' | 'ready' | 'error'

export type DebouncedPreviewState = {
  preview: PreviewResponse | null
  previewStatus: PreviewStatus
  previewError: string | null
}

type PreviewEntry = {
  file: File
  params: StudioParams
  preview: PreviewResponse
}

type PreviewErrorEntry = {
  file: File
  params: StudioParams
  detail: string
}

export function useDebouncedPreview(
  previewFile: File | null,
  params: StudioParams,
  cropApplied = false,
): DebouncedPreviewState {
  const [entry, setEntry] = useState<PreviewEntry | null>(null)
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>('idle')
  const [errorEntry, setErrorEntry] = useState<PreviewErrorEntry | null>(null)
  const requestIdRef = useRef(0)

  useEffect(() => {
    if (!previewFile) {
      requestIdRef.current += 1
      return
    }

    const controller = new AbortController()
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId

    const timer = window.setTimeout(() => {
      setPreviewStatus('loading')
      setErrorEntry(null)

      void previewImage(previewFile, params, controller.signal, cropApplied)
        .then((result) => {
          if (requestId !== requestIdRef.current) {
            return
          }
          setEntry({ file: previewFile, params, preview: result })
          setPreviewStatus('ready')
        })
        .catch((error: unknown) => {
          if (isAbortError(error) || requestId !== requestIdRef.current) {
            return
          }
          setPreviewStatus('error')
          setErrorEntry({ file: previewFile, params, detail: getErrorDetail(error) })
        })
    }, PREVIEW_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [previewFile, params, cropApplied])

  if (!previewFile) {
    return { preview: null, previewStatus: 'idle', previewError: null }
  }

  const sameFile = entry?.file === previewFile
  const preview = sameFile ? entry.preview : null
  const previewError =
    errorEntry?.file === previewFile && errorEntry.params === params
      ? errorEntry.detail
      : null

  let status: PreviewStatus = 'loading'
  if (previewError) {
    status = 'error'
  } else if (sameFile && entry?.params === params && previewStatus !== 'loading') {
    status = 'ready'
  }

  return { preview, previewStatus: status, previewError }
}
