package com.rideassist.app

import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** Smart Match outcome for one detected offer (persisted as ride_opportunities.match_decision). */
enum class SmartMatchDecision {
    MATCHED,
    NOT_MATCHED,
    INSUFFICIENT_DATA,
    EXPIRED,
    PLATFORM_UNSUPPORTED
}

data class SmartMatchResult(val decision: SmartMatchDecision, val reason: String)

/**
 * Turns the opportunity engine's evaluation into one of five driver-facing decisions. Never invents values:
 * anything the engine could not verify (missing fare/distance/category, low confidence) is INSUFFICIENT_DATA,
 * which means "driver review required", not a rejection.
 */
object SmartMatchDecider {
    fun decide(
        evaluated: EvaluatedRideOpportunity,
        platformEnabled: Boolean,
        detectedAtMs: Long,
        nowMs: Long
    ): SmartMatchResult {
        if (!platformEnabled || AuthorizedPlatformBoundary.getCapability(evaluated.platformSlug) == null) {
            return SmartMatchResult(SmartMatchDecision.PLATFORM_UNSUPPORTED, "${evaluated.platformName} is not an enabled, supported ride platform.")
        }
        val ttl = evaluated.offerExpiresInSec
        if (ttl != null && nowMs >= detectedAtMs + ttl * 1000L) {
            return SmartMatchResult(SmartMatchDecision.EXPIRED, "Offer expired (${ttl}s window has passed).")
        }
        if (evaluated.parsingStatus == ParsingStatus.PROMOTIONAL_NOTIFICATION) {
            return SmartMatchResult(SmartMatchDecision.NOT_MATCHED, "Not a ride offer.")
        }
        if (evaluated.detectedFareInr == null) {
            return SmartMatchResult(SmartMatchDecision.INSUFFICIENT_DATA, "Fare not found — review in the ride app.")
        }
        return when (evaluated.classification) {
            OpportunityClassification.STRONG_MATCH,
            OpportunityClassification.GOOD_MATCH,
            OpportunityClassification.LOW_MATCH ->
                if (evaluated.shouldAlertDriver) SmartMatchResult(SmartMatchDecision.MATCHED, "All your conditions are met.")
                else SmartMatchResult(SmartMatchDecision.NOT_MATCHED, firstReason(evaluated, "Did not meet your conditions."))
            OpportunityClassification.INCOMPLETE_DATA,
            OpportunityClassification.NEEDS_REVIEW ->
                SmartMatchResult(SmartMatchDecision.INSUFFICIENT_DATA, firstUnverifiable(evaluated))
            OpportunityClassification.REJECTED,
            OpportunityClassification.DUPLICATE ->
                SmartMatchResult(SmartMatchDecision.NOT_MATCHED, firstRejection(evaluated))
        }
    }

    private fun firstReason(e: EvaluatedRideOpportunity, fallback: String) =
        e.explanation.reasons.lastOrNull() ?: fallback

    private fun firstRejection(e: EvaluatedRideOpportunity): String =
        e.explanation.reasons.firstOrNull {
            !it.contains("passed", ignoreCase = true) && !it.contains("unavailable", ignoreCase = true) &&
                !it.contains("not shown", ignoreCase = true)
        } ?: e.explanation.recommendation

    private fun firstUnverifiable(e: EvaluatedRideOpportunity): String =
        e.explanation.reasons.firstOrNull { it.contains("unavailable", ignoreCase = true) || it.contains("not shown", ignoreCase = true) }
            ?: "Uncertain details — review in the ride app."
}

/** Persisted as ride_opportunities.auto_accept_status. */
enum class AutoAcceptStatus {
    NOT_ATTEMPTED,
    DISABLED_BY_DRIVER,
    EMERGENCY_STOPPED,
    NOT_MATCHED,
    NOT_ENTITLED,
    UNSUPPORTED_FOR_AUTO_ACCEPT,
    EXPIRED,
    DUPLICATE_ATTEMPT,
    ACCEPTED_VERIFIED,
    REJECTED_BY_PLATFORM,
    NOT_VERIFIED,
    TIMED_OUT
}

data class AutoAcceptOutcome(val status: AutoAcceptStatus, val message: String, val requestSent: Boolean)

/**
 * Automatic acceptance ONLY through an adapter registered in [AuthorizedPlatformBoundary] with documented
 * authorization and sandbox evidence. There is no fallback to accessibility clicks, gestures or shell input:
 * without an authorized adapter the result is UNSUPPORTED_FOR_AUTO_ACCEPT and the driver accepts manually.
 *
 * Success is reported only when the adapter's acceptance response says accepted AND a separate confirmation
 * call agrees; a sent request alone is never success.
 */
