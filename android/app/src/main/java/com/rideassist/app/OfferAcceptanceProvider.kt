package com.rideassist.app

import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * Canonical automatic-acceptance workflow statuses (Phase 4).
 */
enum class AcceptanceWorkflowStatus(val wireValue: String) {
    DETECTED("DETECTED"),
    MATCHED("MATCHED"),
    REJECTED_BY_FILTER("REJECTED_BY_FILTER"),
    MANUAL_REVIEW("MANUAL_REVIEW"),
    ACCEPTANCE_PENDING("ACCEPTANCE_PENDING"),
    ACCEPTED("ACCEPTED"),
    ACCEPTANCE_FAILED("ACCEPTANCE_FAILED"),
    OFFER_EXPIRED("OFFER_EXPIRED"),
    UNSUPPORTED_PLATFORM("UNSUPPORTED_PLATFORM")
}

/**
 * Clearly distinguishes authorized official-API automatic acceptance from manual companion fallback.
 */
enum class AcceptanceMode(val displayLabel: String, val wireValue: String) {
    OFFICIAL_API_AUTO("Official API Auto-Accept", "official_api_auto"),
    MANUAL_COMPANION("Manual Companion", "manual_companion"),
    UNSUPPORTED("Auto-Accept Unavailable", "unsupported")
}

data class AcceptanceOfferContext(
    val offerKey: String,
    val externalOfferId: String?,
    val idempotencyKey: String,
    val platformSlug: String,
    val platformName: String,
    val packageName: String,
    val fareInr: Double?,
    val pickupDistanceKm: Double?,
    val tripDistanceKm: Double?,
    val destination: String?,
    val estimatedEarningsPerHourInr: Double?,
    val opportunityScore: Int,
    val offerDeadlineMs: Long?
)

data class AcceptanceProviderResult(
    val status: AcceptanceWorkflowStatus,
    val mode: AcceptanceMode,
    val providerName: String,
    val verified: Boolean,
    val requestSent: Boolean,
    val idempotencyKey: String,
    val confirmationId: String? = null,
    val outcomeUnknown: Boolean = false,
    val message: String
)

/**
 * Abstraction for reading approved platform integration credentials/tokens without ever exposing
 * raw secrets in logs or UI.
 */
interface OfferAcceptanceCredentialProvider {
    fun getAuthToken(platformSlug: String): String?
    fun isTokenExpired(platformSlug: String): Boolean
}

/**
 * Modular interface for offer acceptance providers (Phase 2).
 */
interface OfferAcceptanceProvider {
    val mode: AcceptanceMode
    val providerName: String

    fun supportsAutomaticAcceptance(platformSlug: String): Boolean

    fun acceptOffer(context: AcceptanceOfferContext, nowMs: Long = System.currentTimeMillis()): AcceptanceProviderResult
}

/**
 * Fallback provider: opens the original ride offer screen so the driver can review and tap Accept manually.
 * Never claims the ride was accepted automatically.
 */
class ManualAcceptanceProvider(
    private val openOfferAction: (String) -> Boolean
) : OfferAcceptanceProvider {
    override val mode: AcceptanceMode = AcceptanceMode.MANUAL_COMPANION
    override val providerName: String = "ManualAcceptanceProvider"

    override fun supportsAutomaticAcceptance(platformSlug: String): Boolean = false

    override fun acceptOffer(context: AcceptanceOfferContext, nowMs: Long): AcceptanceProviderResult {
        if (context.offerDeadlineMs != null && nowMs >= context.offerDeadlineMs) {
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.OFFER_EXPIRED,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = false,
                idempotencyKey = context.idempotencyKey,
                message = "Offer expired before opening ${context.platformName}."
            )
        }
        val launched = runCatching { openOfferAction(context.packageName) }.getOrDefault(false)
        return if (launched) {
            AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.MANUAL_REVIEW,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = false,
                idempotencyKey = context.idempotencyKey,
                message = "Opened ${context.platformName}. Review offer and tap Accept manually."
            )
        } else {
            AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.ACCEPTANCE_FAILED,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = false,
                idempotencyKey = context.idempotencyKey,
                message = "Could not open ${context.platformName}. Open the app manually to check the offer."
            )
        }
    }
}

