import { query, withTransaction } from '../config/database';
import { AppError } from '../utils/errors';
import {
  computeNotificationDedupeKey,
  evaluateFareThreshold,
  evaluateRouteMatch,
  extractFareFromNotificationText,
  extractRouteLocations,
  FareComparisonMethod,
  identifyPlatform,
  isNonRideNotification,
  NotificationParsingStatus,
  validateNotificationTimestamp,
} from '../utils/fareFilter';
import { getIstAnalyticsWindows, istDateEndUtc, istDateStartUtc, toIstDateString } from '../utils/istTime';
import { getPlatformCapabilityRegistry } from '../integrations/authorizedPlatformBoundary';

export type RideActivityStatus =
  | 'eligible_alerted'
  | 'filtered_below_min'
  | 'opened_in_app'
  | 'driver_marked_completed'
  | 'driver_dismissed';

export async function getRidePreferences(userId: string) {
  await query(
    `INSERT INTO ride_preferences (user_id, minimum_fare_inr, assistant_active, floating_overlay_enabled)
     VALUES ($1, 200, FALSE, FALSE)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );

  const res = await query<{
    minimum_fare_inr: number;
    fare_comparison_method: FareComparisonMethod;
    notification_delay_seconds: number;
    location_filter_enabled: boolean;
    from_location: string | null;
    to_location: string | null;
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
    `SELECT minimum_fare_inr, fare_comparison_method, notification_delay_seconds,
            location_filter_enabled, from_location, to_location,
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
    fareComparisonMethod: (row.fare_comparison_method ?? 'gte') as FareComparisonMethod,
    notificationDelaySeconds: Number(row.notification_delay_seconds ?? 1),
    locationFilterEnabled: Boolean(row.location_filter_enabled),
    fromLocation: row.from_location ?? null,
    toLocation: row.to_location ?? null,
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
    fareComparisonMethod?: FareComparisonMethod;
    notificationDelaySeconds?: number;
    locationFilterEnabled?: boolean;
    fromLocation?: string | null;
    toLocation?: string | null;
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
    fareComparisonMethod: updates.fareComparisonMethod ?? current.fareComparisonMethod,
    notificationDelaySeconds: updates.notificationDelaySeconds ?? current.notificationDelaySeconds,
    locationFilterEnabled: updates.locationFilterEnabled ?? current.locationFilterEnabled,
    fromLocation: updates.fromLocation !== undefined ? updates.fromLocation : current.fromLocation,
    toLocation: updates.toLocation !== undefined ? updates.toLocation : current.toLocation,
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

  await query(
    `UPDATE ride_preferences
     SET minimum_fare_inr = $1,
         fare_comparison_method = $2,
         notification_delay_seconds = $3,
         location_filter_enabled = $4,
         from_location = $5,
         to_location = $6,
         filter_configured = $7,
         assistant_active = $8,
         floating_overlay_enabled = $9,
         sound_alerts_enabled = $10,
         vibration_alerts_enabled = $11,
         quiet_hours_enabled = $12,
         quiet_hours_start = $13,
         quiet_hours_end = $14,
         alert_snoozed_until = $15,
         alert_snooze_minutes = $16,
         lockscreen_privacy_mode = $17,
         diagnostic_mode_enabled = $18,
         theme_mode = $19,
         updated_at = NOW()
     WHERE user_id = $20`,
    [
      next.minimumFareInr,
      next.fareComparisonMethod,
      next.notificationDelaySeconds,
      next.locationFilterEnabled,
      next.fromLocation,
      next.toLocation,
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

  // 2. Identify platform and evaluate against the driver's minimum-fare filter.
  const identified = identifyPlatform({
    packageName: input.packageName,
    platformSlug: input.platformSlug,
    platformName: input.platformName,
  });

  const resolvedSlug = identified?.slug ?? input.platformSlug ?? null;
  const resolvedPlatformName = identified?.name ?? input.platformName ?? 'Unknown Ride App';

  const prefs = await getRidePreferences(userId);

  const rawTitle = input.rawTitle ?? null;
  const rawBody = input.rawBody ?? null;
  const combinedText = [rawTitle, rawBody].filter(Boolean).join('\n') || null;

  // Fare: trust the device's parsed value when present, else parse the permitted notification text.
  let detectedFareInr: number | null = null;
  let parsingStatus: NotificationParsingStatus = 'valid_ride_opportunity';
  if (typeof input.detectedFareInr === 'number' && Number.isFinite(input.detectedFareInr)) {
    detectedFareInr = input.detectedFareInr;
  } else if (isNonRideNotification(rawTitle ?? undefined, rawBody ?? undefined)) {
    parsingStatus = 'promotional_notification';
  } else {
    const extracted = extractFareFromNotificationText(rawTitle ?? undefined, rawBody ?? undefined);
    if (extracted.valid && extracted.fareInr !== null) {
      detectedFareInr = extracted.fareInr;
    } else {
      parsingStatus = extracted.reason === 'INVALID_FARE_VALUE' ? 'invalid_fare' : 'incomplete_notification';
    }
  }

  const fareEval = evaluateFareThreshold(detectedFareInr, prefs.minimumFareInr, prefs.fareComparisonMethod);

  if (!fareEval.valid || fareEval.detectedFareInr === null || fareEval.detectedFarePaise === null || fareEval.detectedFarePaise === undefined) {
    return {
      accepted: false,
      duplicate: false,
      reason:
        parsingStatus === 'promotional_notification'
          ? 'NON_RIDE_PROMO_OR_SUMMARY_NOTIFICATION'
          : parsingStatus === 'invalid_fare'
            ? 'INVALID_FARE_VALUE'
            : 'NO_VALID_FARE_FOUND',
      platformName: resolvedPlatformName,
      platformSlug: resolvedSlug,
      isEligible: false,
      shouldAlertDriver: false,
      appliedComparisonMethod: prefs.fareComparisonMethod,
      routeMatchStatus: 'not_applicable' as const,
      notificationDelaySeconds: prefs.notificationDelaySeconds,
      parsingStatus,
    };
  }

  const detectedFarePaise = fareEval.detectedFarePaise;
  const normalizedFareInr = fareEval.detectedFareInr;

  // Route/location filter (optional).
  const extractedRoute = extractRouteLocations(rawTitle, rawBody);
  const normalizedPickup = input.pickupInfo?.trim() || extractedRoute.pickupLocation;
  const normalizedDrop = input.dropInfo?.trim() || extractedRoute.destinationLocation;
  const routeMatch = evaluateRouteMatch({
    locationFilterEnabled: prefs.locationFilterEnabled,
    fromLocation: prefs.fromLocation,
    toLocation: prefs.toLocation,
    pickupInfo: normalizedPickup,
    dropInfo: normalizedDrop,
    rawText: combinedText,
  });

  const finalEligible = fareEval.isEligible && routeMatch.passes;

  const dedupeKey =
    input.dedupeKey ??
    computeNotificationDedupeKey({
      platformKey: resolvedSlug ?? resolvedPlatformName,
      detectedFareInr: normalizedFareInr,
      pickupInfo: normalizedPickup,
      timestampMs: tsCheck.timestamp.getTime(),
    });

  try {
    return await withTransaction(async (client) => {
    // Duplicate notification detection
    const dupRes = await client.query<{ id: string; is_eligible: boolean }>(
      `SELECT id, is_eligible FROM ride_notifications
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
        detectedFareInr: normalizedFareInr,
        detectedFarePaise,
        appliedMinimumFareInr: prefs.minimumFareInr,
        isEligible: dupRes.rows[0].is_eligible,
        shouldAlertDriver: false,
        reason: 'DUPLICATE_NOTIFICATION_SUPPRESSED',
      };
    }

    let platformId: string | null = null;
    if (resolvedSlug) {
      const pRes = await client.query<{ id: string }>(
        'SELECT id FROM supported_platforms WHERE slug = $1 LIMIT 1',
        [resolvedSlug]
      );
      platformId = pRes.rows[0]?.id ?? null;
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
         raw_title, notification_timestamp, parsing_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
       RETURNING id, received_at`,
      [
        userId,
        platformId,
        resolvedPlatformName,
        input.sourceType ?? 'notification_listener',
        dedupeKey,
        normalizedFareInr,
        detectedFarePaise,
        prefs.minimumFareInr,
        prefs.fareComparisonMethod,
        routeMatch.status,
        finalEligible,
        normalizedPickup,
        normalizedDrop,
        input.estimatedDistanceKm ?? null,
        input.estimatedDurationMin ?? null,
        null, // Privacy-minimized: never store raw notification titles/text unnecessarily
        tsCheck.timestamp,
        parsingStatus,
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
        normalizedFareInr,
        activityStatus,
        normalizedPickup,
        normalizedDrop,
        input.estimatedDistanceKm ?? null,
        input.estimatedDurationMin ?? null,
        istDateStr,
        tsCheck.timestamp,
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
          `Eligible Ride: ₹${normalizedFareInr} on ${resolvedPlatformName}`,
          `Fare meets your minimum. Review and accept manually in ${resolvedPlatformName}.`,
          JSON.stringify({
            activityId: actRes.rows[0].id,
            farePaise: detectedFarePaise,
          }),
        ]
      );
    }

    return {
      accepted: true,
      duplicate: false,
      notificationId: notifRes.rows[0].id,
      activityId: actRes.rows[0].id,
      platformName: resolvedPlatformName,
      platformSlug: resolvedSlug,
      detectedFareInr: normalizedFareInr,
      detectedFarePaise,
      pickupInfo: normalizedPickup,
      dropInfo: normalizedDrop,
      parsingStatus,
      appliedMinimumFareInr: prefs.minimumFareInr,
      appliedComparisonMethod: prefs.fareComparisonMethod,
      routeMatchStatus: routeMatch.status,
      notificationDelaySeconds: prefs.notificationDelaySeconds,
      isEligible: finalEligible,
      shouldAlertDriver: finalEligible && !late,
      deliveredLate: late,
      status: activityStatus,
      activityDateIst: istDateStr,
      receivedAt: new Date(notifRes.rows[0].received_at).toISOString(),
    };
  }, { userId, role: 'driver' });
  } catch (err) {
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505') {
      const existingDup = await query<{ id: string; is_eligible: boolean }>(
        `SELECT id, is_eligible FROM ride_notifications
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
          detectedFareInr: normalizedFareInr,
          detectedFarePaise,
          appliedMinimumFareInr: prefs.minimumFareInr,
          isEligible: existingDup.rows[0].is_eligible,
          shouldAlertDriver: false,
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
    platformSlug: string;
    deliveryChannel?: string;
    deliveryStatus:
      | 'delivered'
      | 'suppressed_quiet_hours'
      | 'suppressed_snoozed'
      | 'suppressed_permission'
      | 'cancelled_assistant_off'
      | 'failed';
    suppressionReason?: string;
    processingLatencyMs?: number;
  }
) {
  const res = await query<{ id: string; created_at: Date }>(
    `INSERT INTO notification_delivery_logs
      (user_id, platform_slug, delivery_channel, delivery_status, suppression_reason, processing_latency_ms)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, created_at`,
    [
      userId,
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
  const [prefs, deliveryRes, health] = await Promise.all([
    getRidePreferences(userId),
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
      fareComparisonMethod: prefs.fareComparisonMethod,
      locationFilterEnabled: prefs.locationFilterEnabled,
      quietHoursEnabled: prefs.quietHoursEnabled,
      alertSnoozeMinutes: prefs.alertSnoozeMinutes,
      lockscreenPrivacyMode: prefs.lockscreenPrivacyMode,
      diagnosticModeEnabled: prefs.diagnosticModeEnabled,
    },
    notificationDelivery: {
      sampleCount: deliveryRes.rows.length,
      byStatus: byDeliveryStatus,
      averageLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
    },
    platformCapabilities: health.capabilities,
  };
}
