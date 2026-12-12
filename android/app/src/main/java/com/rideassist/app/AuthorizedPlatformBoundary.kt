package com.rideassist.app

/**
 * Explicit Authorized Partner Dispatch Boundary & Capability Registry (Android layer).
 *
 * STRICT POLICY & ARCHITECTURAL SEPARATION:
 * - NotificationListenerService and WindowManager overlays are strictly READ-ONLY companion
 *   detection and alerting tools. They NEVER use AccessibilityService, screen scraping, or
 *   simulated clicks/gestures to accept rides inside third-party apps.
 * - Any future automatic ride acceptance MUST be implemented via an explicitly authorized
 *   official partner dispatch API or certified ONDC Mobility BPP backend integration.
 */
enum class DispatchIntegrationMode(val wireValue: String) {
    NOTIFICATION_COMPANION_ONLY("notification_companion_only"),
    OFFICIAL_PARTNER_API("official_partner_api"),
    ONDC_BECKN_BPP("ondc_beckn_bpp")
}

data class PlatformCapabilitySpec(
    val platformSlug: String,
    val displayName: String,
    val packageNames: List<String>,
    val supportsNotificationDetection: Boolean,
    val supportsOfficialApi: Boolean,
    val supportsAuthorizedAcceptance: Boolean,
    val integrationMode: DispatchIntegrationMode,
    val integrationStatus: String,
    val parserVersion: String,
    val supportedFields: List<String>,
    val limitations: String
)

data class AuthorizedAcceptanceResult(
    val accepted: Boolean = false,
    val authorized: Boolean = false,
    val mode: DispatchIntegrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
    val code: String = "AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE",
    val message: String
)

interface AuthorizedPlatformDispatchAdapter {
    val platformSlug: String
    val mode: DispatchIntegrationMode
    val supportsAuthorizedAcceptance: Boolean

    fun requestAuthorizedAcceptance(externalOfferId: String): AuthorizedAcceptanceResult

    /** Independent read-back that the platform now shows the offer as assigned to this driver. */
    fun confirmAcceptance(externalOfferId: String): Boolean = false
}

/** Required before any adapter may be used for automatic acceptance. */
data class AuthorizationEvidence(
    /** Official API/SDK documentation or written partner authorization reference. */
    val documentRef: String,
    val verifiedOnIsoDate: String,
    /** Acceptance tested end-to-end against the platform's authorized sandbox/integration environment. */
    val sandboxVerified: Boolean
)

object AuthorizedPlatformBoundary {
    private val capabilities: Map<String, PlatformCapabilitySpec> = listOf(
        PlatformCapabilitySpec(
            platformSlug = "uber",
            displayName = "Uber Driver",
            packageNames = listOf("com.ubercab.driver"),
            supportsNotificationDetection = true,
            supportsOfficialApi = false,
            supportsAuthorizedAcceptance = false,
            integrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
            integrationStatus = "companion_only",
            parserVersion = "phase4-v1.0.0",
            supportedFields = listOf("fare", "pickup", "destination", "distance", "duration"),
            limitations = "Closed proprietary dispatch; notification observation and user-initiated launch only."
        ),
        PlatformCapabilitySpec(
            platformSlug = "rapido",
            displayName = "Rapido Captain",
            packageNames = listOf("com.rapido.rider", "com.rapido.captain"),
            supportsNotificationDetection = true,
            supportsOfficialApi = false,
            supportsAuthorizedAcceptance = false,
            integrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
            integrationStatus = "companion_only",
            parserVersion = "phase4-v1.0.0",
            supportedFields = listOf("fare", "pickup", "destination", "distance"),
            limitations = "No public captain dispatch API; notification observation and user-initiated launch only."
        ),
        PlatformCapabilitySpec(
            platformSlug = "ola",
            displayName = "Ola Partner",
            packageNames = listOf("com.olacabs.oladriver"),
            supportsNotificationDetection = true,
            supportsOfficialApi = false,
            supportsAuthorizedAcceptance = false,
            integrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
            integrationStatus = "companion_only",
            parserVersion = "phase4-v1.0.0",
            supportedFields = listOf("fare", "pickup", "destination"),
            limitations = "Closed proprietary platform; notification observation and user-initiated launch only."
        ),
        PlatformCapabilitySpec(
            platformSlug = "namma_yatri",
            displayName = "Namma Yatri Partner",
            packageNames = listOf("in.juspay.nammayatripartner"),
            supportsNotificationDetection = true,
            supportsOfficialApi = false,
            supportsAuthorizedAcceptance = false,
            integrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
            integrationStatus = "companion_only_ondc_candidate",
            parserVersion = "phase4-v1.0.0",
            supportedFields = listOf("fare", "pickup", "destination", "distance"),
            limitations = "ONDC BPP candidate; currently notification observation and user-initiated launch only."
        ),
        PlatformCapabilitySpec(
            platformSlug = "indrive",
            displayName = "inDrive",
            packageNames = listOf("sinet.startup.inDriver"),
            supportsNotificationDetection = true,
            supportsOfficialApi = false,
            supportsAuthorizedAcceptance = false,
            integrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
            integrationStatus = "companion_only",
            parserVersion = "phase4-v1.0.0",
            supportedFields = listOf("fare", "pickup", "destination"),
            limitations = "No public bidding/acceptance API; notification observation and user-initiated launch only."
        ),
        PlatformCapabilitySpec(
            platformSlug = "porter",
            displayName = "Porter Partner",
            packageNames = listOf("com.theporter.android.driverapp"),
            supportsNotificationDetection = true,
            supportsOfficialApi = false,
            supportsAuthorizedAcceptance = false,
            integrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
            integrationStatus = "companion_only",
            parserVersion = "phase4-v1.0.0",
            supportedFields = listOf("fare", "pickup", "destination", "distance"),
            limitations = "No driver-side acceptance API; notification observation and user-initiated launch only."
        )
    ).associateBy { it.platformSlug }

