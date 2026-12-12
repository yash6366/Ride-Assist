/**
 * Every backend route lives under `/api/v1` (backend/src/app.ts). A VITE_API_BASE_URL configured as a
 * bare origin (e.g. https://ride-assist-dz9a.onrender.com) would otherwise send requests to
 * `/website/...` and get 404, so the version prefix is added when it is missing.
 */
export const API_VERSION_PREFIX = '/api/v1'

export function resolveWebsiteApiBaseUrl(configured: string | undefined, isProd = false): string {
  const trimmed = (configured ?? '').trim().replace(/\/+$/, '')
  if (!trimmed) return isProd ? API_VERSION_PREFIX : ''
  return trimmed.endsWith(API_VERSION_PREFIX) ? trimmed : `${trimmed}${API_VERSION_PREFIX}`
}
