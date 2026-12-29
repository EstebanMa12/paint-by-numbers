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

export function canShowAssistantUrl(url: string, production: boolean = import.meta.env.PROD): boolean {
  const host = hostOf(url)
  if (host === null || isLoopback(host)) return false
  return !(production && isIpAddress(host))
}

/** Enlace visible del asistente, o null si no debe mostrarse. */
export function visibleAssistantUrl(
  assistantPath: string,
  fallbackUrl: string,
  production: boolean = import.meta.env.PROD,
): string | null {
  const base = publicAppBaseUrl()
  const url = base ? `${base}${assistantPath}` : fallbackUrl
  return canShowAssistantUrl(url, production) ? url : null
}
