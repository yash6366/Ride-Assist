package com.rideassist.app

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

/**
 * Smart Match decisions and the authorized auto-accept coordinator.
 * Offers are SYNTHETIC. Adapters here are TEST MOCKS: they model what an authorized partner API would have to
 * return and are never registered in the app. They are not evidence of any real platform integration.
 */
class SmartMatchAutoAcceptTests {

    private val uber = "com.ubercab.driver"
    private val rapido = "com.rapido.rider"
    private val example = SmartFilterConfig(minimumFareInr = 150, minimumFarePerKmInr = 12.0, maxPickupDistanceKm = 5.0)

    @Before fun setUp() { RideDetectionEngine.resetForTests(); AuthorizedPlatformBoundary.clearAuthorizedAdaptersForTests() }
    @After fun tearDown() { AuthorizedPlatformBoundary.clearAuthorizedAdaptersForTests() }

    private fun eval(pkg: String, title: String?, body: String?, cfg: SmartFilterConfig = example) =
        RideAssistOpportunityEngine.evaluateOpportunity(pkg, title, body, 0L, cfg)

    private fun decide(e: EvaluatedRideOpportunity, now: Long = 1_000L, enabled: Boolean = true) =
        SmartMatchDecider.decide(e, enabled, detectedAtMs = 0L, nowMs = now)

    // ---------- Smart Match decisions (spec example: ₹150 min, 5 km pickup, ₹12/km) ----------

    @Test fun example_allConditionsMet_isMatched() {
        val r = decide(eval(uber, "New trip request", "₹240 • 3 min (1.5 km) away • 12.0 km trip"))
        assertEquals(SmartMatchDecision.MATCHED, r.decision)
    }

    @Test fun example_fareBelowMinimum_isNotMatchedWithReason() {
        val r = decide(eval(uber, "New trip request", "₹140 • 3 min (1.5 km) away • 8.0 km trip"))
        assertEquals(SmartMatchDecision.NOT_MATCHED, r.decision)
        assertTrue(r.reason, r.reason.contains("minimum"))
    }

    @Test fun example_pickupTooFar_isNotMatched() {
        val r = decide(eval(uber, "New trip request", "₹400 • 12 min (6.2 km) away • 20.0 km trip"))
        assertEquals(SmartMatchDecision.NOT_MATCHED, r.decision)
        assertTrue(r.reason, r.reason.contains("Pickup"))
    }

    @Test fun example_earningsPerKmTooLow_isNotMatched() {
        val r = decide(eval(uber, "New trip request", "₹200 • 2 min (0.8 km) away • 25.0 km trip"))
        assertEquals(SmartMatchDecision.NOT_MATCHED, r.decision)
        assertTrue(r.reason, r.reason.contains("/km"))
    }

    @Test fun missingFare_isInsufficientData() {
        assertEquals(SmartMatchDecision.INSUFFICIENT_DATA, decide(eval(rapido, "New Order", "Pickup distance: 0.9 km | Drop distance: 6.4 km")).decision)
    }

    @Test fun missingPickupWhileLimitSet_isInsufficientData_notInvented() {
        val e = eval(rapido, "New Order", "Drop distance: 6.4 km | Earn ₹220")
        assertNull(e.pickupDistanceKm)
        val r = decide(e)
        assertEquals(SmartMatchDecision.INSUFFICIENT_DATA, r.decision)
        assertTrue(r.reason, r.reason.contains("Pickup distance unavailable"))
    }

    @Test fun lowConfidence_needsReview_mapsToInsufficientData() {
        // Uncertain extraction (score under the driver's minimum score) must ask for review, never auto-act.
        val cfg = SmartFilterConfig(minimumFareInr = 50, minimumOpportunityScore = 99)
        val e = eval(uber, "New trip request", "₹120", cfg)
        assertEquals(OpportunityClassification.NEEDS_REVIEW, e.classification)
        assertEquals(SmartMatchDecision.INSUFFICIENT_DATA, decide(e).decision)
    }

    @Test fun statedExpiry_passed_isExpired() {
        val e = eval(uber, "New trip request", "₹240 • 3 min (1.5 km) away • 12.0 km trip • Accept in 12 sec")
        assertEquals(12, e.offerExpiresInSec)
        assertEquals(SmartMatchDecision.MATCHED, decide(e, now = 11_000L).decision)
        assertEquals(SmartMatchDecision.EXPIRED, decide(e, now = 12_000L).decision)
    }

    @Test fun disabledOrUnknownPlatform_isPlatformUnsupported() {
        assertEquals(SmartMatchDecision.PLATFORM_UNSUPPORTED, decide(eval(uber, "New trip request", "₹240 • 12 km trip"), enabled = false).decision)
        assertEquals(SmartMatchDecision.PLATFORM_UNSUPPORTED, decide(eval("com.whatsapp", "Hi", "₹240 for lunch")).decision)
    }

