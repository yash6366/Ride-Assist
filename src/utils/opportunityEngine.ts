import {
  evaluateRouteMatch,
  extractRouteLocations,
  isFareEligible,
  toPaise,
} from './fareFilter';
import { FareComparisonMethod, OpportunityClassification, RouteMatchStatus } from '../types';

export const OPPORTUNITY_ALGORITHM_VERSION = 'phase3-v1.0.0';

export interface ScoringWeights {
  fareWeight: number;
  routeWeight: number;
  confidenceWeight: number;
  detailWeight: number;
}

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  fareWeight: 45,
  routeWeight: 25,
  confidenceWeight: 15,
  detailWeight: 15,
};

export interface SmartFilterPreferences {
  minimumFareInr: number;
  maximumFareInr?: number | null;
  fareComparisonMethod: FareComparisonMethod;
  locationFilterEnabled: boolean;
  fromLocation?: string | null;
  toLocation?: string | null;
  minimumFarePerKmInr?: number | null;
  maxDistanceKm?: number | null;
  maxDurationMin?: number | null;
  minimumOpportunityScore?: number;
  scoringWeights?: Partial<ScoringWeights> | null;
}

export interface MobileScoringBreakdown {
  fareScore: number;
  routeScore: number;
  confidenceScore: number;
  detailScore: number;
  weights: ScoringWeights;
  fareMatch: 'passed' | 'failed' | 'unavailable';
  routeMatch: RouteMatchStatus;
  confidenceLevel: 'high' | 'medium' | 'low';
  distanceStatus: 'available' | 'unavailable';
  durationStatus: 'available' | 'unavailable';
  recommendation: string;
  reasons: string[];
  missingFields: string[];
}

export interface MobileEvaluatedOpportunity {
  algorithmVersion: string;
  detectedFareInr: number | null;
  detectedFarePaise: number | null;
  pickupLocation: string | null;
  destinationLocation: string | null;
  distanceKm: number | null;
  durationMin: number | null;
  farePerKmInr: number | null;
  extractionConfidence: number;
  routeMatchStatus: RouteMatchStatus;
  score: number;
  classification: OpportunityClassification;
  isEligible: boolean;
  shouldAlertDriver: boolean;
  explanation: MobileScoringBreakdown;
}

const NON_RIDE_PATTERNS: RegExp[] = [
  /\b(bonus|incentive|quest|streak|referral|refer\s+and\s+earn|cashback|promo|offer\s+unlocked)\b/i,
  /\b(today'?s\s+earnings|daily\s+earnings|weekly\s+earnings|weekly\s+summary|payout|credited\s+to\s+bank|wallet\s+balance|settled)\b/i,
  /\b(trip\s+completed|ride\s+completed|payment\s+received|rating\s+updated|document\s+expir|kyc|account\s+verified)\b/i,
];

const DISTANCE_KM_REGEX = /\b(\d{1,3}(?:\.\d{1,2})?)\s*(?:km|kms|kilometers?|kilometres?)\b/i;
const DISTANCE_M_REGEX = /\b(\d{2,5})\s*(?:m|meters?|metres?)\b(?!\s*in)/i;
const DURATION_HR_MIN_REGEX = /\b(\d{1,2})\s*(?:hr|hrs|hour|hours)\s*(?:(\d{1,2})\s*(?:min|mins|minute|minutes))?\b/i;
const DURATION_MIN_REGEX = /\b(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i;

function parseIndianNumber(raw: string): number | null {
  const normalized = raw.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const val = Number(normalized);
  if (!Number.isFinite(val) || val <= 0 || val > 50000) return null;
  return Math.round(val * 100) / 100;
}

export function extractFareFromText(title?: string | null, body?: string | null): number | null {
  const raw = `${title ?? ''} ${body ?? ''}`.replace(/\s+/g, ' ').trim();
  if (!raw || NON_RIDE_PATTERNS.some((re) => re.test(raw))) return null;
  const text = raw
    .replace(/(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}\b/g, ' ')
    .replace(/\b\d{10,12}\b/g, ' ');

  const labeledRegex =
    /\b(?:total\s*(?:fare|amount)?|est\.?\s*fare|estimated\s*fare|trip\s*fare|ride\s*fare|fare|offer)\s*(?::\s*|\s+)(?!\s*-)(?:(₹|(?<![a-zA-Z])(?:rs\.|rs\b|inr\b))\s*)?(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:%|percent|off|km|m|min|mins|hr|hrs|trips?|rides?|orders?|pts?|points?|stars?|rating)\b)/gi;
  const labeledCurrency: number[] = [];
  const labeledBare: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = labeledRegex.exec(text)) !== null) {
    const val = parseIndianNumber(m[2]);
    if (val === null) continue;
    if (m[1]) labeledCurrency.push(val);
    else if (m[0].toLowerCase().includes('fare')) labeledBare.push(val);
  }
  if (labeledCurrency.length > 0) return Math.max(...labeledCurrency);
  if (labeledBare.length > 0) return Math.max(...labeledBare);

  const currencyRegex =
    /(?<![a-zA-Z])([+-])?\s*(?:₹|(?:rs\.|rs\b|inr\b))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:%|percent|km|m|min|mins|hr|hrs|trips?|rides?|orders?)\b)/gi;
  const curr: number[] = [];
  while ((m = currencyRegex.exec(text)) !== null) {
    if (m[1] === '+' || m[1] === '-') continue;
    const val = parseIndianNumber(m[2]);
    if (val !== null) curr.push(val);
  }
  if (curr.length > 0) return Math.max(...curr);

  const suffixRegex =
    /([+-])?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.|rs\b|inr\b)/gi;
  const suff: number[] = [];
  while ((m = suffixRegex.exec(text)) !== null) {
    if (m[1] === '+' || m[1] === '-') continue;
    const val = parseIndianNumber(m[2]);
    if (val !== null) suff.push(val);
  }
  return suff.length > 0 ? Math.max(...suff) : null;
}

