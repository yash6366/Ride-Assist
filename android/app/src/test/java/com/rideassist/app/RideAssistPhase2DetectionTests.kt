package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Phase 2: ride detection accuracy, fare filtering and duplicate-alert regressions.
 *
 * IMPORTANT: every notification text below is SYNTHETIC. It is modelled on the general shape of Indian
 * ride-hailing driver notifications (fare, pickup ETA/distance, trip distance, locations) but was NOT captured
 * from a real Uber/Ola/Rapido device. Real formats must be captured per
 * docs/final-verification/MANUAL_TEST_PLAN.md and added here as fixtures before claiming real-world accuracy.
 */
class RideAssistPhase2DetectionTests {

    private val uber = "com.ubercab.driver"
    private val ola = "com.olacabs.oladriver"
    private val rapido = "com.rapido.rider"

    private val open = SmartFilterConfig(minimumFareInr = 100, maximumFareInr = 5000)

    @Before
    fun setUp() {
        RideDetectionEngine.resetForTests()
    }

    private fun metrics(pkg: String, title: String?, body: String?) =
        RideAssistFareParser.parserForPackage(pkg).extractMetrics(title, body)

    private fun evaluate(pkg: String, title: String?, body: String?, config: SmartFilterConfig = open) =
        RideAssistOpportunityEngine.evaluateOpportunity(pkg, title, body, 1_000L, config)

    // ---------- platform-specific parsers ----------

    @Test
    fun parserForPackage_returnsDedicatedParserPerPlatform() {
        assertTrue(RideAssistFareParser.parserForPackage(uber) is UberNotificationParser)
        assertTrue(RideAssistFareParser.parserForPackage(ola) is OlaNotificationParser)
        assertTrue(RideAssistFareParser.parserForPackage(rapido) is RapidoNotificationParser)
        assertTrue(RideAssistFareParser.parserForPackage("com.rapido.captain") is RapidoNotificationParser)
    }

    @Test
    fun uber_pickupDistanceListedFirstIsNotMistakenForTripDistance() {
        // Old parser took the FIRST km mention (the 1.2 km pickup) as the trip distance -> wildly wrong fare/km.
        val m = metrics(uber, "New trip request", "₹286 • 4 min (1.2 km) away • 9.8 km trip")
        assertEquals(9.8, m.tripDistanceKm!!, 0.001)
        assertEquals(1.2, m.pickupDistanceKm!!, 0.001)
        assertEquals(4, m.pickupEtaMin)
        val e = evaluate(uber, "New trip request", "₹286 • 4 min (1.2 km) away • 9.8 km trip")
        assertEquals(286.0, e.detectedFareInr!!, 0.001)
        assertEquals(9.8, e.distanceKm!!, 0.001)
        assertEquals(29.18, e.farePerKmInr!!, 0.01)
        assertEquals(1.2, e.pickupDistanceKm!!, 0.001)
    }

    @Test
    fun rapido_labelledPickupAndDropDistances() {
        val body = "Pickup distance: 0.9 km | Drop distance: 6.4 km | Earn ₹92"
        val m = metrics(rapido, "New Order", body)
        assertEquals(6.4, m.tripDistanceKm!!, 0.001)
        assertEquals(0.9, m.pickupDistanceKm!!, 0.001)
        assertEquals(92.0, RideAssistFareParser.parserForPackage(rapido).extractFareInr("New Order", body)!!, 0.001)
    }

    @Test
    fun ola_tripDistanceBeforePickup_andMetresUnit() {
        val m = metrics(ola, "Booking request", "Trip distance 12.5 km • Customer is 800 m away • Fare ₹310")
        assertEquals(12.5, m.tripDistanceKm!!, 0.001)
        assertEquals(0.8, m.pickupDistanceKm!!, 0.001)
    }

    @Test
    fun unlabelledDistances_longestIsTrip_shorterIsPickup() {
        val m = metrics(uber, "Trip request", "₹180 · 0.6 km · 7.3 km")
        assertEquals(7.3, m.tripDistanceKm!!, 0.001)
        assertEquals(0.6, m.pickupDistanceKm!!, 0.001)
    }

