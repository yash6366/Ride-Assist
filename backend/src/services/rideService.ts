import { query, withTransaction } from '../config/database';
import { AppError } from '../utils/errors';
import {
  computeNotificationDedupeKey,
  FareComparisonMethod,
  identifyPlatform,
  validateNotificationTimestamp,
} from '../utils/fareFilter';
import {
  DEFAULT_CLASSIFICATION_THRESHOLDS,
  DEFAULT_SCORING_WEIGHTS,
  evaluateSmartRideOpportunity,
  normalizeScoringWeights,
  OPPORTUNITY_ALGORITHM_VERSION,
  ScoringWeights,
} from '../utils/opportunityEngine';
import { getIstAnalyticsWindows, istDateEndUtc, istDateStartUtc, toIstDateString } from '../utils/istTime';
import { getPlatformCapabilityRegistry } from '../integrations/authorizedPlatformBoundary';
import { AUTO_ACCEPT_ATTEMPT_STATUSES, RIDE_CATEGORIES } from '../models/phase2Schemas';

export type RideActivityStatus =
  | 'eligible_alerted'
  | 'filtered_below_min'
  | 'opened_in_app'
  | 'driver_marked_completed'
  | 'driver_dismissed';

function normalizeRideCategories(raw: unknown): string[] {
  let v = raw;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  const allowed = new Set<string>(RIDE_CATEGORIES);
  return [...new Set(v.filter((c): c is string => typeof c === 'string' && allowed.has(c)))];
}

/**
 * The device reports its auto-accept outcome, but a claim that a request reached a platform is only credible
 * for platforms the server lists as AUTHORIZED. Anything else is recorded as UNSUPPORTED_FOR_AUTO_ACCEPT so a
 * modified client cannot inflate "verified acceptance" statistics.
 */
export function sanitizeAutoAcceptStatus(
  reported: string | undefined,
  platformAutoAcceptSupport: string | null
): string | null {
  if (!reported) return null;
  if (AUTO_ACCEPT_ATTEMPT_STATUSES.has(reported) && platformAutoAcceptSupport !== 'AUTHORIZED') {
    return 'UNSUPPORTED_FOR_AUTO_ACCEPT';
  }
  return reported;
}

