package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Regression tests for defects found in the final verification audit (docs/final-verification/FINAL_AUDIT.md). */
class RideAssistFinalAuditRegressionTests {

    private val config = SmartFilterConfig(
        minimumFareInr = 100,
        maximumFareInr = 5000,
        fareComparisonMethod = "gte",
        locationFilterEnabled = false,
        fromLocation = null,
        toLocation = null
    )

    @Before
    fun setUp() {
        RideDetectionEngine.resetForTests()
    }

    @Test
    fun accessibilityGate_emptySelectionInspectsNoApps() {
        // Previously an empty selection made the accessibility service scan every app on the phone.
        assertFalse(RideAssistFareParser.shouldInspectAccessibilityPackage("com.whatsapp", emptySet()))
        assertFalse(RideAssistFareParser.shouldInspectAccessibilityPackage("com.ubercab.driver", emptySet()))
    }

    @Test
    fun accessibilityGate_onlyEnabledRideAppsAreInspected() {
        val enabled = setOf("com.ubercab.driver", "com.rapido.rider")
        assertTrue(RideAssistFareParser.shouldInspectAccessibilityPackage("com.ubercab.driver", enabled))
        assertFalse(RideAssistFareParser.shouldInspectAccessibilityPackage("com.google.android.apps.maps", enabled))
        assertFalse(RideAssistFareParser.shouldInspectAccessibilityPackage("com.olacabs.oladriver", enabled))
    }

    @Test
    fun accessibilityGate_isAliasAwareLikeNotificationListener() {
        // Rapido ships under two package names; enabling one must cover the other on both detection paths.
        assertTrue(RideAssistFareParser.shouldInspectAccessibilityPackage("com.rapido.captain", setOf("com.rapido.rider")))
    }

    @Test
    fun spokenSummary_neverPromisesAutomaticAcceptance() {
        val res = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "New trip request",
            body = "Fare ₹320 • Pickup: Majestic • Drop: Indiranagar • 6.2 km",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:com.ubercab.driver",
            postTimeMs = 1_000L,
            nowMs = 1_000L,
            config = config,
            hasAcceptAction = true,
            acceptActionLabel = "Accept",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        )
        val req = res.request
        assertNotNull(req)
        val spoken = RideDetectionEngine.formatSpokenSummary(req!!)
        assertFalse(spoken.contains("Say Accept"))
        assertTrue(spoken.contains("Accept it in the ride app"))
    }

    @Test
    fun acceptancePlan_neverClaimsToDispatchAClick() {
        val res = RideDetectionEngine.processCandidate(
            packageName = "com.ubercab.driver",
            title = "New trip request",
            body = "Fare ₹450 • Pickup: Majestic • Drop: Whitefield • 14 km",
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:com.ubercab.driver",
            postTimeMs = 2_000L,
            nowMs = 2_000L,
            config = config,
            hasAcceptAction = true,
            acceptActionLabel = "Accept",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        )
        val plan = RideAcceptanceEngine.planAcceptance(
            request = res.request!!,
            autoAcceptAuthorized = true,
            manualConfirmRequested = false,
            emergencyStopped = false,
            accessibilityServiceConnected = true
        )
        assertEquals(AcceptanceStrategy.ACCESSIBILITY_ACTION, plan.strategy)
        assertFalse(plan.reason.contains("Dispatching", ignoreCase = true))
        assertTrue(plan.reason.contains("yourself"))
    }

    @Test
    fun noPlatformAdvertisesAuthorizedAcceptance() {
        AuthorizedPlatformBoundary.getCapabilityRegistry().forEach { cap ->
            assertFalse("${cap.platformSlug} must not claim acceptance", cap.supportsAuthorizedAcceptance)
        }
    }

    @Test
    fun deliveryAppsAreNotRecognisedAsSupportedPlatforms() {
        // Swiggy / Zomato have no parser or capability entry; they must not be silently treated as supported.
        assertEquals(null, AuthorizedPlatformBoundary.getCapability("swiggy"))
        assertEquals(null, AuthorizedPlatformBoundary.getCapability("zomato"))
    }
}
