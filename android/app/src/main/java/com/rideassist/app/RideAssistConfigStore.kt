package com.rideassist.app

import android.content.Context
import android.os.SystemClock
import android.provider.Settings

data class EntitlementSnapshot(
    val version: Int = 2,
    val algorithm: String = "ES256",
    val leaseId: String = "",
    val userId: String = "",
    val subscriptionId: String? = null,
    val hasAccess: Boolean,
    val issuedAtMs: Long = 0L,
    val serverNowMs: Long = 0L,
    val expiresAtMs: Long = 0L,
    val issuedElapsedMs: Long,
    val remainingSeconds: Long,
    val maxOfflineGraceSeconds: Long,
    val bootCount: Int,
    val planCode: String,
    val status: String,
    val serverSignature: String,
    val localIntegrityTag: String
)

data class DiagnosticSummary(
    val validCount: Int,
    val incompleteCount: Int,
    val unsupportedCount: Int,
    val promotionalCount: Int,
    val invalidFareCount: Int,
    val duplicateCount: Int,
    val lastStatus: String?,
    val lastPlatformSlug: String?,
    val lastTimestampMs: Long
)

object RideAssistConfigStore {
    private const val PREFS = "rideassist_companion_config"
    private const val KEY_MIN_FARE = "minimum_fare_inr"
    private const val KEY_MAX_FARE = "maximum_fare_inr"
    private const val KEY_COMPARISON_METHOD = "fare_comparison_method"
    private const val KEY_NOTIFICATION_DELAY = "notification_delay_seconds"
    private const val KEY_LOCATION_FILTER_ENABLED = "location_filter_enabled"
    private const val KEY_FROM_LOCATION = "from_location"
    private const val KEY_TO_LOCATION = "to_location"
    private const val KEY_MIN_FARE_PER_KM = "min_fare_per_km_inr"
    private const val KEY_MAX_DISTANCE_KM = "max_distance_km"
    private const val KEY_MAX_PICKUP_DISTANCE_KM = "max_pickup_distance_km"
    private const val KEY_MIN_TRIP_DISTANCE_KM = "min_trip_distance_km"
    private const val KEY_MIN_EARNINGS_PER_HOUR = "min_earnings_per_hour_inr"
    private const val KEY_A11Y_STANDARD = "a11y_standard_count"
    private const val KEY_A11Y_CUSTOM = "a11y_custom_count"
    private const val KEY_A11Y_PROTECTED = "a11y_protected_count"
    private const val KEY_A11Y_CONNECTED = "a11y_connected"
    private const val KEY_A11Y_LAST_CHANGE_TS = "a11y_last_change_ts"
    private const val KEY_PREFERRED_RIDE_CATEGORIES = "preferred_ride_categories"
    private const val KEY_MAX_DURATION_MIN = "max_duration_min"
    private const val KEY_MIN_OPP_SCORE = "min_opportunity_score"
    private const val KEY_FILTER_CONFIGURED = "filter_configured"
    private const val KEY_ASSISTANT_ACTIVE = "assistant_active"
    private const val KEY_FLOATING_ENABLED = "floating_overlay_enabled"
    private const val KEY_ENABLED_PACKAGES = "enabled_packages"
    private const val KEY_SOUND_ENABLED = "sound_alerts_enabled"
    private const val KEY_VIBRATION_ENABLED = "vibration_alerts_enabled"
    private const val KEY_QUIET_HOURS_ENABLED = "quiet_hours_enabled"
    private const val KEY_QUIET_HOURS_START = "quiet_hours_start"
    private const val KEY_QUIET_HOURS_END = "quiet_hours_end"
    private const val KEY_ALERT_SNOOZED_UNTIL = "alert_snoozed_until_ms"
    private const val KEY_ALERT_SNOOZE_MINUTES = "alert_snooze_minutes"
    private const val KEY_LOCKSCREEN_PRIVACY = "lockscreen_privacy_mode"
    private const val KEY_DIAGNOSTIC_MODE = "diagnostic_mode_enabled"
    private const val KEY_DELIVERY_DELIVERED = "delivery_delivered_count"
    private const val KEY_DELIVERY_SUPPRESSED = "delivery_suppressed_count"
    private const val KEY_DELIVERY_LAST_STATUS = "delivery_last_status"
    private const val KEY_ACTIVE_USER_ID = "active_driver_user_id"
    private const val KEY_OVERLAY_X = "overlay_pos_x"
    private const val KEY_OVERLAY_Y = "overlay_pos_y"
    private const val KEY_DIAG_VALID = "diag_valid_count"
    private const val KEY_DIAG_INCOMPLETE = "diag_incomplete_count"
    private const val KEY_DIAG_UNSUPPORTED = "diag_unsupported_count"
    private const val KEY_DIAG_PROMO = "diag_promo_count"
    private const val KEY_DIAG_INVALID_FARE = "diag_invalid_fare_count"
    private const val KEY_DIAG_DUPLICATE = "diag_duplicate_count"
    private const val KEY_DIAG_LAST_STATUS = "diag_last_status"
    private const val KEY_DIAG_LAST_PLATFORM = "diag_last_platform"
    private const val KEY_DIAG_LAST_TS = "diag_last_ts"