/**
 * Connects ONLY to an officially authorized ride-platform integration registered in
 * [AuthorizedPlatformBoundary] with verified [AuthorizationEvidence].
 *
 * Enforces idempotency keys, credential expiration checks, offer deadline checks, bounded timeouts,
 * and independent read-back confirmation before reporting [AcceptanceWorkflowStatus.ACCEPTED].
 */
class OfficialAcceptanceProvider(
    private val adapter: AuthorizedPlatformDispatchAdapter,
    private val credentialProvider: OfferAcceptanceCredentialProvider? = null,
    private val timeoutMs: Long = 4_000L,
    private val executor: ExecutorService = Executors.newSingleThreadExecutor { r ->
        Thread(r, "rideassist-official-accept").apply { isDaemon = true }
    },
    private val maxTrackedIdempotencyKeys: Int = 512
) : OfferAcceptanceProvider {
    override val mode: AcceptanceMode = AcceptanceMode.OFFICIAL_API_AUTO
    override val providerName: String = "OfficialAcceptanceProvider"

    private val seenIdempotencyKeys = LinkedHashSet<String>()

    override fun supportsAutomaticAcceptance(platformSlug: String): Boolean {
        return adapter.platformSlug.equals(platformSlug, ignoreCase = true) &&
            adapter.supportsAuthorizedAcceptance &&
            adapter.mode != DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY
    }

    @Synchronized
    private fun claimIdempotencyKey(key: String): Boolean {
        if (key in seenIdempotencyKeys) return false
        seenIdempotencyKeys.add(key)
        while (seenIdempotencyKeys.size > maxTrackedIdempotencyKeys) {
            seenIdempotencyKeys.remove(seenIdempotencyKeys.first())
        }
        return true
    }

    override fun acceptOffer(context: AcceptanceOfferContext, nowMs: Long): AcceptanceProviderResult {
        if (!supportsAutomaticAcceptance(context.platformSlug)) {
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.UNSUPPORTED_PLATFORM,
                mode = AcceptanceMode.UNSUPPORTED,
                providerName = providerName,
                verified = false,
                requestSent = false,
                idempotencyKey = context.idempotencyKey,
                message = "${context.platformName} does not have an authorized automatic acceptance integration."
            )
        }

        if (context.offerDeadlineMs != null && nowMs >= context.offerDeadlineMs) {
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.OFFER_EXPIRED,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = false,
                idempotencyKey = context.idempotencyKey,
                message = "Offer expired before official API acceptance could be submitted."
            )
        }

        if (credentialProvider != null) {
            val token = credentialProvider.getAuthToken(context.platformSlug)
            if (token.isNullOrBlank() || credentialProvider.isTokenExpired(context.platformSlug)) {
                return AcceptanceProviderResult(
                    status = AcceptanceWorkflowStatus.ACCEPTANCE_FAILED,
                    mode = mode,
                    providerName = providerName,
                    verified = false,
                    requestSent = false,
                    idempotencyKey = context.idempotencyKey,
                    message = "Partner authentication missing or expired for ${context.platformName}. Re-authenticate before auto-accepting."
                )
            }
        }

        val offerId = context.externalOfferId
        if (offerId.isNullOrBlank()) {
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.MANUAL_REVIEW,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = false,
                idempotencyKey = context.idempotencyKey,
                message = "Missing official offer ID; manual review required."
            )
        }

        if (!claimIdempotencyKey(context.idempotencyKey)) {
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.ACCEPTANCE_FAILED,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = false,
                idempotencyKey = context.idempotencyKey,
                message = "Duplicate acceptance request blocked by idempotency guard."
            )
        }

        val remainingMs = context.offerDeadlineMs?.let { (it - nowMs).coerceAtLeast(1L) } ?: timeoutMs
        val budgetMs = minOf(timeoutMs, remainingMs)

        val response = try {
            executor.submit<AuthorizedAcceptanceResult> {
                adapter.requestAuthorizedAcceptance(offerId)
            }.get(budgetMs, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            // Never retry blindly when outcome is unknown
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.ACCEPTANCE_PENDING,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = true,
                idempotencyKey = context.idempotencyKey,
                outcomeUnknown = true,
                message = "Official API timed out; outcome unknown — check ${context.platformName} before retrying."
            )
        } catch (e: Exception) {
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.ACCEPTANCE_FAILED,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = true,
                idempotencyKey = context.idempotencyKey,
                message = "Official API request failed (${e.javaClass.simpleName})."
            )
        }

        if (!response.authorized || !response.accepted) {
            return AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.ACCEPTANCE_FAILED,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = true,
                idempotencyKey = context.idempotencyKey,
                message = response.message.ifBlank { "Platform rejected the acceptance request." }
            )
        }

        val confirmed = try {
            executor.submit<Boolean> {
                adapter.confirmAcceptance(offerId)
            }.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (_: Exception) {
            false
        }

        return if (confirmed) {
            AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.ACCEPTED,
                mode = mode,
                providerName = providerName,
                verified = true,
                requestSent = true,
                idempotencyKey = context.idempotencyKey,
                confirmationId = offerId,
                outcomeUnknown = false,
                message = "Accepted and confirmed via official ${context.platformName} API."
            )
        } else {
            AcceptanceProviderResult(
                status = AcceptanceWorkflowStatus.ACCEPTANCE_PENDING,
                mode = mode,
                providerName = providerName,
                verified = false,
                requestSent = true,
                idempotencyKey = context.idempotencyKey,
                outcomeUnknown = true,
                message = "Acceptance submitted but confirmation read-back could not verify assignment; check ${context.platformName}."
            )
        }
    }
}

