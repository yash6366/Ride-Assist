/**
 * Keeps the device entitlement lease fresh while the assistant is running.
 *
 * The backend signs leases with an offline grace window (ENTITLEMENT_OFFLINE_GRACE_SECONDS, default
 * 1800 s / max 7200 s). The native layer (notification listener, accessibility service, overlay
 * watchdog) fails closed once that window elapses and switches the assistant OFF. Without a periodic
 * refresh the assistant silently died ~30 minutes into a shift, while the driver was in the ride app.
 *
 * Refresh well inside the minimum grace window so one or two failed attempts (no network) are tolerated.
 */
export const ENTITLEMENT_REFRESH_INTERVAL_MS = 10 * 60 * 1000;
/** Smallest grace window the backend can be configured with (env.ts: min 60 s is test-only; prod default 1800 s). */
export const MIN_PRODUCTION_GRACE_MS = 1800 * 1000;

export interface KeepAliveTimers {
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}

const defaultTimers: KeepAliveTimers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

/**
 * Starts periodic refreshes. Returns a stop function. Overlapping refreshes are skipped and errors are
 * swallowed (a failed refresh leaves the current, still-valid lease in place).
 */
export function startEntitlementKeepAlive(
  refresh: () => Promise<unknown>,
  intervalMs: number = ENTITLEMENT_REFRESH_INTERVAL_MS,
  timers: KeepAliveTimers = defaultTimers
): () => void {
  let inFlight = false;
  const tick = () => {
    if (inFlight) return;
    inFlight = true;
    refresh()
      .catch(() => undefined)
      .finally(() => {
        inFlight = false;
      });
  };
  const handle = timers.setInterval(tick, intervalMs);
  return () => timers.clearInterval(handle);
}
