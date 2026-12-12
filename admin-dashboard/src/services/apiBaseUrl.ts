/**
 * Resolves the backend base URL for the admin dashboard.
 *
 * Contract: every backend route lives under `/api/v1` (see backend/src/app.ts).
 *
 * Production (Vercel): the dashboard calls its OWN origin, `/api/v1/*`, and vercel.json proxies that
 * to the Render backend. This keeps the HttpOnly `rideassist_admin_refresh` cookie first-party, so its
 * `SameSite=Lax` protection keeps working. Calling onrender.com directly from vercel.app is cross-site:
 * browsers refuse to store or send a SameSite=Lax cookie there, so refresh would fail.
 * A cross-origin VITE_API_BASE_URL is therefore ignored in production unless VITE_API_DIRECT=true.
 */
export const API_VERSION_PREFIX = '/api/v1';

export function withApiPrefix(base: string): string {
  const trimmed = base.trim().replace(/\/+$/, '');
  if (trimmed.endsWith(API_VERSION_PREFIX)) return trimmed;
  return `${trimmed}${API_VERSION_PREFIX}`;
}

export function resolveAdminApiBaseUrl(options: {
  configured: string | undefined;
  isProd: boolean;
  allowDirect: boolean;
  currentOrigin: string | undefined;
}): { baseUrl: string; warning?: string } {
  const raw = options.configured?.trim() ?? '';
  if (!raw) {
    return { baseUrl: options.isProd ? API_VERSION_PREFIX : `http://localhost:4000${API_VERSION_PREFIX}` };
  }

  const isAbsolute = /^https?:\/\//i.test(raw);
  if (options.isProd && isAbsolute && !options.allowDirect && options.currentOrigin) {
    let configuredOrigin: string | null = null;
    try {
      configuredOrigin = new URL(raw).origin;
    } catch {
      return { baseUrl: API_VERSION_PREFIX };
    }
    if (configuredOrigin !== options.currentOrigin) {
      return {
        baseUrl: API_VERSION_PREFIX,
        warning:
          `VITE_API_BASE_URL (${configuredOrigin}) is cross-origin; using the same-origin ${API_VERSION_PREFIX} ` +
          'proxy from vercel.json so the HttpOnly refresh cookie works. Set VITE_API_DIRECT=true to override.',
      };
    }
  }
  return { baseUrl: withApiPrefix(raw) };
}