export async function getRidePreferences(userId: string) {
  await query(
    `INSERT INTO ride_preferences (user_id, minimum_fare_inr, assistant_active, floating_overlay_enabled)
     VALUES ($1, 200, FALSE, FALSE)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );

  const res = await query<{
    minimum_fare_inr: number;
    maximum_fare_inr: number | null;
    fare_comparison_method: FareComparisonMethod;
    notification_delay_seconds: number;
    location_filter_enabled: boolean;
    from_location: string | null;
    to_location: string | null;
    min_fare_per_km_inr: string | null;
    max_distance_km: string | null;
    max_pickup_distance_km: string | null;
    min_trip_distance_km: string | null;
    min_earnings_per_hour_inr: string | null;
    preferred_ride_categories: unknown;
    auto_accept_enabled: boolean | null;
    max_duration_min: number | null;
    min_opportunity_score: number;
    scoring_weights: Partial<ScoringWeights> | null;
    filter_configured: boolean;
    assistant_active: boolean;
    floating_overlay_enabled: boolean;
    sound_alerts_enabled: boolean;
    vibration_alerts_enabled: boolean;
    quiet_hours_enabled: boolean;
    quiet_hours_start: string | null;
    quiet_hours_end: string | null;
    alert_snoozed_until: Date | null;
    alert_snooze_minutes: number;
    lockscreen_privacy_mode: boolean;
    diagnostic_mode_enabled: boolean;
    theme_mode: 'light' | 'dark' | 'system';
    updated_at: Date;
  }>(
    `SELECT minimum_fare_inr, maximum_fare_inr, fare_comparison_method, notification_delay_seconds,
            location_filter_enabled, from_location, to_location,
            min_fare_per_km_inr, max_distance_km, max_pickup_distance_km, max_duration_min, min_opportunity_score, scoring_weights,
            min_trip_distance_km, min_earnings_per_hour_inr, preferred_ride_categories, auto_accept_enabled,
            filter_configured, assistant_active, floating_overlay_enabled,
            sound_alerts_enabled, vibration_alerts_enabled,
            quiet_hours_enabled, quiet_hours_start, quiet_hours_end,
            alert_snoozed_until, alert_snooze_minutes, lockscreen_privacy_mode, diagnostic_mode_enabled,
            theme_mode, updated_at
     FROM ride_preferences WHERE user_id = $1 LIMIT 1`,
    [userId]
  );

  const row = res.rows[0];
  return {
    minimumFareInr: Number(row.minimum_fare_inr),
    maximumFareInr: row.maximum_fare_inr !== null && row.maximum_fare_inr !== undefined ? Number(row.maximum_fare_inr) : null,
    fareComparisonMethod: (row.fare_comparison_method ?? 'gte') as FareComparisonMethod,
    notificationDelaySeconds: Number(row.notification_delay_seconds ?? 1),
    locationFilterEnabled: Boolean(row.location_filter_enabled),
    fromLocation: row.from_location ?? null,
    toLocation: row.to_location ?? null,
    minimumFarePerKmInr: row.min_fare_per_km_inr !== null && row.min_fare_per_km_inr !== undefined ? Number(row.min_fare_per_km_inr) : null,
    maxDistanceKm: row.max_distance_km !== null && row.max_distance_km !== undefined ? Number(row.max_distance_km) : null,
    maxPickupDistanceKm: row.max_pickup_distance_km !== null && row.max_pickup_distance_km !== undefined ? Number(row.max_pickup_distance_km) : null,
    minTripDistanceKm: row.min_trip_distance_km !== null && row.min_trip_distance_km !== undefined ? Number(row.min_trip_distance_km) : null,
    minEarningsPerHourInr:
      row.min_earnings_per_hour_inr !== null && row.min_earnings_per_hour_inr !== undefined ? Number(row.min_earnings_per_hour_inr) : null,
    preferredRideCategories: normalizeRideCategories(row.preferred_ride_categories),
    autoAcceptEnabled: Boolean(row.auto_accept_enabled),
    maxDurationMin: row.max_duration_min !== null && row.max_duration_min !== undefined ? Number(row.max_duration_min) : null,
    minimumOpportunityScore: Number(row.min_opportunity_score ?? 0),
    scoringWeights: normalizeScoringWeights(row.scoring_weights),
    filterConfigured: Boolean(row.filter_configured),
    assistantActive: Boolean(row.assistant_active),
    floatingOverlayEnabled: Boolean(row.floating_overlay_enabled),
    soundAlertsEnabled: Boolean(row.sound_alerts_enabled),
    vibrationAlertsEnabled: Boolean(row.vibration_alerts_enabled),
    quietHoursEnabled: Boolean(row.quiet_hours_enabled),
    quietHoursStart: row.quiet_hours_start,
    quietHoursEnd: row.quiet_hours_end,
    alertSnoozedUntil: row.alert_snoozed_until ? new Date(row.alert_snoozed_until).toISOString() : null,
    alertSnoozeMinutes: Number(row.alert_snooze_minutes ?? 15),
    lockscreenPrivacyMode: row.lockscreen_privacy_mode !== false,
    diagnosticModeEnabled: Boolean(row.diagnostic_mode_enabled),
    themeMode: row.theme_mode,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function updateRidePreferences(
  userId: string,
  updates: {
    minimumFareInr?: number;
    maximumFareInr?: number | null;
    fareComparisonMethod?: FareComparisonMethod;
    notificationDelaySeconds?: number;
    locationFilterEnabled?: boolean;
    fromLocation?: string | null;
    toLocation?: string | null;
    minimumFarePerKmInr?: number | null;
    maxDistanceKm?: number | null;
    maxPickupDistanceKm?: number | null;
    minTripDistanceKm?: number | null;
    minEarningsPerHourInr?: number | null;
    preferredRideCategories?: string[];
    autoAcceptEnabled?: boolean;
    maxDurationMin?: number | null;
    minimumOpportunityScore?: number;
    scoringWeights?: Partial<ScoringWeights>;
    filterConfigured?: boolean;
    assistantActive?: boolean;
    floatingOverlayEnabled?: boolean;
    soundAlertsEnabled?: boolean;
    vibrationAlertsEnabled?: boolean;
    quietHoursEnabled?: boolean;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    alertSnoozedUntil?: string | null;
    alertSnoozeMinutes?: number;
    lockscreenPrivacyMode?: boolean;
    diagnosticModeEnabled?: boolean;
    themeMode?: 'light' | 'dark' | 'system';
  }
) {
  const current = await getRidePreferences(userId);
  const next = {
    minimumFareInr: updates.minimumFareInr ?? current.minimumFareInr,
    maximumFareInr: updates.maximumFareInr !== undefined ? updates.maximumFareInr : current.maximumFareInr,
    fareComparisonMethod: updates.fareComparisonMethod ?? current.fareComparisonMethod,
    notificationDelaySeconds: updates.notificationDelaySeconds ?? current.notificationDelaySeconds,
    locationFilterEnabled: updates.locationFilterEnabled ?? current.locationFilterEnabled,
    fromLocation: updates.fromLocation !== undefined ? updates.fromLocation : current.fromLocation,
    toLocation: updates.toLocation !== undefined ? updates.toLocation : current.toLocation,
    minimumFarePerKmInr:
      updates.minimumFarePerKmInr !== undefined ? updates.minimumFarePerKmInr : current.minimumFarePerKmInr,
    maxDistanceKm: updates.maxDistanceKm !== undefined ? updates.maxDistanceKm : current.maxDistanceKm,
    maxPickupDistanceKm:
      updates.maxPickupDistanceKm !== undefined ? updates.maxPickupDistanceKm : (current.maxPickupDistanceKm ?? null),
    minTripDistanceKm:
      updates.minTripDistanceKm !== undefined ? updates.minTripDistanceKm : (current.minTripDistanceKm ?? null),
    minEarningsPerHourInr:
      updates.minEarningsPerHourInr !== undefined ? updates.minEarningsPerHourInr : (current.minEarningsPerHourInr ?? null),
    preferredRideCategories:
      updates.preferredRideCategories !== undefined
        ? normalizeRideCategories(updates.preferredRideCategories)
        : current.preferredRideCategories,
    autoAcceptEnabled: updates.autoAcceptEnabled ?? current.autoAcceptEnabled,
    maxDurationMin: updates.maxDurationMin !== undefined ? updates.maxDurationMin : current.maxDurationMin,
    minimumOpportunityScore: updates.minimumOpportunityScore ?? current.minimumOpportunityScore,
    scoringWeights: updates.scoringWeights
      ? normalizeScoringWeights(updates.scoringWeights)
      : current.scoringWeights,
    filterConfigured: updates.filterConfigured ?? current.filterConfigured,
    assistantActive: updates.assistantActive ?? current.assistantActive,
    floatingOverlayEnabled: updates.floatingOverlayEnabled ?? current.floatingOverlayEnabled,
    soundAlertsEnabled: updates.soundAlertsEnabled ?? current.soundAlertsEnabled,
    vibrationAlertsEnabled: updates.vibrationAlertsEnabled ?? current.vibrationAlertsEnabled,
    quietHoursEnabled: updates.quietHoursEnabled ?? current.quietHoursEnabled,
    quietHoursStart: updates.quietHoursStart !== undefined ? updates.quietHoursStart : current.quietHoursStart,
    quietHoursEnd: updates.quietHoursEnd !== undefined ? updates.quietHoursEnd : current.quietHoursEnd,
    alertSnoozedUntil: updates.alertSnoozedUntil !== undefined ? updates.alertSnoozedUntil : current.alertSnoozedUntil,
    alertSnoozeMinutes: updates.alertSnoozeMinutes ?? current.alertSnoozeMinutes,
    lockscreenPrivacyMode: updates.lockscreenPrivacyMode ?? current.lockscreenPrivacyMode,
    diagnosticModeEnabled: updates.diagnosticModeEnabled ?? current.diagnosticModeEnabled,
    themeMode: updates.themeMode ?? current.themeMode,
  };

  if (next.maximumFareInr !== null && next.maximumFareInr < next.minimumFareInr) {
    throw new AppError(
      'Maximum fare cannot be lower than your configured minimum fare.',
      400,
      'INVALID_FARE_RANGE'
    );
  }

  await query(
    `UPDATE ride_preferences
     SET minimum_fare_inr = $1,
         maximum_fare_inr = $2,
         fare_comparison_method = $3,
         notification_delay_seconds = $4,
         location_filter_enabled = $5,
         from_location = $6,
         to_location = $7,
         min_fare_per_km_inr = $8,
         max_distance_km = $9,
         max_duration_min = $10,
         min_opportunity_score = $11,
         scoring_weights = $12::jsonb,
         filter_configured = $13,
         assistant_active = $14,
         floating_overlay_enabled = $15,
         sound_alerts_enabled = $16,
         vibration_alerts_enabled = $17,
         quiet_hours_enabled = $18,
         quiet_hours_start = $19,
         quiet_hours_end = $20,
         alert_snoozed_until = $21,
         alert_snooze_minutes = $22,
         lockscreen_privacy_mode = $23,
         diagnostic_mode_enabled = $24,
         theme_mode = $25,
         max_pickup_distance_km = $27,
         min_trip_distance_km = $28,
         preferred_ride_categories = $29::jsonb,
         auto_accept_enabled = $30,
         min_earnings_per_hour_inr = $31,
         updated_at = NOW()
     WHERE user_id = $26`,
    [
      next.minimumFareInr,
      next.maximumFareInr,
      next.fareComparisonMethod,
      next.notificationDelaySeconds,
      next.locationFilterEnabled,
      next.fromLocation,
      next.toLocation,
      next.minimumFarePerKmInr,
      next.maxDistanceKm,
      next.maxDurationMin,
      next.minimumOpportunityScore,
      JSON.stringify(next.scoringWeights),
      next.filterConfigured,
      next.assistantActive,
      next.floatingOverlayEnabled,
      next.soundAlertsEnabled,
      next.vibrationAlertsEnabled,
      next.quietHoursEnabled,
      next.quietHoursStart,
      next.quietHoursEnd,
      next.alertSnoozedUntil,
      next.alertSnoozeMinutes,
      next.lockscreenPrivacyMode,
      next.diagnosticModeEnabled,
      next.themeMode,
      userId,
      next.maxPickupDistanceKm,
      next.minTripDistanceKm,
      JSON.stringify(next.preferredRideCategories),
      next.autoAcceptEnabled,
      next.minEarningsPerHourInr,
    ]
  );

  return getRidePreferences(userId);
}

export async function listPlatformsForDriver(userId: string) {
  const res = await query<{
    platform_id: string;
    slug: string;
    name: string;
    android_package_name: string;
    integration_mode: string;
    notification_format_verified: boolean;
    integration_disclosure: string;
    brand_color: string;
    is_enabled: boolean | null;
    notification_permission_granted: boolean | null;
    connection_status: string | null;
    last_event_at: Date | null;
  }>(
    `SELECT sp.id AS platform_id, sp.slug, sp.name, sp.android_package_name,
            sp.integration_mode, sp.notification_format_verified, sp.integration_disclosure,
            sp.brand_color, upp.is_enabled, upp.notification_permission_granted,
            upp.connection_status, upp.last_event_at
     FROM supported_platforms sp
     LEFT JOIN user_platform_preferences upp
       ON upp.platform_id = sp.id AND upp.user_id = $1
     WHERE sp.is_active = TRUE
     ORDER BY sp.display_order ASC, sp.name ASC`,
    [userId]
  );

  return res.rows.map((r) => ({
    platformId: r.platform_id,
    slug: r.slug,
    name: r.name,
    androidPackageName: r.android_package_name,
    integrationMode: r.integration_mode,
    notificationFormatVerified: Boolean(r.notification_format_verified),
    integrationDisclosure: r.integration_disclosure,
    brandColor: r.brand_color,
    isEnabled: r.is_enabled ?? false,
    notificationPermissionGranted: r.notification_permission_granted ?? false,
    connectionStatus: r.connection_status ?? 'not_connected',
    lastEventAt: r.last_event_at ? new Date(r.last_event_at).toISOString() : null,
  }));
}

export async function updatePlatformPreference(
  userId: string,
  platformId: string,
  input: { isEnabled?: boolean; notificationPermissionGranted?: boolean }
) {
  const platformRes = await query<{ id: string }>(
    'SELECT id FROM supported_platforms WHERE id = $1 AND is_active = TRUE LIMIT 1',
    [platformId]
  );
  if (platformRes.rows.length === 0) {
    throw new AppError('Supported platform not found.', 404, 'PLATFORM_NOT_FOUND');
  }

  const existing = await query<{
    id: string;
    is_enabled: boolean;
    notification_permission_granted: boolean;
  }>(
    'SELECT id, is_enabled, notification_permission_granted FROM user_platform_preferences WHERE user_id = $1 AND platform_id = $2 LIMIT 1',
    [userId, platformId]
  );

  const nextEnabled = input.isEnabled ?? existing.rows[0]?.is_enabled ?? true;
  const nextPerm =
    input.notificationPermissionGranted ?? existing.rows[0]?.notification_permission_granted ?? false;
  const nextStatus = !nextEnabled
    ? 'disabled'
    : nextPerm
      ? 'notification_ready'
      : 'not_connected';

  if (existing.rows.length === 0) {
    await query(
      `INSERT INTO user_platform_preferences
        (user_id, platform_id, is_enabled, notification_permission_granted, connection_status)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, platformId, nextEnabled, nextPerm, nextStatus]
    );
  } else {
    await query(
      `UPDATE user_platform_preferences
       SET is_enabled = $1, notification_permission_granted = $2, connection_status = $3, updated_at = NOW()
       WHERE id = $4`,
      [nextEnabled, nextPerm, nextStatus, existing.rows[0].id]
    );
  }

  return listPlatformsForDriver(userId);
}

