package com.rideassist.app

import java.util.Locale

enum class DetectionSource(val wireValue: String) {
    NOTIFICATION("notification"),
    ACCESSIBILITY_WINDOW("accessibility_window"),
    HYBRID("hybrid")
}

enum class ScreenInspectionType(val wireValue: String) {
    STANDARD_ACCESSIBLE("standard_accessible"),
    CUSTOM_RENDERED("custom_rendered"),
    PROTECTED_OR_EMPTY("protected_or_empty"),
    NOTIFICATION_ONLY("notification_only")
}

enum class RideRequestState(val wireValue: String) {
    IDLE("idle"),
    DETECTED("detected"),
    VALIDATING("validating"),
    FILTER_REJECTED("filter_rejected"),
    AWAITING_CONFIRMATION("awaiting_confirmation"),
    ACCEPTING("accepting"),
    VERIFYING_RESULT("verifying_result"),
    ACCEPTED_VERIFIED("accepted_verified"),
    ACCEPTANCE_FAILED("acceptance_failed"),
    DISMISSED("dismissed"),
    EXPIRED("expired"),
    EMERGENCY_STOPPED("emergency_stopped")
}

data class ActiveRideRequest(
    val requestId: String,
    val packageName: String,
    val platformSlug: String,
    val platformName: String,
    val source: DetectionSource,
    val fareInr: Double,
    val farePaise: Long,
    val pickupLocation: String?,
    val destinationLocation: String?,
    val distanceKm: Double?,
    val durationMin: Int?,
    val isEligible: Boolean,
    val hasAcceptAction: Boolean,
    val acceptActionLabel: String?,
    val screenType: ScreenInspectionType,
    val state: RideRequestState,
    val detectedAtMs: Long,
    val updatedAtMs: Long,
    val stateReason: String
)

data class DetectionProcessingResult(
    val accepted: Boolean,
    val duplicate: Boolean,
    val request: ActiveRideRequest?,
    val reason: String,
    /** True when this event only enriched a ride the driver was already alerted about: never alert again. */
    val alreadyAlerted: Boolean = false
)

/**
 * Unified Ride Detection Engine & State Machine.
 *
 * Combines signals from NotificationListenerService and AccessibilityService without relying
 * exclusively on notifications. Validates extracted fare, distance, pickup, and destination,
 * prevents duplicate processing across sources, and maintains a strict ride-request state machine.
 */
object RideDetectionEngine {
    const val DEFAULT_REQUEST_TTL_MS = 45_000L

    private val deduplicator = OpportunityEventDeduplicator(
        dedupeWindowMs = 30_000L,
        maxTrackedEntries = 256
    )

    @Volatile
    private var currentRequest: ActiveRideRequest? = null

    @Volatile
    private var emergencyStopped: Boolean = false

    @Synchronized
    fun isEmergencyStopped(): Boolean = emergencyStopped

    @Synchronized
    fun getCurrentRequest(): ActiveRideRequest? = currentRequest

    @Synchronized
    fun triggerEmergencyStop(nowMs: Long = System.currentTimeMillis()): ActiveRideRequest? {
        emergencyStopped = true
        val cur = currentRequest
        if (cur != null && cur.state != RideRequestState.ACCEPTED_VERIFIED) {
            currentRequest = cur.copy(
                state = RideRequestState.EMERGENCY_STOPPED,
                updatedAtMs = nowMs,
                stateReason = "Emergency stop activated by user."
            )
        }
        return currentRequest
    }

    @Synchronized
    fun clearEmergencyStop(nowMs: Long = System.currentTimeMillis()) {
        emergencyStopped = false
        val cur = currentRequest
        if (cur?.state == RideRequestState.EMERGENCY_STOPPED) {
            currentRequest = cur.copy(
                state = RideRequestState.DISMISSED,
                updatedAtMs = nowMs,
                stateReason = "Emergency stop cleared."
            )
        }
    }