class AutoAcceptCoordinator(
    private val adapterLookup: (String) -> AuthorizedPlatformDispatchAdapter? = AuthorizedPlatformBoundary::authorizedAdapterFor,
    private val timeoutMs: Long = 4_000L,
    private val executor: ExecutorService = Executors.newSingleThreadExecutor { r -> Thread(r, "rideassist-auto-accept").apply { isDaemon = true } },
    private val maxTracked: Int = 256
) {
    private val attempted = LinkedHashSet<String>()

    @Synchronized
    private fun claim(offerKey: String): Boolean {
        if (offerKey in attempted) return false
        attempted.add(offerKey)
        while (attempted.size > maxTracked) attempted.remove(attempted.first())
        return true
    }

    fun attempt(
        offerKey: String,
        externalOfferId: String?,
        platformSlug: String,
        decision: SmartMatchDecision,
        autoAcceptEnabled: Boolean,
        entitled: Boolean,
        emergencyStopped: Boolean,
        offerDeadlineMs: Long?,
        clock: () -> Long = System::currentTimeMillis
    ): AutoAcceptOutcome {
        if (emergencyStopped) return AutoAcceptOutcome(AutoAcceptStatus.EMERGENCY_STOPPED, "Emergency stop is active.", false)
        if (!autoAcceptEnabled) return AutoAcceptOutcome(AutoAcceptStatus.DISABLED_BY_DRIVER, "Smart Auto-Accept is off.", false)
        if (decision == SmartMatchDecision.EXPIRED) return AutoAcceptOutcome(AutoAcceptStatus.EXPIRED, "Offer already expired.", false)
        if (decision != SmartMatchDecision.MATCHED) return AutoAcceptOutcome(AutoAcceptStatus.NOT_MATCHED, "Offer is $decision; only MATCHED offers are eligible.", false)
        if (!entitled) return AutoAcceptOutcome(AutoAcceptStatus.NOT_ENTITLED, "Active subscription required.", false)

        val adapter = adapterLookup(platformSlug)
        if (adapter == null || !adapter.supportsAuthorizedAcceptance ||
            adapter.mode == DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY
        ) {
            return AutoAcceptOutcome(
                AutoAcceptStatus.UNSUPPORTED_FOR_AUTO_ACCEPT,
                "No authorized acceptance integration for this platform. Accept manually in the ride app.",
                false
            )
        }
        if (externalOfferId.isNullOrBlank()) {
            return AutoAcceptOutcome(AutoAcceptStatus.UNSUPPORTED_FOR_AUTO_ACCEPT, "Platform did not provide an offer ID for an authorized request.", false)
        }
        if (offerDeadlineMs != null && clock() >= offerDeadlineMs) {
            return AutoAcceptOutcome(AutoAcceptStatus.EXPIRED, "Offer expired before acceptance.", false)
        }
        if (!claim(offerKey)) return AutoAcceptOutcome(AutoAcceptStatus.DUPLICATE_ATTEMPT, "Acceptance already attempted for this offer.", false)

        val remaining = offerDeadlineMs?.let { (it - clock()).coerceAtLeast(1L) } ?: timeoutMs
        val budget = minOf(timeoutMs, remaining)
        val response = try {
            executor.submit<AuthorizedAcceptanceResult> { adapter.requestAuthorizedAcceptance(externalOfferId) }
                .get(budget, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            return AutoAcceptOutcome(AutoAcceptStatus.TIMED_OUT, "No response from the platform in time; outcome unknown — check the ride app.", true)
        } catch (e: Exception) {
            return AutoAcceptOutcome(AutoAcceptStatus.REJECTED_BY_PLATFORM, "Acceptance request failed: ${e.javaClass.simpleName}.", true)
        }
        if (!response.authorized || !response.accepted) {
            return AutoAcceptOutcome(AutoAcceptStatus.REJECTED_BY_PLATFORM, response.message, true)
        }
        val confirmed = try {
            executor.submit<Boolean> { adapter.confirmAcceptance(externalOfferId) }.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (_: Exception) {
            false
        }
        return if (confirmed) {
            AutoAcceptOutcome(AutoAcceptStatus.ACCEPTED_VERIFIED, "Accepted and confirmed by ${adapter.platformSlug}.", true)
        } else {
            AutoAcceptOutcome(AutoAcceptStatus.NOT_VERIFIED, "Platform response could not be confirmed — check the ride app.", true)
        }
    }

    companion object {
        val shared: AutoAcceptCoordinator by lazy { AutoAcceptCoordinator() }
    }
}

/** Latest Smart Match result, shown on the floating assistant (in-memory; never persisted with PII). */
object SmartMatchState {
    @Volatile var lastPlatformName: String? = null
    @Volatile var lastFareInr: Double? = null
    @Volatile var lastDecision: SmartMatchDecision? = null
    @Volatile var lastReason: String? = null
    @Volatile var lastAutoAcceptStatus: AutoAcceptStatus? = null
    @Volatile var lastUpdatedAtMs: Long = 0L

    fun record(platformName: String, fareInr: Double?, match: SmartMatchResult, autoAccept: AutoAcceptOutcome, nowMs: Long) {
        lastPlatformName = platformName
        lastFareInr = fareInr
        lastDecision = match.decision
        lastReason = match.reason
        lastAutoAcceptStatus = autoAccept.status
        lastUpdatedAtMs = nowMs
    }

    fun clear() {
        lastPlatformName = null; lastFareInr = null; lastDecision = null; lastReason = null
        lastAutoAcceptStatus = null; lastUpdatedAtMs = 0L
    }
}