export interface IngestRideNotificationInput {
  platformSlug?: string;
  platformName?: string;
  packageName?: string;
  sourceType?: 'notification_listener' | 'official_api' | 'manual_entry';
  detectedFareInr?: number;
  rawTitle?: string;
  rawBody?: string;
  pickupInfo?: string;
  dropInfo?: string;
  estimatedDistanceKm?: number;
  estimatedDurationMin?: number;
  notificationTimestamp?: string;
  dedupeKey?: string;
  matchDecision?: 'MATCHED' | 'NOT_MATCHED' | 'INSUFFICIENT_DATA' | 'EXPIRED' | 'PLATFORM_UNSUPPORTED';
  decisionReason?: string;
  rideCategory?: string;
  pickupDistanceKm?: number;
  offerExpiresInSec?: number;
  pickupEtaMin?: number;
  autoAcceptStatus?: string;
}

/** Offers buffered offline may arrive up to this late (history/analytics only; never re-alerted). */
export const LATE_OFFER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function ingestRideNotification(
  userId: string,
  input: IngestRideNotificationInput,
  options: { deliveredLate?: boolean } = {}
) {
  const late = options.deliveredLate === true;
  // 1. Validate notification timestamp (live offers: 10 min; offline-buffered: 24 h)
  const tsCheck = late
    ? validateNotificationTimestamp(input.notificationTimestamp, Date.now(), LATE_OFFER_MAX_AGE_MS)
    : validateNotificationTimestamp(input.notificationTimestamp);
  if (!tsCheck.valid) {
    throw new AppError(
      `Notification rejected due to invalid timestamp (${tsCheck.reason}).`,
      400,
      tsCheck.reason ?? 'INVALID_TIMESTAMP'
    );
  }

  // 2. Identify platform & evaluate using canonical Phase 3 Smart Opportunity Engine
  const identified = identifyPlatform({
    packageName: input.packageName,
    platformSlug: input.platformSlug,
    platformName: input.platformName,
  });

  const resolvedSlug = identified?.slug ?? input.platformSlug ?? null;
  const resolvedPlatformName = identified?.name ?? input.platformName ?? 'Unknown Ride App';

  const prefs = await getRidePreferences(userId);
  const evaluated = evaluateSmartRideOpportunity(
    {
      packageName: input.packageName ?? identified?.packageName ?? null,
      platformSlug: resolvedSlug,
      platformName: resolvedPlatformName,
      title: input.rawTitle ?? null,
      body: input.rawBody ?? null,
      explicitFareInr: input.detectedFareInr ?? null,
      pickupInfo: input.pickupInfo ?? null,
      dropInfo: input.dropInfo ?? null,
      estimatedDistanceKm: input.estimatedDistanceKm ?? null,
      estimatedDurationMin: input.estimatedDurationMin ?? null,
      pickupDistanceKm: input.pickupDistanceKm ?? null,
      pickupEtaMin: input.pickupEtaMin ?? null,
      rideCategory: input.rideCategory ?? null,
      notificationTimestamp: tsCheck.timestamp.toISOString(),
    },
    {
      minimumFareInr: prefs.minimumFareInr,
      maximumFareInr: prefs.maximumFareInr,
      fareComparisonMethod: prefs.fareComparisonMethod,
      locationFilterEnabled: prefs.locationFilterEnabled,
      fromLocation: prefs.fromLocation,
      toLocation: prefs.toLocation,
      minimumFarePerKmInr: prefs.minimumFarePerKmInr,
      maxDistanceKm: prefs.maxDistanceKm,
      maxPickupDistanceKm: prefs.maxPickupDistanceKm,
      minTripDistanceKm: prefs.minTripDistanceKm,
      minEarningsPerHourInr: prefs.minEarningsPerHourInr,
      preferredRideCategories: prefs.preferredRideCategories,
      maxDurationMin: prefs.maxDurationMin,
      minimumOpportunityScore: prefs.minimumOpportunityScore,
      scoringWeights: prefs.scoringWeights,
    }
  );

  if (evaluated.detectedFareInr === null || evaluated.detectedFarePaise === null) {
    return {
      accepted: false,
      duplicate: false,
      reason:
        evaluated.parsingStatus === 'promotional_notification'
          ? 'NON_RIDE_PROMO_OR_SUMMARY_NOTIFICATION'
          : evaluated.parsingStatus === 'invalid_fare'
            ? 'INVALID_FARE_VALUE'
            : 'NO_VALID_FARE_FOUND',
      platformName: resolvedPlatformName,
      platformSlug: resolvedSlug,
      notificationFormatVerified: false,
      isEligible: false,
      shouldAlertDriver: false,
      appliedComparisonMethod: prefs.fareComparisonMethod,
      routeMatchStatus: evaluated.routeMatchStatus,
      notificationDelaySeconds: prefs.notificationDelaySeconds,
      parsingStatus: evaluated.parsingStatus,
      score: evaluated.score,
      classification: evaluated.classification,
      algorithmVersion: evaluated.algorithmVersion,
      explanation: evaluated.explanation,
    };
  }

  const normalizedPickup = evaluated.pickupLocation;
  const normalizedDrop = evaluated.destinationLocation;
  const finalEligible = evaluated.isEligible;

  const dedupeKey =
    input.dedupeKey ??
    computeNotificationDedupeKey({
      platformKey: resolvedSlug ?? resolvedPlatformName,
      detectedFareInr: evaluated.detectedFareInr,
      pickupInfo: normalizedPickup,
      timestampMs: tsCheck.timestamp.getTime(),
    });

  try {
    return await withTransaction(async (client) => {
    // 4. Duplicate notification detection
    const dupRes = await client.query<{ id: string; is_eligible: boolean; opportunity_score: number | null }>(
      `SELECT id, is_eligible, opportunity_score FROM ride_notifications
       WHERE user_id = $1 AND dedupe_key = $2
       LIMIT 1`,
      [userId, dedupeKey]
    );

    if (dupRes.rows[0]) {
      return {
        accepted: true,
        duplicate: true,
        notificationId: dupRes.rows[0].id,
        platformName: resolvedPlatformName,
        platformSlug: resolvedSlug,
        notificationFormatVerified: false,
        detectedFareInr: evaluated.detectedFareInr,
        detectedFarePaise: evaluated.detectedFarePaise,
        appliedMinimumFareInr: prefs.minimumFareInr,
        isEligible: dupRes.rows[0].is_eligible,
        shouldAlertDriver: false,
        classification: 'DUPLICATE' as const,
        score: dupRes.rows[0].opportunity_score ?? 0,
        algorithmVersion: evaluated.algorithmVersion,
        reason: 'DUPLICATE_NOTIFICATION_SUPPRESSED',
      };
    }

    let platformId: string | null = null;
    let platformAutoAcceptSupport: string | null = null;
    if (resolvedSlug) {
      const pRes = await client.query<{ id: string; auto_accept_support: string | null }>(
        'SELECT id, auto_accept_support FROM supported_platforms WHERE slug = $1 LIMIT 1',
        [resolvedSlug]
      );
      platformId = pRes.rows[0]?.id ?? null;
      platformAutoAcceptSupport = pRes.rows[0]?.auto_accept_support ?? null;
    }

    const istDateStr = toIstDateString(tsCheck.timestamp);
    const activityStatus: RideActivityStatus = finalEligible
      ? 'eligible_alerted'
      : 'filtered_below_min';

    const notifRes = await client.query<{ id: string; received_at: Date }>(
      `INSERT INTO ride_notifications
        (user_id, platform_id, platform_name, source_type, dedupe_key, detected_fare_inr,
         detected_fare_paise, applied_min_fare_inr, applied_comparison_method, route_match_status,
         is_eligible, pickup_info, drop_info, estimated_distance_km, estimated_duration_min,
         fare_per_km_inr, raw_title, notification_timestamp, extraction_confidence, parsing_status,
         opportunity_score, classification, algorithm_version, scoring_explanation, processing_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24::jsonb, $25)
       RETURNING id, received_at`,
      [
        userId,
        platformId,
        resolvedPlatformName,
        input.sourceType ?? 'notification_listener',
        dedupeKey,
        evaluated.detectedFareInr,
        evaluated.detectedFarePaise,
        prefs.minimumFareInr,
        prefs.fareComparisonMethod,
        evaluated.routeMatchStatus,
        finalEligible,
        normalizedPickup,
        normalizedDrop,
        evaluated.distanceKm,
        evaluated.durationMin,
        evaluated.farePerKmInr,
        null, // Privacy-minimized: never store raw notification titles/text unnecessarily
        tsCheck.timestamp,
        evaluated.extractionConfidence,
        evaluated.parsingStatus,
        evaluated.score,
        evaluated.classification,
        evaluated.algorithmVersion,
        JSON.stringify(evaluated.explanation),
        evaluated.processingStatus,
      ]
    );

    const actRes = await client.query<{ id: string }>(
      `INSERT INTO ride_activity
        (user_id, notification_id, platform_id, platform_name, fare_inr, status,
         pickup_info, drop_info, estimated_distance_km, estimated_duration_min,
         earnings_verified, activity_date, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, $11, $12)
       RETURNING id`,
      [
        userId,
        notifRes.rows[0].id,
        platformId,
        resolvedPlatformName,
        evaluated.detectedFareInr,
        activityStatus,
        normalizedPickup,
        normalizedDrop,
        evaluated.distanceKm,
        evaluated.durationMin,
        istDateStr,
        tsCheck.timestamp,
      ]
    );

    const initialDriverStatus = finalEligible ? 'ALERTED' : 'DETECTED';

    const oppRes = await client.query<{ id: string; detected_at: Date }>(
      `INSERT INTO ride_opportunities
        (user_id, notification_id, activity_id, platform_id, platform_slug, platform_name,
         dedupe_fingerprint, detected_fare_paise, currency, pickup_area, destination_area,
         distance_km, duration_min, fare_per_km_inr, extraction_confidence, parsing_status,
         route_match_status, opportunity_score, classification, is_eligible, processing_status,
         driver_status, algorithm_version, scoring_explanation, notification_timestamp,
         match_decision, decision_reason, ride_category, pickup_distance_km, offer_expires_at,
         auto_accept_status, auto_accept_recorded_at, pickup_eta_min, estimated_earnings_per_hour_inr)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'INR', $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23::jsonb, $24,
               $25, $26, $27, $28, $29, $30, CASE WHEN $30::text IS NULL THEN NULL ELSE NOW() END, $31, $32)
       RETURNING id, detected_at`,
      [
        userId,
        notifRes.rows[0].id,
        actRes.rows[0].id,
        platformId,
        evaluated.platformSlug,
        resolvedPlatformName,
        dedupeKey,
        evaluated.detectedFarePaise,
        normalizedPickup ? normalizedPickup.slice(0, 120) : null,
        normalizedDrop ? normalizedDrop.slice(0, 120) : null,
        evaluated.distanceKm,
        evaluated.durationMin,
        evaluated.farePerKmInr,
        evaluated.extractionConfidence,
        evaluated.parsingStatus,
        evaluated.routeMatchStatus,
        evaluated.score,
        evaluated.classification,
        finalEligible,
        evaluated.processingStatus,
        initialDriverStatus,
        evaluated.algorithmVersion,
        JSON.stringify(evaluated.explanation),
        tsCheck.timestamp,
        input.matchDecision ?? null,
        input.decisionReason ?? null,
        input.rideCategory ?? null,
        input.pickupDistanceKm ?? null,
        input.offerExpiresInSec ? new Date(tsCheck.timestamp.getTime() + input.offerExpiresInSec * 1000) : null,
        sanitizeAutoAcceptStatus(input.autoAcceptStatus, platformAutoAcceptSupport),
        input.pickupEtaMin ?? null,
        evaluated.estimatedEarningsPerHourInr ?? null,
      ]
    );

    await client.query(
      `INSERT INTO opportunity_decision_events
        (opportunity_id, user_id, previous_status, new_status, action_source, notes)
       VALUES ($1, $2, 'DETECTED', $3, 'system', $4)`,
      [
        oppRes.rows[0].id,
        userId,
        initialDriverStatus,
        finalEligible ? 'Matched preferences and queued alert.' : 'Evaluated below alert threshold.',
      ]
    );

    if (platformId) {
      await client.query(
        `UPDATE user_platform_preferences
         SET last_event_at = NOW(), updated_at = NOW()
         WHERE user_id = $1 AND platform_id = $2`,
        [userId, platformId]
      );
    }

    if (finalEligible) {
      await client.query(
        `INSERT INTO notification_logs (user_id, channel, title, body, delivery_status, metadata)
         VALUES ($1, 'local_eligible_alert', $2, $3, 'delivered', $4::jsonb)`,
        [
          userId,
          `Eligible Ride: ₹${evaluated.detectedFareInr} on ${resolvedPlatformName} (${evaluated.score}/100)`,
          `Classification: ${evaluated.classification}. Review and accept manually in ${resolvedPlatformName}.`,
          JSON.stringify({
            activityId: actRes.rows[0].id,
            opportunityId: oppRes.rows[0].id,
            farePaise: evaluated.detectedFarePaise,
            score: evaluated.score,
            classification: evaluated.classification,
          }),
        ]
      );
    }

    return {
      accepted: true,
      duplicate: false,
      opportunityId: oppRes.rows[0].id,
      notificationId: notifRes.rows[0].id,
      activityId: actRes.rows[0].id,
      platformName: resolvedPlatformName,
      platformSlug: evaluated.platformSlug,
      notificationFormatVerified: false,
      detectedFareInr: evaluated.detectedFareInr,
      detectedFarePaise: evaluated.detectedFarePaise,
      pickupInfo: normalizedPickup,
      dropInfo: normalizedDrop,
      distanceKm: evaluated.distanceKm,
      durationMin: evaluated.durationMin,
      farePerKmInr: evaluated.farePerKmInr,
      extractionConfidence: evaluated.extractionConfidence,
      parsingStatus: evaluated.parsingStatus,
      appliedMinimumFareInr: prefs.minimumFareInr,
      appliedComparisonMethod: prefs.fareComparisonMethod,
      routeMatchStatus: evaluated.routeMatchStatus,
      notificationDelaySeconds: prefs.notificationDelaySeconds,
      score: evaluated.score,
      classification: evaluated.classification,
      processingStatus: evaluated.processingStatus,
      algorithmVersion: evaluated.algorithmVersion,
      explanation: evaluated.explanation,
      isEligible: finalEligible,
      shouldAlertDriver: finalEligible && !late,
      deliveredLate: late,
      status: activityStatus,
      activityDateIst: istDateStr,
      receivedAt: new Date(notifRes.rows[0].received_at).toISOString(),
      detectedAt: new Date(oppRes.rows[0].detected_at).toISOString(),
    };
  }, { userId, role: 'driver' });
  } catch (err) {
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505') {
      const existingDup = await query<{ id: string; is_eligible: boolean; opportunity_score: number | null }>(
        `SELECT id, is_eligible, opportunity_score FROM ride_notifications
         WHERE user_id = $1 AND dedupe_key = $2
         LIMIT 1`,
        [userId, dedupeKey]
      );
      if (existingDup.rows[0]) {
        return {
          accepted: true,
          duplicate: true,
          notificationId: existingDup.rows[0].id,
          platformName: resolvedPlatformName,
          platformSlug: resolvedSlug,
          notificationFormatVerified: false,
          detectedFareInr: evaluated.detectedFareInr,
          detectedFarePaise: evaluated.detectedFarePaise,
          appliedMinimumFareInr: prefs.minimumFareInr,
          isEligible: existingDup.rows[0].is_eligible,
          shouldAlertDriver: false,
          classification: 'DUPLICATE' as const,
          score: existingDup.rows[0].opportunity_score ?? 0,
          algorithmVersion: evaluated.algorithmVersion,
          reason: 'DUPLICATE_NOTIFICATION_SUPPRESSED',
        };
      }
    }
    throw err;
  }
}

