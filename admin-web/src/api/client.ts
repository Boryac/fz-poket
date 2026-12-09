export interface ApiErrorShape {
  code?: string
  message?: string
}

let csrfToken = ''

export function setCsrfToken(tok: string) {
  csrfToken = tok
}

export function getCsrfToken() {
  return csrfToken
}

export function apiUrl(path: string): string {
  const clean = path.startsWith('/') ? path.slice(1) : path
  // Relative URL resolves cleanly under any hidden mount path (e.g. /sys-ops-portal/)
  return `./${clean}`
}

export async function apiFetch<T = any>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const method = (init.method || 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (method !== 'GET' && method !== 'HEAD' && csrfToken) {
    headers.set('X-Admin-CSRF', csrfToken)
  }

  const resp = await fetch(apiUrl(path), {
    ...init,
    headers,
    credentials: 'include',
  })

  if (resp.status === 204) {
    return {} as T
  }

  const text = await resp.text()
  let data: any = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { message: text }
  }

  if (!resp.ok) {
    const err = new Error(data?.message || `请求失败 (${resp.status})`) as Error & {
      status?: number
      code?: string
    }
    err.status = resp.status
    err.code = data?.code
    throw err
  }
  return data as T
}
