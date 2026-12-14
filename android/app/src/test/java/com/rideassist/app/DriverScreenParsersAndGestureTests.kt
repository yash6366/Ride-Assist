package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverScreenParsersAndGestureTests {

    @Test
    fun supportedApps_resolvesAllFourDriverPackages() {
        assertTrue(SupportedApps.isSupportedDriverApp(SupportedApps.UBER))
        assertTrue(SupportedApps.isSupportedDriverApp(SupportedApps.OLA))
        assertTrue(SupportedApps.isSupportedDriverApp(SupportedApps.RAPIDO))
        assertTrue(SupportedApps.isSupportedDriverApp(SupportedApps.NAMMA_YATRI))

        assertTrue(SupportedApps.parserFor(SupportedApps.UBER) is UberParser)
        assertTrue(SupportedApps.parserFor(SupportedApps.OLA) is OlaParser)
        assertTrue(SupportedApps.parserFor(SupportedApps.RAPIDO) is RapidoParser)
        assertTrue(SupportedApps.parserFor(SupportedApps.RAPIDO_CAPTAIN) is RapidoParser)
        assertTrue(SupportedApps.parserFor(SupportedApps.NAMMA_YATRI) is NammaYatriParser)
        assertEquals(null, SupportedApps.parserFor("com.unknown.app"))
    }

    @Test
    fun platformParsers_matchExpectedAcceptButtons() {
        assertTrue(UberParser().acceptButtonRegex.matches("Accept"))
        assertTrue(UberParser().acceptButtonRegex.matches("Match"))
        assertTrue(OlaParser().acceptButtonRegex.matches("Accept Ride"))
        assertTrue(OlaParser().acceptButtonRegex.matches("Confirm Booking"))
        assertTrue(RapidoParser().acceptButtonRegex.matches("Accept Order"))
        assertTrue(RapidoParser().acceptButtonRegex.matches("Take Ride"))
        assertTrue(NammaYatriParser().acceptButtonRegex.matches("Accept"))
        assertTrue(NammaYatriParser().acceptButtonRegex.matches("Confirm Ride"))
    }

    @Test
    fun gesturePerformer_validatesActiveWindowAndOfferOwnership() {
        assertTrue(
            GesturePerformer.isOfferControlValid(
                activeWindowPackage = "com.ubercab.driver",
                offerPackage = "com.ubercab.driver",
                nodePackage = "com.ubercab.driver",
                isVisibleToUser = true,
                isEnabled = true
            )
        )
        // Reject when active window switched to another app
        assertFalse(
            GesturePerformer.isOfferControlValid(
                activeWindowPackage = "com.whatsapp",
                offerPackage = "com.ubercab.driver",
                nodePackage = "com.ubercab.driver",
                isVisibleToUser = true,
                isEnabled = true
            )
        )
        // Reject when node belongs to a different package
        assertFalse(
            GesturePerformer.isOfferControlValid(
                activeWindowPackage = "com.ubercab.driver",
                offerPackage = "com.ubercab.driver",
                nodePackage = "com.olacabs.oladriver",
                isVisibleToUser = true,
                isEnabled = true
            )
        )
        // Reject when node is hidden or disabled
        assertFalse(
            GesturePerformer.isOfferControlValid(
                activeWindowPackage = "com.ubercab.driver",
                offerPackage = "com.ubercab.driver",
                nodePackage = "com.ubercab.driver",
                isVisibleToUser = false,
                isEnabled = true
            )
        )
    }

    @Test
    fun hybridEnrichmentAfterNotification_stillProducesEligibleAcceptPlan() {
        RideDetectionEngine.resetForTests()
        val notif = RideDetectionEngine.processCandidate(
            packageName = SupportedApps.RAPIDO,
            title = "New Order ₹180",
            body = "Pickup 0.8 km away • Drop 5.4 km",
            source = DetectionSource.NOTIFICATION,
            sourceKey = "n:rapido:1",
            postTimeMs = 1000L,
            nowMs = 1000L,
            minimumFareInr = 100,
            hasAcceptAction = false
        )
        assertTrue(notif.accepted)
        assertFalse(notif.alreadyAlerted)

        val a11y = RideDetectionEngine.processCandidate(
            packageName = SupportedApps.RAPIDO,
            title = null,
            body = "New Order ₹180\nAccept Order",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:com.rapido.rider",
            postTimeMs = 1300L,
            nowMs = 1300L,
            minimumFareInr = 100,
            hasAcceptAction = true,
            acceptActionLabel = "Accept Order",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        )
        assertTrue(a11y.accepted)
        assertTrue(a11y.alreadyAlerted)
        val req = a11y.request!!
        assertTrue(req.hasAcceptAction)
        assertEquals(RideRequestState.AWAITING_CONFIRMATION, req.state)

        val plan = RideAcceptanceEngine.planAcceptance(
            request = req,
            autoAcceptAuthorized = true,
            manualConfirmRequested = false,
            emergencyStopped = false,
            accessibilityServiceConnected = true
        )
        assertTrue(plan.shouldProceed)
        assertEquals(AcceptanceStrategy.ACCESSIBILITY_ACTION, plan.strategy)
    }
}