export async function ingestRideNotificationBatch(
  userId: string,
  notifications: Array<IngestRideNotificationInput & { deliveredLate?: boolean }>
) {
  const results: Array<Record<string, unknown> & { accepted: boolean; duplicate?: boolean; shouldAlertDriver?: boolean }> = [];
  for (const { deliveredLate, ...item } of notifications) {
    try {
      results.push(await ingestRideNotification(userId, item, { deliveredLate }));
    } catch (err) {
      // One bad item (stale, invalid) must not block the rest of a buffered batch.
      if (err instanceof AppError && err.statusCode < 500) {
        results.push({ accepted: false, duplicate: false, shouldAlertDriver: false, reason: err.code });
      } else {
        throw err;
      }
    }
  }
  return {
    processedCount: results.length,
    eligibleCount: results.filter((r) => r.shouldAlertDriver).length,
    duplicateCount: results.filter((r) => r.duplicate).length,
    rejectedCount: results.filter((r) => !r.accepted).length,
    results,
  };
}

export async function updateRideActivityStatus(
  userId: string,
  activityId: string,
  status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed'
) {
  const earningsVerified = status === 'driver_marked_completed';
  const res = await query<{
    id: string;
    status: string;
    fare_inr: string;
    earnings_verified: boolean;
  }>(
    `UPDATE ride_activity
     SET status = $1,
         earnings_verified = CASE WHEN $2 THEN TRUE ELSE earnings_verified END,
         updated_at = NOW()
     WHERE id = $3 AND user_id = $4
     RETURNING id, status, fare_inr, earnings_verified`,
    [status, earningsVerified, activityId, userId]
  );

  if (res.rows.length === 0) {
    throw new AppError('Ride activity record not found.', 404, 'ACTIVITY_NOT_FOUND');
  }

  return {
    id: res.rows[0].id,
    status: res.rows[0].status,
    fareInr: Number(res.rows[0].fare_inr),
    earningsVerified: Boolean(res.rows[0].earnings_verified),
  };
}