    @Test
    fun singleUnlabelledDistance_isTripAndPickupIsUnknown() {
        val m = metrics(ola, "New ride", "Fare ₹240 • 8 km")
        assertEquals(8.0, m.tripDistanceKm!!, 0.001)
        assertNull(m.pickupDistanceKm)
    }

    @Test
    fun durations_tripAndPickupSeparated_includingHours() {
        val m = metrics(uber, "New trip request", "₹640 • 6 min away • 1 hr 5 min trip • 31 km trip")
        assertEquals(65, m.tripDurationMin)
        assertEquals(6, m.pickupEtaMin)
    }

    @Test
    fun fareRange_usesLowerBound() {
        val fare = RideAssistFareParser.extractFareInr("New trip request", "₹210 - ₹260 • 5.0 km trip")
        assertEquals(210.0, fare!!, 0.001)
    }

    @Test
    fun phoneNumberIsNeverTakenAsFare() {
        val fare = RideAssistFareParser.extractFareInr("Ride request", "Call 9876543210 • Fare ₹155")
        assertEquals(155.0, fare!!, 0.001)
    }

    // ---------- false positives ----------

    @Test
    fun nonRideNotifications_areNeverAlerted() {
        val samples = listOf(
            "Trip cancelled" to "The rider cancelled the trip. You received a ₹30 cancellation fee.",
            "Rider is waiting" to "Your rider is waiting at the pickup point.",
            "Rate your rider" to "How was your trip with Anil? Fare ₹212",
            "You're offline" to "Go online to start receiving requests.",
            "Request expired" to "You missed a trip request of ₹340.",
            "Tip received" to "You received a tip of ₹20 for your last trip.",
            "Weekly earnings" to "You earned ₹4,320 this week. Keep it up!",
        )
        for ((title, body) in samples) {
            val e = evaluate(uber, title, body)
            assertFalse("should not alert: $title / $body", e.shouldAlertDriver)
        }
    }

    @Test
    fun accessibilityScreen_earningsLinesAreStrippedBeforeFareExtraction() {
        val lines = listOf("Today ₹1,840", "Earnings this week ₹9,200", "Wallet balance ₹310", "₹164", "2.1 km away", "7.8 km trip", "Accept")
        val clean = RideAssistFareParser.sanitizeScreenLines(lines)
        assertFalse(clean.any { it.contains("1,840") || it.contains("9,200") || it.contains("310") })
        val fare = RideAssistFareParser.extractFareInr(null, clean.joinToString(" • "))
        assertEquals(164.0, fare!!, 0.001)
    }

    @Test
    fun accessibilityScreen_requiresRideRequestEvidence() {
        // A home/earnings screen with prices but no request phrasing and no Accept button is not a ride request.
        assertFalse(RideAssistFareParser.isLikelyRideRequestScreen(listOf("Today ₹1,840", "Trips 12"), acceptButtonVisible = false))
        assertTrue(RideAssistFareParser.isLikelyRideRequestScreen(listOf("₹164", "7.8 km trip"), acceptButtonVisible = true))
    }

    // ---------- missing / incomplete information ----------

    @Test
    fun missingFare_isIncompleteAndNotAlerted() {
        val e = evaluate(rapido, "New Order", "Pickup distance: 0.9 km | Drop distance: 6.4 km")
        assertNull(e.detectedFareInr)
        assertFalse(e.shouldAlertDriver)
        assertFalse(e.isEligible)
    }

    @Test
    fun emptyAndNullTextAreHandledSafely() {
        val e1 = evaluate(ola, null, null)
        val e2 = evaluate(ola, "", "   ")
        assertFalse(e1.shouldAlertDriver)
        assertFalse(e2.shouldAlertDriver)
        val m = metrics(ola, null, null)
        assertNull(m.tripDistanceKm)
        assertNull(m.pickupDistanceKm)
    }

    // ---------- driver fare filtering ----------