    @Synchronized
    fun expireStaleIfNeeded(nowMs: Long = System.currentTimeMillis(), ttlMs: Long = DEFAULT_REQUEST_TTL_MS): ActiveRideRequest? {
        val cur = currentRequest ?: return null
        val isTerminal = cur.state == RideRequestState.ACCEPTED_VERIFIED ||
            cur.state == RideRequestState.DISMISSED ||
            cur.state == RideRequestState.EXPIRED ||
            cur.state == RideRequestState.FILTER_REJECTED ||
            cur.state == RideRequestState.EMERGENCY_STOPPED
        if (!isTerminal && (nowMs - cur.updatedAtMs) > ttlMs) {
            currentRequest = cur.copy(
                state = RideRequestState.EXPIRED,
                updatedAtMs = nowMs,
                stateReason = "Ride request expired after ${ttlMs / 1000L}s without confirmation."
            )
        }
        return currentRequest
    }

    @Synchronized
    fun processCandidate(
        packageName: String,
        title: String?,
        body: String?,
        source: DetectionSource,
        sourceKey: String?,
        postTimeMs: Long,
        nowMs: Long,
        minimumFareInr: Int,
        comparisonMethod: String = "gte",
        locationFilterEnabled: Boolean = false,
        fromLocation: String? = null,
        toLocation: String? = null,
        hasAcceptAction: Boolean = false,
        acceptActionLabel: String? = null,
        screenType: ScreenInspectionType = ScreenInspectionType.NOTIFICATION_ONLY
    ): DetectionProcessingResult {
        expireStaleIfNeeded(nowMs)

        if (emergencyStopped) {
            return DetectionProcessingResult(
                accepted = false,
                duplicate = false,
                request = currentRequest,
                reason = "Emergency stop is active; new ride processing is paused."
            )
        }

        // Plain minimum-fare detection: parse the notification/screen for fare + platform + route, then
        // compare the fare against the driver's minimum (and the route filter when enabled). No scoring.
        val parsed = RideAssistFareParser.parseNotification(
            packageName = packageName,
            title = title,
            body = body,
            timestampMs = nowMs,
            locationFilterEnabled = locationFilterEnabled,
            fromLocation = fromLocation,
            toLocation = toLocation
        )

        val fareInr = parsed.detectedFareInr
        if (fareInr == null || !fareInr.isFinite() || fareInr <= 0.0 || fareInr > 50000.0) {
            return DetectionProcessingResult(
                accepted = false,
                duplicate = false,
                request = currentRequest,
                reason = "No valid INR ride fare detected."
            )
        }
        val farePaise = RideAssistFareParser.toPaise(fareInr)

        // Trip leg metrics (distance/duration) are kept for display and dedupe; they do not gate eligibility.
        val metrics = RideAssistFareParser.parserForPackage(packageName).extractMetrics(title, body)
        val distanceKm = metrics.tripDistanceKm
        val durationMin = metrics.tripDurationMin

        val farePassed = RideAssistFareParser.isEligible(fareInr, minimumFareInr, comparisonMethod)
        val routeOk = if (locationFilterEnabled) parsed.routeMatchStatus == RouteMatchStatus.MATCHED else true
        val shouldAlert = farePassed && routeOk

        val sym = RideAssistFareParser.comparisonSymbol(comparisonMethod)
        val reason = when {
            !farePassed -> "Fare ₹${farePaise / 100.0} did not meet your minimum ($sym ₹$minimumFareInr)."
            !routeOk -> "Route did not match your preferred pickup → destination direction."
            else -> "Eligible ride on ${parsed.platformName}: ₹${farePaise / 100.0} ($sym ₹$minimumFareInr)."
        }

        val fingerprint = deduplicator.computeStableFingerprint(
            platformSlug = parsed.platformSlug,
            farePaise = farePaise,
            pickupLocation = parsed.pickupLocation,
            destinationLocation = parsed.destinationLocation,
            distanceKm = distanceKm
        )

        val existing = currentRequest
        // The same offer seen by both sources often yields slightly different text (the screen shows the drop
        // address, the notification does not), so fingerprints differ. Same platform + same fare within the
        // window is treated as the same ride and merged, so the driver is alerted once.
        val sameRideAsExisting = existing != null && (nowMs - existing.detectedAtMs) < 30_000L && (
            existing.requestId == fingerprint ||
                (existing.platformSlug == parsed.platformSlug && existing.farePaise == farePaise &&
                    existing.source != source)
            )
        // Exception: if the first view was filtered out (e.g. incomplete notification) and this richer view
        // passes the driver's rules, fall through and raise the alert the driver has not had yet.
        if (existing != null && sameRideAsExisting && (existing.isEligible || !shouldAlert)) {
            val enrichedAccept = existing.hasAcceptAction || hasAcceptAction
            val enrichedLabel = acceptActionLabel ?: existing.acceptActionLabel
            val mergedSource = if (existing.source != source) DetectionSource.HYBRID else existing.source
            val mergedScreen = if (screenType == ScreenInspectionType.STANDARD_ACCESSIBLE) screenType else existing.screenType
            if (enrichedAccept != existing.hasAcceptAction || mergedSource != existing.source || mergedScreen != existing.screenType) {
                val updated = existing.copy(
                    source = mergedSource,
                    hasAcceptAction = enrichedAccept,
                    acceptActionLabel = enrichedLabel,
                    screenType = mergedScreen,
                    updatedAtMs = nowMs
                )
                currentRequest = updated
                return DetectionProcessingResult(
                    accepted = true,
                    duplicate = false,
                    request = updated,
                    reason = "Enriched active ride request with ${source.wireValue} metadata.",
                    alreadyAlerted = true
                )
            }
            return DetectionProcessingResult(
                accepted = false,
                duplicate = true,
                request = existing,
                reason = "Duplicate ride request suppressed."
            )
        }

        val dedupeDecision = deduplicator.evaluate(
            notificationKey = sourceKey,
            fingerprint = fingerprint,
            postTimeMs = postTimeMs,
            nowMs = nowMs
        )
        if (dedupeDecision == DedupeDecision.SUPPRESS_DUPLICATE || dedupeDecision == DedupeDecision.IGNORE_OUT_OF_ORDER) {
            return DetectionProcessingResult(
                accepted = false,
                duplicate = true,
                request = currentRequest,
                reason = "Duplicate or out-of-order ride event suppressed."
            )
        }

        val nextState = if (shouldAlert) {
            RideRequestState.AWAITING_CONFIRMATION
        } else {
            RideRequestState.FILTER_REJECTED
        }

        val active = ActiveRideRequest(
            requestId = fingerprint,
            packageName = packageName,
            platformSlug = parsed.platformSlug,
            platformName = parsed.platformName,
            source = source,
            fareInr = fareInr,
            farePaise = farePaise,
            pickupLocation = parsed.pickupLocation,
            destinationLocation = parsed.destinationLocation,
            distanceKm = distanceKm,
            durationMin = durationMin,
            isEligible = shouldAlert,
            hasAcceptAction = hasAcceptAction,
            acceptActionLabel = acceptActionLabel,
            screenType = screenType,
            state = nextState,
            detectedAtMs = nowMs,
            updatedAtMs = nowMs,
            stateReason = reason
        )
        currentRequest = active
        return DetectionProcessingResult(
            accepted = true,
            duplicate = false,
            request = active,
            reason = reason
        )
    }