    @Test fun promotion_isNotMatched() {
        assertEquals(SmartMatchDecision.NOT_MATCHED, decide(eval(uber, "Weekly earnings", "You earned ₹4,320 this week")).decision)
    }

    // ---------- new preference rules ----------

    @Test fun minTripDistance_shortTripRejected_unknownHeldForReview() {
        val cfg = SmartFilterConfig(minimumFareInr = 50, minTripDistanceKm = 5.0)
        assertEquals(SmartMatchDecision.NOT_MATCHED, decide(eval(uber, "New trip request", "₹120 • 3.2 km trip", cfg)).decision)
        assertEquals(SmartMatchDecision.MATCHED, decide(eval(uber, "New trip request", "₹160 • 7.5 km trip", cfg)).decision)
        assertEquals(SmartMatchDecision.INSUFFICIENT_DATA, decide(eval(uber, "New trip request", "₹160", cfg)).decision)
    }

    @Test fun preferredCategories_filterAndUnknownCategoryNeedsReview() {
        val cfg = SmartFilterConfig(minimumFareInr = 50, preferredRideCategories = setOf("auto", "mini"))
        assertEquals(SmartMatchDecision.MATCHED, decide(eval(uber, "Uber Auto request", "₹140 • 4.1 km trip", cfg)).decision)
        assertEquals(SmartMatchDecision.NOT_MATCHED, decide(eval(uber, "Premier request", "₹420 • 9 km trip", cfg)).decision)
        assertEquals(SmartMatchDecision.INSUFFICIENT_DATA, decide(eval(uber, "New trip request", "₹140 • 4.1 km trip", cfg)).decision)
    }

    @Test fun rideCategoryExtraction_isConservative() {
        assertEquals("suv", RideAssistFareParser.extractRideCategory("Prime SUV", "₹600"))
        assertEquals("sedan", RideAssistFareParser.extractRideCategory("Prime Sedan request", null))
        assertEquals("bike", RideAssistFareParser.extractRideCategory("Bike Taxi", "₹60"))
        assertEquals("mini", RideAssistFareParser.extractRideCategory("Uber Go", "₹180"))
        assertEquals("auto", RideAssistFareParser.extractRideCategory("Auto ride request", null))
        assertNull(RideAssistFareParser.extractRideCategory("Go to pickup", "₹180"))
        assertNull(RideAssistFareParser.extractRideCategory("Auto-accept is off", null))
        assertNull(RideAssistFareParser.extractRideCategory("New trip request", "₹180 • 6 km"))
    }

    @Test fun offerExpiry_onlyWhenStated() {
        assertEquals(12, RideAssistFareParser.extractOfferExpirySeconds(null, "Accept in 12 sec"))
        assertEquals(15, RideAssistFareParser.extractOfferExpirySeconds(null, "15s left"))
        assertEquals(20, RideAssistFareParser.extractOfferExpirySeconds("Expires in 20 seconds", null))
        assertNull(RideAssistFareParser.extractOfferExpirySeconds(null, "₹180 • 6 km • 12 min"))
        assertNull(RideAssistFareParser.extractOfferExpirySeconds(null, "Accept in 0 sec"))
    }

    // ---------- platform support registry ----------

    @Test fun noPlatformIsAuthorizedForAutoAccept() {
        val all = AuthorizedPlatformBoundary.getCapabilityRegistry()
        assertTrue(all.map { it.platformSlug }.containsAll(listOf("uber", "ola", "rapido")))
        all.forEach {
            assertFalse(it.platformSlug, it.supportsAuthorizedAcceptance)
            assertEquals(it.platformSlug, "UNSUPPORTED_FOR_AUTO_ACCEPT", AuthorizedPlatformBoundary.autoAcceptSupport(it.platformSlug))
        }
        listOf("swiggy", "zomato").forEach {
            assertNull("delivery apps are not detected", AuthorizedPlatformBoundary.getCapability(it))
            assertTrue(AuthorizedPlatformBoundary.ASSESSED_NOT_SUPPORTED.containsKey(it))
            assertEquals("UNSUPPORTED_FOR_AUTO_ACCEPT", AuthorizedPlatformBoundary.autoAcceptSupport(it))
        }
    }

    // ---------- coordinator ----------