    @Test
    fun minimumFare_belowIsRejectedAboveIsAlerted() {
        val cfg = open.copy(minimumFareInr = 200)
        assertFalse(evaluate(uber, "New trip request", "₹180 • 6.0 km trip", cfg).shouldAlertDriver)
        assertTrue(evaluate(uber, "New trip request", "₹220 • 6.0 km trip", cfg).shouldAlertDriver)
        // Boundary: "gte" accepts exactly the minimum.
        assertTrue(evaluate(uber, "New trip request", "₹200 • 6.0 km trip", cfg).shouldAlertDriver)
    }

    @Test
    fun farePerKm_usesTripLegNotPickupLeg() {
        // ₹150 / 10 km = ₹15/km -> below a ₹18/km floor. The old first-match parser computed ₹150 / 1 km = ₹150/km.
        val cfg = open.copy(minimumFarePerKmInr = 18.0)
        val e = evaluate(uber, "New trip request", "₹150 • 3 min (1.0 km) away • 10.0 km trip", cfg)
        assertEquals(15.0, e.farePerKmInr!!, 0.01)
        assertFalse(e.shouldAlertDriver)
        assertEquals(OpportunityClassification.REJECTED, e.classification)

        val ok = evaluate(uber, "New trip request", "₹200 • 3 min (1.0 km) away • 10.0 km trip", cfg)
        assertTrue(ok.shouldAlertDriver)
    }

    @Test
    fun maxPickupDistance_rejectsFarPickupsAndHoldsUnknownOnes() {
        val cfg = open.copy(maxPickupDistanceKm = 2.0)
        val far = evaluate(rapido, "New Order", "Pickup distance: 3.5 km | Drop distance: 6.4 km | Earn ₹120", cfg)
        assertFalse(far.shouldAlertDriver)
        assertEquals(OpportunityClassification.REJECTED, far.classification)

        val near = evaluate(rapido, "New Order", "Pickup distance: 1.1 km | Drop distance: 6.4 km | Earn ₹120", cfg)
        assertTrue(near.shouldAlertDriver)

        val unknown = evaluate(rapido, "New Order", "Drop distance: 6.4 km | Earn ₹120", cfg)
        assertFalse("pickup distance not shown -> do not alert while the limit is set", unknown.shouldAlertDriver)
        assertTrue(unknown.explanation.missingFields.isNotEmpty())
    }

    @Test
    fun maxTripDistance_rejectsLongTrips() {
        val cfg = open.copy(maxDistanceKm = 15.0)
        assertFalse(evaluate(ola, "Booking request", "Trip distance 22 km • Fare ₹520", cfg).shouldAlertDriver)
        assertTrue(evaluate(ola, "Booking request", "Trip distance 12 km • Fare ₹320", cfg).shouldAlertDriver)
    }

    @Test
    fun rejectedOffer_neverProducesAnAlertableRequest() {
        val cfg = open.copy(minimumFareInr = 400)
        val res = RideDetectionEngine.processCandidate(
            packageName = uber, title = "New trip request", body = "₹220 • 6.0 km trip",
            source = DetectionSource.NOTIFICATION, sourceKey = "n:1", postTimeMs = 1_000L, nowMs = 1_000L, config = cfg
        )
        // The listener alerts only when evaluated.shouldAlertDriver; the tracked request must not be eligible.
        assertFalse(res.request?.isEligible ?: false)
    }

    // ---------- duplicate alerts ----------

    @Test
    fun sameRideSeenByNotificationThenAccessibility_alertsOnce() {
        val first = RideDetectionEngine.processCandidate(
            packageName = uber, title = "New trip request", body = "₹286 • 4 min (1.2 km) away • 9.8 km trip",
            source = DetectionSource.NOTIFICATION, sourceKey = "n:uber:1", postTimeMs = 1_000L, nowMs = 1_000L, config = open
        )
        assertTrue(first.accepted)
        assertFalse(first.duplicate || first.alreadyAlerted)

        val second = RideDetectionEngine.processCandidate(
            packageName = uber, title = null, body = "₹286 • 1.2 km away • 9.8 km trip • Accept",
            source = DetectionSource.ACCESSIBILITY_WINDOW, sourceKey = "a11y:$uber", postTimeMs = 3_000L, nowMs = 3_000L,
            config = open, hasAcceptAction = true, acceptActionLabel = "Accept",
            screenType = ScreenInspectionType.STANDARD_ACCESSIBLE
        )
        assertTrue("second source must not alert again", second.duplicate || second.alreadyAlerted)
    }

