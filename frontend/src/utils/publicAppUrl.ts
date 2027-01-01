export function publicAppBaseUrl(): string | null {
  const value = import.meta.env.VITE_PUBLIC_APP_URL?.trim()
  if (!value) {
    return null
  }
  return value.replace(/\/+$/, '')
}

function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return null
  }
}

function isLoopback(host: string): boolean {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    host.startsWith('127.')
  )
}

function isIpAddress(host: string): boolean {
  return host.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
}

function currentOrigin(): string | null {
  if (typeof window === 'undefined') return null
  const origin = window.location.origin?.trim()
  return origin ? origin.replace(/\/+$/, '') : null
}

function joinOriginAndPath(origin: string, assistantPath: string): string {
  const path = assistantPath.startsWith('/') ? assistantPath : `/${assistantPath}`
  return `${origin}${path}`
}

export function canShowAssistantUrl(url: string, production: boolean = import.meta.env.PROD): boolean {
  const host = hostOf(url)
  if (host === null || isLoopback(host)) return false
  return !(production && isIpAddress(host))
}

export type VisibleAssistantUrlOptions = {
  production?: boolean
  origin?: string | null
  publicBaseUrl?: string | null
}

/** Enlace visible del asistente, o null si no debe mostrarse. */
export function visibleAssistantUrl(
  assistantPath: string,
  fallbackUrl: string,
  options: VisibleAssistantUrlOptions = {},
): string | null {
  const production = options.production ?? import.meta.env.PROD

  if (production) {
    if (canShowAssistantUrl(fallbackUrl, true)) {
      return fallbackUrl
    }
    const origin = options.origin === undefined ? currentOrigin() : options.origin
    if (!origin) return null
    const fromOrigin = joinOriginAndPath(origin.replace(/\/+$/, ''), assistantPath)
    return canShowAssistantUrl(fromOrigin, true) ? fromOrigin : null
  }

  const base = options.publicBaseUrl === undefined ? publicAppBaseUrl() : options.publicBaseUrl
  const url = base ? `${base.replace(/\/+$/, '')}${assistantPath}` : fallbackUrl
  return canShowAssistantUrl(url, false) ? url : null
}