    private class MockAuthorizedAdapter(
        override val platformSlug: String = "uber",
        override val mode: DispatchIntegrationMode = DispatchIntegrationMode.OFFICIAL_PARTNER_API,
        override val supportsAuthorizedAcceptance: Boolean = true,
        val accept: Boolean = true,
        val confirm: Boolean = true,
        val delayMs: Long = 0L,
    ) : AuthorizedPlatformDispatchAdapter {
        val calls = AtomicInteger(0)
        override fun requestAuthorizedAcceptance(externalOfferId: String): AuthorizedAcceptanceResult {
            calls.incrementAndGet()
            if (delayMs > 0) Thread.sleep(delayMs)
            return AuthorizedAcceptanceResult(accepted = accept, authorized = true, mode = mode, code = if (accept) "OK" else "TAKEN", message = if (accept) "ok" else "Offer taken by another driver")
        }
        override fun confirmAcceptance(externalOfferId: String) = confirm
    }

    private val evidence = AuthorizationEvidence("MOCK-ONLY test fixture", "2026-12-12", sandboxVerified = true)

    private fun attempt(
        c: AutoAcceptCoordinator, key: String = "offer-1", decision: SmartMatchDecision = SmartMatchDecision.MATCHED,
        enabled: Boolean = true, entitled: Boolean = true, stopped: Boolean = false, deadline: Long? = null, now: Long = 0L, offerId: String? = "ext-1"
    ) = c.attempt(key, offerId, "uber", decision, enabled, entitled, stopped, deadline) { now }

    @Test fun withoutAuthorizedAdapter_everyMatchedOfferIsUnsupported_andNothingIsSent() {
        val c = AutoAcceptCoordinator(adapterLookup = AuthorizedPlatformBoundary::authorizedAdapterFor)
        val out = attempt(c)
        assertEquals(AutoAcceptStatus.UNSUPPORTED_FOR_AUTO_ACCEPT, out.status)
        assertFalse(out.requestSent)
    }

    @Test fun registry_refusesAdaptersWithoutEvidenceSandboxOrOfficialMode() {
        assertFalse(AuthorizedPlatformBoundary.registerAuthorizedAdapter(MockAuthorizedAdapter(), evidence.copy(documentRef = "")))
        assertFalse(AuthorizedPlatformBoundary.registerAuthorizedAdapter(MockAuthorizedAdapter(), evidence.copy(sandboxVerified = false)))
        assertFalse(AuthorizedPlatformBoundary.registerAuthorizedAdapter(MockAuthorizedAdapter(mode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY), evidence))
        assertFalse(AuthorizedPlatformBoundary.registerAuthorizedAdapter(MockAuthorizedAdapter(supportsAuthorizedAcceptance = false), evidence))
        assertNull(AuthorizedPlatformBoundary.authorizedAdapterFor("uber"))
        assertTrue(AuthorizedPlatformBoundary.registerAuthorizedAdapter(MockAuthorizedAdapter(), evidence))
        assertEquals("AUTHORIZED", AuthorizedPlatformBoundary.autoAcceptSupport("uber"))
    }

    @Test fun gates_disabledNotMatchedNotEntitledStoppedExpired_sendNothing() {
        val a = MockAuthorizedAdapter()
        val c = AutoAcceptCoordinator(adapterLookup = { a })
        assertEquals(AutoAcceptStatus.DISABLED_BY_DRIVER, attempt(c, enabled = false).status)
        assertEquals(AutoAcceptStatus.NOT_MATCHED, attempt(c, decision = SmartMatchDecision.INSUFFICIENT_DATA).status)
        assertEquals(AutoAcceptStatus.EXPIRED, attempt(c, decision = SmartMatchDecision.EXPIRED).status)
        assertEquals(AutoAcceptStatus.NOT_ENTITLED, attempt(c, entitled = false).status)
        assertEquals(AutoAcceptStatus.EMERGENCY_STOPPED, attempt(c, stopped = true).status)
        assertEquals(AutoAcceptStatus.EXPIRED, attempt(c, deadline = 1_000L, now = 1_000L).status)
        assertEquals(0, a.calls.get())
    }

    @Test fun success_requiresAcceptedResponseAndConfirmedReadBack() {
        val ok = MockAuthorizedAdapter()
        assertEquals(AutoAcceptStatus.ACCEPTED_VERIFIED, attempt(AutoAcceptCoordinator(adapterLookup = { ok })).status)

        val unconfirmed = MockAuthorizedAdapter(confirm = false)
        val out = attempt(AutoAcceptCoordinator(adapterLookup = { unconfirmed }))
        assertEquals("sent request alone is not success", AutoAcceptStatus.NOT_VERIFIED, out.status)
        assertTrue(out.requestSent)

        val taken = MockAuthorizedAdapter(accept = false)
        assertEquals(AutoAcceptStatus.REJECTED_BY_PLATFORM, attempt(AutoAcceptCoordinator(adapterLookup = { taken })).status)
    }

