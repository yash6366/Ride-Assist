import { Request, Response } from 'express';
import { env } from '../config/env';

export const ADMIN_REFRESH_COOKIE = 'rideassist_admin_refresh';
const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function getAdminRefreshCookie(req: Request): string | undefined {
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[ADMIN_REFRESH_COOKIE];
}

export function setAdminRefreshCookie(res: Response, refreshToken: string): void {
  const isSecure = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
  const parts = [
    `${ADMIN_REFRESH_COOKIE}=${encodeURIComponent(refreshToken)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/api/v1/auth',
    `Max-Age=${THIRTY_DAYS_SECONDS}`,
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearAdminRefreshCookie(res: Response): void {
  const isSecure = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
  const parts = [
    `${ADMIN_REFRESH_COOKIE}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/api/v1/auth',
    'Max-Age=0',
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}
