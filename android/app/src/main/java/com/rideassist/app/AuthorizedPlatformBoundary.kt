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
}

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

    fun getCapability(platformSlug: String): PlatformCapabilitySpec? =
        capabilities[platformSlug.trim().lowercase()]

    fun adapterFor(platformSlug: String): AuthorizedPlatformDispatchAdapter {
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
