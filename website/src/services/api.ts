import { resolveWebsiteApiBaseUrl } from './apiBaseUrl'
/**
 * Base URL of the RideAssist backend API, including the version prefix,
 * e.g. http://localhost:4000/api/v1 (no trailing slash).
 */
export const API_BASE_URL = resolveWebsiteApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL as string | undefined,
  import.meta.env.PROD
)

export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function isApiConfigured() {
  return API_BASE_URL !== ''
}

type Envelope<T> = { success: true; data: T } | { success: false; error?: { code?: string; message?: string } }

/**
 * Calls the backend and unwraps its `{ success, data }` envelope.
 * Errors come back as `{ success: false, error: { code, message } }`.
 */
export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!API_BASE_URL) throw new ApiError('The RideAssist service is not configured (VITE_API_BASE_URL).', 0)

  const headers = new Headers(options.headers)
  if (options.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  headers.set('Accept', 'application/json')

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers })
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') throw caught
    throw new ApiError('Unable to reach the RideAssist service. Check your connection and try again.', 0)
  }

  if (response.status === 204) return undefined as T

  let body: Envelope<T> | undefined
  try {
    const text = await response.text()
    body = text ? (JSON.parse(text) as Envelope<T>) : undefined
  } catch {
    body = undefined
  }

  if (!response.ok || (body && body.success === false)) {
    const err = body && body.success === false ? body.error : undefined
    throw new ApiError(err?.message || `Request failed (${response.status})`, response.status, err?.code)
  }

  if (body && body.success === true) return body.data
  return body as T
}

export function errorMessage(caught: unknown, fallback: string) {
  return caught instanceof Error && caught.message ? caught.message : fallback
}
