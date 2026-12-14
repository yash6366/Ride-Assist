package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class RideAssistAccessibilityUpgradeTests {

    @Before
    fun setUp() {
        RideDetectionEngine.resetForTests()
    }

    @Test
    fun rideDetection_parsesAndValidatesAndTransitionsToAwaitingConfirmation() {
        val res = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "New Uber Ride Request",
            body = "Fare: ₹420 • 14.5 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.NOTIFICATION,
            sourceKey = "notif-1",
            postTimeMs = 10_000L,
            nowMs = 10_100L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City"
        )

        assertTrue(res.accepted)
        assertFalse(res.duplicate)
        val req = res.request
        assertNotNull(req)
        assertEquals(420.0, req!!.fareInr, 0.01)
        assertEquals(14.5, req.distanceKm!!, 0.01)
        assertEquals("Majestic", req.pickupLocation)
        assertEquals("Electronic City", req.destinationLocation)
        assertEquals(RideRequestState.AWAITING_CONFIRMATION, req.state)
        assertTrue(req.isEligible)
    }

    @Test
    fun rideDetection_preventsDuplicatesAcrossNotificationAndAccessibility_whileEnrichingMetadata() {
        val first = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "New Ride",
            body = "Fare ₹380 • 12 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.NOTIFICATION,
            sourceKey = "notif-uber-1",
            postTimeMs = 20_000L,
            nowMs = 20_100L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City",
            hasAcceptAction = false,
            screenType = ScreenInspectionType.NOTIFICATION_ONLY
        )
        assertTrue(first.accepted)
        assertFalse(first.duplicate)

        // Same ride arrives from AccessibilityService with Accept button metadata -> enriches instead of duplicating
        val second = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "New Ride",
            body = "Fare ₹380 • 12 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:com.ubercab.driver",
            postTimeMs = 20_500L,
            nowMs = 20_500L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City",
            hasAcceptAction = true,
            acceptActionLabel = "Accept Ride",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        )
        assertTrue(second.accepted)
        assertFalse(second.duplicate)
        assertEquals(DetectionSource.HYBRID, second.request?.source)
        assertTrue(second.request?.hasAcceptAction == true)

        // Exact duplicate from accessibility window -> suppressed
        val third = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "New Ride",
            body = "Fare ₹380 • 12 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:com.ubercab.driver",
            postTimeMs = 21_000L,
            nowMs = 21_000L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City",
            hasAcceptAction = true,
            acceptActionLabel = "Accept Ride",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        )
        assertFalse(third.accepted)
        assertTrue(third.duplicate)
    }

    @Test
    fun rideDetection_worksForArbitraryNonHardcodedPackageName() {
        val res = RideDetectionEngine.processCandidate(
            packageName = "com.example.localtaxi.driver",
            title = "Ride Offer",
            body = "Fare ₹310 • 8 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:com.example.localtaxi.driver",
            postTimeMs = 30_000L,
            nowMs = 30_100L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City",
            hasAcceptAction = true,
            acceptActionLabel = "Accept",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        )
        assertTrue(res.accepted)
        assertEquals("com.example.localtaxi.driver", res.request?.packageName)
        assertTrue(res.request?.isEligible == true)
    }

    @Test
    fun acceptanceEngine_requiresExplicitAuthorizationOrManualConfirm() {
        val req = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "Ride",
            body = "Fare ₹400 • 10 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:1",
            postTimeMs = 1000L,
            nowMs = 1000L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City",
            hasAcceptAction = true,
            acceptActionLabel = "Accept",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        ).request!!

        val blockedPlan = RideAcceptanceEngine.planAcceptance(
            request = req,
            autoAcceptAuthorized = false,
            manualConfirmRequested = false,
            emergencyStopped = false,
            accessibilityServiceConnected = true
        )
        assertFalse(blockedPlan.shouldProceed)
        assertEquals(AcceptanceStrategy.MANUAL_CONFIRMATION_REQUIRED, blockedPlan.strategy)

        val authorizedPlan = RideAcceptanceEngine.planAcceptance(
            request = req,
            autoAcceptAuthorized = true,
            manualConfirmRequested = false,
            emergencyStopped = false,
            accessibilityServiceConnected = true
        )
        assertTrue(authorizedPlan.shouldProceed)
        assertEquals(AcceptanceStrategy.ACCESSIBILITY_ACTION, authorizedPlan.strategy)
    }

    @Test
    fun acceptanceEngine_fallsBackToManualOnCustomRenderedScreen() {
        val req = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "Ride",
            body = "Fare ₹400 • 10 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.NOTIFICATION,
            sourceKey = "n:1",
            postTimeMs = 1000L,
            nowMs = 1000L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City",
            hasAcceptAction = false,
            screenType = ScreenInspectionType.CUSTOM_RENDERED
        ).request!!

        val plan = RideAcceptanceEngine.planAcceptance(
            request = req,
            autoAcceptAuthorized = true,
            manualConfirmRequested = true,
            emergencyStopped = false,
            accessibilityServiceConnected = true
        )
        assertFalse(plan.shouldProceed)
        assertEquals(AcceptanceStrategy.MANUAL_CONFIRMATION_REQUIRED, plan.strategy)
    }

    @Test
    fun acceptanceVerification_neverClaimsAcceptedWithoutVerificationEvidence() {
        val unverified = RideAcceptanceEngine.verifyAcceptanceOutcome(
            evidence = PostClickScreenEvidence(
                acceptButtonStillVisible = true,
                confirmationTextDetected = false,
                windowChangedOrDismissed = false
            ),
            emergencyStopped = false
        )
        assertFalse(unverified.verified)
        assertEquals(RideRequestState.ACCEPTANCE_FAILED, unverified.finalState)

        val verified = RideAcceptanceEngine.verifyAcceptanceOutcome(
            evidence = PostClickScreenEvidence(
                acceptButtonStillVisible = false,
                confirmationTextDetected = true,
                windowChangedOrDismissed = true
            ),
            emergencyStopped = false
        )
        assertTrue(verified.verified)
        assertEquals(RideRequestState.ACCEPTED_VERIFIED, verified.finalState)
    }

    @Test
    fun emergencyStop_haltsActiveRequestAndBlocksSubsequentProcessing() {
        val first = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "Ride",
            body = "Fare ₹450 • 10 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:stop-test",
            postTimeMs = 1000L,
            nowMs = 1000L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City",
            hasAcceptAction = true,
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        ).request!!

        val stopped = RideDetectionEngine.triggerEmergencyStop(2000L)
        assertEquals(RideRequestState.EMERGENCY_STOPPED, stopped?.state)
        assertTrue(RideDetectionEngine.isEmergencyStopped())

        val plan = RideAcceptanceEngine.planAcceptance(
            request = first,
            autoAcceptAuthorized = true,
            manualConfirmRequested = true,
            emergencyStopped = true,
            accessibilityServiceConnected = true
        )
        assertFalse(plan.shouldProceed)
        assertEquals(AcceptanceStrategy.EMERGENCY_STOPPED, plan.strategy)

        val blockedNext = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "Ride 2",
            body = "Fare ₹500 • 10 km • Pickup: Majestic • Drop: Electronic City",
            source = DetectionSource.NOTIFICATION,
            sourceKey = "n:2",
            postTimeMs = 3000L,
            nowMs = 3000L,
            minimumFareInr = 250, comparisonMethod = "gte", locationFilterEnabled = true, fromLocation = "Majestic", toLocation = "Electronic City"
        )
        assertFalse(blockedNext.accepted)
    }

    @Test
    fun voiceCommandParser_parsesAcceptDismissRepeatAndEmergencyStop() {
        assertEquals(VoiceCommand.CONFIRM_ACCEPT, RideAssistVoiceConfirmationManager.parseVoiceCommand("Yes accept"))
        assertEquals(VoiceCommand.CONFIRM_ACCEPT, RideAssistVoiceConfirmationManager.parseVoiceCommand("confirm"))
        assertEquals(VoiceCommand.DISMISS, RideAssistVoiceConfirmationManager.parseVoiceCommand("Reject ride"))
        assertEquals(VoiceCommand.EMERGENCY_STOP, RideAssistVoiceConfirmationManager.parseVoiceCommand("Emergency stop"))
        assertEquals(VoiceCommand.REPEAT_DETAILS, RideAssistVoiceConfirmationManager.parseVoiceCommand("Repeat again"))
        assertNull(RideAssistVoiceConfirmationManager.parseVoiceCommand("hello world"))
    }
}