    private const val KEY_AUTO_ACCEPT_AUTHORIZED = "auto_accept_authorized"
    private const val KEY_VOICE_ANNOUNCEMENTS = "voice_announcements_enabled"
    private const val KEY_VOICE_CONFIRMATION = "voice_confirmation_enabled"
    private const val KEY_ACCESSIBILITY_CONSENT = "accessibility_consent_accepted"
    private const val KEY_EMERGENCY_STOPPED = "emergency_stopped"
    private const val KEY_FIRST_RUN_AT_MS = "first_run_at_ms"
    private const val FIRST_24_HOURS_MS = 24L * 60L * 60L * 1000L

    private const val KEY_ENT_VERSION = "ent_version"
    private const val KEY_ENT_ALGO = "ent_algo"
    private const val KEY_ENT_LEASE_ID = "ent_lease_id"
    private const val KEY_ENT_USER_ID = "ent_user_id"
    private const val KEY_ENT_SUB_ID = "ent_sub_id"
    private const val KEY_ENT_ACCESS = "ent_has_access"
    private const val KEY_ENT_ISSUED_AT = "ent_issued_at_ms"
    private const val KEY_ENT_SERVER_NOW = "ent_server_now_ms"
    private const val KEY_ENT_EXPIRES_AT = "ent_expires_at_ms"
    private const val KEY_ENT_ISSUED_ELAPSED = "ent_issued_elapsed_ms"
    private const val KEY_ENT_REMAINING = "ent_remaining_sec"
    private const val KEY_ENT_GRACE = "ent_grace_sec"
    private const val KEY_ENT_BOOT_COUNT = "ent_boot_count"
    private const val KEY_ENT_PLAN = "ent_plan_code"
    private const val KEY_ENT_STATUS = "ent_status"
    private const val KEY_ENT_SERVER_SIG = "ent_server_sig"
    private const val KEY_ENT_LOCAL_TAG = "ent_local_integrity_tag"

    private const val MAX_ALLOWED_OFFLINE_GRACE_SECONDS = 7200L
    private const val MAX_ALLOWED_REMAINING_SECONDS = 366L * 24L * 3600L

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun getMinimumFare(context: Context): Int = prefs(context).getInt(KEY_MIN_FARE, 300)
    fun getMaximumFare(context: Context): Int? {
        val v = prefs(context).getInt(KEY_MAX_FARE, 0)
        return if (v > 0) v else null
    }
    fun getMinimumFarePerKm(context: Context): Double? {
        val v = prefs(context).getFloat(KEY_MIN_FARE_PER_KM, 0f).toDouble()
        return if (v > 0.0) v else null
    }
    fun getMaxPickupDistanceKm(context: Context): Double? {
        val v = prefs(context).getFloat(KEY_MAX_PICKUP_DISTANCE_KM, 0f).toDouble()
        return if (v > 0.0) v else null
    }

    fun setMaxPickupDistanceKm(context: Context, km: Double?) {
        val safe = km?.takeIf { it.isFinite() && it > 0.0 }?.coerceAtMost(50.0) ?: 0.0
        prefs(context).edit().putFloat(KEY_MAX_PICKUP_DISTANCE_KM, safe.toFloat()).apply()
    }

    /** The one place both detection paths (notifications and screen) read the driver's filters from. */
    fun buildSmartFilterConfig(context: Context): SmartFilterConfig = SmartFilterConfig(
        minimumFareInr = getMinimumFare(context),
        maximumFareInr = getMaximumFare(context),
        fareComparisonMethod = getComparisonMethod(context),
        locationFilterEnabled = isLocationFilterEnabled(context),
        fromLocation = getFromLocation(context),
        toLocation = getToLocation(context),
        minimumFarePerKmInr = getMinimumFarePerKm(context),
        maxDistanceKm = getMaxDistanceKm(context),
        maxDurationMin = getMaxDurationMin(context),
        maxPickupDistanceKm = getMaxPickupDistanceKm(context),
        minTripDistanceKm = getMinTripDistanceKm(context),
        preferredRideCategories = getPreferredRideCategories(context),
        minEarningsPerHourInr = getMinEarningsPerHour(context),
        minimumOpportunityScore = getMinimumOpportunityScore(context)
    )

    fun recordAccessibilityScreen(context: Context, type: ScreenInspectionType) {
        val p = prefs(context)
        val key = when (type) {
            ScreenInspectionType.STANDARD_ACCESSIBLE -> KEY_A11Y_STANDARD
            ScreenInspectionType.CUSTOM_RENDERED -> KEY_A11Y_CUSTOM
            ScreenInspectionType.PROTECTED_OR_EMPTY -> KEY_A11Y_PROTECTED
            else -> return
        }
        p.edit().putInt(key, p.getInt(key, 0) + 1).apply()
    }

    fun getAccessibilityCoverage(context: Context): AccessibilityCoverageTally {
        val p = prefs(context)
        return AccessibilityCoverageTally(
            standard = p.getInt(KEY_A11Y_STANDARD, 0),
            custom = p.getInt(KEY_A11Y_CUSTOM, 0),
            protectedOrEmpty = p.getInt(KEY_A11Y_PROTECTED, 0)
        )
    }

    fun setAccessibilityConnected(context: Context, connected: Boolean, nowMs: Long = System.currentTimeMillis()) {
        prefs(context).edit()
            .putBoolean(KEY_A11Y_CONNECTED, connected)
            .putLong(KEY_A11Y_LAST_CHANGE_TS, nowMs)
            .apply()
    }

