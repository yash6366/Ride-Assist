package com.rideassist.app

import java.security.MessageDigest
import java.util.Locale

data class AutomaticDecisionInput(
    val evaluated: EvaluatedRideOpportunity,
    val config: SmartFilterConfig,
    val platformEnabled: Boolean,
    val autoAcceptEnabled: Boolean,
    val entitled: Boolean,
    val emergencyStopped: Boolean,
    val offerKey: String,
    val externalOfferId: String? = null,
    val detectedAtMs: Long,
    val nowMs: Long = System.currentTimeMillis()
)

data class AutomaticDecisionResult(
    val workflowStatus: AcceptanceWorkflowStatus,
    val smartMatchResult: SmartMatchResult,
    val acceptanceMode: AcceptanceMode,
    val autoAcceptEligible: Boolean,
    val matchedExclusionZone: String? = null,
    val idempotencyKey: String,
    val reason: String,
    val providerResult: AcceptanceProviderResult? = null
)

data class AcceptanceActivityEntry(
    val idempotencyKey: String,
    val offerKey: String,
    val platformSlug: String,
    val platformName: String,
    val fareInr: Double?,
    val pickupDistanceKm: Double?,
    val tripDistanceKm: Double?,
    val destination: String?,
    val estimatedEarningsPerHourInr: Double?,
    val rideScore: Int,
    val filterMatchStatus: String,
    val acceptanceMode: AcceptanceMode,
    val workflowStatus: AcceptanceWorkflowStatus,
    val message: String,
    val activeDriverProfileId: String?,
    val timestampMs: Long
)

/**
 * Thread-safe bounded activity history for driver-visible inspection of automatic/manual
 * acceptance decisions and outcomes.
 */
object AcceptanceActivityHistory {
    private const val MAX_ENTRIES = 100
    private val entries = ArrayDeque<AcceptanceActivityEntry>()

    @Synchronized
    fun record(entry: AcceptanceActivityEntry) {
        if (entries.size >= MAX_ENTRIES) {
            entries.removeLast()
        }
        entries.addFirst(entry)
    }

    @Synchronized
    fun list(limit: Int = 50): List<AcceptanceActivityEntry> = entries.take(limit.coerceIn(1, MAX_ENTRIES))

    @Synchronized
    fun clear() {
        entries.clear()
    }
}

/**
 * Centralized Automatic Ride Decision Engine (Phase 3 & Phase 4).
 *
 * Evaluates incoming offers against all driver filters, exclusion zones, active driver profile,
 * data completeness, offer expiration, subscription entitlement, emergency kill switch, and
 * authorized platform provider availability.
 */
object AutomaticRideDecisionEngine {

