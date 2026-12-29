export function publicAppBaseUrl(): string | null {
  const value = import.meta.env.VITE_PUBLIC_APP_URL?.trim()
  if (!value) {
    return null
  }
  return value.replace(/\/+$/, '')
}

export function visibleAssistantUrl(assistantPath: string, fallbackUrl: string): string {
  const base = publicAppBaseUrl()
  if (!base) {
    return fallbackUrl
  }
  return `${base}${assistantPath}`
}
