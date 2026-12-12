/**
 * Every backend route lives under `/api/v1` (backend/src/app.ts). A VITE_API_BASE_URL configured as a
 * bare origin (e.g. https://ride-assist-dz9a.onrender.com) would otherwise send requests to
 * `/website/...` and get 404, so the version prefix is added when it is missing.
 */
export const API_VERSION_PREFIX = '/api/v1'

/**
 * Production default: call the Render API directly (CORS + CSP already allow this origin). Going through the
 * Vercel /api/v1 rewrite makes every visitor arrive from Vercel's egress IP, so all website users would share
 * one rate-limit bucket. Set VITE_API_BASE_URL=/api/v1 to use the proxy (e.g. for preview deployments whose
 * origin is not in the backend's CORS_ALLOWED_ORIGINS).
 */
export const PRODUCTION_API_ORIGIN = 'https://ride-assist-dz9a.onrender.com'

export function resolveWebsiteApiBaseUrl(configured: string | undefined, isProd = false): string {
  const trimmed = (configured ?? '').trim().replace(/\/+$/, '')
  if (!trimmed) return isProd ? `${PRODUCTION_API_ORIGIN}${API_VERSION_PREFIX}` : ''
  if (trimmed === API_VERSION_PREFIX) return API_VERSION_PREFIX
  return trimmed.endsWith(API_VERSION_PREFIX) ? trimmed : `${trimmed}${API_VERSION_PREFIX}`
}