export async function listRideActivity(
  userId: string,
  options: {
    status?: string;
    platform?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  }
) {
  const page = Number.isFinite(options.page) ? Math.max(1, Math.trunc(options.page!)) : 1;
  const limit = Number.isFinite(options.limit)
    ? Math.min(Math.max(1, Math.trunc(options.limit!)), 100)
    : 20;
  const offset = (page - 1) * limit;

  const clauses: string[] = ['user_id = $1'];
  const params: unknown[] = [userId];

  if (options.status && options.status !== 'all') {
    params.push(options.status);
    clauses.push(`status = $${params.length}`);
  }
  if (options.platform && options.platform !== 'all') {
    params.push(options.platform);
    clauses.push(`platform_name = $${params.length}`);
  }
  if (options.fromDate) {
    let startUtc: Date;
    try {
      startUtc = istDateStartUtc(options.fromDate);
    } catch {
      throw new AppError('fromDate must be formatted as YYYY-MM-DD (IST).', 400, 'INVALID_DATE');
    }
    params.push(startUtc);
    clauses.push(`created_at >= $${params.length}`);
  }
  if (options.toDate) {
    let endUtc: Date;
    try {
      endUtc = istDateEndUtc(options.toDate);
    } catch {
      throw new AppError('toDate must be formatted as YYYY-MM-DD (IST).', 400, 'INVALID_DATE');
    }
    params.push(endUtc);
    clauses.push(`created_at <= $${params.length}`);
  }

  const whereSql = clauses.join(' AND ');

  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ride_activity WHERE ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const pageParams = [...params, limit, offset];
  const res = await query<{
    id: string;
    platform_name: string;
    fare_inr: string;
    status: RideActivityStatus;
    pickup_info: string | null;
    drop_info: string | null;
    estimated_distance_km: string | null;
    estimated_duration_min: number | null;
    earnings_verified: boolean;
    activity_date: Date;
    created_at: Date;
  }>(
    `SELECT id, platform_name, fare_inr, status, pickup_info, drop_info,
            estimated_distance_km, estimated_duration_min, earnings_verified,
            activity_date, created_at
     FROM ride_activity
     WHERE ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
    pageParams
  );

  return {
    items: res.rows.map((r) => ({
      id: r.id,
      platformName: r.platform_name,
      fareInr: Number(r.fare_inr),
      status: r.status,
      pickupInfo: r.pickup_info,
      dropInfo: r.drop_info,
      estimatedDistanceKm: r.estimated_distance_km !== null ? Number(r.estimated_distance_km) : null,
      estimatedDurationMin: r.estimated_duration_min,
      earningsVerified: Boolean(r.earnings_verified),
      activityDateIst: toIstDateString(new Date(r.created_at)),
      createdAt: new Date(r.created_at).toISOString(),
    })),
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + res.rows.length < total,
    },
  };
}

export async function getDriverAnalytics(userId: string, referenceNow: Date = new Date()) {
  const windows = getIstAnalyticsWindows(referenceNow);

  const rows = await query<{
    platform_name: string;
    fare_inr: string;
    status: RideActivityStatus;
    earnings_verified: boolean;
    created_at: Date;
  }>(
    `SELECT platform_name, fare_inr, status, earnings_verified, created_at
     FROM ride_activity
     WHERE user_id = $1 AND created_at >= $2 AND created_at <= $3
     ORDER BY created_at DESC`,
    [userId, windows.monthStartUtc, windows.todayEndUtc]
  );

  const summarize = (items: typeof rows.rows) => {
    const totalOpportunities = items.length;
    const eligibleItems = items.filter((i) => i.status !== 'filtered_below_min');
    const filteredOutCount = items.filter((i) => i.status === 'filtered_below_min').length;
    const openedInAppCount = items.filter(
      (i) => i.status === 'opened_in_app' || i.status === 'driver_marked_completed'
    ).length;
    const verifiedCompleted = items.filter((i) => i.earnings_verified);

    // Strictly never fabricate earnings: return null when no verified/confirmed completions exist
    const verifiedEarningsInr =
      verifiedCompleted.length > 0
        ? Math.round(verifiedCompleted.reduce((sum, i) => sum + Number(i.fare_inr), 0) * 100) / 100
        : null;

    const avgEligibleFareInr =
      eligibleItems.length > 0
        ? Math.round(
            (eligibleItems.reduce((sum, i) => sum + Number(i.fare_inr), 0) / eligibleItems.length) *
              100
          ) / 100
        : 0;

    return {
      totalOpportunities,
      eligibleCount: eligibleItems.length,
      filteredOutCount,
      openedInAppCount,
      completedConfirmedCount: verifiedCompleted.length,
      verifiedEarningsInr,
      earningsDataAvailable: verifiedCompleted.length > 0,
      avgEligibleFareInr,
    };
  };

  const todayItems = rows.rows.filter(
    (r) =>
      new Date(r.created_at).getTime() >= windows.todayStartUtc.getTime() &&
      new Date(r.created_at).getTime() <= windows.todayEndUtc.getTime()
  );
  const weeklyItems = rows.rows.filter(
    (r) => new Date(r.created_at).getTime() >= windows.weekStartUtc.getTime()
  );
  const monthlyItems = rows.rows;

  const platformMap = new Map<
    string,
    { platformName: string; total: number; eligible: number; fareSum: number }
  >();
  for (const item of monthlyItems) {
    const entry = platformMap.get(item.platform_name) ?? {
      platformName: item.platform_name,
      total: 0,
      eligible: 0,
      fareSum: 0,
    };
    entry.total += 1;
    if (item.status !== 'filtered_below_min') entry.eligible += 1;
    entry.fareSum += Number(item.fare_inr);
    platformMap.set(item.platform_name, entry);
  }

  return {
    timezone: windows.timezone,
    todayDateIst: windows.todayIst,
    daily: summarize(todayItems),
    weekly: summarize(weeklyItems),
    monthly: summarize(monthlyItems),
    platformBreakdown: Array.from(platformMap.values()).map((p) => ({
      platformName: p.platformName,
      total: p.total,
      eligible: p.eligible,
      avgFareInr: Math.round((p.fareSum / p.total) * 100) / 100,
    })),
    earningsDisclaimer:
      'Earnings are calculated strictly from rides explicitly confirmed completed by the driver or verified sources. RideAssist never fabricates earnings.',
  };
}

export async function listRideOpportunities(
  userId: string,
  options: {
    platform?: string;
    classification?: string;
    driverStatus?: string;
    fromDate?: string;
    toDate?: string;
    minFare?: number;
    maxFare?: number;
    minScore?: number;
    maxScore?: number;
    sortBy?: 'detected_at' | 'score';
    page?: number;
    limit?: number;
  }
) {
  const page = Number.isFinite(options.page) ? Math.max(1, Math.trunc(options.page!)) : 1;
  const limit = Number.isFinite(options.limit)
    ? Math.min(Math.max(1, Math.trunc(options.limit!)), 100)
    : 20;
  const offset = (page - 1) * limit;

  const clauses: string[] = ['user_id = $1'];
  const params: unknown[] = [userId];

  if (options.platform && options.platform !== 'all') {
    params.push(options.platform.trim().toLowerCase());
    clauses.push(`(LOWER(platform_slug) = $${params.length} OR LOWER(platform_name) LIKE '%' || $${params.length} || '%')`);
  }
  if (options.classification && options.classification !== 'all') {
    params.push(options.classification.trim().toUpperCase());
    clauses.push(`classification = $${params.length}`);
  }
  if (options.driverStatus && options.driverStatus !== 'all') {
    params.push(options.driverStatus.trim().toUpperCase());
    clauses.push(`driver_status = $${params.length}`);
  }
  if (options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate)) {
    params.push(istDateStartUtc(options.fromDate));
    clauses.push(`detected_at >= $${params.length}`);
  }
  if (options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate)) {
    params.push(istDateEndUtc(options.toDate));
    clauses.push(`detected_at <= $${params.length}`);
  }
  if (options.minFare !== undefined && Number.isFinite(options.minFare) && options.minFare >= 0) {
    params.push(Math.round(options.minFare * 100));
    clauses.push(`detected_fare_paise >= $${params.length}`);
  }
  if (options.maxFare !== undefined && Number.isFinite(options.maxFare) && options.maxFare >= 0) {
    params.push(Math.round(options.maxFare * 100));
    clauses.push(`detected_fare_paise <= $${params.length}`);
  }
  if (options.minScore !== undefined && Number.isFinite(options.minScore)) {
    params.push(Math.max(0, Math.min(100, Math.round(options.minScore))));
    clauses.push(`opportunity_score >= $${params.length}`);
  }
  if (options.maxScore !== undefined && Number.isFinite(options.maxScore)) {
    params.push(Math.max(0, Math.min(100, Math.round(options.maxScore))));
    clauses.push(`opportunity_score <= $${params.length}`);
  }

  const whereSql = clauses.join(' AND ');
  const orderSql =
    options.sortBy === 'score'
      ? 'opportunity_score DESC, detected_fare_paise DESC, detected_at DESC'
      : 'detected_at DESC';

  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ride_opportunities WHERE ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const pageParams = [...params, limit, offset];
  const res = await query<{
    id: string;
    activity_id: string | null;
    platform_slug: string;
    platform_name: string;
    detected_fare_paise: number;
    currency: string;
    pickup_area: string | null;
    destination_area: string | null;
    distance_km: string | null;
    duration_min: number | null;
    fare_per_km_inr: string | null;
    extraction_confidence: string;
    parsing_status: string;
    route_match_status: string;
    opportunity_score: number;
    classification: string;
    is_eligible: boolean;
    processing_status: string;
    driver_status: string;
    opened_partner_app_at: Date | null;
    outcome_confirmed_at: Date | null;
    outcome_source: string | null;
    algorithm_version: string;
    scoring_explanation: Record<string, unknown>;
    notification_timestamp: Date;
    detected_at: Date;
  }>(
    `SELECT id, activity_id, platform_slug, platform_name, detected_fare_paise, currency,
            pickup_area, destination_area, distance_km, duration_min, fare_per_km_inr,
            extraction_confidence, parsing_status, route_match_status, opportunity_score,
            classification, is_eligible, processing_status, driver_status,
            opened_partner_app_at, outcome_confirmed_at, outcome_source, algorithm_version,
            scoring_explanation, notification_timestamp, detected_at
     FROM ride_opportunities
     WHERE ${whereSql}
     ORDER BY ${orderSql}
     LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
    pageParams
  );

  return {
    items: res.rows.map((r) => ({
      id: r.id,
      activityId: r.activity_id,
      platformSlug: r.platform_slug,
      platformName: r.platform_name,
      detectedFarePaise: Number(r.detected_fare_paise),
      detectedFareInr: Number(r.detected_fare_paise) / 100,
      currency: r.currency,
      pickupLocation: r.pickup_area,
      destinationLocation: r.destination_area,
      distanceKm: r.distance_km !== null ? Number(r.distance_km) : null,
      durationMin: r.duration_min !== null ? Number(r.duration_min) : null,
      farePerKmInr: r.fare_per_km_inr !== null ? Number(r.fare_per_km_inr) : null,
      extractionConfidence: Number(r.extraction_confidence),
      parsingStatus: r.parsing_status,
      routeMatchStatus: r.route_match_status,
      score: Number(r.opportunity_score),
      classification: r.classification,
      isEligible: Boolean(r.is_eligible),
      processingStatus: r.processing_status,
      driverStatus: r.driver_status ?? 'DETECTED',
      openedPartnerAppAt: r.opened_partner_app_at ? new Date(r.opened_partner_app_at).toISOString() : null,
      outcomeConfirmedAt: r.outcome_confirmed_at ? new Date(r.outcome_confirmed_at).toISOString() : null,
      outcomeSource: r.outcome_source ?? null,
      algorithmVersion: r.algorithm_version,
      explanation: r.scoring_explanation ?? {},
      notificationTimestamp: new Date(r.notification_timestamp).toISOString(),
      detectedAt: new Date(r.detected_at).toISOString(),
    })),
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + res.rows.length < total,
    },
  };
}