/**
 * Identifies platforms without an authorized automatic acceptance integration, clearly communicates
 * that automatic acceptance is unavailable, and provides manual fallback via [ManualAcceptanceProvider].
 */
class UnsupportedAcceptanceProvider(
    private val manualFallback: ManualAcceptanceProvider
) : OfferAcceptanceProvider {
    override val mode: AcceptanceMode = AcceptanceMode.UNSUPPORTED
    override val providerName: String = "UnsupportedAcceptanceProvider"

    override fun supportsAutomaticAcceptance(platformSlug: String): Boolean = false

    override fun acceptOffer(context: AcceptanceOfferContext, nowMs: Long): AcceptanceProviderResult {
        return AcceptanceProviderResult(
            status = AcceptanceWorkflowStatus.UNSUPPORTED_PLATFORM,
            mode = AcceptanceMode.UNSUPPORTED,
            providerName = providerName,
            verified = false,
            requestSent = false,
            idempotencyKey = context.idempotencyKey,
            message = "Automatic acceptance is unavailable for ${context.platformName} (no authorized API). Accept manually in the ride app."
        )
    }

    fun fallbackToManual(context: AcceptanceOfferContext, nowMs: Long = System.currentTimeMillis()): AcceptanceProviderResult {
        return manualFallback.acceptOffer(context, nowMs)
    }
}

object OfferAcceptanceProviderFactory {
    fun resolve(
        platformSlug: String,
        credentialProvider: OfferAcceptanceCredentialProvider? = null,
        openOfferAction: (String) -> Boolean
    ): OfferAcceptanceProvider {
        val adapter = AuthorizedPlatformBoundary.authorizedAdapterFor(platformSlug)
        if (adapter != null &&
            adapter.supportsAuthorizedAcceptance &&
            adapter.mode != DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY
        ) {
            return OfficialAcceptanceProvider(
                adapter = adapter,
                credentialProvider = credentialProvider
            )
        }
        return UnsupportedAcceptanceProvider(ManualAcceptanceProvider(openOfferAction))
    }
}