    fun buildIdempotencyKey(
        platformSlug: String,
        offerKey: String,
        externalOfferId: String?,
        farePaise: Long?,
        destination: String?
    ): String {
        val raw = listOf(
            platformSlug.lowercase(Locale.US),
            externalOfferId?.trim().orEmpty(),
            offerKey.trim(),
            farePaise?.toString().orEmpty(),
            destination?.trim()?.lowercase(Locale.US).orEmpty()
        ).joinToString("|")
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }.take(32)
    }

    fun findMatchedExclusionZone(
        evaluated: EvaluatedRideOpportunity,
        excludedZones: Set<String>
    ): String? {
        if (excludedZones.isEmpty()) return null
        val haystack = listOfNotNull(
            evaluated.pickupLocation,
            evaluated.destinationLocation
        ).joinToString(" ").lowercase(Locale.US)
        if (haystack.isBlank()) return null
        return excludedZones.firstOrNull { zone ->
            val trimmed = zone.trim().lowercase(Locale.US)
            trimmed.length >= 2 && haystack.contains(trimmed)
        }
    }

    fun evaluateAndProcess(
        input: AutomaticDecisionInput,
        credentialProvider: OfferAcceptanceCredentialProvider? = null,
        openOfferAction: (String) -> Boolean = { false },
        providerOverride: OfferAcceptanceProvider? = null
    ): AutomaticDecisionResult {
        val evaluated = input.evaluated
        val idempotencyKey = buildIdempotencyKey(
            platformSlug = evaluated.platformSlug,
            offerKey = input.offerKey,
            externalOfferId = input.externalOfferId,
            farePaise = evaluated.detectedFarePaise,
            destination = evaluated.destinationLocation
        )
        val offerDeadlineMs = evaluated.offerExpiresInSec?.let { input.detectedAtMs + it * 1000L }

        val resolvedProvider = providerOverride ?: OfferAcceptanceProviderFactory.resolve(
            platformSlug = evaluated.platformSlug,
            credentialProvider = credentialProvider,
            openOfferAction = openOfferAction
        )
        val defaultMode = if (resolvedProvider.supportsAutomaticAcceptance(evaluated.platformSlug)) {
            AcceptanceMode.OFFICIAL_API_AUTO
        } else {
            AcceptanceMode.UNSUPPORTED
        }

        fun finalizeResult(
            status: AcceptanceWorkflowStatus,
            smartMatch: SmartMatchResult,
            mode: AcceptanceMode,
            eligible: Boolean,
            reason: String,
            matchedZone: String? = null,
            providerResult: AcceptanceProviderResult? = null
        ): AutomaticDecisionResult {
            AcceptanceActivityHistory.record(
                AcceptanceActivityEntry(
                    idempotencyKey = idempotencyKey,
                    offerKey = input.offerKey,
                    platformSlug = evaluated.platformSlug,
                    platformName = evaluated.platformName,
                    fareInr = evaluated.detectedFareInr,
                    pickupDistanceKm = evaluated.pickupDistanceKm,
                    tripDistanceKm = evaluated.distanceKm,
                    destination = evaluated.destinationLocation,
                    estimatedEarningsPerHourInr = evaluated.estimatedEarningsPerHourInr,
                    rideScore = evaluated.score,
                    filterMatchStatus = smartMatch.decision.name,
                    acceptanceMode = mode,
                    workflowStatus = status,
                    message = reason,
                    activeDriverProfileId = input.config.activeDriverProfileId,
                    timestampMs = input.nowMs
                )
            )
            return AutomaticDecisionResult(
                workflowStatus = status,
                smartMatchResult = smartMatch,
                acceptanceMode = mode,
                autoAcceptEligible = eligible,
                matchedExclusionZone = matchedZone,
                idempotencyKey = idempotencyKey,
                reason = reason,
                providerResult = providerResult
            )
        }

        // 1. Platform support / enablement check
        if (!input.platformEnabled || AuthorizedPlatformBoundary.getCapability(evaluated.platformSlug) == null) {
            val match = SmartMatchResult(
                SmartMatchDecision.PLATFORM_UNSUPPORTED,
                "${evaluated.platformName} is not an enabled, supported ride platform."
            )
            return finalizeResult(
                status = AcceptanceWorkflowStatus.UNSUPPORTED_PLATFORM,
                smartMatch = match,
                mode = AcceptanceMode.UNSUPPORTED,
                eligible = false,
                reason = match.reason
            )
        }

        // 2. Expiration check
        if (offerDeadlineMs != null && input.nowMs >= offerDeadlineMs) {
            val ttl = evaluated.offerExpiresInSec ?: 0
            val match = SmartMatchResult(
                SmartMatchDecision.EXPIRED,
                "Offer expired (${ttl}s window has passed)."
            )
            return finalizeResult(
                status = AcceptanceWorkflowStatus.OFFER_EXPIRED,
                smartMatch = match,
                mode = defaultMode,
                eligible = false,
                reason = match.reason
            )
        }

        // 3. Exclusion zones check
        val matchedZone = findMatchedExclusionZone(evaluated, input.config.excludedZones)
        if (matchedZone != null) {
            val match = SmartMatchResult(
                SmartMatchDecision.NOT_MATCHED,
                "Rejected by exclusion zone: $matchedZone."
            )
            return finalizeResult(
                status = AcceptanceWorkflowStatus.REJECTED_BY_FILTER,
                smartMatch = match,
                mode = defaultMode,
                eligible = false,
                reason = match.reason,
                matchedZone = matchedZone
            )
        }

        // 4. Delegate core filter & completeness check to SmartMatchDecider
        val smartMatch = SmartMatchDecider.decide(
            evaluated = evaluated,
            platformEnabled = input.platformEnabled,
            detectedAtMs = input.detectedAtMs,
            nowMs = input.nowMs
        )

        when (smartMatch.decision) {
            SmartMatchDecision.INSUFFICIENT_DATA -> {
                return finalizeResult(
                    status = AcceptanceWorkflowStatus.MANUAL_REVIEW,
                    smartMatch = smartMatch,
                    mode = AcceptanceMode.MANUAL_COMPANION,
                    eligible = false,
                    reason = smartMatch.reason
                )
            }
            SmartMatchDecision.NOT_MATCHED -> {
                return finalizeResult(
                    status = AcceptanceWorkflowStatus.REJECTED_BY_FILTER,
                    smartMatch = smartMatch,
                    mode = defaultMode,
                    eligible = false,
                    reason = smartMatch.reason
                )
            }
            SmartMatchDecision.EXPIRED -> {
                return finalizeResult(
                    status = AcceptanceWorkflowStatus.OFFER_EXPIRED,
                    smartMatch = smartMatch,
                    mode = defaultMode,
                    eligible = false,
                    reason = smartMatch.reason
                )
            }
            SmartMatchDecision.PLATFORM_UNSUPPORTED -> {
                return finalizeResult(
                    status = AcceptanceWorkflowStatus.UNSUPPORTED_PLATFORM,
                    smartMatch = smartMatch,
                    mode = AcceptanceMode.UNSUPPORTED,
                    eligible = false,
                    reason = smartMatch.reason
                )
            }
            SmartMatchDecision.MATCHED -> Unit
        }

        // 5. Safety & entitlement gates before any automatic acceptance attempt
        if (input.emergencyStopped) {
            return finalizeResult(
                status = AcceptanceWorkflowStatus.MANUAL_REVIEW,
                smartMatch = smartMatch,
                mode = AcceptanceMode.MANUAL_COMPANION,
                eligible = false,
                reason = "Emergency stop is active. Automatic acceptance is halted."
            )
        }

        if (!input.entitled) {
            return finalizeResult(
                status = AcceptanceWorkflowStatus.MANUAL_REVIEW,
                smartMatch = smartMatch,
                mode = AcceptanceMode.MANUAL_COMPANION,
                eligible = false,
                reason = "Active subscription required for automatic acceptance."
            )
        }

        if (!input.autoAcceptEnabled) {
            return finalizeResult(
                status = AcceptanceWorkflowStatus.MATCHED,
                smartMatch = smartMatch,
                mode = AcceptanceMode.MANUAL_COMPANION,
                eligible = false,
                reason = "Offer matched. Automatic acceptance is turned off; accept manually."
            )
        }

        // 6. Verify provider supports authorized automatic acceptance
        if (!resolvedProvider.supportsAutomaticAcceptance(evaluated.platformSlug)) {
            val unsupportedResult = resolvedProvider.acceptOffer(
                AcceptanceOfferContext(
                    offerKey = input.offerKey,
                    externalOfferId = input.externalOfferId,
                    idempotencyKey = idempotencyKey,
                    platformSlug = evaluated.platformSlug,
                    platformName = evaluated.platformName,
                    packageName = evaluated.packageName,
                    fareInr = evaluated.detectedFareInr,
                    pickupDistanceKm = evaluated.pickupDistanceKm,
                    tripDistanceKm = evaluated.distanceKm,
                    destination = evaluated.destinationLocation,
                    estimatedEarningsPerHourInr = evaluated.estimatedEarningsPerHourInr,
                    opportunityScore = evaluated.score,
                    offerDeadlineMs = offerDeadlineMs
                ),
                nowMs = input.nowMs
            )
            return finalizeResult(
                status = AcceptanceWorkflowStatus.UNSUPPORTED_PLATFORM,
                smartMatch = smartMatch,
                mode = AcceptanceMode.UNSUPPORTED,
                eligible = false,
                reason = unsupportedResult.message,
                providerResult = unsupportedResult
            )
        }

        // 7. Submit through OfficialAcceptanceProvider
        val offerContext = AcceptanceOfferContext(
            offerKey = input.offerKey,
            externalOfferId = input.externalOfferId,
            idempotencyKey = idempotencyKey,
            platformSlug = evaluated.platformSlug,
            platformName = evaluated.platformName,
            packageName = evaluated.packageName,
            fareInr = evaluated.detectedFareInr,
            pickupDistanceKm = evaluated.pickupDistanceKm,
            tripDistanceKm = evaluated.distanceKm,
            destination = evaluated.destinationLocation,
            estimatedEarningsPerHourInr = evaluated.estimatedEarningsPerHourInr,
            opportunityScore = evaluated.score,
            offerDeadlineMs = offerDeadlineMs
        )
        val providerResult = resolvedProvider.acceptOffer(offerContext, input.nowMs)
        return finalizeResult(
            status = providerResult.status,
            smartMatch = smartMatch,
            mode = providerResult.mode,
            eligible = true,
            reason = providerResult.message,
            providerResult = providerResult
        )
    }
}