export async function getRideOpportunityDetail(userId: string, opportunityId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opportunityId)) {
    throw new AppError('Invalid opportunity ID format.', 400, 'INVALID_OPPORTUNITY_ID');
  }
  const res = await query<{
    id: string;
    activity_id: string | null;
    platform_slug: string;
    platform_name: string;
    detected_fare_paise: number;
    currency: string;
    pickup_area: string | null;
    destination_area: string | null;
    distance_km: string | null;
    duration_min: number | null;
    fare_per_km_inr: string | null;
    extraction_confidence: string;
    parsing_status: string;
    route_match_status: string;
    opportunity_score: number;
    classification: string;
    is_eligible: boolean;
    processing_status: string;
    driver_status: string;
    opened_partner_app_at: Date | null;
    outcome_confirmed_at: Date | null;
    outcome_source: string | null;
    algorithm_version: string;
    scoring_explanation: Record<string, unknown>;
    notification_timestamp: Date;
    detected_at: Date;
  }>(
    `SELECT id, activity_id, platform_slug, platform_name, detected_fare_paise, currency,
            pickup_area, destination_area, distance_km, duration_min, fare_per_km_inr,
            extraction_confidence, parsing_status, route_match_status, opportunity_score,
            classification, is_eligible, processing_status, driver_status,
            opened_partner_app_at, outcome_confirmed_at, outcome_source, algorithm_version,
            scoring_explanation, notification_timestamp, detected_at
     FROM ride_opportunities
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [opportunityId, userId]
  );

  const r = res.rows[0];
  if (!r) {
    throw new AppError('Ride opportunity not found for this account.', 404, 'OPPORTUNITY_NOT_FOUND');
  }

  const eventsRes = await query<{
    id: string;
    previous_status: string;
    new_status: string;
    action_source: string;
    notes: string | null;
    created_at: Date;
  }>(
    `SELECT id, previous_status, new_status, action_source, notes, created_at
     FROM opportunity_decision_events
     WHERE opportunity_id = $1 AND user_id = $2
     ORDER BY created_at ASC`,
    [opportunityId, userId]
  );

  return {
    id: r.id,
    activityId: r.activity_id,
    platformSlug: r.platform_slug,
    platformName: r.platform_name,
    detectedFarePaise: Number(r.detected_fare_paise),
    detectedFareInr: Number(r.detected_fare_paise) / 100,
    currency: r.currency,
    pickupLocation: r.pickup_area,
    destinationLocation: r.destination_area,
    distanceKm: r.distance_km !== null ? Number(r.distance_km) : null,
    durationMin: r.duration_min !== null ? Number(r.duration_min) : null,
    farePerKmInr: r.fare_per_km_inr !== null ? Number(r.fare_per_km_inr) : null,
    extractionConfidence: Number(r.extraction_confidence),
    parsingStatus: r.parsing_status,
    routeMatchStatus: r.route_match_status,
    score: Number(r.opportunity_score),
    classification: r.classification,
    isEligible: Boolean(r.is_eligible),
    processingStatus: r.processing_status,
    driverStatus: r.driver_status ?? 'DETECTED',
    openedPartnerAppAt: r.opened_partner_app_at ? new Date(r.opened_partner_app_at).toISOString() : null,
    outcomeConfirmedAt: r.outcome_confirmed_at ? new Date(r.outcome_confirmed_at).toISOString() : null,
    outcomeSource: r.outcome_source ?? null,
    algorithmVersion: r.algorithm_version,
    explanation: r.scoring_explanation ?? {},
    notificationTimestamp: new Date(r.notification_timestamp).toISOString(),
    detectedAt: new Date(r.detected_at).toISOString(),
    decisionHistory: eventsRes.rows.map((e) => ({
      id: e.id,
      previousStatus: e.previous_status,
      newStatus: e.new_status,
      actionSource: e.action_source,
      notes: e.notes,
      createdAt: new Date(e.created_at).toISOString(),
    })),
  };
}

export async function getOpportunityAnalytics(userId: string) {
  const res = await query<{
    platform_slug: string;
    platform_name: string;
    detected_fare_paise: number;
    opportunity_score: number;
    classification: string;
    is_eligible: boolean;
  }>(
    `SELECT platform_slug, platform_name, detected_fare_paise, opportunity_score, classification, is_eligible
     FROM ride_opportunities
     WHERE user_id = $1
     ORDER BY detected_at DESC
     LIMIT 2000`,
    [userId]
  );

  const rows = res.rows;
  const totalDetected = rows.length;
  const eligibleCount = rows.filter((r) => r.is_eligible).length;
  const rejectedCount = rows.filter((r) => r.classification === 'REJECTED').length;
  const strongMatches = rows.filter((r) => r.classification === 'STRONG_MATCH').length;
  const goodMatches = rows.filter((r) => r.classification === 'GOOD_MATCH').length;
  const lowMatches = rows.filter((r) => r.classification === 'LOW_MATCH').length;
  const needsReviewCount = rows.filter((r) => r.classification === 'NEEDS_REVIEW').length;
  const incompleteDataCount = rows.filter((r) => r.classification === 'INCOMPLETE_DATA').length;

  const avgFareInr =
    totalDetected > 0
      ? Math.round(
          (rows.reduce((sum, r) => sum + Number(r.detected_fare_paise), 0) / totalDetected)
        ) / 100
      : 0;
  const avgScore =
    totalDetected > 0
      ? Math.round(rows.reduce((sum, r) => sum + Number(r.opportunity_score), 0) / totalDetected)
      : 0;

  const scoreDistribution = {
    '0_39': rows.filter((r) => Number(r.opportunity_score) < 40).length,
    '40_59': rows.filter((r) => Number(r.opportunity_score) >= 40 && Number(r.opportunity_score) < 60).length,
    '60_79': rows.filter((r) => Number(r.opportunity_score) >= 60 && Number(r.opportunity_score) < 80).length,
    '80_100': rows.filter((r) => Number(r.opportunity_score) >= 80).length,
  };

  const platformMap = new Map<
    string,
    { platformSlug: string; platformName: string; total: number; eligible: number; strongMatches: number; farePaiseSum: number; scoreSum: number }
  >();
  for (const r of rows) {
    const entry = platformMap.get(r.platform_slug) ?? {
      platformSlug: r.platform_slug,
      platformName: r.platform_name,
      total: 0,
      eligible: 0,
      strongMatches: 0,
      farePaiseSum: 0,
      scoreSum: 0,
    };
    entry.total += 1;
    if (r.is_eligible) entry.eligible += 1;
    if (r.classification === 'STRONG_MATCH') entry.strongMatches += 1;
    entry.farePaiseSum += Number(r.detected_fare_paise);
    entry.scoreSum += Number(r.opportunity_score);
    platformMap.set(r.platform_slug, entry);
  }

  return {
    algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
    totalDetected,
    eligibleCount,
    rejectedCount,
    strongMatches,
    goodMatches,
    lowMatches,
    needsReviewCount,
    incompleteDataCount,
    averageFareInr: avgFareInr,
    averageScore: avgScore,
    scoreDistribution,
    byPlatform: Array.from(platformMap.values()).map((p) => ({
      platformSlug: p.platformSlug,
      platformName: p.platformName,
      total: p.total,
      eligible: p.eligible,
      strongMatches: p.strongMatches,
      averageFareInr: Math.round(p.farePaiseSum / p.total) / 100,
      averageScore: Math.round(p.scoreSum / p.total),
    })),
    outcomeDisclaimer:
      'These metrics reflect detected ride opportunities evaluated from permitted notifications — NOT confirmed accepted or completed rides.',
  };
}

export async function getDriverSmartDiagnostics(userId: string) {
  const res = await query<{ parsing_status: string; classification: string }>(
    `SELECT parsing_status, classification FROM ride_opportunities WHERE user_id = $1 LIMIT 1000`,
    [userId]
  );

  const byClassification: Record<string, number> = {};
  const byParsingStatus: Record<string, number> = {};
  for (const r of res.rows) {
    byClassification[r.classification] = (byClassification[r.classification] ?? 0) + 1;
    byParsingStatus[r.parsing_status] = (byParsingStatus[r.parsing_status] ?? 0) + 1;
  }

  return {
    algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
    defaultWeights: DEFAULT_SCORING_WEIGHTS,
    classificationThresholds: DEFAULT_CLASSIFICATION_THRESHOLDS,
    totalEvaluated: res.rows.length,
    byClassification,
    byParsingStatus,
    authorizedAutoAcceptanceAvailable: false,
    safetyDisclosure:
      'RideAssist evaluates permitted notifications and alerts drivers. Automatic acceptance requires an authorized partner API and is strictly disabled.',
  };
}

export type OpportunityDriverAction =
  | 'view'
  | 'open_partner_app'
  | 'dismiss'
  | 'snooze'
  | 'confirm_accepted'
  | 'confirm_rejected'
  | 'mark_outcome_unknown';

export type OpportunityDriverStatus =
  | 'DETECTED'
  | 'MATCHED'
  | 'ALERTED'
  | 'VIEWED'
  | 'DISMISSED'
  | 'SNOOZED'
  | 'OPENED_PARTNER_APP'
  | 'ACCEPTED_CONFIRMED'
  | 'REJECTED_CONFIRMED'
  | 'OUTCOME_UNKNOWN';

const ACTION_TO_STATUS: Record<OpportunityDriverAction, OpportunityDriverStatus> = {
  view: 'VIEWED',
  open_partner_app: 'OPENED_PARTNER_APP',
  dismiss: 'DISMISSED',
  snooze: 'SNOOZED',
  confirm_accepted: 'ACCEPTED_CONFIRMED',
  confirm_rejected: 'REJECTED_CONFIRMED',
  mark_outcome_unknown: 'OUTCOME_UNKNOWN',
};

export async function applyOpportunityDecision(
  userId: string,
  opportunityId: string,
  input: { action: OpportunityDriverAction; snoozeMinutes?: number; notes?: string }
) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opportunityId)) {
    throw new AppError('Invalid opportunity ID format.', 400, 'INVALID_OPPORTUNITY_ID');
  }

  const nextStatus = ACTION_TO_STATUS[input.action];

  await withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      activity_id: string | null;
      driver_status: string;
    }>(
      `SELECT id, activity_id, driver_status
       FROM ride_opportunities
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [opportunityId, userId]
    );

    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError('Ride opportunity not found for this account.', 404, 'OPPORTUNITY_NOT_FOUND');
    }

    const isOpened = input.action === 'open_partner_app';
    const isConfirmedOutcome =
      input.action === 'confirm_accepted' || input.action === 'confirm_rejected';

    // STRICT INVARIANT: OPENED_PARTNER_APP never sets outcome_confirmed_at or ACCEPTED_CONFIRMED.
    await client.query(
      `UPDATE ride_opportunities
       SET driver_status = $1,
           status_updated_at = NOW(),
           opened_partner_app_at = CASE WHEN $2 THEN NOW() ELSE opened_partner_app_at END,
           outcome_confirmed_at = CASE WHEN $3 THEN NOW() ELSE outcome_confirmed_at END,
           outcome_source = CASE WHEN $3 THEN 'driver_manual' ELSE outcome_source END
       WHERE id = $4 AND user_id = $5`,
      [nextStatus, isOpened, isConfirmedOutcome, opportunityId, userId]
    );

    if (existing.activity_id) {
      let activityStatus: RideActivityStatus | null = null;
      if (input.action === 'open_partner_app') activityStatus = 'opened_in_app';
      if (input.action === 'dismiss' || input.action === 'confirm_rejected') {
        activityStatus = 'driver_dismissed';
      }
      if (input.action === 'confirm_accepted') {
        activityStatus = 'driver_marked_completed';
      }
      if (activityStatus) {
        const earningsVerified = input.action === 'confirm_accepted';
        await client.query(
          `UPDATE ride_activity
           SET status = $1,
               earnings_verified = CASE WHEN $4 THEN TRUE ELSE earnings_verified END
           WHERE id = $2 AND user_id = $3`,
          [activityStatus, existing.activity_id, userId, earningsVerified]
        );
      }
    }

    if (input.action === 'snooze') {
      const minutes = Math.max(1, Math.min(240, input.snoozeMinutes ?? 15));
      await client.query(
        `UPDATE ride_preferences
         SET alert_snoozed_until = NOW() + ($1::text || ' minutes')::interval,
             updated_at = NOW()
         WHERE user_id = $2`,
        [String(minutes), userId]
      );
    }

    await client.query(
      `INSERT INTO opportunity_decision_events
        (opportunity_id, user_id, previous_status, new_status, action_source, notes)
       VALUES ($1, $2, $3, $4, 'driver_manual', $5)`,
      [opportunityId, userId, existing.driver_status, nextStatus, input.notes ?? null]
    );
  });

  // Read committed state outside the write transaction
  return getRideOpportunityDetail(userId, opportunityId);
}

