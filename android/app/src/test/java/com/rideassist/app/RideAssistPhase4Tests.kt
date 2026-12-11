package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RideAssistPhase4Tests {

    @Test
    fun capabilityRegistry_coversSixPlatformsWithStrictNoAutoAcceptBoundary() {
        val registry = AuthorizedPlatformBoundary.getCapabilityRegistry()
        assertEquals(6, registry.size)
        val slugs = registry.map { it.platformSlug }.toSet()
        assertTrue(slugs.containsAll(setOf("uber", "rapido", "ola", "namma_yatri", "indrive", "porter")))

        for (spec in registry) {
            assertTrue(spec.supportsNotificationDetection)
            assertFalse(spec.supportsOfficialApi)
            assertFalse(spec.supportsAuthorizedAcceptance)
            assertEquals(DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY, spec.integrationMode)
            assertTrue(spec.packageNames.isNotEmpty())

            val adapter = AuthorizedPlatformBoundary.adapterFor(spec.platformSlug)
            assertFalse(adapter.supportsAuthorizedAcceptance)
            val result = adapter.requestAuthorizedAcceptance("offer-123")
            assertFalse(result.accepted)
            assertFalse(result.authorized)
            assertEquals("AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE", result.code)
        }
    }

    @Test
    fun capabilityRegistry_handlesUnknownPlatformSafelyWithoutThrowing() {
        val adapter = AuthorizedPlatformBoundary.adapterFor("unknown_partner_app")
        assertEquals("unknown", adapter.platformSlug)
        assertFalse(adapter.supportsAuthorizedAcceptance)
        val res = adapter.requestAuthorizedAcceptance("ext-1")
        assertFalse(res.accepted)
        assertNotNull(res.message)
    }
}
