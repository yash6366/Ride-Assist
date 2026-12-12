import {
  evaluateFareThreshold,
  evaluateRouteMatch,
  extractFareFromNotificationText,
  extractRouteLocations,
  FareComparisonMethod,
  identifyPlatform,
  isNonRideNotification,
  NotificationParsingStatus,
  RouteMatchStatus,
  toPaise,
} from './fareFilter';

export const OPPORTUNITY_ALGORITHM_VERSION = 'phase3-v1.0.0';

export type OpportunityClassification =
  | 'STRONG_MATCH'
  | 'GOOD_MATCH'
  | 'LOW_MATCH'
  | 'REJECTED'
  | 'NEEDS_REVIEW'
  | 'INCOMPLETE_DATA'
  | 'DUPLICATE';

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

export interface ClassificationThresholds {
  strongMatchMin: number;
  goodMatchMin: number;
  lowMatchMin: number;
}

export const DEFAULT_CLASSIFICATION_THRESHOLDS: ClassificationThresholds = {
  strongMatchMin: 80,
  goodMatchMin: 60,
  lowMatchMin: 40,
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
  /** Max distance from driver to pickup (km). */
  maxPickupDistanceKm?: number | null;
  /** Min trip distance (km). */
  minTripDistanceKm?: number | null;
  /** Min estimated earnings per hour (₹). */
  minEarningsPerHourInr?: number | null;
  /** Canonical ride categories; empty = any. */
  preferredRideCategories?: string[] | null;
  maxDurationMin?: number | null;
  minimumOpportunityScore?: number;
  scoringWeights?: Partial<ScoringWeights> | null;
}

export interface SmartOpportunityInput {
  packageName?: string | null;
  platformSlug?: string | null;
  platformName?: string | null;
  title?: string | null;
  body?: string | null;
  explicitFareInr?: number | null;
  pickupInfo?: string | null;
  dropInfo?: string | null;
  estimatedDistanceKm?: number | null;
  estimatedDurationMin?: number | null;
  /** Extracted on the device (the server never receives raw text); validated by the API schema. */
  pickupDistanceKm?: number | null;
  /** Minutes to reach the pickup, as shown in the offer (device-extracted). */
  pickupEtaMin?: number | null;
  rideCategory?: string | null;
  notificationTimestamp?: string | null;
  detectedAt?: string | null;
  isDuplicate?: boolean;
}