export async function getSimilarOpportunities(userId: string, opportunityId: string) {
  const target = await getRideOpportunityDetail(userId, opportunityId);
  const lowFarePaise = Math.max(0, Math.round(target.detectedFarePaise * 0.75));
  const highFarePaise = Math.round(target.detectedFarePaise * 1.25);

  const res = await query<{
    id: string;
    platform_slug: string;
    platform_name: string;
    detected_fare_paise: number;
    pickup_area: string | null;
    destination_area: string | null;
    opportunity_score: number;
    classification: string;
    driver_status: string;
    detected_at: Date;
  }>(
    `SELECT id, platform_slug, platform_name, detected_fare_paise, pickup_area, destination_area,
            opportunity_score, classification, driver_status, detected_at
     FROM ride_opportunities
     WHERE user_id = $1
       AND id <> $2
       AND (platform_slug = $3 OR (detected_fare_paise BETWEEN $4 AND $5))
     ORDER BY detected_at DESC
     LIMIT 10`,
    [userId, opportunityId, target.platformSlug, lowFarePaise, highFarePaise]
  );

  return {
    referenceOpportunityId: target.id,
    items: res.rows.map((r) => ({
      id: r.id,
      platformSlug: r.platform_slug,
      platformName: r.platform_name,
      detectedFareInr: Number(r.detected_fare_paise) / 100,
      pickupLocation: r.pickup_area,
      destinationLocation: r.destination_area,
      score: Number(r.opportunity_score),
      classification: r.classification,
      driverStatus: r.driver_status,
      detectedAt: new Date(r.detected_at).toISOString(),
    })),
  };
}

