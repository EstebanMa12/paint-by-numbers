const PROXY_TIMEOUT_MS = 110_000

const MISSING_ORIGIN_DETAIL =
  'Falta la configuración del servidor. No se puede conectar con la API.'
const INVALID_ORIGIN_DETAIL =
  'La configuración del servidor no es válida. No se puede conectar con la API.'
const TIMEOUT_DETAIL =
  'La solicitud tardó demasiado. Intenta de nuevo en un momento.'
const UPSTREAM_DETAIL = 'No hay conexión con el servidor.'

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-encoding',
  'content-length',
])

interface PagesEnv {
  API_ORIGIN?: string
}

interface PagesContext {
  request: Request
  env: PagesEnv
}

interface ProxyRequestInit extends RequestInit {
  duplex?: 'half'
}

function jsonError(status: number, detail: string): Response {
  return new Response(JSON.stringify({ detail }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

function readApiOrigin(raw: string | undefined): URL | null {
  const value = raw?.trim() ?? ''
  if (!value) {
    return null
  }
  try {
    const origin = new URL(value)
    if (origin.protocol !== 'http:' && origin.protocol !== 'https:') {
      return null
    }
    return origin
  } catch {
    return null
  }
}

function clientIp(request: Request): string | null {
  const connectingIp = request.headers.get('CF-Connecting-IP')?.trim()
  if (connectingIp) {
    return connectingIp
  }
  const forwarded = request.headers.get('X-Forwarded-For')?.trim()
  if (forwarded) {
    return forwarded
  }
  return null
}

function buildUpstreamHeaders(request: Request): Headers {
  const headers = new Headers()
  const contentType = request.headers.get('Content-Type')
  if (contentType) {
    headers.set('Content-Type', contentType)
  }
  const ownerToken = request.headers.get('X-Owner-Token')
  if (ownerToken) {
    headers.set('X-Owner-Token', ownerToken)
  }
  const forwardedFor = clientIp(request)
  if (forwardedFor) {
    headers.set('X-Forwarded-For', forwardedFor)
  }
  return headers
}

function filterResponseHeaders(upstream: Headers): Headers {
  const headers = new Headers()
  upstream.forEach((value, key) => {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      headers.append(key, value)
    }
  })
  return headers
}

function methodAllowsBody(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD'
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context
  const configuredOrigin = env.API_ORIGIN?.trim() ?? ''
  if (!configuredOrigin) {
    return jsonError(500, MISSING_ORIGIN_DETAIL)
  }

  const apiOrigin = readApiOrigin(configuredOrigin)
  if (apiOrigin === null) {
    return jsonError(500, INVALID_ORIGIN_DETAIL)
  }

  const incoming = new URL(request.url)
  const target = new URL(`${incoming.pathname}${incoming.search}`, apiOrigin)
  const method = request.method.toUpperCase()
  const timeout = new AbortController()
  const timeoutId = setTimeout(() => {
    timeout.abort()
  }, PROXY_TIMEOUT_MS)

  const init: ProxyRequestInit = {
    method,
    headers: buildUpstreamHeaders(request),
    redirect: 'manual',
    signal: timeout.signal,
  }
  if (methodAllowsBody(method) && request.body !== null) {
    init.body = request.body
    init.duplex = 'half'
  }

  try {
    const upstream = await fetch(target, init)
    const headers = filterResponseHeaders(upstream.headers)
    if (upstream.status === 204 || upstream.status === 304) {
      return new Response(null, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers,
      })
    }
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return jsonError(504, TIMEOUT_DETAIL)
    }
    return jsonError(502, UPSTREAM_DETAIL)
  } finally {
    clearTimeout(timeoutId)
  }
}
