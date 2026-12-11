package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64

class RideAssistNativeTests {
    @Test
    fun fareParserEnforcesAllThreeComparisonMethodsAndRejectsTraps() {
        assertEquals(350.0, RideAssistFareParser.extractFareInr("Uber", "Est. fare ₹350 • 8 km"))
        assertEquals(325.5, RideAssistFareParser.extractFareInr("Rapido", "Sector 45 • Rs. 325.50"))
        assertEquals(450.0, RideAssistFareParser.extractFareInr("Uber", "Surge +₹50 • Total ₹450"))
        assertEquals(1250.0, RideAssistFareParser.extractFareInr("inDrive", "1,250 rupees"))
        assertEquals(300.0, RideAssistFareParser.extractFareInr("Rapido", "Ride fare 300 rs."))

        // Audit-reported false positives & non-ride notifications
        assertNull(RideAssistFareParser.extractFareInr("Uber", "Drivers 500m away in Sector 45"))
        assertNull(RideAssistFareParser.extractFareInr("Promo", "Earn ₹500 bonus today"))
        assertNull(RideAssistFareParser.extractFareInr("Summary", "Today's earnings ₹1,200"))
        assertNull(RideAssistFareParser.extractFareInr("Rapido", "Festive offer 50% off"))
        assertNull(RideAssistFareParser.extractFareInr("Uber", "Total 5 trips"))
        assertNull(RideAssistFareParser.extractFareInr("Ola", "Fare -50"))
        assertNull(RideAssistFareParser.extractFareInr("inDrive", "-50 rupees"))
        assertNull(RideAssistFareParser.extractFareInr("Uber", "Trip completed • Payment received ₹420"))
        assertNull(RideAssistFareParser.extractFareInr("Porter", "Call customer +91 9876543210"))
        assertNull(RideAssistFareParser.extractFareInr("Rapido", "Customer mobile 9876543210"))

        // Exact integer paise comparisons & boundary validation
        assertEquals(30000L, RideAssistFareParser.toPaise(300.0))
        assertEquals(29999L, RideAssistFareParser.toPaise(299.99))
        assertFalse(RideAssistFareParser.isEligible(300.0, 0, "gte"))
        assertFalse(RideAssistFareParser.isEligible(300.0, -100, "gte"))
        assertFalse(RideAssistFareParser.isEligible(300.0, 50001, "gte"))
        assertFalse(RideAssistFareParser.isEligible(0.0, 300, "gte"))
        assertFalse(RideAssistFareParser.isEligible(-50.0, 300, "gte"))

        // Greater than or equal to (gte)
        assertFalse(RideAssistFareParser.isEligible(299.99, 300, "gte"))
        assertTrue(RideAssistFareParser.isEligible(300.0, 300, "gte"))
        assertTrue(RideAssistFareParser.isEligible(450.0, 300, "gte"))

        // Greater than (gt)
        assertFalse(RideAssistFareParser.isEligible(300.0, 300, "gt"))
        assertTrue(RideAssistFareParser.isEligible(300.5, 300, "gt"))

        // Equal to (eq)
        assertFalse(RideAssistFareParser.isEligible(299.0, 300, "eq"))
        assertTrue(RideAssistFareParser.isEligible(300.0, 300, "eq"))
        assertFalse(RideAssistFareParser.isEligible(301.0, 300, "eq"))
    }

    @Test
    fun routeMatcherHandlesForwardReversedPartialAndShortTokensHonestly() {
        val disabled = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = false,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = null
        )
        assertEquals(RouteMatchStatus.NOT_APPLICABLE, disabled.status)
        assertTrue(disabled.passes)

