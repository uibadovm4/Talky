import type { ApiError } from '../types/auth'

const API_BASE = '/api'

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  headers.set('X-Requested-With', 'Talky')
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  })

  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) {
    const error = new Error(data.error ?? 'İstek tamamlanamadı.') as ApiError
    error.status = response.status
    throw error
  }
  return data as T
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value)
}