export function extractDistanceKm(title?: string | null, body?: string | null): number | null {
  const text = `${title ?? ''} ${body ?? ''}`.trim();
  if (!text) return null;
  const kmMatch = text.match(DISTANCE_KM_REGEX);
  if (kmMatch) {
    const val = Number(kmMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 1000) return Math.round(val * 100) / 100;
  }
  const mMatch = text.match(DISTANCE_M_REGEX);
  if (mMatch) {
    const meters = Number(mMatch[1]);
    if (Number.isFinite(meters) && meters >= 100 && meters <= 50000) {
      return Math.round((meters / 1000) * 100) / 100;
    }
  }
  return null;
}

export function extractDurationMin(title?: string | null, body?: string | null): number | null {
  const text = `${title ?? ''} ${body ?? ''}`.trim();
  if (!text) return null;
  const hrMatch = text.match(DURATION_HR_MIN_REGEX);
  if (hrMatch) {
    const total = Number(hrMatch[1]) * 60 + (hrMatch[2] ? Number(hrMatch[2]) : 0);
    if (Number.isFinite(total) && total > 0 && total <= 1440) return Math.round(total);
  }
  const minMatch = text.match(DURATION_MIN_REGEX);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins) && mins > 0 && mins <= 1440) return Math.round(mins);
  }
  return null;
}

export function computeFarePerKmInr(farePaise: number | null, distanceKm: number | null): number | null {
  if (farePaise === null || farePaise <= 0) return null;
  if (distanceKm === null || !Number.isFinite(distanceKm) || distanceKm < 0.5) return null;
  return Math.round(farePaise / distanceKm) / 100;
}

export function normalizeScoringWeights(raw?: Partial<ScoringWeights> | null): ScoringWeights {
  const f = typeof raw?.fareWeight === 'number' && Number.isFinite(raw.fareWeight) && raw.fareWeight >= 0
    ? raw.fareWeight
    : DEFAULT_SCORING_WEIGHTS.fareWeight;
  const r = typeof raw?.routeWeight === 'number' && Number.isFinite(raw.routeWeight) && raw.routeWeight >= 0
    ? raw.routeWeight
    : DEFAULT_SCORING_WEIGHTS.routeWeight;
  const c = typeof raw?.confidenceWeight === 'number' && Number.isFinite(raw.confidenceWeight) && raw.confidenceWeight >= 0
    ? raw.confidenceWeight
    : DEFAULT_SCORING_WEIGHTS.confidenceWeight;
  const d = typeof raw?.detailWeight === 'number' && Number.isFinite(raw.detailWeight) && raw.detailWeight >= 0
    ? raw.detailWeight
    : DEFAULT_SCORING_WEIGHTS.detailWeight;
  const sum = f + r + c + d;
  if (sum <= 0) return { ...DEFAULT_SCORING_WEIGHTS };
  return {
    fareWeight: Math.round((f / sum) * 100),
    routeWeight: Math.round((r / sum) * 100),
    confidenceWeight: Math.round((c / sum) * 100),
    detailWeight: Math.round((d / sum) * 100),
  };
}

