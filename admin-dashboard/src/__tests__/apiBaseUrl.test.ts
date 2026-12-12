import { describe, expect, it } from 'vitest';
import { resolveAdminApiBaseUrl, withApiPrefix } from '../services/apiBaseUrl';

const prodAt = (configured: string | undefined, allowDirect = false) =>
  resolveAdminApiBaseUrl({ configured, isProd: true, allowDirect, currentOrigin: 'https://rideassist-admin.vercel.app' });

describe('admin API base URL contract', () => {
  it('production with the Render origin (the broken Vercel setting) uses the same-origin /api/v1 proxy', () => {
    const r = prodAt('https://ride-assist-dz9a.onrender.com');
    expect(r.baseUrl).toBe('/api/v1');
    expect(r.warning).toMatch(/proxy/);
  });

  it('production with no setting uses the /api/v1 proxy', () => {
    expect(prodAt(undefined).baseUrl).toBe('/api/v1');
    expect(prodAt('').baseUrl).toBe('/api/v1');
  });

  it('VITE_API_DIRECT=true calls the backend directly and adds the missing /api/v1', () => {
    expect(prodAt('https://ride-assist-dz9a.onrender.com/', true).baseUrl).toBe(
      'https://ride-assist-dz9a.onrender.com/api/v1'
    );
  });

  it('development keeps the local backend and normalises the prefix', () => {
    const dev = (c: string | undefined) =>
      resolveAdminApiBaseUrl({ configured: c, isProd: false, allowDirect: false, currentOrigin: 'http://localhost:5173' }).baseUrl;
    expect(dev(undefined)).toBe('http://localhost:4000/api/v1');
    expect(dev('http://localhost:4000')).toBe('http://localhost:4000/api/v1');
    expect(dev('http://localhost:4000/api/v1/')).toBe('http://localhost:4000/api/v1');
  });

  it('never doubles the prefix', () => {
    expect(withApiPrefix('/api/v1')).toBe('/api/v1');
    expect(withApiPrefix('https://x.test/api/v1//')).toBe('https://x.test/api/v1');
  });

  it('does not throw on malformed URL strings in production', () => {
    expect(() => prodAt('https://')).not.toThrow();
    expect(prodAt('https://').baseUrl).toBe('/api/v1');
  });
});