export interface ScoringBreakdown {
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

export interface EvaluatedRideOpportunity {
  algorithmVersion: string;
  platformSlug: string;
  platformName: string;
  packageName: string | null;
  currency: 'INR';
  detectedFareInr: number | null;
  detectedFarePaise: number | null;
  pickupLocation: string | null;
  destinationLocation: string | null;
  distanceKm: number | null;
  durationMin: number | null;
  farePerKmInr: number | null;
  /** fare ÷ (pickup ETA + trip minutes); null unless both were shown. */
  estimatedEarningsPerHourInr?: number | null;
  extractionConfidence: number;
  parsingStatus: NotificationParsingStatus;
  routeMatchStatus: RouteMatchStatus;
  score: number;
  classification: OpportunityClassification;
  isEligible: boolean;
  shouldAlertDriver: boolean;
  processingStatus: 'alerted' | 'filtered' | 'incomplete' | 'needs_review' | 'duplicate';
  explanation: ScoringBreakdown;
  notificationTimestamp: string;
  detectedAt: string;
}

const DISTANCE_KM_REGEX = /\b(\d{1,3}(?:\.\d{1,2})?)\s*(?:km|kms|kilometers?|kilometres?)\b/i;
const DISTANCE_M_REGEX = /\b(\d{2,5})\s*(?:m|meters?|metres?)\b(?!\s*in)/i;
const DURATION_HR_MIN_REGEX = /\b(\d{1,2})\s*(?:hr|hrs|hour|hours)\s*(?:(\d{1,2})\s*(?:min|mins|minute|minutes))?\b/i;
const DURATION_MIN_REGEX = /\b(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i;

/**
 * Extracts trip distance in kilometres ONLY when genuinely present in text.
 * Never invents missing distances.
 */
export function extractDistanceKm(title?: string | null, body?: string | null): number | null {
  const text = `${title ?? ''} ${body ?? ''}`.trim();
  if (!text) return null;

  const kmMatch = text.match(DISTANCE_KM_REGEX);
  if (kmMatch) {
    const val = Number(kmMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 1000) {
      return Math.round(val * 100) / 100;
    }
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

/**
 * Extracts estimated trip duration in whole minutes ONLY when genuinely present in text.
 * Never invents missing durations.
 */
export function extractDurationMin(title?: string | null, body?: string | null): number | null {
  const text = `${title ?? ''} ${body ?? ''}`.trim();
  if (!text) return null;

  const hrMatch = text.match(DURATION_HR_MIN_REGEX);
  if (hrMatch) {
    const hrs = Number(hrMatch[1]);
    const mins = hrMatch[2] ? Number(hrMatch[2]) : 0;
    const total = hrs * 60 + mins;
    if (Number.isFinite(total) && total > 0 && total <= 1440) {
      return Math.round(total);
    }
  }

  const minMatch = text.match(DURATION_MIN_REGEX);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins) && mins > 0 && mins <= 1440) {
      return Math.round(mins);
    }
  }
  return null;
}

/**
 * Computes fare per kilometre using integer paise strictly when reliable distance >= 0.5 km exists.
 */
/** fare ÷ (pickup ETA + trip minutes) in ₹/hour; null unless both times are known (never estimated). */
export function estimateEarningsPerHourInr(
  farePaise: number | null,
  pickupEtaMin: number | null,
  tripDurationMin: number | null
): number | null {
  if (farePaise === null || farePaise <= 0 || pickupEtaMin === null || tripDurationMin === null) return null;
  if (pickupEtaMin < 0 || tripDurationMin <= 0) return null;
  const total = pickupEtaMin + tripDurationMin;
  return Math.round(((farePaise / 100) * 60 * 100) / total) / 100;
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

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Canonical deterministic Phase 3 Smart Ride Evaluation, Filtering, Scoring & Classification Engine.
 * Must remain 100% parity-identical across Backend TypeScript, Mobile TypeScript, and Android Kotlin.
 */
export function evaluateSmartRideOpportunity(
  input: SmartOpportunityInput,
  prefs: SmartFilterPreferences,
  thresholds: ClassificationThresholds = DEFAULT_CLASSIFICATION_THRESHOLDS
): EvaluatedRideOpportunity {
  const nowIso = new Date().toISOString();
  const notifTs = input.notificationTimestamp || nowIso;
  const detectedAt = input.detectedAt || nowIso;

  const identified = identifyPlatform({
    packageName: input.packageName ?? undefined,
    platformSlug: input.platformSlug ?? undefined,
    platformName: input.platformName ?? undefined,
  });
  const platformSlug = identified?.slug ?? input.platformSlug ?? 'unknown';
  const platformName = identified?.name ?? input.platformName ?? 'Ride App';
  const packageName = identified?.packageName ?? input.packageName ?? null;
  const weights = normalizeScoringWeights(prefs.scoringWeights);

  const rawCombined = `${input.title ?? ''} ${input.body ?? ''}`.replace(/\s+/g, ' ').trim();

  // 1. Handle duplicate suppression cleanly
  if (input.isDuplicate) {
    const farePaise =
      input.explicitFareInr !== null && input.explicitFareInr !== undefined && input.explicitFareInr > 0
        ? toPaise(input.explicitFareInr)
        : null;
    return {
      algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
      platformSlug,
      platformName,
      packageName,
      currency: 'INR',
      detectedFareInr: farePaise !== null ? farePaise / 100 : null,
      detectedFarePaise: farePaise,
      pickupLocation: input.pickupInfo?.trim() || null,
      destinationLocation: input.dropInfo?.trim() || null,
      distanceKm: input.estimatedDistanceKm ?? null,
      durationMin: input.estimatedDurationMin ?? null,
      farePerKmInr: computeFarePerKmInr(farePaise, input.estimatedDistanceKm ?? null),
      extractionConfidence: 0,
      parsingStatus: 'duplicate_notification',
      routeMatchStatus: 'not_applicable',
      score: 0,
      classification: 'DUPLICATE',
      isEligible: false,
      shouldAlertDriver: false,
      processingStatus: 'duplicate',
      explanation: {
        fareScore: 0,
        routeScore: 0,
        confidenceScore: 0,
        detailScore: 0,
        weights,
        fareMatch: 'unavailable',
        routeMatch: 'not_applicable',
        confidenceLevel: 'low',
        distanceStatus: input.estimatedDistanceKm != null ? 'available' : 'unavailable',
        durationStatus: input.estimatedDurationMin != null ? 'available' : 'unavailable',
        recommendation: 'Duplicate notification suppressed.',
        reasons: ['Duplicate opportunity already processed within dedupe window.'],
        missingFields: [],
      },
      notificationTimestamp: notifTs,
      detectedAt,
    };
  }

  // 2. Reject promotional / non-ride notifications immediately
  if (input.explicitFareInr == null && isNonRideNotification(input.title ?? undefined, input.body ?? undefined)) {
    return {
      algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
      platformSlug,
      platformName,
      packageName,
      currency: 'INR',
      detectedFareInr: null,
      detectedFarePaise: null,
      pickupLocation: null,
      destinationLocation: null,
      distanceKm: null,
      durationMin: null,
      farePerKmInr: null,
      extractionConfidence: 0,
      parsingStatus: 'promotional_notification',
      routeMatchStatus: 'not_applicable',
      score: 0,
      classification: 'REJECTED',
      isEligible: false,
      shouldAlertDriver: false,
      processingStatus: 'filtered',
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
      notificationTimestamp: notifTs,
      detectedAt,
    };
  }

  // 3. Extract fare, route, distance, and duration without inventing missing fields
  let fareInr: number | null =
    input.explicitFareInr !== null && input.explicitFareInr !== undefined ? input.explicitFareInr : null;
  if (fareInr === null) {
    const ext = extractFareFromNotificationText(input.title ?? undefined, input.body ?? undefined);
    fareInr = ext.valid ? ext.fareInr : null;
  }

  const extractedRoute =
    !input.pickupInfo?.trim() || !input.dropInfo?.trim()
      ? extractRouteLocations(input.title, input.body)
      : { pickupLocation: null, destinationLocation: null };
  const pickupLocation = input.pickupInfo?.trim() || extractedRoute.pickupLocation || null;
  const destinationLocation = input.dropInfo?.trim() || extractedRoute.destinationLocation || null;

  const distanceKm =
    input.estimatedDistanceKm !== null &&
    input.estimatedDistanceKm !== undefined &&
    Number.isFinite(input.estimatedDistanceKm) &&
    input.estimatedDistanceKm > 0
      ? Math.round(input.estimatedDistanceKm * 100) / 100
      : extractDistanceKm(input.title, input.body);

  const durationMin =
    input.estimatedDurationMin !== null &&
    input.estimatedDurationMin !== undefined &&
    Number.isFinite(input.estimatedDurationMin) &&
    input.estimatedDurationMin > 0
      ? Math.round(input.estimatedDurationMin)
      : extractDurationMin(input.title, input.body);

  // Validate monetary fare via integer paise
  const fareEval = evaluateFareThreshold(fareInr, prefs.minimumFareInr, prefs.fareComparisonMethod);
  if (!fareEval.valid || fareEval.detectedFareInr === null || !fareEval.detectedFarePaise) {
    return {
      algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
      platformSlug,
      platformName,
      packageName,
      currency: 'INR',
      detectedFareInr: null,
      detectedFarePaise: null,
      pickupLocation,
      destinationLocation,
      distanceKm,
      durationMin,
      farePerKmInr: null,
      extractionConfidence: 0,
      parsingStatus: fareInr !== null ? 'invalid_fare' : 'unsupported_format',
      routeMatchStatus: 'not_applicable',
      score: 0,
      classification: 'REJECTED',
      isEligible: false,
      shouldAlertDriver: false,
      processingStatus: 'filtered',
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
      notificationTimestamp: notifTs,
      detectedAt,
    };
  }

  const farePaise = fareEval.detectedFarePaise;
  const minPaise = fareEval.minimumFarePaise ?? toPaise(prefs.minimumFareInr);
  const farePerKmInr = computeFarePerKmInr(farePaise, distanceKm);

  // 4. Route & confidence assessment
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

  // 5. Evaluate extensible hard filters & data-completeness requirements
  const reasons: string[] = [];
  let hardRejected = false;
  let incompleteRequiredData = false;

  if (fareEval.isEligible) {
    reasons.push(`Fare ₹${fareEval.detectedFareInr} passed minimum rule (${prefs.fareComparisonMethod} ₹${prefs.minimumFareInr}).`);
  } else {
    hardRejected = true;
    reasons.push(`Fare ₹${fareEval.detectedFareInr} did not meet minimum rule (${prefs.fareComparisonMethod} ₹${prefs.minimumFareInr}).`);
  }

  if (prefs.maximumFareInr !== null && prefs.maximumFareInr !== undefined && prefs.maximumFareInr > 0) {
    const maxPaise = toPaise(prefs.maximumFareInr);
    if (farePaise > maxPaise) {
      hardRejected = true;
      reasons.push(`Fare ₹${fareEval.detectedFareInr} exceeds maximum fare cap ₹${prefs.maximumFareInr}.`);
    } else {
      reasons.push(`Fare within maximum cap ₹${prefs.maximumFareInr}.`);
    }
  }

  if (prefs.locationFilterEnabled) {
    if (routeEval.status === 'matched') {
      reasons.push('Route preference matched pickup/destination direction.');
    } else if (routeEval.status === 'mismatch') {
      hardRejected = true;
      reasons.push('Route did not match preferred pickup → destination direction.');
    } else if (routeEval.status === 'route_info_unavailable') {
      incompleteRequiredData = true;
      reasons.push('Route information unavailable in notification while location filter is enabled.');
    }
  }

  if (prefs.minimumFarePerKmInr !== null && prefs.minimumFarePerKmInr !== undefined && prefs.minimumFarePerKmInr > 0) {
    if (farePerKmInr === null) {
      incompleteRequiredData = true;
      reasons.push(`Distance unavailable — cannot verify minimum ₹${prefs.minimumFarePerKmInr}/km rule.`);
    } else if (toPaise(farePerKmInr) < toPaise(prefs.minimumFarePerKmInr)) {
      hardRejected = true;
      reasons.push(`Fare rate ₹${farePerKmInr}/km is below minimum ₹${prefs.minimumFarePerKmInr}/km.`);
    } else {
      reasons.push(`Fare rate ₹${farePerKmInr}/km passed minimum ₹${prefs.minimumFarePerKmInr}/km.`);
    }
  }

  if (prefs.maxDistanceKm !== null && prefs.maxDistanceKm !== undefined && prefs.maxDistanceKm > 0) {
    if (distanceKm === null) {
      incompleteRequiredData = true;
      reasons.push(`Distance unavailable — cannot verify max ${prefs.maxDistanceKm} km limit.`);
    } else if (distanceKm > prefs.maxDistanceKm) {
      hardRejected = true;
      reasons.push(`Trip distance ${distanceKm} km exceeds max ${prefs.maxDistanceKm} km.`);
    }
  }

  if (prefs.maxDurationMin !== null && prefs.maxDurationMin !== undefined && prefs.maxDurationMin > 0) {
    if (durationMin === null) {
      incompleteRequiredData = true;
      reasons.push(`Duration unavailable — cannot verify max ${prefs.maxDurationMin} min limit.`);
    } else if (durationMin > prefs.maxDurationMin) {
      hardRejected = true;
      reasons.push(`Trip duration ${durationMin} min exceeds max ${prefs.maxDurationMin} min.`);
    }
  }

  if (prefs.minTripDistanceKm !== null && prefs.minTripDistanceKm !== undefined && prefs.minTripDistanceKm > 0) {
    if (distanceKm === null) {
      incompleteRequiredData = true;
      reasons.push(`Trip distance unavailable — cannot verify min ${prefs.minTripDistanceKm} km trip.`);
    } else if (distanceKm < prefs.minTripDistanceKm) {
      hardRejected = true;
      reasons.push(`Trip distance ${distanceKm} km is below your min ${prefs.minTripDistanceKm} km.`);
    }
  }

  if (prefs.maxPickupDistanceKm !== null && prefs.maxPickupDistanceKm !== undefined && prefs.maxPickupDistanceKm > 0) {
    const pickupKm = input.pickupDistanceKm ?? null;
    if (pickupKm === null) {
      incompleteRequiredData = true;
      reasons.push(`Pickup distance unavailable — cannot verify max ${prefs.maxPickupDistanceKm} km pickup limit.`);
    } else if (pickupKm > prefs.maxPickupDistanceKm) {
      hardRejected = true;
      reasons.push(`Pickup is ${pickupKm} km away, beyond your max ${prefs.maxPickupDistanceKm} km.`);
    }
  }

  const earningsPerHourInr = estimateEarningsPerHourInr(
    farePaise,
    input.pickupEtaMin ?? null,
    durationMin
  );
  if (prefs.minEarningsPerHourInr !== null && prefs.minEarningsPerHourInr !== undefined && prefs.minEarningsPerHourInr > 0) {
    if (earningsPerHourInr === null) {
      incompleteRequiredData = true;
      reasons.push(`Pickup or trip time not shown — cannot verify min ₹${prefs.minEarningsPerHourInr}/hour.`);
    } else if (earningsPerHourInr < prefs.minEarningsPerHourInr) {
      hardRejected = true;
      reasons.push(`Estimated ₹${earningsPerHourInr}/hour is below your min ₹${prefs.minEarningsPerHourInr}/hour.`);
    }
  }

  if (prefs.preferredRideCategories && prefs.preferredRideCategories.length > 0) {
    const category = input.rideCategory ?? null;
    if (category === null) {
      incompleteRequiredData = true;
      reasons.push('Ride category not shown — cannot verify your preferred categories.');
    } else if (!prefs.preferredRideCategories.includes(category)) {
      hardRejected = true;
      reasons.push(`Category '${category}' is not in your preferred categories.`);
    }
  }

  // 6. Deterministic explainable component scoring (0..100 each)
  let fareScore = 0;
  if (!hardRejected && fareEval.isEligible) {
    const ratio = farePaise / Math.max(1, minPaise);
    if (prefs.fareComparisonMethod === 'eq') {
      fareScore = 85;
    } else if (ratio >= 2.0) {
      fareScore = 100;
    } else if (ratio >= 1.5) {
      fareScore = 92;
    } else if (ratio >= 1.25) {
      fareScore = 84;
    } else if (ratio >= 1.1) {
      fareScore = 76;
    } else {
      fareScore = 68;
    }
    if (farePerKmInr !== null) {
      if (farePerKmInr >= 25) fareScore = Math.min(100, fareScore + 8);
      else if (farePerKmInr >= 18) fareScore = Math.min(100, fareScore + 4);
    }
  }

  let routeScore = 40;
  if (prefs.locationFilterEnabled) {
    routeScore = routeEval.status === 'matched' ? 100 : 0;
  } else {
    routeScore = hasFullRoute ? 85 : hasPickup || hasDrop ? 60 : 40;
  }

  const confidenceScore = clampScore(extractionConfidence * 100);

  let detailScore = 20;
  if (hasPickup) detailScore += 25;
  if (hasDrop) detailScore += 25;
  if (distanceKm !== null) detailScore += 15;
  if (durationMin !== null) detailScore += 15;

  const weightSum =
    weights.fareWeight + weights.routeWeight + weights.confidenceWeight + weights.detailWeight;
  let score = clampScore(
    (fareScore * weights.fareWeight +
      routeScore * weights.routeWeight +
      confidenceScore * weights.confidenceWeight +
      detailScore * weights.detailWeight) /
      Math.max(1, weightSum)
  );

  if (hardRejected) {
    score = Math.min(score, 39);
  } else if (incompleteRequiredData) {
    score = Math.min(score, 55);
  }

  // 7. Classification & alert gate
  const minScoreThreshold = Math.max(0, Math.min(100, Math.round(prefs.minimumOpportunityScore ?? 0)));
  let classification: OpportunityClassification;
  let recommendation: string;
  let processingStatus: EvaluatedRideOpportunity['processingStatus'];

  if (hardRejected) {
    classification = 'REJECTED';
    recommendation = 'Opportunity rejected by configured fare or route filters.';
    processingStatus = 'filtered';
  } else if (incompleteRequiredData) {
    classification = 'INCOMPLETE_DATA';
    recommendation = 'Incomplete ride details — required route or trip metric missing.';
    processingStatus = 'incomplete';
  } else if (extractionConfidence < 0.65 || score < minScoreThreshold) {
    classification = 'NEEDS_REVIEW';
    recommendation =
      score < minScoreThreshold
        ? `Score ${score}/100 is below your minimum acceptable score (${minScoreThreshold}/100).`
        : 'Low extraction confidence — review manually in partner app.';
    processingStatus = 'needs_review';
  } else if (score >= thresholds.strongMatchMin) {
    classification = 'STRONG_MATCH';
    recommendation = 'Strong opportunity matching your fare and preference rules.';
    processingStatus = 'alerted';
  } else if (score >= thresholds.goodMatchMin) {
    classification = 'GOOD_MATCH';
    recommendation = 'Good opportunity meeting your configured filters.';
    processingStatus = 'alerted';
  } else {
    classification = 'LOW_MATCH';
    recommendation = 'Eligible opportunity with modest overall score.';
    processingStatus = 'alerted';
  }

  const shouldAlertDriver =
    classification === 'STRONG_MATCH' ||
    classification === 'GOOD_MATCH' ||
    classification === 'LOW_MATCH';

  const parsingStatus: NotificationParsingStatus = incompleteRequiredData
    ? 'incomplete_notification'
    : 'valid_ride_opportunity';

  return {
    algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
    platformSlug,
    platformName,
    packageName,
    currency: 'INR',
    detectedFareInr: fareEval.detectedFareInr,
    detectedFarePaise: farePaise,
    pickupLocation,
    destinationLocation,
    distanceKm,
    durationMin,
    farePerKmInr,
    estimatedEarningsPerHourInr: earningsPerHourInr,
    extractionConfidence,
    parsingStatus,
    routeMatchStatus: routeEval.status,
    score,
    classification,
    isEligible: shouldAlertDriver,
    shouldAlertDriver,
    processingStatus,
    explanation: {
      fareScore,
      routeScore,
      confidenceScore,
      detailScore,
      weights,
      fareMatch: fareEval.isEligible && !hardRejected ? 'passed' : 'failed',
      routeMatch: routeEval.status,
      confidenceLevel: extractionConfidence >= 0.85 ? 'high' : extractionConfidence >= 0.7 ? 'medium' : 'low',
      distanceStatus: distanceKm !== null ? 'available' : 'unavailable',
      durationStatus: durationMin !== null ? 'available' : 'unavailable',
      recommendation,
      reasons,
      missingFields,
    },
    notificationTimestamp: notifTs,
    detectedAt,
  };
}

/**
 * Ranks opportunities deterministically by eligibility, score descending, fare descending, and recency.
 */
export function rankOpportunities<
  T extends { isEligible: boolean; score: number; detectedFarePaise?: number | null; detectedAt?: string }
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    const fareDiff = (b.detectedFarePaise ?? 0) - (a.detectedFarePaise ?? 0);
    if (fareDiff !== 0) return fareDiff;
    return (b.detectedAt ?? '').localeCompare(a.detectedAt ?? '');
  });
}