export async function snoozeDriverAlerts(userId: string, minutes: number) {
  await getRidePreferences(userId);
  if (minutes <= 0) {
    await query(
      `UPDATE ride_preferences SET alert_snoozed_until = NULL, updated_at = NOW() WHERE user_id = $1`,
      [userId]
    );
  } else {
    const safeMinutes = Math.min(240, Math.round(minutes));
    await query(
      `UPDATE ride_preferences
       SET alert_snoozed_until = NOW() + ($1::text || ' minutes')::interval,
           alert_snooze_minutes = $2,
           updated_at = NOW()
       WHERE user_id = $3`,
      [String(safeMinutes), safeMinutes, userId]
    );
  }
  return getRidePreferences(userId);
}

export async function recordNotificationDelivery(
  userId: string,
  input: {
    opportunityId?: string;
    platformSlug: string;
    deliveryChannel?: string;
    deliveryStatus:
      | 'delivered'
      | 'suppressed_quiet_hours'
      | 'suppressed_snoozed'
      | 'suppressed_score'
      | 'suppressed_permission'
      | 'cancelled_assistant_off'
      | 'failed';
    suppressionReason?: string;
    processingLatencyMs?: number;
  }
) {
  if (input.opportunityId) {
    const oppCheck = await query<{ id: string }>(
      `SELECT id FROM ride_opportunities WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [input.opportunityId, userId]
    );
    if (oppCheck.rows.length === 0) {
      throw new AppError('Ride opportunity not found for this account.', 404, 'OPPORTUNITY_NOT_FOUND');
    }
  }

  const res = await query<{ id: string; created_at: Date }>(
    `INSERT INTO notification_delivery_logs
      (user_id, opportunity_id, platform_slug, delivery_channel, delivery_status, suppression_reason, processing_latency_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, created_at`,
    [
      userId,
      input.opportunityId ?? null,
      input.platformSlug.trim().toLowerCase(),
      input.deliveryChannel ?? 'android_notification',
      input.deliveryStatus,
      input.suppressionReason ?? null,
      input.processingLatencyMs ?? null,
    ]
  );

  return {
    id: res.rows[0].id,
    deliveryStatus: input.deliveryStatus,
    createdAt: new Date(res.rows[0].created_at).toISOString(),
  };
}

export async function getPlatformHealthOverview() {
  const capabilities = getPlatformCapabilityRegistry();
  const dbRes = await query<{
    platform_slug: string;
    parser_version: string;
    parser_status: string;
    successful_parse_count: number;
    failed_parse_count: number;
    unsupported_format_count: number;
    last_observed_at: Date | null;
    last_diagnostic_at: Date;
  }>(
    `SELECT platform_slug, parser_version, parser_status, successful_parse_count,
            failed_parse_count, unsupported_format_count, last_observed_at, last_diagnostic_at
     FROM platform_health_metrics`
  );
  const bySlug = new Map(dbRes.rows.map((r) => [r.platform_slug, r]));

  return {
    capabilities: capabilities.map((cap) => {
      const m = bySlug.get(cap.platformSlug);
      return {
        ...cap,
        parserVersion: m?.parser_version ?? cap.parserVersion,
        parserStatus: m?.parser_status ?? cap.parserStatus,
        successfulParseCount: Number(m?.successful_parse_count ?? 0),
        failedParseCount: Number(m?.failed_parse_count ?? 0),
        unsupportedFormatCount: Number(m?.unsupported_format_count ?? 0),
        lastObservedAt: m?.last_observed_at ? new Date(m.last_observed_at).toISOString() : null,
        lastDiagnosticAt: m?.last_diagnostic_at ? new Date(m.last_diagnostic_at).toISOString() : null,
      };
    }),
    authorizedAutoAcceptanceAvailable: false,
  };
}

export async function getOperationalDiagnosticsExport(userId: string) {
  const [prefs, smartDiag, deliveryRes, health] = await Promise.all([
    getRidePreferences(userId),
    getDriverSmartDiagnostics(userId),
    query<{ delivery_status: string; processing_latency_ms: number | null; created_at: Date }>(
      `SELECT delivery_status, processing_latency_ms, created_at
       FROM notification_delivery_logs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [userId]
    ),
    getPlatformHealthOverview(),
  ]);

  const byDeliveryStatus: Record<string, number> = {};
  let latencySum = 0;
  let latencyCount = 0;
  for (const row of deliveryRes.rows) {
    byDeliveryStatus[row.delivery_status] = (byDeliveryStatus[row.delivery_status] ?? 0) + 1;
    if (row.processing_latency_ms !== null && row.processing_latency_ms !== undefined) {
      latencySum += Number(row.processing_latency_ms);
      latencyCount += 1;
    }
  }

  return {
    exportedAt: new Date().toISOString(),
    redactionApplied: true,
    redactionNotice:
      'Phone numbers, raw notification text, vehicle plates, and exact pickup/destination addresses are excluded from diagnostic exports.',
    preferencesSnapshot: {
      minimumFareInr: prefs.minimumFareInr,
      maximumFareInr: prefs.maximumFareInr,
      fareComparisonMethod: prefs.fareComparisonMethod,
      minimumOpportunityScore: prefs.minimumOpportunityScore,
      locationFilterEnabled: prefs.locationFilterEnabled,
      quietHoursEnabled: prefs.quietHoursEnabled,
      alertSnoozeMinutes: prefs.alertSnoozeMinutes,
      lockscreenPrivacyMode: prefs.lockscreenPrivacyMode,
      diagnosticModeEnabled: prefs.diagnosticModeEnabled,
    },
    smartDetection: smartDiag,
    notificationDelivery: {
      sampleCount: deliveryRes.rows.length,
      byStatus: byDeliveryStatus,
      averageLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
    },
    platformCapabilities: health.capabilities,
  };
}