        val matched = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = "Bengaluru Majestic Bus Stand",
            dropInfo = "Electronic City Phase 1",
            rawText = "Bengaluru Majestic to Electronic City"
        )
        assertEquals(RouteMatchStatus.MATCHED, matched.status)
        assertTrue(matched.passes)

        // Arrow-separated raw text forward match
        val arrowForward = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "New ride ₹450 • Bengaluru Majestic → Electronic City"
        )
        assertEquals(RouteMatchStatus.MATCHED, arrowForward.status)
        assertTrue(arrowForward.passes)

        // CRITICAL P0-4: Reversed route MUST NOT match
        val arrowReversed = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "New ride ₹450 • Electronic City → Bengaluru Majestic"
        )
        assertEquals(RouteMatchStatus.MISMATCH, arrowReversed.status)
        assertFalse(arrowReversed.passes)

        val structuredReversed = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = "Electronic City",
            dropInfo = "Bengaluru Majestic",
            rawText = "Electronic City to Bengaluru Majestic"
        )
        assertEquals(RouteMatchStatus.MISMATCH, structuredReversed.status)
        assertFalse(structuredReversed.passes)

        // Partial route (pickup only, missing destination) must report unavailable, never false match
        val partialOnly = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "Pickup: Bengaluru Majestic • Est. fare ₹420"
        )
        assertEquals(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, partialOnly.status)
        assertFalse(partialOnly.passes)

        // 2-character locality tokens like "MG Road" must not collide with "Airport Road"
        val mgMismatch = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "MG Road",
            toLocation = "Electronic City",
            pickupInfo = "Airport Road",
            dropInfo = "Electronic City",
            rawText = "Airport Road -> Electronic City"
        )
        assertEquals(RouteMatchStatus.MISMATCH, mgMismatch.status)
        assertFalse(mgMismatch.passes)

        val unavailable = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "New ride ₹420 • 6 km"
        )
        assertEquals(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, unavailable.status)
        assertFalse(unavailable.passes)
    }

    @Test
    fun structuredPlatformParserNormalizesRideOpportunitiesAndRejectsPromos() {
        val tsMs = 1_750_000_000_000L
        // API 24-safe UTC ISO-8601 formatter
        assertEquals("1970-01-01T00:00:00.000Z", RideAssistFareParser.formatUtcIso8601(0L))
        assertEquals("2025-06-15T15:06:40.000Z", RideAssistFareParser.formatUtcIso8601(tsMs))

        val uberFull = RideAssistFareParser.parseNotification(
            packageName = "com.ubercab.driver",
            title = "Uber Driver • Est. fare ₹480",
            body = "Pickup: Bengaluru Majestic • Drop: Electronic City Phase 1",
            timestampMs = tsMs,
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City"
        )
        assertEquals("uber", uberFull.platformSlug)
        assertEquals(480.0, uberFull.detectedFareInr)
        assertEquals("Bengaluru Majestic", uberFull.pickupLocation)
        assertEquals("Electronic City Phase 1", uberFull.destinationLocation)
        assertEquals(ParsingStatus.VALID_RIDE_OPPORTUNITY, uberFull.parsingStatus)
        assertEquals(RouteMatchStatus.MATCHED, uberFull.routeMatchStatus)
        assertFalse(uberFull.notificationFormatVerified)

        // Synthetic Porter Partner notification + alias matching
        val porterFull = RideAssistFareParser.parseNotification(
            packageName = "com.theporter.android.driverapp",
            title = "Porter Partner • Est. fare ₹650",
            body = "Pickup: Peenya Industrial Area • Drop: Whitefield",
            timestampMs = tsMs,
            locationFilterEnabled = true,
            fromLocation = "Peenya",
            toLocation = "Whitefield"
        )
        assertEquals("porter", porterFull.platformSlug)
        assertEquals(650.0, porterFull.detectedFareInr)
        assertEquals(ParsingStatus.VALID_RIDE_OPPORTUNITY, porterFull.parsingStatus)
        assertEquals(RouteMatchStatus.MATCHED, porterFull.routeMatchStatus)
        assertFalse(porterFull.notificationFormatVerified)

        // Rapido alias pairing & case-insensitive matching
        assertTrue(RideAssistFareParser.matchesEnabledPackages("com.rapido.captain", setOf("com.rapido.rider")))
        assertTrue(RideAssistFareParser.matchesEnabledPackages("SINET.STARTUP.INDRIVER", setOf("sinet.startup.inDriver")))
        assertTrue(RideAssistFareParser.matchesEnabledPackages("com.theporter.android.driverapp", setOf("com.theporter.android.driverapp")))

        val rapidoReversed = RideAssistFareParser.parseNotification(
            packageName = "com.rapido.rider",
            title = "Rapido Captain",
            body = "Electronic City -> Bengaluru Majestic • Rs. 360",
            timestampMs = tsMs,
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City"
        )
        assertEquals("rapido", rapidoReversed.platformSlug)
        assertEquals(360.0, rapidoReversed.detectedFareInr)
        assertEquals(RouteMatchStatus.MISMATCH, rapidoReversed.routeMatchStatus)

        // Incomplete notification (location filter ON, route unavailable)
        val incomplete = RideAssistFareParser.parseNotification(
            packageName = "com.ubercab.driver",
            title = "Uber Driver",
            body = "New trip request • ₹420",
            timestampMs = tsMs,
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City"
        )
        assertEquals(ParsingStatus.INCOMPLETE_NOTIFICATION, incomplete.parsingStatus)
        assertEquals(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, incomplete.routeMatchStatus)

        // Invalid negative/zero fare vs unsupported non-fare text
        val invalidFare = RideAssistFareParser.parseNotification(
            packageName = "com.olacabs.oladriver",
            title = "Ola Driver",
            body = "Fare -50",
            timestampMs = tsMs
        )
        assertEquals(ParsingStatus.INVALID_FARE, invalidFare.parsingStatus)
        assertNull(invalidFare.detectedFareInr)

        val unsupported = RideAssistFareParser.parseNotification(
            packageName = "com.ubercab.driver",
            title = "Uber Driver",
            body = "App updated successfully",
            timestampMs = tsMs
        )
        assertEquals(ParsingStatus.UNSUPPORTED_FORMAT, unsupported.parsingStatus)
        assertNull(unsupported.detectedFareInr)

        val promo = RideAssistFareParser.parseNotification(
            packageName = "com.ubercab.driver",
            title = "Uber Driver",
            body = "Festive offer 50% off • Complete 5 trips for ₹500 bonus",
            timestampMs = tsMs
        )
        assertEquals(ParsingStatus.PROMOTIONAL_NOTIFICATION, promo.parsingStatus)
        assertNull(promo.detectedFareInr)

        // Authorized partner dispatch boundary strictly prohibits unauthorized auto-acceptance
        for (slug in listOf("uber", "rapido", "ola", "namma_yatri", "indrive", "porter")) {
            val adapter = AuthorizedPlatformBoundary.adapterFor(slug)
            assertFalse(adapter.supportsAuthorizedAcceptance)
            val res = adapter.requestAuthorizedAcceptance("offer-123")
            assertFalse(res.accepted)
            assertFalse(res.authorized)
            assertEquals("AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE", res.code)
        }
    }

    @Test
    fun serverSignedAsymmetricEcdsaEntitlementLeaseVerifiesAndFailsClosed() {
        // Generate an ephemeral ECDSA P-256 keypair inside the JVM test (zero private keys in app code)
        val kpg = KeyPairGenerator.getInstance("EC")
        kpg.initialize(ECGenParameterSpec("secp256r1"))
        val serverKp = kpg.generateKeyPair()
        val attackerKp = kpg.generateKeyPair()

        val pinnedPubKeyB64 = Base64.getEncoder().encodeToString(serverKp.public.encoded)
        val nowMs = 1_750_000_000_000L
        val expiresMs = nowMs + 3_600_000L

        fun signCanonical(canonical: String, keyPair: java.security.KeyPair = serverKp): String {
            val signer = Signature.getInstance("SHA256withECDSA")
            signer.initSign(keyPair.private)
            signer.update(canonical.toByteArray(StandardCharsets.UTF_8))
            return Base64.getEncoder().encodeToString(signer.sign())
        }

        val canonical = RideAssistConfigStore.canonicalServerLeaseString(
            version = 2,
            leaseId = "lease-001",
            userId = "driver-uuid-A",
            subscriptionId = "sub-uuid-1",
            planCode = "monthly_199",
            status = "active",
            hasAccess = true,
            issuedAtMs = nowMs,
            serverNowMs = nowMs,
            expiresAtMs = expiresMs,
            remainingSeconds = 3600L,
            maxOfflineGraceSeconds = 1800L
        )
        val validSig = signCanonical(canonical)

        val validSnap = EntitlementSnapshot(
            version = 2,
            algorithm = "ES256",
            leaseId = "lease-001",
            userId = "driver-uuid-A",
            subscriptionId = "sub-uuid-1",
            hasAccess = true,
            issuedAtMs = nowMs,
            serverNowMs = nowMs,
            expiresAtMs = expiresMs,
            issuedElapsedMs = 10_000L,
            remainingSeconds = 3600L,
            maxOfflineGraceSeconds = 1800L,
            bootCount = 5,
            planCode = "monthly_199",
            status = "active",
            serverSignature = validSig,
            localIntegrityTag = "local_tag_ok"
        )

        val realEcdsaVerifier: (String, String) -> Boolean = { payload, sig ->
            RideAssistSecureKeyManager.verifyServerLeaseSignature(payload, sig, pinnedPubKeyB64)
        }
        val localVerifier: (String, String) -> Boolean = { _, tag -> tag == "local_tag_ok" }

        // 1. Valid server-signed lease for matching user passes
        assertTrue(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 2. Different account lease MUST be rejected
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-B", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 3. Tampered remainingSeconds or status invalidates ECDSA signature
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap.copy(remainingSeconds = 99_999L), "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 4. Lease signed by an attacker's private key MUST be rejected
        val forgedSig = signCanonical(canonical, attackerKp)
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap.copy(serverSignature = forgedSig), "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 5. Missing/empty pinned public key fails closed
        assertFalse(
            RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical, validSig, "")
        )

        // 6. Reboot (bootCount changed), clock anomaly, offline grace exceeded, local tag tampered all rejected
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 70_000L, 6, realEcdsaVerifier, localVerifier
            )
        )
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 5_000L, 5, realEcdsaVerifier, localVerifier
            )
        )
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 10_000L + 1_900_000L, 5, realEcdsaVerifier, localVerifier
            )
        )
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap.copy(localIntegrityTag = "tampered"), "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )
    }

    /**
     * Cross-platform vector: signed by the BACKEND (signEntitlementLease, Node crypto) with a throwaway
     * P-256 key whose private half was discarded. The identical vector is asserted in
     * backend/tests/entitlementSignature.test.ts, so canonical-format or encoding drift on either side fails.
     */
    @Test
    fun backendIssuedEntitlementVectorVerifiesWithAppCode() {
        val backendPublicKeySpkiB64 =
            "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEnILq4buMGOWoXjVc67kL8hsQ0JTtwJEiiJfS2JS+ukAX+jYWVuDriEqBPj5JUrWX/ndf6mcdSfRsTGRMNYiIpg=="
        val backendSignature =
            "MEQCIDe3wHqDM2u5WnP9xvKcLxwEON7zr6nNeQoQozrJnTlmAiA+my1v3pDpTCo6YUW7suAcvBZoVLmUpe0kbfjYItwOZA=="
        val backendCanonical =
            "v2|7f3c2a10-5b9e-4c1d-8e2f-0a1b2c3d4e5f|11111111-2222-4333-8444-555555555555|99999999-8888-4777-8666-555555555555|monthly_199|active|1|1796990000000|1796990000000|1799582000000|2592000|1800"

        fun canonical(planCode: String = "monthly_199", hasAccess: Boolean = true, remaining: Long = 2_592_000L) =
            RideAssistConfigStore.canonicalServerLeaseString(
                version = 2,
                leaseId = "7f3c2a10-5b9e-4c1d-8e2f-0a1b2c3d4e5f",
                userId = "11111111-2222-4333-8444-555555555555",
                subscriptionId = "99999999-8888-4777-8666-555555555555",
                planCode = planCode,
                status = "active",
                hasAccess = hasAccess,
                issuedAtMs = 1_796_990_000_000L,
                serverNowMs = 1_796_990_000_000L,
                expiresAtMs = 1_799_582_000_000L,
                remainingSeconds = remaining,
                maxOfflineGraceSeconds = 1800L
            )

        assertEquals(backendCanonical, canonical())
        assertTrue(RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical(), backendSignature, backendPublicKeySpkiB64))

        // Modified payloads, a corrupted signature, a wrong key and a missing key all fail closed
        assertFalse(RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical(planCode = "yearly_1999"), backendSignature, backendPublicKeySpkiB64))
        assertFalse(RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical(hasAccess = false), backendSignature, backendPublicKeySpkiB64))
        assertFalse(RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical(remaining = 31_536_000L), backendSignature, backendPublicKeySpkiB64))
        val corrupted = Base64.getDecoder().decode(backendSignature).also { it[it.size - 1] = (it[it.size - 1].toInt() xor 1).toByte() }
        assertFalse(RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical(), Base64.getEncoder().encodeToString(corrupted), backendPublicKeySpkiB64))
        val otherKey = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        assertFalse(RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical(), backendSignature, Base64.getEncoder().encodeToString(otherKey.public.encoded)))
        assertFalse(RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical(), backendSignature, ""))
    }
}