    fun isAccessibilityConnected(context: Context): Boolean = prefs(context).getBoolean(KEY_A11Y_CONNECTED, false)

    fun getAccessibilityLastChangeMs(context: Context): Long = prefs(context).getLong(KEY_A11Y_LAST_CHANGE_TS, 0L)

    fun getMinEarningsPerHour(context: Context): Double? {
        val v = prefs(context).getFloat(KEY_MIN_EARNINGS_PER_HOUR, 0f).toDouble()
        return if (v > 0.0) v else null
    }

    fun setMinEarningsPerHour(context: Context, inr: Double?) {
        val safe = inr?.takeIf { it.isFinite() && it > 0.0 }?.coerceAtMost(10_000.0) ?: 0.0
        prefs(context).edit().putFloat(KEY_MIN_EARNINGS_PER_HOUR, safe.toFloat()).apply()
    }

    fun getMinTripDistanceKm(context: Context): Double? {
        val v = prefs(context).getFloat(KEY_MIN_TRIP_DISTANCE_KM, 0f).toDouble()
        return if (v > 0.0) v else null
    }

    fun setMinTripDistanceKm(context: Context, km: Double?) {
        val safe = km?.takeIf { it.isFinite() && it > 0.0 }?.coerceAtMost(500.0) ?: 0.0
        prefs(context).edit().putFloat(KEY_MIN_TRIP_DISTANCE_KM, safe.toFloat()).apply()
    }

    fun getPreferredRideCategories(context: Context): Set<String> =
        (prefs(context).getString(KEY_PREFERRED_RIDE_CATEGORIES, "") ?: "")
            .split(',').map { it.trim().lowercase() }.filter { it in RideAssistFareParser.RIDE_CATEGORIES }.toSet()

    fun setPreferredRideCategories(context: Context, categories: Collection<String>) {
        val clean = categories.map { it.trim().lowercase() }.filter { it in RideAssistFareParser.RIDE_CATEGORIES }.distinct()
        prefs(context).edit().putString(KEY_PREFERRED_RIDE_CATEGORIES, clean.joinToString(",")).apply()
    }

