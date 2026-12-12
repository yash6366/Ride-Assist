package com.rideassist.app

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Accessibility detection: screen classification, coverage accounting, and the notification↔screen
 * correlation that keeps one offer from alerting twice. RideAssist reads screens and never taps them;
 * nothing here performs or simulates acceptance.
 */
class AccessibilityComparisonTests {

    @Before fun setUp() = RideDetectionEngine.resetForTests()
    @After fun tearDown() = RideDetectionEngine.resetForTests()

    // ---- pure screen classifier ----

    @Test fun classify_readableScreenIsStandard() {
        assertEquals(ScreenInspectionType.STANDARD_ACCESSIBLE, AccessibilityScreenClassifier.classify(6, 40, false))
        assertEquals(ScreenInspectionType.STANDARD_ACCESSIBLE, AccessibilityScreenClassifier.classify(1, 2, true))
    }

    @Test fun classify_emptyCanvasOrSparseIsCustomRendered() {
        assertEquals(ScreenInspectionType.CUSTOM_RENDERED, AccessibilityScreenClassifier.classify(0, 80, true))
        assertEquals(ScreenInspectionType.CUSTOM_RENDERED, AccessibilityScreenClassifier.classify(0, 3, false))
    }

    @Test fun classify_emptyButPopulatedIsProtectedOrEmpty() {
        assertEquals(ScreenInspectionType.PROTECTED_OR_EMPTY, AccessibilityScreenClassifier.classify(0, 40, false))
    }

    // ---- coverage tally ----

    @Test fun coverage_countsAndReadableRatio() {
        var t = AccessibilityCoverageTally()
        assertNull(t.readableRatio)
        assertFalse(t.coverageDegraded())
        repeat(8) { t = t.record(ScreenInspectionType.STANDARD_ACCESSIBLE) }
        repeat(2) { t = t.record(ScreenInspectionType.CUSTOM_RENDERED) }
        t = t.record(ScreenInspectionType.NOTIFICATION_ONLY) // not counted
        assertEquals(8, t.standard)
        assertEquals(2, t.custom)
        assertEquals(10, t.total)
        assertEquals(0.8, t.readableRatio!!, 0.0001)
        assertFalse(t.coverageDegraded())
    }

    @Test fun coverage_degradesWhenAppGoesUnreadable() {
        var t = AccessibilityCoverageTally()
        repeat(25) { t = t.record(ScreenInspectionType.CUSTOM_RENDERED) }
        t = t.record(ScreenInspectionType.STANDARD_ACCESSIBLE)
        assertTrue("mostly unreadable over enough samples", t.coverageDegraded())
        // Too few samples: not flagged yet.
        var few = AccessibilityCoverageTally()
        repeat(5) { few = few.record(ScreenInspectionType.CUSTOM_RENDERED) }
        assertFalse(few.coverageDegraded())
    }

    // ---- notification ↔ screen correlation ----

    private val cfg = SmartFilterConfig(minimumFareInr = 100)

    private fun notif(fare: Int, nowMs: Long) = RideDetectionEngine.processCandidate(
        packageName = "com.ubercab.driver",
        title = "New trip request",
        body = "₹$fare • 2.0 km away • 9.0 km trip",
        source = DetectionSource.NOTIFICATION,
        sourceKey = "n:$fare",
        postTimeMs = nowMs,
        nowMs = nowMs,
        config = cfg,
        hasAcceptAction = false,
        acceptActionLabel = null,
        screenType = ScreenInspectionType.NOTIFICATION_ONLY
    )

    private fun screen(fare: Int, nowMs: Long) = RideDetectionEngine.processCandidate(
        packageName = "com.ubercab.driver",
        title = null,
        body = "New trip request\n₹$fare\nIndiranagar → Airport\n9.0 km trip\nAccept",
        source = DetectionSource.ACCESSIBILITY_WINDOW,
        sourceKey = "a11y:com.ubercab.driver",
        postTimeMs = nowMs,
        nowMs = nowMs,
        config = cfg,
        hasAcceptAction = true,
        acceptActionLabel = "Accept",
        screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
    )

    @Test fun sameOfferFromBothSources_alertsOnceAndMergesToHybrid() {
        val first = notif(250, 1_000L)
        assertTrue(first.accepted)
        assertFalse(first.duplicate)

        // The screen view of the SAME offer must not raise a second alert.
        val second = screen(250, 3_000L)
        assertFalse("no second fresh alert", second.accepted && !second.alreadyAlerted)
        assertTrue(second.alreadyAlerted || second.duplicate)

        val req = RideDetectionEngine.getCurrentRequest()!!
        assertEquals(DetectionSource.HYBRID, req.source)
        // The screen view enriched the accept-button metadata the notification lacked.
        assertTrue(req.hasAcceptAction)
        assertEquals("Accept", req.acceptActionLabel)
    }

    @Test fun differentFare_isTreatedAsADifferentOffer() {
        assertTrue(notif(250, 1_000L).accepted)
        val other = screen(410, 2_000L)
        assertTrue("a genuinely different offer is not merged away", other.accepted && !other.duplicate)
    }
}
