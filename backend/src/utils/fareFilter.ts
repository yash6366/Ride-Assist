import { sha256Hex } from './crypto';

export interface PlatformIdentity {
  slug: string;
  name: string;
  packageName: string;
  notificationFormatVerified: false;
}

const KNOWN_PLATFORMS: PlatformIdentity[] = [
  {
    slug: 'uber',
    name: 'Uber Driver',
    packageName: 'com.ubercab.driver',
    notificationFormatVerified: false,
  },
  {
    slug: 'rapido',
    name: 'Rapido Captain',
    packageName: 'com.rapido.rider',
    notificationFormatVerified: false,
  },
  {
    slug: 'namma_yatri',
    name: 'Namma Yatri Driver',
    packageName: 'in.juspay.nammayatripartner',
    notificationFormatVerified: false,
  },
  {
    slug: 'ola',
    name: 'Ola Driver',
    packageName: 'com.olacabs.oladriver',
    notificationFormatVerified: false,
  },
  {
    slug: 'indrive',
    name: 'inDrive Driver',
    packageName: 'sinet.startup.inDriver',
    notificationFormatVerified: false,
  },
  {
    slug: 'porter',
    name: 'Porter Partner',
    packageName: 'com.theporter.android.driverapp',
    notificationFormatVerified: false,
  },
];

const PACKAGE_ALIASES: Record<string, string> = {
  'com.ubercab.driver': 'uber',
  'com.rapido.rider': 'rapido',
  'com.rapido.captain': 'rapido',
  'in.juspay.nammayatripartner': 'namma_yatri',
  'com.olacabs.oladriver': 'ola',
  'sinet.startup.indriver': 'indrive',
  'com.theporter.android.driverapp': 'porter',
};