    fun getCapabilityRegistry(): List<PlatformCapabilitySpec> = capabilities.values.toList()

    /**
     * Platforms the driver may ask about that RideAssist deliberately does NOT detect (not in the capability
     * registry): food-delivery partner apps send orders, not ride offers, and offer no public acceptance API.
     * Assessed 2026-12-12.
     */
    val ASSESSED_NOT_SUPPORTED: Map<String, String> = mapOf(
        "swiggy" to "Food-delivery orders, not ride offers; no RideAssist parser and no public partner acceptance API.",
        "zomato" to "Food-delivery orders, not ride offers; no RideAssist parser and no public partner acceptance API."
    )

    // Production registry is EMPTY: no platform has provided an authorized acceptance API (see report).
    private val authorizedAdapters = java.util.concurrent.ConcurrentHashMap<String, Pair<AuthorizedPlatformDispatchAdapter, AuthorizationEvidence>>()

    /**
     * Registers an official integration. Refused unless the adapter is a real partner/ONDC integration AND
     * authorization is documented AND it was verified in the platform's sandbox.
     */
    fun registerAuthorizedAdapter(adapter: AuthorizedPlatformDispatchAdapter, evidence: AuthorizationEvidence): Boolean {
        val ok = adapter.supportsAuthorizedAcceptance &&
            adapter.mode != DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY &&
            evidence.documentRef.isNotBlank() && evidence.verifiedOnIsoDate.isNotBlank() && evidence.sandboxVerified
        if (ok) authorizedAdapters[adapter.platformSlug.trim().lowercase()] = adapter to evidence
        return ok
    }

    fun authorizedAdapterFor(platformSlug: String): AuthorizedPlatformDispatchAdapter? =
        authorizedAdapters[platformSlug.trim().lowercase()]?.first

    /** "AUTHORIZED" or "UNSUPPORTED_FOR_AUTO_ACCEPT" — shown on the overlay and in the platform list. */
    fun autoAcceptSupport(platformSlug: String): String =
        if (authorizedAdapterFor(platformSlug) != null) "AUTHORIZED" else AutoAcceptStatus.UNSUPPORTED_FOR_AUTO_ACCEPT.name

    internal fun clearAuthorizedAdaptersForTests() = authorizedAdapters.clear()

    fun getCapability(platformSlug: String): PlatformCapabilitySpec? =
        capabilities[platformSlug.trim().lowercase()]

    fun adapterFor(platformSlug: String): AuthorizedPlatformDispatchAdapter {
        authorizedAdapterFor(platformSlug)?.let { return it }
        val normalized = platformSlug.trim().lowercase()
        val slug = if (capabilities.containsKey(normalized)) normalized else "unknown"
        return object : AuthorizedPlatformDispatchAdapter {
            override val platformSlug: String = slug
            override val mode: DispatchIntegrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY
            override val supportsAuthorizedAcceptance: Boolean = false

            override fun requestAuthorizedAcceptance(externalOfferId: String): AuthorizedAcceptanceResult {
                return AuthorizedAcceptanceResult(
                    accepted = false,
                    authorized = false,
                    mode = mode,
                    code = "AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE",
                    message = "Platform '$slug' has no authorized third-party acceptance integration. Review and accept manually in the partner app."
                )
            }
        }
    }
}
