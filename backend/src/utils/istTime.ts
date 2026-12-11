const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Formats any UTC Date / epoch ms into an IST (Asia/Kolkata, UTC+05:30) calendar date YYYY-MM-DD.
 */
export function toIstDateString(date: Date | number): string {
  const ms = typeof date === 'number' ? date : date.getTime();
  const shifted = new Date(ms + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns the UTC Date representing 00:00:00.000 IST for a given YYYY-MM-DD IST calendar date.
 */
export function istDateStartUtc(istDateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(istDateStr);
  if (!match) {
    throw new Error(`Invalid IST date string: ${istDateStr}`);
  }
  const [, y, m, d] = match;
  const utcMidnightMs = Date.UTC(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0);
  return new Date(utcMidnightMs - IST_OFFSET_MS);
}

/**
 * Returns the UTC Date representing 23:59:59.999 IST for a given YYYY-MM-DD IST calendar date.
 */
export function istDateEndUtc(istDateStr: string): Date {
  const start = istDateStartUtc(istDateStr);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

/**
 * Computes IST calendar boundaries for daily (today), weekly (last 7 IST days inclusive),
 * and monthly (last 30 IST days inclusive).
 */
export function getIstAnalyticsWindows(now: Date = new Date()) {
  const todayIst = toIstDateString(now);
  const todayStartUtc = istDateStartUtc(todayIst);
  const todayEndUtc = istDateEndUtc(todayIst);

  const weekStartUtc = new Date(todayStartUtc.getTime() - 6 * 24 * 60 * 60 * 1000);
  const monthStartUtc = new Date(todayStartUtc.getTime() - 29 * 24 * 60 * 60 * 1000);

  return {
    timezone: 'Asia/Kolkata',
    todayIst,
    todayStartUtc,
    todayEndUtc,
    weekStartUtc,
    monthStartUtc,
  };
}
