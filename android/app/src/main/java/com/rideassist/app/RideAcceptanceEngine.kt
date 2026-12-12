package com.rideassist.app

enum class AcceptanceStrategy(val wireValue: String) {
    OFFICIAL_PARTNER_API("official_partner_api"),
    ACCESSIBILITY_ACTION("accessibility_action"),
    MANUAL_CONFIRMATION_REQUIRED("manual_confirmation_required"),
    BLOCKED_BY_RESTRICTION("blocked_by_restriction"),
    EMERGENCY_STOPPED("emergency_stopped")
}

data class AcceptancePlan(
    val strategy: AcceptanceStrategy,
    val shouldProceed: Boolean,
    val reason: String
)

data class PostClickScreenEvidence(
    val acceptButtonStillVisible: Boolean,
    val confirmationTextDetected: Boolean,
    val windowChangedOrDismissed: Boolean,
    val errorTextDetected: String? = null
)

data class AcceptanceVerificationResult(
    val verified: Boolean,
    val finalState: RideRequestState,
    val message: String
)

/**
 * Pure, policy-compliant Acceptance Engine.
 *
 * Priorities:
 * 1. Official platform APIs / ONDC integrations (AuthorizedPlatformBoundary).
 * 2. ACCESSIBILITY_ACTION = bring the ride app to the front for the driver to tap Accept themselves
 *    (no click is ever dispatched), when not emergency-stopped and eligible.
 * 3. Manual confirmation fallback when automatic acceptance is unavailable or unauthorized.
 * 4. Strict post-action verification: never claims a ride was accepted without verifying the UI/API result.
 */
object RideAcceptanceEngine {

    fun planAcceptance(
        request: ActiveRideRequest,
        autoAcceptAuthorized: Boolean,
        manualConfirmRequested: Boolean,
        emergencyStopped: Boolean,
        accessibilityServiceConnected: Boolean
    ): AcceptancePlan {
        if (emergencyStopped || request.state == RideRequestState.EMERGENCY_STOPPED) {
            return AcceptancePlan(
                strategy = AcceptanceStrategy.EMERGENCY_STOPPED,
                shouldProceed = false,
                reason = "Emergency stop is active. All acceptance actions are halted."
            )
        }

        if (!request.isEligible) {
            return AcceptancePlan(
                strategy = AcceptanceStrategy.BLOCKED_BY_RESTRICTION,
                shouldProceed = false,
                reason = "Ride does not meet your configured fare, distance, or route restrictions."
            )
        }

        // Priority 1: Official Partner API / ONDC BPP integration
        val adapter = AuthorizedPlatformBoundary.adapterFor(request.platformSlug)
        if (adapter.supportsAuthorizedAcceptance) {
            return AcceptancePlan(
                strategy = AcceptanceStrategy.OFFICIAL_PARTNER_API,
                shouldProceed = true,
                reason = "Using official ${request.platformName} partner dispatch API."
            )
        }

        // Priority 2: Accessibility action only with explicit authorization or explicit manual confirmation
        if (!autoAcceptAuthorized && !manualConfirmRequested) {
            return AcceptancePlan(
                strategy = AcceptanceStrategy.MANUAL_CONFIRMATION_REQUIRED,
                shouldProceed = false,
                reason = "Automatic acceptance is not authorized. Please confirm manually or say Accept."
            )
        }

        if (!accessibilityServiceConnected) {
            return AcceptancePlan(
                strategy = AcceptanceStrategy.MANUAL_CONFIRMATION_REQUIRED,
                shouldProceed = false,
                reason = "Accessibility Service is not active. Open the ride app to accept manually."
            )
        }

        if (request.screenType == ScreenInspectionType.CUSTOM_RENDERED ||
            request.screenType == ScreenInspectionType.PROTECTED_OR_EMPTY
        ) {
            return AcceptancePlan(
                strategy = AcceptanceStrategy.MANUAL_CONFIRMATION_REQUIRED,
                shouldProceed = false,
                reason = "This app uses a custom-rendered or protected screen. Confirm manually in the ride app."
            )
        }

        if (!request.hasAcceptAction) {
            return AcceptancePlan(
                strategy = AcceptanceStrategy.MANUAL_CONFIRMATION_REQUIRED,
                shouldProceed = false,
                reason = "No accessible Accept button found on screen. Tap Open Ride App to accept manually."
            )
        }

        return AcceptancePlan(
            strategy = AcceptanceStrategy.ACCESSIBILITY_ACTION,
            shouldProceed = true,
            // NOTE: no synthetic click is ever dispatched. This strategy brings the ride app to the front
            // so the driver can tap '${request.acceptActionLabel ?: "Accept"}' themselves.
            reason = "Bringing ${request.platformName} to the front. Tap '${request.acceptActionLabel ?: "Accept"}' yourself to take the ride."
        )
    }

    /**
     * Never claims a ride was accepted without verifying the result.
     */
    fun verifyAcceptanceOutcome(
        evidence: PostClickScreenEvidence,
        emergencyStopped: Boolean
    ): AcceptanceVerificationResult {
        if (emergencyStopped) {
            return AcceptanceVerificationResult(
                verified = false,
                finalState = RideRequestState.EMERGENCY_STOPPED,
                message = "Emergency stop triggered during verification."
            )
        }
        if (!evidence.errorTextDetected.isNullOrBlank()) {
            return AcceptanceVerificationResult(
                verified = false,
                finalState = RideRequestState.ACCEPTANCE_FAILED,
                message = "Ride acceptance failed: ${evidence.errorTextDetected}"
            )
        }
        if (evidence.acceptButtonStillVisible) {
            return AcceptanceVerificationResult(
                verified = false,
                finalState = RideRequestState.ACCEPTANCE_FAILED,
                message = "Accept button remained visible after action; ride acceptance could not be verified."
            )
        }
        if (evidence.confirmationTextDetected || evidence.windowChangedOrDismissed) {
            return AcceptanceVerificationResult(
                verified = true,
                finalState = RideRequestState.ACCEPTED_VERIFIED,
                message = "Ride acceptance verified."
            )
        }
        return AcceptanceVerificationResult(
            verified = false,
            finalState = RideRequestState.ACCEPTANCE_FAILED,
            message = "Unable to verify ride acceptance from screen state."
        )
    }
}