    @Synchronized
    fun transitionState(
        requestId: String,
        newState: RideRequestState,
        reason: String,
        nowMs: Long = System.currentTimeMillis()
    ): ActiveRideRequest? {
        val cur = currentRequest ?: return null
        if (cur.requestId != requestId) return null
        val updated = cur.copy(
            state = newState,
            updatedAtMs = nowMs,
            stateReason = reason
        )
        currentRequest = updated
        return updated
    }

    @Synchronized
    fun removeNotificationKey(key: String?) {
        deduplicator.removeKey(key)
    }

    @Synchronized
    fun resetForTests() {
        deduplicator.clear()
        currentRequest = null
        emergencyStopped = false
    }

    fun formatSpokenSummary(request: ActiveRideRequest): String {
        val fareRounded = Math.round(request.fareInr)
        val parts = mutableListOf<String>()
        parts.add("New ${request.platformName} ride. Fare $fareRounded rupees.")
        if (request.distanceKm != null) {
            parts.add(String.format(Locale.US, "Distance %.1f kilometers.", request.distanceKm))
        }
        if (!request.pickupLocation.isNullOrBlank()) {
            parts.add("Pickup ${request.pickupLocation}.")
        }
        if (!request.destinationLocation.isNullOrBlank()) {
            parts.add("Drop ${request.destinationLocation}.")
        }
        // RideAssist never taps inside third-party apps; acceptance is always done by the driver.
        parts.add("Accept it in the ride app if you want it.")
        return parts.joinToString(" ")
    }
}
