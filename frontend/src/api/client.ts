import type {
  ApiError,
  GenerateResponse,
  PreviewResponse,
  ProjectPayload,
  StudioParams,
} from '../types/api'
import { clampNumColors } from '../types/api'

export class ApiRequestError extends Error {
  readonly status: number
  readonly detail: string

  constructor(error: ApiError) {
    super(error.detail)
    this.name = 'ApiRequestError'
    this.status = error.status
    this.detail = error.detail
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

async function parseErrorDetail(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    if (
      typeof body === 'object' &&
      body !== null &&
      'detail' in body &&
      typeof body.detail === 'string'
    ) {
      return body.detail
    }
  } catch {
    // El cuerpo no es JSON; usamos un mensaje genérico.
  }
  return 'No se pudo completar la solicitud.'
}

async function requestJson<T>(
  input: string,
  init: RequestInit,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(input, init)
  } catch (error) {
    if (isAbortError(error)) {
      throw error
    }
    throw new ApiRequestError({
      status: 0,
      detail: 'No hay conexión con el servidor.',
    })
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response)
    throw new ApiRequestError({ status: response.status, detail })
  }

  return (await response.json()) as T
}

export function buildStudioForm(file: File, params: StudioParams): FormData {
  const form = new FormData()
  form.append('file', file)
  form.append('paper_format', params.paper_format)
  form.append('orientation', params.orientation)
  form.append('num_colors', String(clampNumColors(params.num_colors)))
  form.append('detail_level', params.detail_level)
  form.append('palette_style', params.palette_style)
  form.append('enhance_faces', String(params.enhance_faces))
  if (params.crop) {
    form.append('crop', JSON.stringify(params.crop))
  }
  return form
}

export async function previewImage(
  previewFile: File,
  params: StudioParams,
  signal?: AbortSignal,
  cropApplied = false,
): Promise<PreviewResponse> {
  const form = buildStudioForm(previewFile, params)
  if (params.crop && cropApplied) {
    form.append('crop_applied', 'true')
  }
  return requestJson<PreviewResponse>('/api/preview', {
    method: 'POST',
    body: form,
    signal,
  })
}

export async function generateProject(
  originalFile: File,
  params: StudioParams,
  assistantBaseUrl: string,
  signal?: AbortSignal,
): Promise<GenerateResponse> {
  const form = buildStudioForm(originalFile, params)
  form.append('assistant_base_url', assistantBaseUrl)
  return requestJson<GenerateResponse>('/api/generate', {
    method: 'POST',
    body: form,
    signal,
  })
}

export async function getProject(
  id: string,
  signal?: AbortSignal,
): Promise<ProjectPayload> {
  return requestJson<ProjectPayload>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'GET',
    signal,
  })
}

export function pdfHref(pdfUrl: string): string {
  return pdfUrl
}

export function getErrorDetail(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.detail
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return 'Ocurrió un error inesperado.'
}

export { isAbortError }