const NON_RIDE_NOTIFICATION_PATTERNS: RegExp[] = [
  /\b(bonus|incentive|quest|streak|referral|refer\s+and\s+earn|cashback|promo|offer\s+unlocked)\b/i,
  /\b(today'?s\s+earnings|daily\s+earnings|weekly\s+earnings|weekly\s+summary|payout|credited\s+to\s+bank|wallet\s+balance|settled)\b/i,
  /\b(trip\s+completed|ride\s+completed|payment\s+received|rating\s+updated|document\s+expir|kyc|account\s+verified)\b/i,
];

export function identifyPlatform(input: {
  packageName?: string;
  platformSlug?: string;
  platformName?: string;
}): PlatformIdentity | null {
  if (input.packageName) {
    const slug = PACKAGE_ALIASES[input.packageName.trim().toLowerCase()];
    if (slug) {
      return KNOWN_PLATFORMS.find((p) => p.slug === slug) ?? null;
    }
  }
  if (input.platformSlug) {
    const normalized = input.platformSlug.trim().toLowerCase();
    const match = KNOWN_PLATFORMS.find((p) => p.slug === normalized);
    if (match) return match;
  }
  if (input.platformName) {
    const lower = input.platformName.trim().toLowerCase();
    const match = KNOWN_PLATFORMS.find(
      (p) => p.name.toLowerCase() === lower || lower.includes(p.slug.replace('_', ' '))
    );
    if (match) return match;
  }
  return null;
}

export function isNonRideNotification(title?: string, body?: string): boolean {
  const combined = `${title ?? ''} ${body ?? ''}`.trim();
  if (!combined) return false;
  return NON_RIDE_NOTIFICATION_PATTERNS.some((re) => re.test(combined));
}

function parseIndianNumber(raw: string): number | null {
  const normalized = raw.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > 50000) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

export interface FareExtractionResult {
  valid: boolean;
  fareInr: number | null;
  reason?: string;
}

/**
 * Extracts Indian Rupee ride fares from permitted notification text while ignoring
 * distances (500m, 12 km), ETAs (5 min), sector numbers (Sector 45), promo bonuses,
 * and standalone surge add-ons (+₹50) when a total/fare amount is present.
 */
export function toPaise(amountInr: number): number {
  return Math.round(amountInr * 100);
}

/**
 * Strips phone numbers (+91 9876543210, 9876543210, 080-12345678) before fare regex evaluation
 * so contact numbers can never be misclassified as INR fares.
 */
function stripPhoneNumbersForFareParsing(text: string): string {
  return text
    .replace(/(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}\b/g, ' ')
    .replace(/\b\d{10,12}\b/g, ' ');
}

export function extractFareFromNotificationText(title?: string, body?: string): FareExtractionResult {
  const rawText = `${title ?? ''} ${body ?? ''}`.replace(/\s+/g, ' ').trim();
  if (!rawText) {
    return { valid: false, fareInr: null, reason: 'EMPTY_NOTIFICATION_TEXT' };
  }

  if (isNonRideNotification(title, body)) {
    return { valid: false, fareInr: null, reason: 'NON_RIDE_PROMO_OR_SUMMARY_NOTIFICATION' };
  }

  const text = stripPhoneNumbersForFareParsing(rawText);

  // 1. Highest priority: explicitly labeled total/fare/offer amounts
  // Reject percentage discounts ("Festive offer 50% off"), trip counts ("Total 5 trips"), and negative values ("Fare -50")
  const labeledRegex =
    /\b(?:total\s*(?:fare|amount)?|est\.?\s*fare|estimated\s*fare|trip\s*fare|ride\s*fare|fare|offer)\s*(?::\s*|\s+)(?!\s*-)(?:(₹|(?<![a-zA-Z])(?:rs\.|rs\b|inr\b))\s*)?(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:%|percent|off|km|m|min|mins|hr|hrs|trips?|rides?|orders?|pts?|points?|stars?|rating)\b)/gi;
  const labeledWithCurrency: number[] = [];
  const labeledBareFare: number[] = [];
  for (const m of text.matchAll(labeledRegex)) {
    const val = parseIndianNumber(m[2]);
    if (val === null) continue;
    if (m[1]) {
      labeledWithCurrency.push(val);
    } else if (m[0].toLowerCase().includes('fare')) {
      labeledBareFare.push(val);
    }
  }
  if (labeledWithCurrency.length > 0) {
    return { valid: true, fareInr: Math.max(...labeledWithCurrency) };
  }
  if (labeledBareFare.length > 0) {
    return { valid: true, fareInr: Math.max(...labeledBareFare) };
  }

  // 2. Explicit currency-prefixed amounts (₹, Rs., Rs, INR), requiring non-letter before Rs/INR so "Drivers 500m" never matches
  const currencyRegex =
    /(?<![a-zA-Z])([+-])?\s*(?:₹|(?:rs\.|rs\b|inr\b))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:%|percent|km|m|min|mins|hr|hrs|trips?|rides?|orders?)\b)/gi;
  const primaryCurrencyMatches: number[] = [];
  const plusDeltaMatches: number[] = [];

  for (const m of text.matchAll(currencyRegex)) {
    const sign = m[1];
    const val = parseIndianNumber(m[2]);
    if (val === null) continue;
    if (sign === '+') {
      plusDeltaMatches.push(val);
    } else if (sign !== '-') {
      primaryCurrencyMatches.push(val);
    }
  }

  if (primaryCurrencyMatches.length > 0) {
    return { valid: true, fareInr: Math.max(...primaryCurrencyMatches) };
  }

  // 3. Explicit "rupees" / "rs." / "inr" suffix (e.g., "1,250 rupees", "300 rs.") while rejecting signed deltas ("-50 rupees")
  const rupeesSuffixRegex =
    /([+-])?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.|rs\b|inr\b)/gi;
  const suffixMatches: number[] = [];
  for (const m of text.matchAll(rupeesSuffixRegex)) {
    const sign = m[1];
    if (sign === '+' || sign === '-') continue;
    const val = parseIndianNumber(m[2]);
    if (val !== null) suffixMatches.push(val);
  }
  if (suffixMatches.length > 0) {
    return { valid: true, fareInr: Math.max(...suffixMatches) };
  }

  // Never treat standalone "+₹50 surge" without a base fare or bare numbers like "500m" / "Sector 45" as a valid ride fare
  if (plusDeltaMatches.length > 0) {
    return { valid: false, fareInr: null, reason: 'SURGE_DELTA_WITHOUT_BASE_FARE' };
  }

  return { valid: false, fareInr: null, reason: 'NO_VALID_FARE_FOUND' };
}

export type FareComparisonMethod = 'gte' | 'gt' | 'eq';
export type RouteMatchStatus = 'not_applicable' | 'matched' | 'mismatch' | 'route_info_unavailable';
export type NotificationParsingStatus =
  | 'valid_ride_opportunity'
  | 'incomplete_notification'
  | 'unsupported_format'
  | 'promotional_notification'
  | 'invalid_fare'
  | 'duplicate_notification';

export interface FareEvaluationResult {
  valid: boolean;
  isEligible: boolean;
  detectedFareInr: number | null;
  detectedFarePaise?: number | null;
  minimumFareInr: number;
  minimumFarePaise?: number;
  comparisonMethod: FareComparisonMethod;
  reason: string;
}