    @Test
    fun repeatedIdenticalNotification_isSuppressed() {
        val args = { t: Long ->
            RideDetectionEngine.processCandidate(
                packageName = ola, title = "Booking request", body = "Trip distance 12 km • Fare ₹320",
                source = DetectionSource.NOTIFICATION, sourceKey = "n:ola:7", postTimeMs = 1_000L, nowMs = t, config = open
            )
        }
        assertFalse(args(1_000L).duplicate)
        assertTrue(args(2_000L).duplicate)
    }

    @Test
    fun differentRidesWithDifferentFares_bothAlert() {
        val a = RideDetectionEngine.processCandidate(
            packageName = rapido, title = "New Order", body = "Pickup distance: 0.9 km | Drop distance: 6.4 km | Earn ₹92",
            source = DetectionSource.NOTIFICATION, sourceKey = "n:r:1", postTimeMs = 1_000L, nowMs = 1_000L, config = open.copy(minimumFareInr = 50)
        )
        val b = RideDetectionEngine.processCandidate(
            packageName = rapido, title = "New Order", body = "Pickup distance: 0.4 km | Drop distance: 3.1 km | Earn ₹61",
            source = DetectionSource.NOTIFICATION, sourceKey = "n:r:2", postTimeMs = 50_000L, nowMs = 50_000L, config = open.copy(minimumFareInr = 50)
        )
        assertFalse(a.duplicate || a.alreadyAlerted)
        assertFalse(b.duplicate || b.alreadyAlerted)
        assertNotNull(b.request)
    }

    // ---------- entitlement over a long shift ----------

    private val lease = EntitlementSnapshot(
        version = 2, algorithm = "ES256", leaseId = "lease-1", userId = "driver-A", subscriptionId = "sub-1",
        hasAccess = true, issuedAtMs = 0L, serverNowMs = 0L, expiresAtMs = 30L * 24 * 3600 * 1000,
        issuedElapsedMs = 0L, remainingSeconds = 30L * 24 * 3600, maxOfflineGraceSeconds = 1800L,
        bootCount = 3, planCode = "monthly_199", status = "active", serverSignature = "sig", localIntegrityTag = "tag"
    )

    private fun valid(snap: EntitlementSnapshot, nowElapsedMs: Long) =
        RideAssistConfigStore.evaluateEntitlementSnapshot(snap, "driver-A", nowElapsedMs, 3, { _, _ -> true }, { _, _ -> true })

    @Test
    fun eightHourShift_withTenMinuteRefreshes_staysEntitledThroughout() {
        val tenMin = 10L * 60 * 1000
        var current = lease
        var t = 0L
        while (t <= 8L * 3600 * 1000) {
            if (t % tenMin == 0L) current = current.copy(issuedElapsedMs = t, leaseId = "lease-$t") // keep-alive refresh
            assertTrue("entitled at ${t / 60000} min", valid(current, t))
            t += 60_000L
        }
    }

    @Test
    fun withoutRefresh_accessEndsAfterOfflineGrace() {
        assertTrue(valid(lease, 29L * 60 * 1000))
        assertFalse(valid(lease, 31L * 60 * 1000))
    }

    @Test
    fun rebootInvalidatesLeaseUntilAppRefreshes() {
        assertFalse(RideAssistConfigStore.evaluateEntitlementSnapshot(lease, "driver-A", 60_000L, 4, { _, _ -> true }, { _, _ -> true }))
    }

