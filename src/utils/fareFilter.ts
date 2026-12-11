import { FareComparisonMethod, RouteMatchStatus } from '../types';

export function toPaise(amountInr: number): number {
  return Math.round(amountInr * 100);
}

/**
 * Exact integer-paise monetary comparison matching Kotlin RideAssistFareParser and Backend fareFilter.ts.
 */
export function isFareEligible(
  detectedFareInr: number | null | undefined,
  minimumFareInr: number,
  comparisonMethod: FareComparisonMethod = 'gte'
): boolean {
  if (
    detectedFareInr === null ||
    detectedFareInr === undefined ||
    !Number.isFinite(detectedFareInr) ||
    !Number.isFinite(minimumFareInr) ||
    detectedFareInr <= 0 ||
    detectedFareInr > 50000 ||
    minimumFareInr < 1 ||
    minimumFareInr > 50000
  ) {
    return false;
  }
  const farePaise = toPaise(detectedFareInr);
  const minPaise = toPaise(minimumFareInr);
  if (comparisonMethod === 'gt') {
    return farePaise > minPaise;
  }
  if (comparisonMethod === 'eq') {
    return farePaise === minPaise;
  }
  return farePaise >= minPaise;
}

export function formatComparisonSymbol(method: FareComparisonMethod): string {
  if (method === 'gt') return '>';
  if (method === 'eq') return '=';
  return '≥';
}

export function formatComparisonExample(method: FareComparisonMethod, minFare: number): string {
  const formatted = formatInr(minFare);
  if (method === 'gt') {
    return `Only fares strictly above ${formatted} (e.g., ${formatInr(minFare + 1)} or more) qualify.`;
  }
  if (method === 'eq') {
    return `Only fares equal to exactly ${formatted} qualify.`;
  }
  return `Only fares of ${formatted} or above qualify.`;
}

const ROUTE_STOP_WORDS = new Set(['to', 'in', 'at', 'of', 'on', 'by', 'the', 'and', 'for', 'via', 'from']);
const LABELED_PICKUP_REGEX =
  /\b(?:pickup|pick\s*-?\s*up|from)\s*[:\-]\s*([^\n•|;]+?)(?=\s*(?:\b(?:drop|drop\s*-?\s*off|destination|to)\s*[:\-]|•|\||$))/i;
const LABELED_DROP_REGEX =
  /\b(?:drop|drop\s*-?\s*off|destination|to)\s*[:\-]\s*([^\n•|;]+?)(?=\s*(?:•|\||$|₹|\b(?:rs\.?|inr|fare|est\.?|total|km|min)\b))/i;
const ARROW_SPLIT_REGEX = /\s*(?:→|->|\bto\b)\s*/i;
const LOCATION_NOISE_PREFIX_REGEX =
  /^(?:new\s+(?:ride|trip|order|booking|request)|ride\s+request|trip\s+request|uber(?:\s+driver)?|rapido(?:\s+captain)?|ola(?:\s+driver)?|namma\s+yatri(?:\s+driver)?|indrive(?:\s+driver)?|est\.?\s*fare|estimated\s*fare|total|fare|offer)\b[\s:•\-|]*/i;
const FARE_OR_METRIC_STRIP_REGEX =
  /(?:[+-]?\s*(?:₹|(?:rs\.|rs\b|inr\b))\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:rupees|rs\.|rs\b|inr\b)|\b\d+(?:\.\d+)?\s*(?:km|m|min|mins|hr|hrs)\b)/gi;

function cleanLocationSegment(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  let s = raw.replace(/\s+/g, ' ').trim();
  s = s.replace(FARE_OR_METRIC_STRIP_REGEX, ' ').trim();
  let prev = '';
  while (s && s !== prev) {
    prev = s;
    s = s.replace(LOCATION_NOISE_PREFIX_REGEX, '').trim();
    s = s.replace(/^[•|\-:,\.\s]+|[•|\-:,\.\s]+$/g, '');
  }
  s = s.replace(/\s+/g, ' ').replace(/^[•|\-:,\.\s]+|[•|\-:,\.\s]+$/g, '');
  if (s.length < 2) return null;
  if ((s.match(/[a-zA-Z]/g) ?? []).length < 2) return null;
  return s.slice(0, 120);
}