export function evaluateFareThreshold(
  detectedFareInr: number | null | undefined,
  minimumFareInr: number,
  comparisonMethod: FareComparisonMethod = 'gte'
): FareEvaluationResult {
  if (
    detectedFareInr === null ||
    detectedFareInr === undefined ||
    typeof detectedFareInr !== 'number' ||
    !Number.isFinite(detectedFareInr) ||
    detectedFareInr <= 0 ||
    detectedFareInr > 50000
  ) {
    return {
      valid: false,
      isEligible: false,
      detectedFareInr: null,
      detectedFarePaise: null,
      minimumFareInr,
      comparisonMethod,
      reason: 'INVALID_FARE_VALUE',
    };
  }

  if (!Number.isFinite(minimumFareInr) || minimumFareInr < 1 || minimumFareInr > 50000) {
    return {
      valid: false,
      isEligible: false,
      detectedFareInr,
      detectedFarePaise: null,
      minimumFareInr,
      comparisonMethod,
      reason: 'INVALID_MINIMUM_FARE',
    };
  }

  // Exact integer paise arithmetic avoids IEEE-754 floating-point comparison drift
  const farePaise = toPaise(detectedFareInr);
  const minPaise = toPaise(minimumFareInr);
  const normalizedFare = farePaise / 100;

  let isEligible = false;
  if (comparisonMethod === 'gt') {
    isEligible = farePaise > minPaise;
  } else if (comparisonMethod === 'eq') {
    isEligible = farePaise === minPaise;
  } else {
    isEligible = farePaise >= minPaise;
  }

  return {
    valid: true,
    isEligible,
    detectedFareInr: normalizedFare,
    detectedFarePaise: farePaise,
    minimumFareInr,
    minimumFarePaise: minPaise,
    comparisonMethod,
    reason: isEligible ? 'MEETS_FARE_FILTER' : 'DOES_NOT_MEET_FARE_FILTER',
  };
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
  const letterCount = (s.match(/[a-zA-Z]/g) ?? []).length;
  if (letterCount < 2) return null;
  return s.slice(0, 120);
}

/**
 * Extracts structured pickup and destination strings from notification text without inventing missing fields.
 */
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
      const left = trimmed.slice(0, delimMatch.index);
      const right = trimmed.slice(delimMatch.index + delimMatch[0].length);
      const pickup = cleanLocationSegment(left);
      const drop = cleanLocationSegment(right);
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
    .filter((token) => token.length >= 2 && !ROUTE_STOP_WORDS.has(token));
}

function textMatchesLocation(haystack: string, target: string): boolean {
  const cleanHaystack = haystack.toLowerCase().replace(/\s+/g, ' ').trim();
  const cleanTarget = target.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!cleanHaystack || !cleanTarget) return false;
  if (cleanHaystack.includes(cleanTarget)) return true;
  const haystackTokens = new Set(normalizeLocationTokens(cleanHaystack));
  const targetTokens = normalizeLocationTokens(cleanTarget);
  if (targetTokens.length === 0) return false;
  return targetTokens.every((t) => haystackTokens.has(t) || (t.length >= 3 && cleanHaystack.includes(t)));
}

/**
 * Evaluates configured From/To location filtering directionally and honestly.
 * - Reversed routes ("Electronic City → Bengaluru Majestic") NEVER match From=Majestic, To=Electronic City.
 * - Missing pickup or destination info returns route_info_unavailable (passes: false).
 */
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

export function validateNotificationTimestamp(
  isoTimestamp?: string,
  nowMs = Date.now(),
  maxAgeMs = 10 * 60 * 1000,
  maxFutureSkewMs = 2 * 60 * 1000
): { valid: boolean; timestamp: Date; reason?: string } {
  if (!isoTimestamp) {
    return { valid: true, timestamp: new Date(nowMs) };
  }
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, timestamp: new Date(nowMs), reason: 'INVALID_TIMESTAMP' };
  }
  const diff = nowMs - parsed.getTime();
  if (diff > maxAgeMs) {
    return { valid: false, timestamp: parsed, reason: 'STALE_NOTIFICATION_TIMESTAMP' };
  }
  if (diff < -maxFutureSkewMs) {
    return { valid: false, timestamp: parsed, reason: 'FUTURE_NOTIFICATION_TIMESTAMP' };
  }
  return { valid: true, timestamp: parsed };
}

export function computeNotificationDedupeKey(params: {
  platformKey: string;
  detectedFareInr: number;
  pickupInfo?: string | null;
  timestampMs: number;
  windowSeconds?: number;
}): string {
  const windowSec = params.windowSeconds ?? 30;
  const bucket = Math.floor(params.timestampMs / (windowSec * 1000));
  const normalizedPickup = (params.pickupInfo ?? '').trim().toLowerCase().slice(0, 60);
  const raw = `${params.platformKey.toLowerCase()}|${params.detectedFareInr.toFixed(2)}|${normalizedPickup}|${bucket}`;
  return sha256Hex(raw).slice(0, 48);
}