    @Test
    fun verdictCache_neverOutlivesLeaseDeadline_andKeyChangeForcesReverify() {
        val cache = RideAssistConfigStore.EntitlementVerdictCache
        cache.invalidate()
        val deadline = RideAssistConfigStore.leaseDeadlineElapsedMs(0L, remainingSeconds = 3600L, graceSeconds = 1800L)
        assertEquals(1_800_000L, deadline)

        cache.store("k1", nowElapsedMs = 1_790_000L, leaseDeadlineElapsedMs = deadline)
        assertTrue(cache.lookup("k1", 1_795_000L))
        assertFalse("must not extend past the lease deadline", cache.lookup("k1", 1_800_000L))
        assertFalse("a new lease/user/boot changes the key", cache.lookup("k2", 1_795_000L))

        cache.store("k1", nowElapsedMs = 0L, leaseDeadlineElapsedMs = deadline)
        assertTrue(cache.lookup("k1", 29_999L))
        assertFalse("reuse capped at 30 s", cache.lookup("k1", 30_000L))
        cache.invalidate()
        assertFalse(cache.lookup("k1", 1L))
    }

    // ---------- carried over from legacy FastCatcher rules (docs/legacy/FASTCATCHER_RECOVERY.md); synthetic ----------

    @Test
    fun rupeeSignAfterAmount_isReadAsFare() {
        assertEquals(150.0, RideAssistFareParser.extractFareInr("New Order", "Earn 150 ₹ • 4.5 km")!!, 0.001)
        // ₹ followed by a distance/time is still never a fare
        assertNull(RideAssistFareParser.extractFareInr("Trip", "₹ 3 min away"))
    }

    @Test
    fun baseFarePlusCustomerExtra_isSummed() {
        assertEquals(140.0, RideAssistFareParser.extractFareInr("New Order", "₹120 + ₹20 • 5.1 km")!!, 0.001)
        assertEquals(1270.5, RideAssistFareParser.extractFareInr("Ride request", "Rs 1,250.50 + Rs 20 extra")!!, 0.001)
        // The sum, not the base, is what the minimum-fare filter compares
        val cfg = open.copy(minimumFareInr = 130)
        assertTrue(evaluate(rapido, "New Order", "₹120 + ₹20 • 5.1 km", cfg).shouldAlertDriver)
        // Ranges still use the lower bound
        assertEquals(210.0, RideAssistFareParser.extractFareInr("Trip", "₹210 - ₹260")!!, 0.001)
    }

    @Test
    fun postAcceptanceTripStates_areNotNewOffers() {
        val inTrip = listOf(
            "Heading to pickup" to "Go to pickup • ₹186 • 2.1 km",
            "Trip in progress" to "Drop off the rider at Indiranagar • ₹220",
            "Ask for OTP" to "Enter OTP to start the ride • ₹164",
            "You've arrived" to "Rider notified • ₹150",
            "En route" to "Navigating to drop • ₹310 • 9.2 km",
        )
        for ((title, body) in inTrip) {
            assertFalse("in-trip text must not alert: $title", evaluate(uber, title, body).shouldAlertDriver)
            assertNull(RideAssistFareParser.extractFareInr(title, body))
        }
    }

    @Test
    fun newOfferWhileEnRoute_isStillDetected() {
        // Back-to-back offer shown during a trip: request wording wins over trip-state wording.
        val body = "En route to drop • New trip request ₹240 • 1.0 km away • 7.5 km trip • Accept"
        assertEquals(240.0, RideAssistFareParser.extractFareInr("Uber", body)!!, 0.001)
        assertTrue(evaluate(uber, "Uber", body).shouldAlertDriver)
    }

    @Test
    fun hindiAndMarathiUnits_areParsed() {
        val hi = metrics(ola, "नई राइड", "₹210 • 1.2 किमी दूर • 8.4 किमी ट्रिप • 25 मिनट")
        assertEquals(8.4, hi.tripDistanceKm!!, 0.001)
        assertEquals(1.2, hi.pickupDistanceKm!!, 0.001)
        assertEquals(25, hi.tripDurationMin)
        val mr = metrics(rapido, "नवीन ऑर्डर", "₹95 • 600 मीटर • 4.2 कि.मी. • 12 मिनिटे")
        assertEquals(4.2, mr.tripDistanceKm!!, 0.001)
        assertEquals(0.6, mr.pickupDistanceKm!!, 0.001)
        assertEquals(12, mr.tripDurationMin)
    }

    @Test
    fun noSpaceHoursAndMinutes_stillParsed() {
        assertEquals(65, metrics(uber, "Trip", "₹640 • 1hr5min trip • 31 km trip").tripDurationMin)
    }
}