    @Test fun timeout_isReportedAsUnknownNotSuccess() {
        val slow = MockAuthorizedAdapter(delayMs = 500L)
        val out = attempt(AutoAcceptCoordinator(adapterLookup = { slow }, timeoutMs = 50L))
        assertEquals(AutoAcceptStatus.TIMED_OUT, out.status)
        assertTrue(out.requestSent)
    }

    @Test fun duplicateAttemptsForSameOffer_areBlocked() {
        val a = MockAuthorizedAdapter(accept = false)
        val c = AutoAcceptCoordinator(adapterLookup = { a })
        assertEquals(AutoAcceptStatus.REJECTED_BY_PLATFORM, attempt(c, key = "same").status)
        assertEquals(AutoAcceptStatus.DUPLICATE_ATTEMPT, attempt(c, key = "same").status)
        assertEquals(1, a.calls.get())
        assertEquals(AutoAcceptStatus.REJECTED_BY_PLATFORM, attempt(c, key = "other").status)
    }

    @Test fun missingPlatformOfferId_neverSends() {
        val a = MockAuthorizedAdapter()
        assertEquals(AutoAcceptStatus.UNSUPPORTED_FOR_AUTO_ACCEPT, attempt(AutoAcceptCoordinator(adapterLookup = { a }), offerId = null).status)
        assertEquals(0, a.calls.get())
    }
}

/** Earnings per hour, shared filter config and the open-offer target store. Synthetic data only. */
class RideAssistComparisonImprovementTests {
    private val uber = "com.ubercab.driver"

    @Test fun earningsPerHour_requiresBothTimes() {
        assertEquals(240.0, RideAssistOpportunityEngine.estimateEarningsPerHourInr(24000, 10, 50)!!, 0.001)
        assertNull(RideAssistOpportunityEngine.estimateEarningsPerHourInr(24000, null, 50))
        assertNull(RideAssistOpportunityEngine.estimateEarningsPerHourInr(24000, 10, null))
        assertNull(RideAssistOpportunityEngine.estimateEarningsPerHourInr(null, 10, 50))
        assertNull(RideAssistOpportunityEngine.estimateEarningsPerHourInr(24000, 0, 0))
    }

    @Test fun minEarningsPerHour_filtersAndNeverGuesses() {
        val cfg = SmartFilterConfig(minimumFareInr = 50, minEarningsPerHourInr = 300.0)
        val body = "₹240 • 5 min (1.5 km) away • 12.0 km • 25 min trip"
        val e = RideAssistOpportunityEngine.evaluateOpportunity(uber, "New trip request", body, 0L, cfg)
        // Pickup and trip times are both stated: 240 × 60 / 30 = 480/h.
        assertEquals(5, e.pickupEtaMin)
        assertEquals(25, e.durationMin)
        assertEquals(480.0, e.estimatedEarningsPerHourInr!!, 0.01)
        assertEquals(SmartMatchDecision.MATCHED, SmartMatchDecider.decide(e, true, 0L, 1L).decision)
        val strict = cfg.copy(minEarningsPerHourInr = 600.0)
        val low = RideAssistOpportunityEngine.evaluateOpportunity(uber, "New trip request", body, 0L, strict)
        assertEquals(SmartMatchDecision.NOT_MATCHED, SmartMatchDecider.decide(low, true, 0L, 1L).decision)
        val noTimes = RideAssistOpportunityEngine.evaluateOpportunity(uber, "New trip request", "₹240 • 12.0 km trip", 0L, cfg)
        assertNull(noTimes.estimatedEarningsPerHourInr)
        val d = SmartMatchDecider.decide(noTimes, true, 0L, 1L)
        assertEquals(SmartMatchDecision.INSUFFICIENT_DATA, d.decision)
        assertTrue(d.reason, d.reason.contains("time not shown"))
    }

    @Test fun offerTargetStore_expiresAndIsPerOffer() {
        val s = OfferTargetStore<String>(ttlMs = 1_000L)
        s.remember("com.ubercab.driver", "key-1", "target-1", nowMs = 0L)
        assertEquals("target-1", s.current("com.ubercab.driver", nowMs = 999L))
        assertNull("other apps never get it", s.current("com.olacabs.oladriver", nowMs = 10L))
        assertNull("expired", s.current("com.ubercab.driver", nowMs = 1_001L))

        s.remember("com.ubercab.driver", "key-2", "target-2", nowMs = 2_000L)
        s.forgetOffer("com.ubercab.driver", "key-1") // older notification removed: keep the newer offer
        assertEquals("target-2", s.current("com.ubercab.driver", nowMs = 2_100L))
        s.forgetOffer("com.ubercab.driver", "key-2")
        assertNull(s.current("com.ubercab.driver", nowMs = 2_200L))
    }
}
