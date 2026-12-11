package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RideAssistPhase3Tests {

    @Test
    fun opportunityEngine_matchesGoldenFixturesAndRemainsDeterministic() {
        // 1. Strong Match (Uber)
        val strong = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "com.ubercab.driver",
            title = "Uber Driver",
            body = "Est. fare ₹520 • Bengaluru Majestic → Electronic City • 18 km • 42 min",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(
                minimumFareInr = 300,
                fareComparisonMethod = "gte",
                locationFilterEnabled = true,
                fromLocation = "Bengaluru Majestic",
                toLocation = "Electronic City",
                minimumFarePerKmInr = 20.0,
                maxDistanceKm = 25.0,
                maxDurationMin = 60,
                minimumOpportunityScore = 60
            )
        )
        assertEquals(52000L, strong.detectedFarePaise)
        assertEquals(18.0, strong.distanceKm!!, 0.01)
        assertEquals(42, strong.durationMin)
        assertEquals(28.89, strong.farePerKmInr!!, 0.01)
        assertEquals(RouteMatchStatus.MATCHED, strong.routeMatchStatus)
        assertEquals(OpportunityClassification.STRONG_MATCH, strong.classification)
        assertTrue(strong.shouldAlertDriver)
        assertTrue(strong.score in 90..100)

        // 2. Good Match without distance (Rapido)
        val good = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "com.rapido.rider",
            title = "New Ride Request",
            body = "Fare ₹360 • Pickup: Indiranagar • Drop: Whitefield",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(minimumFareInr = 300, maximumFareInr = 800, fareComparisonMethod = "gte")
        )
        assertEquals(36000L, good.detectedFarePaise)
        assertNull(good.distanceKm)
        assertEquals(OpportunityClassification.GOOD_MATCH, good.classification)
        assertTrue(good.shouldAlertDriver)
        assertTrue(good.score in 70..85)

        // 3. Exceeds Max Fare (Porter Partner)
        val overMax = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "com.theporter.android.driverapp",
            title = "Porter Partner",
            body = "Est. fare Rs. 1,500 • Peenya → Hosur • 45 km",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(minimumFareInr = 300, maximumFareInr = 1200)
        )
        assertEquals(150000L, overMax.detectedFarePaise)
        assertEquals(OpportunityClassification.REJECTED, overMax.classification)
        assertFalse(overMax.shouldAlertDriver)

        // 4. Reversed route rejected (Ola)
        val reversed = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "com.olacabs.oladriver",
            title = "Ola Driver",
            body = "Est. fare ₹450 • Electronic City → Bengaluru Majestic • 18 km",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(
                minimumFareInr = 300,
                locationFilterEnabled = true,
                fromLocation = "Bengaluru Majestic",
                toLocation = "Electronic City"
            )
        )
        assertEquals(RouteMatchStatus.MISMATCH, reversed.routeMatchStatus)
        assertEquals(OpportunityClassification.REJECTED, reversed.classification)
        assertFalse(reversed.shouldAlertDriver)

        // 5. Missing distance when minFarePerKm required -> INCOMPLETE_DATA (inDrive)
        val incompleteDist = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "sinet.startup.inDriver",
            title = "inDrive Driver",
            body = "Offer INR 420 • MG Road → Hebbal",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(minimumFareInr = 300, minimumFarePerKmInr = 20.0)
        )
        assertEquals(OpportunityClassification.INCOMPLETE_DATA, incompleteDist.classification)
        assertFalse(incompleteDist.shouldAlertDriver)

        // 6. Promotional message rejected (Uber)
        val promo = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "com.ubercab.driver",
            title = "Festive Bonus Unlocked",
            body = "Complete 5 trips and earn ₹500 bonus cashback today!",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(minimumFareInr = 300)
        )
        assertNull(promo.detectedFarePaise)
        assertEquals(OpportunityClassification.REJECTED, promo.classification)
        assertEquals(0, promo.score)

        // 7. Score below driver's minimum acceptable score -> NEEDS_REVIEW
        val review = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "com.rapido.captain",
            title = "Rapido Captain",
            body = "Fare ₹300",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(minimumFareInr = 300, minimumOpportunityScore = 75)
        )
        assertEquals(OpportunityClassification.NEEDS_REVIEW, review.classification)
        assertFalse(review.shouldAlertDriver)
    }

    @Test
    fun deduplicator_handlesUpdatesOutOfOrderAndRapidDuplicates() {
        val dedupe = OpportunityEventDeduplicator(dedupeWindowMs = 30_000L, maxTrackedEntries = 10)
        val fp1 = dedupe.computeStableFingerprint("uber", 45000L, "Majestic", "Electronic City", 18.0)
        val fp2 = dedupe.computeStableFingerprint("uber", 52000L, "Majestic", "Electronic City", 18.0)

        assertEquals(DedupeDecision.ACCEPT_NEW, dedupe.evaluate("key1", fp1, 1000L, 1000L))
        // Rapid identical duplicate suppressed
        assertEquals(DedupeDecision.SUPPRESS_DUPLICATE, dedupe.evaluate("key1", fp1, 1100L, 1100L))
        // Legitimate fare update on same key accepted
        assertEquals(DedupeDecision.ACCEPT_UPDATE, dedupe.evaluate("key1", fp2, 2000L, 2000L))
        // Out-of-order stale postTime ignored
        assertEquals(DedupeDecision.IGNORE_OUT_OF_ORDER, dedupe.evaluate("key1", fp1, 1500L, 2500L))

        // Bounded 256-entry eviction under high volume (300 entries)
        val bounded = OpportunityEventDeduplicator(dedupeWindowMs = 30_000L, maxTrackedEntries = 256)
        for (i in 0 until 300) {
            val fp = bounded.computeStableFingerprint("uber", (30000L + i * 100L), "Area$i", "Dest$i", 10.0)
            assertEquals(DedupeDecision.ACCEPT_NEW, bounded.evaluate("k_$i", fp, 1000L + i, 1000L + i))
        }

        // Sub-0.5km (400m) must NOT compute farePerKmInr and must fail minFarePerKm cleanly
        val subHalfKm = RideAssistOpportunityEngine.evaluateOpportunity(
            packageName = "com.ubercab.driver",
            title = "Uber Driver",
            body = "Est. fare ₹350 • Indiranagar → Domlur • 400m • 5 min",
            timestampMs = 1_750_000_000_000L,
            config = SmartFilterConfig(minimumFareInr = 300, minimumFarePerKmInr = 20.0)
        )
        assertEquals(0.4, subHalfKm.distanceKm!!, 0.01)
        assertNull(subHalfKm.farePerKmInr)
        assertEquals(OpportunityClassification.INCOMPLETE_DATA, subHalfKm.classification)
    }
}