    fun getMaxDistanceKm(context: Context): Double? {
        val v = prefs(context).getFloat(KEY_MAX_DISTANCE_KM, 0f).toDouble()
        return if (v > 0.0) v else null
    }
    fun getMaxDurationMin(context: Context): Int? {
        val v = prefs(context).getInt(KEY_MAX_DURATION_MIN, 0)
        return if (v > 0) v else null
    }
    fun getMinimumOpportunityScore(context: Context): Int =
        prefs(context).getInt(KEY_MIN_OPP_SCORE, 0).coerceIn(0, 100)
    fun getComparisonMethod(context: Context): String = prefs(context).getString(KEY_COMPARISON_METHOD, "gte") ?: "gte"
    fun getNotificationDelaySeconds(context: Context): Int =
        prefs(context).getInt(KEY_NOTIFICATION_DELAY, 1).coerceIn(1, 5)
    fun isLocationFilterEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_LOCATION_FILTER_ENABLED, false)
    fun getFromLocation(context: Context): String? = prefs(context).getString(KEY_FROM_LOCATION, null)
    fun getToLocation(context: Context): String? = prefs(context).getString(KEY_TO_LOCATION, null)
    fun isFilterConfigured(context: Context): Boolean = prefs(context).getBoolean(KEY_FILTER_CONFIGURED, false)
    fun isAssistantActive(context: Context): Boolean = prefs(context).getBoolean(KEY_ASSISTANT_ACTIVE, false)
    fun isFloatingEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_FLOATING_ENABLED, false)
    fun isSoundEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_SOUND_ENABLED, true)
    fun isVibrationEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_VIBRATION_ENABLED, true)
    fun isQuietHoursEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_QUIET_HOURS_ENABLED, false)
    fun getQuietHoursStart(context: Context): String? = prefs(context).getString(KEY_QUIET_HOURS_START, null)
    fun getQuietHoursEnd(context: Context): String? = prefs(context).getString(KEY_QUIET_HOURS_END, null)
    fun getAlertSnoozeMinutes(context: Context): Int = prefs(context).getInt(KEY_ALERT_SNOOZE_MINUTES, 15).coerceIn(1, 240)
    fun getAlertSnoozedUntilMs(context: Context): Long = prefs(context).getLong(KEY_ALERT_SNOOZED_UNTIL, 0L)
    fun isLockscreenPrivacyEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_LOCKSCREEN_PRIVACY, true)
    fun isDiagnosticModeEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_DIAGNOSTIC_MODE, false)
    fun getActiveUserId(context: Context): String? = prefs(context).getString(KEY_ACTIVE_USER_ID, null)
    fun isAutoAcceptAuthorized(context: Context): Boolean = prefs(context).getBoolean(KEY_AUTO_ACCEPT_AUTHORIZED, false)
    fun isVoiceAnnouncementsEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_VOICE_ANNOUNCEMENTS, true)
    fun isVoiceConfirmationEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_VOICE_CONFIRMATION, false)
    fun isAccessibilityConsentAccepted(context: Context): Boolean = prefs(context).getBoolean(KEY_ACCESSIBILITY_CONSENT, false)
    fun isEmergencyStopped(context: Context): Boolean = prefs(context).getBoolean(KEY_EMERGENCY_STOPPED, false)

    fun setAutoAcceptAuthorized(context: Context, authorized: Boolean) {
        prefs(context).edit().putBoolean(KEY_AUTO_ACCEPT_AUTHORIZED, authorized).apply()
    }

    fun setVoiceAnnouncementsEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_VOICE_ANNOUNCEMENTS, enabled).apply()
    }

    fun setVoiceConfirmationEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_VOICE_CONFIRMATION, enabled).apply()
    }

    fun setAccessibilityConsentAccepted(context: Context, accepted: Boolean) {
        prefs(context).edit().putBoolean(KEY_ACCESSIBILITY_CONSENT, accepted).apply()
    }

    fun setEmergencyStopped(context: Context, stopped: Boolean) {
        prefs(context).edit().putBoolean(KEY_EMERGENCY_STOPPED, stopped).apply()
    }

    fun isAlertsSnoozed(context: Context, nowMs: Long = System.currentTimeMillis()): Boolean {
        val until = getAlertSnoozedUntilMs(context)
        return until > nowMs
    }

    fun snoozeAlerts(context: Context, minutes: Int, nowMs: Long = System.currentTimeMillis()): Long {
        if (minutes <= 0) {
            clearSnooze(context)
            return 0L
        }
        val clamped = minutes.coerceIn(1, 240)
        val untilMs = nowMs + clamped * 60_000L
        prefs(context).edit()
            .putInt(KEY_ALERT_SNOOZE_MINUTES, clamped)
            .putLong(KEY_ALERT_SNOOZED_UNTIL, untilMs)
            .apply()
        return untilMs
    }

    fun clearSnooze(context: Context) {
        prefs(context).edit().remove(KEY_ALERT_SNOOZED_UNTIL).apply()
    }

    fun isWithinQuietHours(
        context: Context,
        currentMinuteOfDay: Int = java.util.Calendar.getInstance().let {
            it.get(java.util.Calendar.HOUR_OF_DAY) * 60 + it.get(java.util.Calendar.MINUTE)
        }
    ): Boolean {
        if (!isQuietHoursEnabled(context)) return false
        val startStr = getQuietHoursStart(context) ?: return false
        val endStr = getQuietHoursEnd(context) ?: return false
        val startMin = parseHhMmToMinutes(startStr) ?: return false
        val endMin = parseHhMmToMinutes(endStr) ?: return false
        if (startMin == endMin) return false
        return if (startMin < endMin) {
            currentMinuteOfDay in startMin until endMin
        } else {
            currentMinuteOfDay >= startMin || currentMinuteOfDay < endMin
        }
    }

    private fun parseHhMmToMinutes(value: String): Int? {
        val parts = value.trim().split(":")
        if (parts.size != 2) return null
        val h = parts[0].toIntOrNull() ?: return null
        val m = parts[1].toIntOrNull() ?: return null
        if (h !in 0..23 || m !in 0..59) return null
        return h * 60 + m
    }

    fun recordDeliveryDiagnostic(context: Context, status: String) {
        val p = prefs(context)
        val isDelivered = status == "delivered"
        val key = if (isDelivered) KEY_DELIVERY_DELIVERED else KEY_DELIVERY_SUPPRESSED
        p.edit()
            .putInt(key, p.getInt(key, 0) + 1)
            .putString(KEY_DELIVERY_LAST_STATUS, status.take(40))
            .apply()
    }

    fun getDeliveryDiagnostics(context: Context): Triple<Int, Int, String?> {
        val p = prefs(context)
        return Triple(
            p.getInt(KEY_DELIVERY_DELIVERED, 0),
            p.getInt(KEY_DELIVERY_SUPPRESSED, 0),
            p.getString(KEY_DELIVERY_LAST_STATUS, null)
        )
    }

    fun setActiveUserId(context: Context, userId: String?) {
        val prev = getActiveUserId(context)
        val editor = prefs(context).edit()
        if (userId.isNullOrBlank()) {
            editor.remove(KEY_ACTIVE_USER_ID)
        } else {
            editor.putString(KEY_ACTIVE_USER_ID, userId.trim())
        }
        editor.apply()
        // If switching accounts or signing out, wipe any prior entitlement lease immediately
        if (prev != userId?.trim()) {
            clearEntitlementLease(context)
        }
    }

    fun getEnabledPackages(context: Context): Set<String> {
        return prefs(context).getStringSet(
            KEY_ENABLED_PACKAGES,
            setOf("com.ubercab.driver", "com.rapido.rider", "in.juspay.nammayatripartner")
        ) ?: emptySet()
    }

    fun saveConfig(
        context: Context,
        minimumFareInr: Int,
        fareComparisonMethod: String,
        notificationDelaySeconds: Int,
        locationFilterEnabled: Boolean,
        fromLocation: String?,
        toLocation: String?,
        filterConfigured: Boolean,
        assistantActive: Boolean,
        floatingOverlayEnabled: Boolean,
        enabledPackages: Set<String>,
        soundAlertsEnabled: Boolean,
        vibrationAlertsEnabled: Boolean,
        maximumFareInr: Int? = null,
        minimumFarePerKmInr: Double? = null,
        maxDistanceKm: Double? = null,
        maxDurationMin: Int? = null,
        minimumOpportunityScore: Int = 0,
        quietHoursEnabled: Boolean = false,
        quietHoursStart: String? = null,
        quietHoursEnd: String? = null,
        alertSnoozeMinutes: Int = 15,
        lockscreenPrivacyMode: Boolean = true,
        diagnosticModeEnabled: Boolean = false,
        autoAcceptAuthorized: Boolean = false,
        voiceAnnouncementsEnabled: Boolean = true,
        voiceConfirmationEnabled: Boolean = false,
        accessibilityConsentAccepted: Boolean = false
    ) {
        prefs(context).edit()
            .putInt(KEY_MIN_FARE, minimumFareInr)
            .putInt(KEY_MAX_FARE, maximumFareInr ?: 0)
            .putString(KEY_COMPARISON_METHOD, fareComparisonMethod)
            .putInt(KEY_NOTIFICATION_DELAY, notificationDelaySeconds.coerceIn(1, 5))
            .putBoolean(KEY_LOCATION_FILTER_ENABLED, locationFilterEnabled)
            .putString(KEY_FROM_LOCATION, fromLocation?.takeIf { it.isNotBlank() })
            .putString(KEY_TO_LOCATION, toLocation?.takeIf { it.isNotBlank() })
            .putFloat(KEY_MIN_FARE_PER_KM, (minimumFarePerKmInr ?: 0.0).toFloat())
            .putFloat(KEY_MAX_DISTANCE_KM, (maxDistanceKm ?: 0.0).toFloat())
            .putInt(KEY_MAX_DURATION_MIN, maxDurationMin ?: 0)
            .putInt(KEY_MIN_OPP_SCORE, minimumOpportunityScore.coerceIn(0, 100))
            .putBoolean(KEY_FILTER_CONFIGURED, filterConfigured)
            .putBoolean(KEY_ASSISTANT_ACTIVE, assistantActive)
            .putBoolean(KEY_FLOATING_ENABLED, floatingOverlayEnabled)
            .putStringSet(KEY_ENABLED_PACKAGES, enabledPackages)
            .putBoolean(KEY_SOUND_ENABLED, soundAlertsEnabled)
            .putBoolean(KEY_VIBRATION_ENABLED, vibrationAlertsEnabled)
            .putBoolean(KEY_QUIET_HOURS_ENABLED, quietHoursEnabled)
            .putString(KEY_QUIET_HOURS_START, quietHoursStart)
            .putString(KEY_QUIET_HOURS_END, quietHoursEnd)
            .putInt(KEY_ALERT_SNOOZE_MINUTES, alertSnoozeMinutes.coerceIn(1, 240))
            .putBoolean(KEY_LOCKSCREEN_PRIVACY, lockscreenPrivacyMode)
            .putBoolean(KEY_DIAGNOSTIC_MODE, diagnosticModeEnabled)
            .putBoolean(KEY_AUTO_ACCEPT_AUTHORIZED, autoAcceptAuthorized)
            .putBoolean(KEY_VOICE_ANNOUNCEMENTS, voiceAnnouncementsEnabled)
            .putBoolean(KEY_VOICE_CONFIRMATION, voiceConfirmationEnabled)
            .putBoolean(KEY_ACCESSIBILITY_CONSENT, accessibilityConsentAccepted)
            .apply()
    }

    fun setMinimumFare(context: Context, minimumFareInr: Int) {
        prefs(context).edit()
            .putInt(KEY_MIN_FARE, minimumFareInr.coerceIn(1, 50000))
            .putBoolean(KEY_FILTER_CONFIGURED, true)
            .apply()
    }

    fun setAssistantActive(context: Context, active: Boolean) {
        prefs(context).edit().putBoolean(KEY_ASSISTANT_ACTIVE, active).apply()
        if (!active) {
            RideNotificationListenerService.cancelAllPendingAlerts()
        }
    }

    fun setFloatingEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_FLOATING_ENABLED, enabled).apply()
    }

    fun saveOverlayPosition(context: Context, x: Int, y: Int) {
        prefs(context).edit()
            .putInt(KEY_OVERLAY_X, x)
            .putInt(KEY_OVERLAY_Y, y)
            .apply()
    }

    fun getOverlayPositionX(context: Context, defaultX: Int): Int {
        val p = prefs(context)
        return if (p.contains(KEY_OVERLAY_X)) p.getInt(KEY_OVERLAY_X, defaultX) else defaultX
    }

    fun getOverlayPositionY(context: Context, defaultY: Int): Int {
        val p = prefs(context)
        return if (p.contains(KEY_OVERLAY_Y)) p.getInt(KEY_OVERLAY_Y, defaultY) else defaultY
    }

    /**
     * Records strictly sanitized diagnostic counters (zero raw notification text, names, phones, or PII).
     */
    fun recordDiagnosticEvent(
        context: Context,
        status: ParsingStatus,
        platformSlug: String,
        timestampMs: Long = System.currentTimeMillis()
    ) {
        val p = prefs(context)
        val countKey = when (status) {
            ParsingStatus.VALID_RIDE_OPPORTUNITY -> KEY_DIAG_VALID
            ParsingStatus.INCOMPLETE_NOTIFICATION -> KEY_DIAG_INCOMPLETE
            ParsingStatus.UNSUPPORTED_FORMAT -> KEY_DIAG_UNSUPPORTED
            ParsingStatus.PROMOTIONAL_NOTIFICATION -> KEY_DIAG_PROMO
            ParsingStatus.INVALID_FARE -> KEY_DIAG_INVALID_FARE
            ParsingStatus.DUPLICATE_NOTIFICATION -> KEY_DIAG_DUPLICATE
        }
        val nextCount = p.getInt(countKey, 0) + 1
        p.edit()
            .putInt(countKey, nextCount)
            .putString(KEY_DIAG_LAST_STATUS, status.wireValue)
            .putString(KEY_DIAG_LAST_PLATFORM, platformSlug.take(32))
            .putLong(KEY_DIAG_LAST_TS, timestampMs)
            .apply()
    }

    fun getDiagnosticSummary(context: Context): DiagnosticSummary {
        val p = prefs(context)
        return DiagnosticSummary(
            validCount = p.getInt(KEY_DIAG_VALID, 0),
            incompleteCount = p.getInt(KEY_DIAG_INCOMPLETE, 0),
            unsupportedCount = p.getInt(KEY_DIAG_UNSUPPORTED, 0),
            promotionalCount = p.getInt(KEY_DIAG_PROMO, 0),
            invalidFareCount = p.getInt(KEY_DIAG_INVALID_FARE, 0),
            duplicateCount = p.getInt(KEY_DIAG_DUPLICATE, 0),
            lastStatus = p.getString(KEY_DIAG_LAST_STATUS, null),
            lastPlatformSlug = p.getString(KEY_DIAG_LAST_PLATFORM, null),
            lastTimestampMs = p.getLong(KEY_DIAG_LAST_TS, 0L)
        )
    }

    /**
     * Exact canonical string signed by backend ECDSA P-256 private key (must match backend subscriptionService.ts).
     */
    fun canonicalServerLeaseString(
        version: Int,
        leaseId: String,
        userId: String,
        subscriptionId: String?,
        planCode: String,
        status: String,
        hasAccess: Boolean,
        issuedAtMs: Long,
        serverNowMs: Long,
        expiresAtMs: Long,
        remainingSeconds: Long,
        maxOfflineGraceSeconds: Long
    ): String {
        val sub = subscriptionId?.takeIf { it.isNotBlank() } ?: "none"
        val accessBit = if (hasAccess) "1" else "0"
        return "v$version|$leaseId|$userId|$sub|$planCode|$status|$accessBit|$issuedAtMs|$serverNowMs|$expiresAtMs|$remainingSeconds|$maxOfflineGraceSeconds"
    }

    fun localBindingString(
        leaseId: String,
        userId: String,
        issuedElapsedMs: Long,
        bootCount: Int,
        serverSignature: String
    ): String {
        return "bind|$leaseId|$userId|$issuedElapsedMs|$bootCount|$serverSignature"
    }

    private fun currentBootCount(context: Context): Int {
        return try {
            Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1)
        } catch (_: Exception) {
            -1
        }
    }

    /**
     * Verifies asymmetric ECDSA P-256 server signature & account binding BEFORE persisting lease.
     * Fails closed (clears entitlement and returns false) on any invalid/tampered/wrong-account lease.
     */
    fun saveVerifiedEntitlementLease(
        context: Context,
        version: Int,
        algorithm: String,
        leaseId: String,
        userId: String,
        subscriptionId: String?,
        planCode: String,
        status: String,
        hasAccess: Boolean,
        issuedAtMs: Long,
        serverNowMs: Long,
        expiresAtMs: Long,
        remainingSeconds: Long,
        maxOfflineGraceSeconds: Long,
        serverSignature: String,
        expectedUserId: String?,
        pinnedPublicKeySpkiBase64: String = BuildConfig.ENTITLEMENT_PUBLIC_KEY
    ): Boolean {
        val elapsed = SystemClock.elapsedRealtime()
        val bootCount = currentBootCount(context)
        if (bootCount < 0) {
            clearEntitlementLease(context)
            return false
        }

        val candidate = EntitlementSnapshot(
            version = version,
            algorithm = algorithm,
            leaseId = leaseId,
            userId = userId,
            subscriptionId = subscriptionId,
            hasAccess = hasAccess,
            issuedAtMs = issuedAtMs,
            serverNowMs = serverNowMs,
            expiresAtMs = expiresAtMs,
            issuedElapsedMs = elapsed,
            remainingSeconds = remainingSeconds,
            maxOfflineGraceSeconds = maxOfflineGraceSeconds,
            bootCount = bootCount,
            planCode = planCode,
            status = status,
            serverSignature = serverSignature,
            localIntegrityTag = ""
        )

        val valid = evaluateEntitlementSnapshot(
            snapshot = candidate,
            expectedUserId = expectedUserId,
            nowElapsedMs = elapsed,
            currentBootCount = bootCount,
            serverSignatureVerifier = { canonical, sig ->
                RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical, sig, pinnedPublicKeySpkiBase64)
            },
            localIntegrityVerifier = { _, _ -> true }
        )

        if (!valid) {
            clearEntitlementLease(context)
            return false
        }

        val bindingPayload = localBindingString(leaseId, userId, elapsed, bootCount, serverSignature)
        val localTag = RideAssistSecureKeyManager.signPayload(bindingPayload)
        if (localTag.isNullOrBlank()) {
            clearEntitlementLease(context)
            return false
        }

        prefs(context).edit()
            .putString(KEY_ACTIVE_USER_ID, userId)
            .putInt(KEY_ENT_VERSION, version)
            .putString(KEY_ENT_ALGO, algorithm)
            .putString(KEY_ENT_LEASE_ID, leaseId)
            .putString(KEY_ENT_USER_ID, userId)
            .putString(KEY_ENT_SUB_ID, subscriptionId)
            .putBoolean(KEY_ENT_ACCESS, hasAccess)
            .putLong(KEY_ENT_ISSUED_AT, issuedAtMs)
            .putLong(KEY_ENT_SERVER_NOW, serverNowMs)
            .putLong(KEY_ENT_EXPIRES_AT, expiresAtMs)
            .putLong(KEY_ENT_ISSUED_ELAPSED, elapsed)
            .putLong(KEY_ENT_REMAINING, remainingSeconds)
            .putLong(KEY_ENT_GRACE, maxOfflineGraceSeconds)
            .putInt(KEY_ENT_BOOT_COUNT, bootCount)
            .putString(KEY_ENT_PLAN, planCode)
            .putString(KEY_ENT_STATUS, status)
            .putString(KEY_ENT_SERVER_SIG, serverSignature)
            .putString(KEY_ENT_LOCAL_TAG, localTag)
            .apply()

        return true
    }

    fun clearEntitlementLease(context: Context) {
        EntitlementVerdictCache.invalidate()
        RideNotificationListenerService.cancelAllPendingAlerts()
        prefs(context).edit()
            .remove(KEY_ENT_VERSION)
            .remove(KEY_ENT_ALGO)
            .remove(KEY_ENT_LEASE_ID)
            .remove(KEY_ENT_USER_ID)
            .remove(KEY_ENT_SUB_ID)
            .remove(KEY_ENT_ACCESS)
            .remove(KEY_ENT_ISSUED_AT)
            .remove(KEY_ENT_SERVER_NOW)
            .remove(KEY_ENT_EXPIRES_AT)
            .remove(KEY_ENT_ISSUED_ELAPSED)
            .remove(KEY_ENT_REMAINING)
            .remove(KEY_ENT_GRACE)
            .remove(KEY_ENT_BOOT_COUNT)
            .remove(KEY_ENT_PLAN)
            .remove(KEY_ENT_STATUS)
            .remove(KEY_ENT_SERVER_SIG)
            .remove(KEY_ENT_LOCAL_TAG)
            .putBoolean(KEY_ASSISTANT_ACTIVE, false)
            .putBoolean(KEY_FLOATING_ENABLED, false)
            .apply()
    }

    /**
     * Pure testable server-signed + monotonic entitlement verifier.
     * Fails closed on invalid signature, tampered fields, wrong account, reboot, expired lease,
     * exceeded offline grace window, or clock anomaly.
     */
    fun evaluateEntitlementSnapshot(
        snapshot: EntitlementSnapshot?,
        expectedUserId: String?,
        nowElapsedMs: Long,
        currentBootCount: Int,
        serverSignatureVerifier: (canonicalPayload: String, serverSignature: String) -> Boolean,
        localIntegrityVerifier: (bindingPayload: String, localTag: String) -> Boolean
    ): Boolean {
        if (snapshot == null) return false
        if (snapshot.version != 2 || snapshot.algorithm != "ES256") return false
        if (snapshot.leaseId.isBlank() || snapshot.userId.isBlank() || snapshot.serverSignature.isBlank()) return false
        if (!snapshot.hasAccess) return false
        if (snapshot.status != "trial" && snapshot.status != "active") return false
        if (expectedUserId.isNullOrBlank() || snapshot.userId != expectedUserId) return false
        if (currentBootCount < 0 || snapshot.bootCount != currentBootCount) return false
        if (snapshot.expiresAtMs <= snapshot.serverNowMs) return false
        if (snapshot.remainingSeconds <= 0L || snapshot.remainingSeconds > MAX_ALLOWED_REMAINING_SECONDS) return false
        if (snapshot.maxOfflineGraceSeconds <= 0L || snapshot.maxOfflineGraceSeconds > MAX_ALLOWED_OFFLINE_GRACE_SECONDS) {
            return false
        }

        val canonical = canonicalServerLeaseString(
            version = snapshot.version,
            leaseId = snapshot.leaseId,
            userId = snapshot.userId,
            subscriptionId = snapshot.subscriptionId,
            planCode = snapshot.planCode,
            status = snapshot.status,
            hasAccess = snapshot.hasAccess,
            issuedAtMs = snapshot.issuedAtMs,
            serverNowMs = snapshot.serverNowMs,
            expiresAtMs = snapshot.expiresAtMs,
            remainingSeconds = snapshot.remainingSeconds,
            maxOfflineGraceSeconds = snapshot.maxOfflineGraceSeconds
        )
        if (!serverSignatureVerifier(canonical, snapshot.serverSignature)) return false

        val bindingPayload = localBindingString(
            leaseId = snapshot.leaseId,
            userId = snapshot.userId,
            issuedElapsedMs = snapshot.issuedElapsedMs,
            bootCount = snapshot.bootCount,
            serverSignature = snapshot.serverSignature
        )
        if (!localIntegrityVerifier(bindingPayload, snapshot.localIntegrityTag)) return false

        val elapsedDeltaMs = nowElapsedMs - snapshot.issuedElapsedMs
        if (elapsedDeltaMs < 0L) return false

        val elapsedSeconds = elapsedDeltaMs / 1000L
        if (elapsedSeconds > snapshot.maxOfflineGraceSeconds) return false
        return (snapshot.remainingSeconds - elapsedSeconds) > 0L
    }

    fun getFirstRunAtMs(context: Context): Long {
        val p = prefs(context)
        val existing = p.getLong(KEY_FIRST_RUN_AT_MS, 0L)
        if (existing > 0L) return existing
        val now = System.currentTimeMillis()
        p.edit().putLong(KEY_FIRST_RUN_AT_MS, now).apply()
        return now
    }

    fun isWithinFirst24Hours(context: Context, nowMs: Long = System.currentTimeMillis()): Boolean {
        val firstRun = getFirstRunAtMs(context)
        val elapsed = nowMs - firstRun
        return elapsed in 0L until FIRST_24_HOURS_MS
    }

    /**
     * hasValidEntitlement runs on every accessibility event and notification; ECDSA verification each time is
     * wasted CPU/battery. A positive verdict is reused for at most [EntitlementVerdictCache.MAX_REUSE_MS] and
     * never past the lease's own offline-grace/remaining deadline. Any change to the stored lease, user or
     * boot count changes the cache key, so a new or cleared lease is re-verified immediately.
     */
    internal object EntitlementVerdictCache {
        const val MAX_REUSE_MS = 30_000L
        @Volatile private var cachedKey: String? = null
        @Volatile private var validUntilElapsedMs: Long = 0L

        fun lookup(key: String, nowElapsedMs: Long): Boolean =
            key == cachedKey && nowElapsedMs < validUntilElapsedMs

        fun store(key: String, nowElapsedMs: Long, leaseDeadlineElapsedMs: Long) {
            val until = minOf(nowElapsedMs + MAX_REUSE_MS, leaseDeadlineElapsedMs)
            if (until <= nowElapsedMs) return
            validUntilElapsedMs = until
            cachedKey = key
        }

        fun invalidate() {
            cachedKey = null
            validUntilElapsedMs = 0L
        }
    }

    /** Elapsed-realtime instant after which a lease stops being valid (offline grace or remaining time). */
    internal fun leaseDeadlineElapsedMs(issuedElapsedMs: Long, remainingSeconds: Long, graceSeconds: Long): Long =
        issuedElapsedMs + minOf(remainingSeconds, graceSeconds) * 1000L

    fun hasValidEntitlement(
        context: Context,
        pinnedPublicKeySpkiBase64: String = BuildConfig.ENTITLEMENT_PUBLIC_KEY
    ): Boolean {
        val p = prefs(context)
        val expectedUserId = p.getString(KEY_ACTIVE_USER_ID, null)
        val serverSig = p.getString(KEY_ENT_SERVER_SIG, null)
        val localTag = p.getString(KEY_ENT_LOCAL_TAG, null)
        val bootCountNow = currentBootCount(context)
        val nowElapsed = SystemClock.elapsedRealtime()
        val cacheKey = "$expectedUserId|$serverSig|$localTag|$bootCountNow|$pinnedPublicKeySpkiBase64"
        if (serverSig != null && EntitlementVerdictCache.lookup(cacheKey, nowElapsed)) return true

        // If a valid signed lease is present and public key is pinned, verify cryptographically
        if (expectedUserId != null && serverSig != null && localTag != null && pinnedPublicKeySpkiBase64.isNotBlank()) {
            val snap = EntitlementSnapshot(
                version = p.getInt(KEY_ENT_VERSION, 0),
                algorithm = p.getString(KEY_ENT_ALGO, "") ?: "",
                leaseId = p.getString(KEY_ENT_LEASE_ID, "") ?: "",
                userId = p.getString(KEY_ENT_USER_ID, "") ?: "",
                subscriptionId = p.getString(KEY_ENT_SUB_ID, null),
                hasAccess = p.getBoolean(KEY_ENT_ACCESS, false),
                issuedAtMs = p.getLong(KEY_ENT_ISSUED_AT, 0L),
                serverNowMs = p.getLong(KEY_ENT_SERVER_NOW, 0L),
                expiresAtMs = p.getLong(KEY_ENT_EXPIRES_AT, 0L),
                issuedElapsedMs = p.getLong(KEY_ENT_ISSUED_ELAPSED, -1L),
                remainingSeconds = p.getLong(KEY_ENT_REMAINING, 0L),
                maxOfflineGraceSeconds = p.getLong(KEY_ENT_GRACE, 0L),
                bootCount = p.getInt(KEY_ENT_BOOT_COUNT, -1),
                planCode = p.getString(KEY_ENT_PLAN, "") ?: "",
                status = p.getString(KEY_ENT_STATUS, "") ?: "",
                serverSignature = serverSig,
                localIntegrityTag = localTag
            )
            if (evaluateEntitlementSnapshot(
                    snapshot = snap,
                    expectedUserId = expectedUserId,
                    nowElapsedMs = nowElapsed,
                    currentBootCount = bootCountNow,
                    serverSignatureVerifier = { canonical, sig ->
                        RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical, sig, pinnedPublicKeySpkiBase64)
                    },
                    localIntegrityVerifier = { binding, tag ->
                        RideAssistSecureKeyManager.verifyPayload(binding, tag)
                    }
                )
            ) {
                EntitlementVerdictCache.store(
                    cacheKey,
                    nowElapsed,
                    leaseDeadlineElapsedMs(snap.issuedElapsedMs, snap.remainingSeconds, snap.maxOfflineGraceSeconds)
                )
                return true
            }
        }

        return false
    }
}