export function evaluateSmartRideOpportunity(
  input: {
    title?: string | null;
    body?: string | null;
    explicitFareInr?: number | null;
    pickupInfo?: string | null;
    dropInfo?: string | null;
    estimatedDistanceKm?: number | null;
    estimatedDurationMin?: number | null;
    isDuplicate?: boolean;
  },
  prefs: SmartFilterPreferences
): MobileEvaluatedOpportunity {
  const weights = normalizeScoringWeights(prefs.scoringWeights);
  const rawCombined = `${input.title ?? ''} ${input.body ?? ''}`.replace(/\s+/g, ' ').trim();

  if (input.isDuplicate) {
    return {
      algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
      detectedFareInr: input.explicitFareInr ?? null,
      detectedFarePaise: input.explicitFareInr ? toPaise(input.explicitFareInr) : null,
      pickupLocation: input.pickupInfo ?? null,
      destinationLocation: input.dropInfo ?? null,
      distanceKm: input.estimatedDistanceKm ?? null,
      durationMin: input.estimatedDurationMin ?? null,
      farePerKmInr: null,
      extractionConfidence: 0,
      routeMatchStatus: 'not_applicable',
      score: 0,
      classification: 'DUPLICATE',
      isEligible: false,
      shouldAlertDriver: false,
      explanation: {
        fareScore: 0,
        routeScore: 0,
        confidenceScore: 0,
        detailScore: 0,
        weights,
        fareMatch: 'unavailable',
        routeMatch: 'not_applicable',
        confidenceLevel: 'low',
        distanceStatus: 'unavailable',
        durationStatus: 'unavailable',
        recommendation: 'Duplicate notification suppressed.',
        reasons: ['Duplicate opportunity suppressed.'],
        missingFields: [],
      },
    };
  }

  if (input.explicitFareInr == null && NON_RIDE_PATTERNS.some((re) => re.test(rawCombined))) {
    return {
      algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
      detectedFareInr: null,
      detectedFarePaise: null,
      pickupLocation: null,
      destinationLocation: null,
      distanceKm: null,
      durationMin: null,
      farePerKmInr: null,
      extractionConfidence: 0,
      routeMatchStatus: 'not_applicable',
      score: 0,
      classification: 'REJECTED',
      isEligible: false,
      shouldAlertDriver: false,
      explanation: {
        fareScore: 0,
        routeScore: 0,
        confidenceScore: 0,
        detailScore: 0,
        weights,
        fareMatch: 'failed',
        routeMatch: 'not_applicable',
        confidenceLevel: 'low',
        distanceStatus: 'unavailable',
        durationStatus: 'unavailable',
        recommendation: 'Promotional or non-ride notification ignored.',
        reasons: ['Identified as promotional, earnings summary, or non-ride message.'],
        missingFields: ['fare', 'pickup', 'destination', 'distance', 'duration'],
      },
    };
  }

  const fareInr =
    input.explicitFareInr !== null && input.explicitFareInr !== undefined
      ? input.explicitFareInr
      : extractFareFromText(input.title, input.body);

  const extractedRoute =
    !input.pickupInfo?.trim() || !input.dropInfo?.trim()
      ? extractRouteLocations(input.title, input.body)
      : { pickupLocation: null, destinationLocation: null };
  const pickupLocation = input.pickupInfo?.trim() || extractedRoute.pickupLocation || null;
  const destinationLocation = input.dropInfo?.trim() || extractedRoute.destinationLocation || null;
  const distanceKm =
    input.estimatedDistanceKm != null && input.estimatedDistanceKm > 0
      ? Math.round(input.estimatedDistanceKm * 100) / 100
      : extractDistanceKm(input.title, input.body);
  const durationMin =
    input.estimatedDurationMin != null && input.estimatedDurationMin > 0
      ? Math.round(input.estimatedDurationMin)
      : extractDurationMin(input.title, input.body);

  if (fareInr === null || !Number.isFinite(fareInr) || fareInr <= 0 || fareInr > 50000) {
    return {
      algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
      detectedFareInr: null,
      detectedFarePaise: null,
      pickupLocation,
      destinationLocation,
      distanceKm,
      durationMin,
      farePerKmInr: null,
      extractionConfidence: 0,
      routeMatchStatus: 'not_applicable',
      score: 0,
      classification: 'REJECTED',
      isEligible: false,
      shouldAlertDriver: false,
      explanation: {
        fareScore: 0,
        routeScore: 0,
        confidenceScore: 0,
        detailScore: 0,
        weights,
        fareMatch: 'failed',
        routeMatch: 'not_applicable',
        confidenceLevel: 'low',
        distanceStatus: distanceKm !== null ? 'available' : 'unavailable',
        durationStatus: durationMin !== null ? 'available' : 'unavailable',
        recommendation: 'No valid INR ride fare detected.',
        reasons: ['Notification did not contain a valid positive INR fare amount.'],
        missingFields: ['fare'],
      },
    };
  }

  const farePaise = toPaise(fareInr);
  const minPaise = toPaise(prefs.minimumFareInr);
  const farePerKmInr = computeFarePerKmInr(farePaise, distanceKm);
  const farePassed = isFareEligible(fareInr, prefs.minimumFareInr, prefs.fareComparisonMethod);

  const routeEval = evaluateRouteMatch({
    locationFilterEnabled: prefs.locationFilterEnabled,
    fromLocation: prefs.fromLocation,
    toLocation: prefs.toLocation,
    pickupInfo: pickupLocation,
    dropInfo: destinationLocation,
    rawText: rawCombined,
  });

  const hasPickup = Boolean(pickupLocation);
  const hasDrop = Boolean(destinationLocation);
  const hasFullRoute = hasPickup && hasDrop;
  let extractionConfidence = hasFullRoute ? 0.9 : hasPickup || hasDrop ? 0.8 : 0.7;
  if (distanceKm !== null) extractionConfidence = Math.min(0.98, Math.round((extractionConfidence + 0.05) * 100) / 100);
  if (durationMin !== null) extractionConfidence = Math.min(0.98, Math.round((extractionConfidence + 0.03) * 100) / 100);

  const missingFields: string[] = [];
  if (!hasPickup) missingFields.push('pickup');
  if (!hasDrop) missingFields.push('destination');
  if (distanceKm === null) missingFields.push('distance');
  if (durationMin === null) missingFields.push('duration');

  const reasons: string[] = [];
  let hardRejected = !farePassed;
  let incompleteRequiredData = false;

  if (farePassed) {
    reasons.push(`Fare ₹${farePaise / 100} passed minimum rule.`);
  } else {
    reasons.push(`Fare ₹${farePaise / 100} did not meet minimum rule.`);
  }

  if (prefs.maximumFareInr != null && prefs.maximumFareInr > 0) {
    if (farePaise > toPaise(prefs.maximumFareInr)) {
      hardRejected = true;
      reasons.push(`Fare exceeds maximum cap ₹${prefs.maximumFareInr}.`);
    }
  }

  if (prefs.locationFilterEnabled) {
    if (routeEval.status === 'matched') reasons.push('Route preference matched.');
    else if (routeEval.status === 'mismatch') {
      hardRejected = true;
      reasons.push('Route did not match preferred pickup → destination.');
    } else if (routeEval.status === 'route_info_unavailable') {
      incompleteRequiredData = true;
      reasons.push('Route information unavailable.');
    }
  }

  if (prefs.minimumFarePerKmInr != null && prefs.minimumFarePerKmInr > 0) {
    if (farePerKmInr === null) {
      incompleteRequiredData = true;
      reasons.push(`Distance unavailable for ₹${prefs.minimumFarePerKmInr}/km filter.`);
    } else if (toPaise(farePerKmInr) < toPaise(prefs.minimumFarePerKmInr)) {
      hardRejected = true;
      reasons.push(`₹${farePerKmInr}/km below minimum ₹${prefs.minimumFarePerKmInr}/km.`);
    }
  }

  if (prefs.maxDistanceKm != null && prefs.maxDistanceKm > 0) {
    if (distanceKm === null) {
      incompleteRequiredData = true;
      reasons.push(`Distance unavailable for max ${prefs.maxDistanceKm} km filter.`);
    } else if (distanceKm > prefs.maxDistanceKm) {
      hardRejected = true;
      reasons.push(`Distance ${distanceKm} km exceeds max ${prefs.maxDistanceKm} km.`);
    }
  }

  if (prefs.maxDurationMin != null && prefs.maxDurationMin > 0) {
    if (durationMin === null) {
      incompleteRequiredData = true;
      reasons.push(`Duration unavailable for max ${prefs.maxDurationMin} min filter.`);
    } else if (durationMin > prefs.maxDurationMin) {
      hardRejected = true;
      reasons.push(`Duration ${durationMin} min exceeds max ${prefs.maxDurationMin} min.`);
    }
  }

  let fareScore = 0;
  if (!hardRejected && farePassed) {
    const ratio = farePaise / Math.max(1, minPaise);
    if (prefs.fareComparisonMethod === 'eq') fareScore = 85;
    else if (ratio >= 2.0) fareScore = 100;
    else if (ratio >= 1.5) fareScore = 92;
    else if (ratio >= 1.25) fareScore = 84;
    else if (ratio >= 1.1) fareScore = 76;
    else fareScore = 68;
    if (farePerKmInr !== null) {
      if (farePerKmInr >= 25) fareScore = Math.min(100, fareScore + 8);
      else if (farePerKmInr >= 18) fareScore = Math.min(100, fareScore + 4);
    }
  }

  const routeScore = prefs.locationFilterEnabled
    ? routeEval.status === 'matched'
      ? 100
      : 0
    : hasFullRoute
      ? 85
      : hasPickup || hasDrop
        ? 60
        : 40;
  const confidenceScore = Math.max(0, Math.min(100, Math.round(extractionConfidence * 100)));
  let detailScore = 20;
  if (hasPickup) detailScore += 25;
  if (hasDrop) detailScore += 25;
  if (distanceKm !== null) detailScore += 15;
  if (durationMin !== null) detailScore += 15;

  const weightSum = weights.fareWeight + weights.routeWeight + weights.confidenceWeight + weights.detailWeight;
  let score = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (fareScore * weights.fareWeight +
          routeScore * weights.routeWeight +
          confidenceScore * weights.confidenceWeight +
          detailScore * weights.detailWeight) /
          Math.max(1, weightSum)
      )
    )
  );
  if (hardRejected) score = Math.min(score, 39);
  else if (incompleteRequiredData) score = Math.min(score, 55);

  const minScoreThreshold = Math.max(0, Math.min(100, Math.round(prefs.minimumOpportunityScore ?? 0)));
  let classification: OpportunityClassification;
  let recommendation: string;
  if (hardRejected) {
    classification = 'REJECTED';
    recommendation = 'Opportunity rejected by configured fare or route filters.';
  } else if (incompleteRequiredData) {
    classification = 'INCOMPLETE_DATA';
    recommendation = 'Incomplete ride details — required route or trip metric missing.';
  } else if (extractionConfidence < 0.65 || score < minScoreThreshold) {
    classification = 'NEEDS_REVIEW';
    recommendation =
      score < minScoreThreshold
        ? `Score ${score}/100 is below your minimum acceptable score (${minScoreThreshold}/100).`
        : 'Low extraction confidence — review manually in partner app.';
  } else if (score >= 80) {
    classification = 'STRONG_MATCH';
    recommendation = 'Strong opportunity matching your fare and preference rules.';
  } else if (score >= 60) {
    classification = 'GOOD_MATCH';
    recommendation = 'Good opportunity meeting your configured filters.';
  } else {
    classification = 'LOW_MATCH';
    recommendation = 'Eligible opportunity with modest overall score.';
  }

  const shouldAlertDriver =
    classification === 'STRONG_MATCH' ||
    classification === 'GOOD_MATCH' ||
    classification === 'LOW_MATCH';

  return {
    algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
    detectedFareInr: farePaise / 100,
    detectedFarePaise: farePaise,
    pickupLocation,
    destinationLocation,
    distanceKm,
    durationMin,
    farePerKmInr,
    extractionConfidence,
    routeMatchStatus: routeEval.status,
    score,
    classification,
    isEligible: shouldAlertDriver,
    shouldAlertDriver,
    explanation: {
      fareScore,
      routeScore,
      confidenceScore,
      detailScore,
      weights,
      fareMatch: farePassed && !hardRejected ? 'passed' : 'failed',
      routeMatch: routeEval.status,
      confidenceLevel: extractionConfidence >= 0.85 ? 'high' : extractionConfidence >= 0.7 ? 'medium' : 'low',
      distanceStatus: distanceKm !== null ? 'available' : 'unavailable',
      durationStatus: durationMin !== null ? 'available' : 'unavailable',
      recommendation,
      reasons,
      missingFields,
    },
  };
}

export function formatClassificationLabel(c?: OpportunityClassification | string | null): string {
  switch (c) {
    case 'STRONG_MATCH':
      return 'STRONG MATCH';
    case 'GOOD_MATCH':
      return 'GOOD MATCH';
    case 'LOW_MATCH':
      return 'LOW MATCH';
    case 'NEEDS_REVIEW':
      return 'NEEDS REVIEW';
    case 'INCOMPLETE_DATA':
      return 'INCOMPLETE DATA';
    case 'DUPLICATE':
      return 'DUPLICATE';
    case 'REJECTED':
      return 'REJECTED';
    default:
      return 'EVALUATED';
  }
}
