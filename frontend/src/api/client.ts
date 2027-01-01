import type {
  ApiError,
  GenerateResponse,
  KitOrderInput,
  OrderResponse,
  PreviewResponse,
  ProjectPayload,
  StudioParams,
} from '../types/api'
import { clampNumColors } from '../types/api'

const CONNECTION_DETAIL = 'No hay conexión con el servidor.'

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

export function isGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504
}

export function isLimitStatus(status: number): boolean {
  return status === 413 || status === 429
}

export function ownerTokenStorageKey(projectId: string): string {
  return `pbn_owner_${projectId}`
}

export function readOwnerToken(projectId: string): string | null {
  try {
    const token = sessionStorage.getItem(ownerTokenStorageKey(projectId))
    return token && token.trim() ? token : null
  } catch {
    return null
  }
}

function persistOwnerToken(projectId: string, token: string): void {
  try {
    sessionStorage.setItem(ownerTokenStorageKey(projectId), token)
  } catch {
    // Si el navegador bloquea sessionStorage, el borrado pedirá generar de nuevo.
  }
}

function clearOwnerToken(projectId: string): void {
  try {
    sessionStorage.removeItem(ownerTokenStorageKey(projectId))
  } catch {
    // Nada que limpiar si sessionStorage no está disponible.
  }
}

export function isConnectionError(error: unknown): boolean {
  if (error instanceof ApiRequestError) {
    return error.status === 0 || isGatewayStatus(error.status)
  }
  return false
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

async function request(
  input: string,
  init: RequestInit,
): Promise<Response> {
  let response: Response
  try {
    response = await fetch(input, init)
  } catch (error) {
    if (isAbortError(error)) {
      throw error
    }
    throw new ApiRequestError({
      status: 0,
      detail: CONNECTION_DETAIL,
    })
  }

  if (!response.ok) {
    if (isGatewayStatus(response.status)) {
      throw new ApiRequestError({
        status: response.status,
        detail: CONNECTION_DETAIL,
      })
    }
    const detail = await parseErrorDetail(response)
    throw new ApiRequestError({ status: response.status, detail })
  }

  return response
}

async function requestJson<T>(
  input: string,
  init: RequestInit,
): Promise<T> {
  const response = await request(input, init)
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
  if (params.min_region_mm2 !== null) {
    form.append('min_region_mm2', String(params.min_region_mm2))
  }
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
  signal?: AbortSignal,
): Promise<GenerateResponse> {
  const form = buildStudioForm(originalFile, params)
  const result = await requestJson<GenerateResponse>('/api/generate', {
    method: 'POST',
    body: form,
    signal,
  })
  if (typeof result.owner_token === 'string' && result.owner_token.trim()) {
    persistOwnerToken(result.project_id, result.owner_token)
  }
  return result
}

export async function createOrder(
  originalFile: File,
  order: KitOrderInput,
  signal?: AbortSignal,
): Promise<OrderResponse> {
  const form = new FormData()
  form.append('file', originalFile)
  form.append('name', order.name.trim())
  form.append('email', order.email.trim())
  form.append('whatsapp', order.whatsapp.trim())
  form.append('city', order.city.trim())
  form.append('address', order.address.trim())
  form.append('paper_format', order.paper_format)
  form.append('finish', order.finish)
  form.append('orientation', order.orientation)
  form.append('num_colors', String(clampNumColors(order.num_colors)))
  if (order.crop) {
    form.append('crop', JSON.stringify(order.crop))
  }
  if (order.intention) form.append('intention', order.intention)
  if (order.packaging) form.append('packaging', order.packaging)
  if (order.gift_message?.trim()) form.append('gift_message', order.gift_message.trim())
  if (order.recipient) {
    form.append('recipient_name', order.recipient.name.trim())
    form.append('recipient_city', order.recipient.city.trim())
    form.append('recipient_address', order.recipient.address.trim())
    if (order.recipient.whatsapp?.trim()) {
      form.append('recipient_whatsapp', order.recipient.whatsapp.trim())
    }
  }
  form.append('data_consent', 'true')
  form.append('website', order.website ?? '')
  return requestJson<OrderResponse>('/api/orders', {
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

export async function deleteProject(id: string): Promise<void> {
  const token = readOwnerToken(id)
  if (!token) {
    throw new ApiRequestError({
      status: 403,
      detail: 'No encontramos el permiso para borrar este proyecto en este navegador.',
    })
  }
  await request(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'X-Owner-Token': token },
  })
  clearOwnerToken(id)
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
