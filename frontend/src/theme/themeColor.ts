export type ThemeColorToken =
  | 'primary'
  | 'primary-hover'
  | 'primary-soft'
  | 'on-primary'
  | 'accent'
  | 'accent-soft'
  | 'accent-ink'
  | 'bg'
  | 'surface'
  | 'surface-subtle'
  | 'border'
  | 'border-strong'
  | 'text'
  | 'text-muted'
  | 'success'
  | 'warning'
  | 'danger'
  | 'canvas'
  | 'canvas-line'
  | 'canvas-ink'
  | 'canvas-ink-dark'
  | 'canvas-ink-light'
  | 'canvas-fallback'

/** Valor resuelto de un token del tema activo, apto para canvas 2D. */
export function themeColor(token: ThemeColorToken): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--color-${token}`).trim()
}