export function extractRouteLocations(
  title?: string | null,
  body?: string | null
): { pickupLocation: string | null; destinationLocation: string | null } {
  const combined = [title?.trim(), body?.trim()].filter(Boolean).join('\n').trim();
  if (!combined) return { pickupLocation: null, destinationLocation: null };

  const labeledPickup = cleanLocationSegment(combined.match(LABELED_PICKUP_REGEX)?.[1]);
  const labeledDrop = cleanLocationSegment(combined.match(LABELED_DROP_REGEX)?.[1]);
  if (labeledPickup || labeledDrop) {
    return { pickupLocation: labeledPickup, destinationLocation: labeledDrop };
  }

  for (const seg of combined.split(/[\n•|]+/)) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    const delimMatch = trimmed.match(ARROW_SPLIT_REGEX);
    if (delimMatch && delimMatch.index !== undefined) {
      const pickup = cleanLocationSegment(trimmed.slice(0, delimMatch.index));
      const drop = cleanLocationSegment(trimmed.slice(delimMatch.index + delimMatch[0].length));
      if (pickup || drop) {
        return { pickupLocation: pickup, destinationLocation: drop };
      }
    }
  }

  const flat = combined.replace(/\s+/g, ' ');
  const flatMatch = flat.match(ARROW_SPLIT_REGEX);
  if (flatMatch && flatMatch.index !== undefined) {
    const pickup = cleanLocationSegment(flat.slice(0, flatMatch.index));
    const drop = cleanLocationSegment(flat.slice(flatMatch.index + flatMatch[0].length));
    if (pickup || drop) {
      return { pickupLocation: pickup, destinationLocation: drop };
    }
  }

  return { pickupLocation: null, destinationLocation: null };
}

function normalizeLocationTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !ROUTE_STOP_WORDS.has(t));
}

function textMatchesLocation(haystack: string, target: string): boolean {
  const h = haystack.toLowerCase().replace(/\s+/g, ' ').trim();
  const t = target.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!h || !t) return false;
  if (h.includes(t)) return true;
  const haystackTokens = new Set(normalizeLocationTokens(h));
  const targetTokens = normalizeLocationTokens(t);
  return targetTokens.length > 0 && targetTokens.every((tok) => haystackTokens.has(tok) || (tok.length >= 3 && h.includes(tok)));
}

export function evaluateRouteMatch(params: {
  locationFilterEnabled: boolean;
  fromLocation?: string | null;
  toLocation?: string | null;
  pickupInfo?: string | null;
  dropInfo?: string | null;
  rawText?: string | null;
}): { status: RouteMatchStatus; passes: boolean } {
  if (!params.locationFilterEnabled) {
    return { status: 'not_applicable', passes: true };
  }
  const wantFrom = (params.fromLocation ?? '').trim();
  const wantTo = (params.toLocation ?? '').trim();
  if (!wantFrom && !wantTo) {
    return { status: 'not_applicable', passes: true };
  }

  const extracted =
    !params.pickupInfo?.trim() || !params.dropInfo?.trim()
      ? extractRouteLocations(null, params.rawText)
      : { pickupLocation: null, destinationLocation: null };

  const resolvedPickup = params.pickupInfo?.trim() || extracted.pickupLocation;
  const resolvedDrop = params.dropInfo?.trim() || extracted.destinationLocation;

  if (wantFrom && wantTo) {
    if (!resolvedPickup || !resolvedDrop) {
      return { status: 'route_info_unavailable', passes: false };
    }
    const fromOk = textMatchesLocation(resolvedPickup, wantFrom);
    const toOk = textMatchesLocation(resolvedDrop, wantTo);
    return fromOk && toOk
      ? { status: 'matched', passes: true }
      : { status: 'mismatch', passes: false };
  }

  if (wantFrom) {
    const candidate = resolvedPickup || cleanLocationSegment(params.rawText);
    if (!candidate) {
      return { status: 'route_info_unavailable', passes: false };
    }
    return textMatchesLocation(candidate, wantFrom)
      ? { status: 'matched', passes: true }
      : { status: 'mismatch', passes: false };
  }

  if (!resolvedDrop) {
    return { status: 'route_info_unavailable', passes: false };
  }
  return textMatchesLocation(resolvedDrop, wantTo)
    ? { status: 'matched', passes: true }
    : { status: 'mismatch', passes: false };
}

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return 'N/A';
  }
  const rounded = Math.round(amount * 100) / 100;
  return `₹${rounded.toLocaleString('en-IN')}`;
}

export function formatCountdown(remainingSeconds: number): string {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
    return 'Expired';
  }
  const days = Math.floor(remainingSeconds / 86400);
  const hours = Math.floor((remainingSeconds % 86400) / 3600);
  const minutes = Math.floor((remainingSeconds % 3600) / 60);
  const seconds = Math.floor(remainingSeconds % 60);

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function normalizeIndianPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return digits;
}
