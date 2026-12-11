package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RideAssistPhase2Tests {

    @Test
    fun stateMachine_neverClaimsActiveWhenListenerGrantedButDisconnected() {
        // Reproduces real-world Android 16 / Xiaomi HyperOS post-upgrade unbound listener state
        val decision = RideAssistServiceStateMachine.evaluateAssistantOperationalState(
            storedActive = true,
            listenerGranted = true,
            listenerConnected = false,
            entitlementValid = true,
            overlayPermissionGranted = true,
            overlayRunning = false
        )
        assertFalse(decision.effectiveAssistantActive)
        assertEquals(AssistantOperationalStatus.LISTENER_RECONNECTING, decision.status)
        assertFalse(decision.shouldClearStaleActiveFlag)
        assertTrue(decision.shouldRequestListenerRebind)
        assertFalse(decision.shouldStopFloatingOverlay)
    }

    @Test
    fun stateMachine_reportsActiveOnlyWhenAllPrerequisitesAndLiveListenerHold() {
        val decision = RideAssistServiceStateMachine.evaluateAssistantOperationalState(
            storedActive = true,
            listenerGranted = true,
            listenerConnected = true,
            entitlementValid = true,
            overlayPermissionGranted = true,
            overlayRunning = true
        )
        assertTrue(decision.effectiveAssistantActive)
        assertEquals(AssistantOperationalStatus.ACTIVE, decision.status)
        assertFalse(decision.shouldClearStaleActiveFlag)
        assertFalse(decision.shouldRequestListenerRebind)
        assertFalse(decision.shouldStopFloatingOverlay)
    }

    @Test
    fun stateMachine_neverSilentlyReactivatesWhenSavedPreferenceIsOff() {
        val decision = RideAssistServiceStateMachine.evaluateAssistantOperationalState(
            storedActive = false,
            listenerGranted = true,
            listenerConnected = true,
            entitlementValid = true,
            overlayPermissionGranted = true,
            overlayRunning = false
        )
        assertFalse(decision.effectiveAssistantActive)
        assertEquals(AssistantOperationalStatus.OFF, decision.status)
        assertFalse(decision.shouldClearStaleActiveFlag)
        assertFalse(decision.shouldRequestListenerRebind)
    }

    @Test
    fun stateMachine_handlesPermissionRevocationAndOverlayPermissionLoss() {
        val listenerRevoked = RideAssistServiceStateMachine.evaluateAssistantOperationalState(
            storedActive = true,
            listenerGranted = false,
            listenerConnected = false,
            entitlementValid = true,
            overlayPermissionGranted = true,
            overlayRunning = true
        )
        assertFalse(listenerRevoked.effectiveAssistantActive)
        assertEquals(AssistantOperationalStatus.PERMISSION_REQUIRED, listenerRevoked.status)
        assertTrue(listenerRevoked.shouldClearStaleActiveFlag)
        assertFalse(listenerRevoked.shouldRequestListenerRebind)

        val overlayRevoked = RideAssistServiceStateMachine.evaluateAssistantOperationalState(
            storedActive = true,
            listenerGranted = true,
            listenerConnected = true,
            entitlementValid = true,
            overlayPermissionGranted = false,
            overlayRunning = true
        )
        assertTrue(overlayRevoked.shouldStopFloatingOverlay)
    }

    @Test
    fun stateMachine_clearsActiveAndStopsOverlayWhenEntitlementExpires() {
        val decision = RideAssistServiceStateMachine.evaluateAssistantOperationalState(
            storedActive = true,
            listenerGranted = true,
            listenerConnected = true,
            entitlementValid = false,
            overlayPermissionGranted = true,
            overlayRunning = true
        )
        assertFalse(decision.effectiveAssistantActive)
        assertEquals(AssistantOperationalStatus.ENTITLEMENT_EXPIRED, decision.status)
        assertTrue(decision.shouldClearStaleActiveFlag)
        assertTrue(decision.shouldStopFloatingOverlay)
    }

    @Test
    fun stateMachine_preventsDuplicateForegroundServiceAndEnforcesGuards() {
        assertEquals(
            OverlayStartDecision.REJECT_NO_OVERLAY_PERMISSION,
            RideAssistServiceStateMachine.evaluateOverlayStart(
                overlayPermissionGranted = false,
                entitlementValid = true,
                alreadyRunning = false
            )
        )
        assertEquals(
            OverlayStartDecision.REJECT_NO_VALID_ENTITLEMENT,
            RideAssistServiceStateMachine.evaluateOverlayStart(
                overlayPermissionGranted = true,
                entitlementValid = false,
                alreadyRunning = false
            )
        )
        assertEquals(
            OverlayStartDecision.REFRESH_EXISTING_OVERLAY,
            RideAssistServiceStateMachine.evaluateOverlayStart(
                overlayPermissionGranted = true,
                entitlementValid = true,
                alreadyRunning = true
            )
        )
        assertEquals(
            OverlayStartDecision.START_NEW_FOREGROUND_SERVICE,
            RideAssistServiceStateMachine.evaluateOverlayStart(
                overlayPermissionGranted = true,
                entitlementValid = true,
                alreadyRunning = false
            )
        )
    }

    @Test
    fun stateMachine_validatesPendingPaymentRecoveryWindowAndIntegrity() {
        val now = 1_750_000_000_000L
        assertEquals(
            PendingPaymentRecoveryDecision.VALID_FOR_VERIFICATION,
            RideAssistServiceStateMachine.evaluatePendingPaymentRecovery(
                orderId = "order_phase2_1",
                paymentId = "pay_phase2_1",
                signature = "sig_abc123",
                savedAtMs = now - 60_000L,
                nowMs = now,
                expectedOrderId = "order_phase2_1"
            )
        )
        assertEquals(
            PendingPaymentRecoveryDecision.EXPIRED_TTL,
            RideAssistServiceStateMachine.evaluatePendingPaymentRecovery(
                orderId = "order_phase2_1",
                paymentId = "pay_phase2_1",
                signature = "sig_abc123",
                savedAtMs = now - (RideAssistServiceStateMachine.DEFAULT_PENDING_PAYMENT_TTL_MS + 1_000L),
                nowMs = now
            )
        )
        // Clock rolled backwards must fail closed
        assertEquals(
            PendingPaymentRecoveryDecision.EXPIRED_TTL,
            RideAssistServiceStateMachine.evaluatePendingPaymentRecovery(
                orderId = "order_phase2_1",
                paymentId = "pay_phase2_1",
                signature = "sig_abc123",
                savedAtMs = now + 10_000L,
                nowMs = now
            )
        )
        assertEquals(
            PendingPaymentRecoveryDecision.INCOMPLETE_DATA,
            RideAssistServiceStateMachine.evaluatePendingPaymentRecovery(
                orderId = "order_phase2_1",
                paymentId = "",
                signature = "sig_abc123",
                savedAtMs = now - 1_000L,
                nowMs = now
            )
        )
        assertEquals(
            PendingPaymentRecoveryDecision.ORDER_MISMATCH,
            RideAssistServiceStateMachine.evaluatePendingPaymentRecovery(
                orderId = "order_other",
                paymentId = "pay_phase2_1",
                signature = "sig_abc123",
                savedAtMs = now - 1_000L,
                nowMs = now,
                expectedOrderId = "order_phase2_1"
            )
        )
    }
}
