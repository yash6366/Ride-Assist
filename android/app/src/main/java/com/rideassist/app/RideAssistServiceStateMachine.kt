package com.rideassist.app

/**
 * Pure, deterministic lifecycle & security state machine shared by RideAssistModule,
 * RideAssistForegroundService, RideNotificationListenerService, and RideAssistConfigStore.
 *
 * Guarantees:
 * - Never reports Assistant Active when NotificationListenerService is enabled in Settings
 *   but unbound/disconnected by the Android OS (e.g., Xiaomi HyperOS / Android 16 post-upgrade).
 * - Never silently reactivates the assistant when the driver's saved preference is OFF.
 * - Prevents duplicate foreground service launches (returns REFRESH_EXISTING when running).
 * - Validates entitlement and operational state transitions cleanly.
 */
enum class AssistantOperationalStatus(val wireValue: String) {
    ACTIVE("active"),
    LISTENER_RECONNECTING("listener_reconnecting"),
    PERMISSION_REQUIRED("permission_required"),
    ENTITLEMENT_EXPIRED("entitlement_expired"),
    OFF("off")
}

data class AssistantOperationalDecision(
    val effectiveAssistantActive: Boolean,
    val status: AssistantOperationalStatus,
    val shouldClearStaleActiveFlag: Boolean,
    val shouldRequestListenerRebind: Boolean,
    val shouldStopFloatingOverlay: Boolean
)

enum class OverlayStartDecision {
    START_NEW_FOREGROUND_SERVICE,
    REFRESH_EXISTING_OVERLAY,
    REJECT_NO_OVERLAY_PERMISSION,
    REJECT_NO_VALID_ENTITLEMENT
}

enum class PendingPaymentRecoveryDecision {
    VALID_FOR_VERIFICATION,
    EXPIRED_TTL,
    INCOMPLETE_DATA,
    ORDER_MISMATCH
}

object RideAssistServiceStateMachine {
    const val DEFAULT_PENDING_PAYMENT_TTL_MS = 15L * 60L * 1000L

    fun evaluateAssistantOperationalState(
        storedActive: Boolean,
        listenerGranted: Boolean,
        listenerConnected: Boolean,
        entitlementValid: Boolean,
        overlayPermissionGranted: Boolean,
        overlayRunning: Boolean
    ): AssistantOperationalDecision {
        val shouldStopOverlay = overlayRunning && (!overlayPermissionGranted || !entitlementValid)

        if (!storedActive) {
            return AssistantOperationalDecision(
                effectiveAssistantActive = false,
                status = AssistantOperationalStatus.OFF,
                shouldClearStaleActiveFlag = false,
                shouldRequestListenerRebind = listenerGranted && !listenerConnected && entitlementValid,
                shouldStopFloatingOverlay = shouldStopOverlay
            )
        }

        if (!entitlementValid) {
            return AssistantOperationalDecision(
                effectiveAssistantActive = false,
                status = AssistantOperationalStatus.ENTITLEMENT_EXPIRED,
                shouldClearStaleActiveFlag = true,
                shouldRequestListenerRebind = false,
                shouldStopFloatingOverlay = overlayRunning
            )
        }

        if (!listenerGranted) {
            return AssistantOperationalDecision(
                effectiveAssistantActive = false,
                status = AssistantOperationalStatus.PERMISSION_REQUIRED,
                shouldClearStaleActiveFlag = true,
                shouldRequestListenerRebind = false,
                shouldStopFloatingOverlay = shouldStopOverlay
            )
        }

        if (!listenerConnected) {
            // Permission is granted and driver wants monitoring active, but Android has not bound
            // NotificationListenerService yet. Never claim ACTIVE; request sanctioned OS rebind.
            return AssistantOperationalDecision(
                effectiveAssistantActive = false,
                status = AssistantOperationalStatus.LISTENER_RECONNECTING,
                shouldClearStaleActiveFlag = false,
                shouldRequestListenerRebind = true,
                shouldStopFloatingOverlay = shouldStopOverlay
            )
        }

        return AssistantOperationalDecision(
            effectiveAssistantActive = true,
            status = AssistantOperationalStatus.ACTIVE,
            shouldClearStaleActiveFlag = false,
            shouldRequestListenerRebind = false,
            shouldStopFloatingOverlay = shouldStopOverlay
        )
    }

    fun evaluateOverlayStart(
        overlayPermissionGranted: Boolean,
        entitlementValid: Boolean,
        alreadyRunning: Boolean
    ): OverlayStartDecision {
        if (!overlayPermissionGranted) return OverlayStartDecision.REJECT_NO_OVERLAY_PERMISSION
        if (!entitlementValid) return OverlayStartDecision.REJECT_NO_VALID_ENTITLEMENT
        if (alreadyRunning) return OverlayStartDecision.REFRESH_EXISTING_OVERLAY
        return OverlayStartDecision.START_NEW_FOREGROUND_SERVICE
    }

    fun evaluatePendingPaymentRecovery(
        orderId: String?,
        paymentId: String?,
        signature: String?,
        savedAtMs: Long,
        nowMs: Long,
        expectedOrderId: String? = null,
        ttlMs: Long = DEFAULT_PENDING_PAYMENT_TTL_MS
    ): PendingPaymentRecoveryDecision {
        if (orderId.isNullOrBlank() || paymentId.isNullOrBlank() || signature.isNullOrBlank()) {
            return PendingPaymentRecoveryDecision.INCOMPLETE_DATA
        }
        if (savedAtMs <= 0L || nowMs < savedAtMs || (nowMs - savedAtMs) > ttlMs) {
            return PendingPaymentRecoveryDecision.EXPIRED_TTL
        }
        if (!expectedOrderId.isNullOrBlank() && orderId != expectedOrderId) {
            return PendingPaymentRecoveryDecision.ORDER_MISMATCH
        }
        return PendingPaymentRecoveryDecision.VALID_FOR_VERIFICATION
    }
}
