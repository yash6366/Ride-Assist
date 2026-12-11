/**
 * RideAssist Authorized Partner Dispatch Integration Boundary & Capability Registry.
 *
 * STRICT ARCHITECTURAL SEPARATION:
 * - Notification-based ride detection & companion alerting (Android NotificationListenerService
 *   + Floating Window overlay) are strictly READ-ONLY alerting features.
 * - Automatic ride acceptance is NOT implemented for closed platforms (Uber, Rapido, Ola,
 *   Porter, inDrive, Namma Yatri) because no authorized public dispatch-acceptance APIs exist
 *   and UI/Accessibility auto-clicking violates Google Play and platform Terms of Service.
 * - Any future automatic or one-click API acceptance MUST implement this interface using
 *   explicitly authorized official partner APIs (OAuth2/mTLS) or certified ONDC Mobility
 *   Beckn Provider Platform (BPP) protocols.
 */

export type SupportedPlatformSlug =
  | 'uber'
  | 'rapido'
  | 'ola'
  | 'namma_yatri'
  | 'indrive'
  | 'porter';

export type DispatchIntegrationMode =
  | 'notification_companion_only'
  | 'official_partner_api'
  | 'ondc_beckn_bpp';

export type ParserCompatibilityStatus =
  | 'healthy'
  | 'degraded'
  | 'unverified_live'
  | 'unsupported';

export interface PlatformCapabilityRecord {
  platformSlug: SupportedPlatformSlug;
  displayName: string;
  packageNames: string[];
  supportsNotificationDetection: boolean;
  supportsOfficialApi: boolean;
  supportsAuthorizedAcceptance: boolean;
  integrationMode: DispatchIntegrationMode;
  integrationStatus: string;
  parserVersion: string;
  parserStatus: ParserCompatibilityStatus;
  supportedFields: Array<'fare' | 'pickup' | 'destination' | 'distance' | 'duration'>;
  officialApiRequirements: string;
  limitations: string;
}

export interface AuthorizedRideAcceptanceRequest {
  driverUserId: string;
  platformSlug: SupportedPlatformSlug;
  externalOfferId: string;
  detectedFarePaise: number;
  appliedMinimumFarePaise: number;
}

export interface AuthorizedRideAcceptanceResult {
  accepted: false;
  authorized: false;
  mode: DispatchIntegrationMode;
  code: 'AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE';
  message: string;
}

export interface AuthorizedPlatformDispatchAdapter {
  readonly platformSlug: SupportedPlatformSlug;
  readonly mode: DispatchIntegrationMode;
  readonly supportsAuthorizedAcceptance: boolean;
  readonly capability: PlatformCapabilityRecord;
  acceptRideOffer(
    request: AuthorizedRideAcceptanceRequest
  ): Promise<AuthorizedRideAcceptanceResult>;
}

const CAPABILITY_REGISTRY: Record<SupportedPlatformSlug, PlatformCapabilityRecord> = {
  uber: {
    platformSlug: 'uber',
    displayName: 'Uber Driver',
    packageNames: ['com.ubercab.driver'],
    supportsNotificationDetection: true,
    supportsOfficialApi: false,
    supportsAuthorizedAcceptance: false,
    integrationMode: 'notification_companion_only',
    integrationStatus: 'companion_only',
    parserVersion: 'phase4-v1.0.0',
    parserStatus: 'unverified_live',
    supportedFields: ['fare', 'pickup', 'destination', 'distance', 'duration'],
    officialApiRequirements: 'Closed proprietary driver dispatch; requires formal Uber Fleet/Partner OAuth2 & mTLS agreement.',
    limitations: 'No public ride-acceptance API; notification observation and manual driver launch only.',
  },
  rapido: {
    platformSlug: 'rapido',
    displayName: 'Rapido Captain',
    packageNames: ['com.rapido.rider', 'com.rapido.captain'],
    supportsNotificationDetection: true,
    supportsOfficialApi: false,
    supportsAuthorizedAcceptance: false,
    integrationMode: 'notification_companion_only',
    integrationStatus: 'companion_only',
    parserVersion: 'phase4-v1.0.0',
    parserStatus: 'unverified_live',
    supportedFields: ['fare', 'pickup', 'destination', 'distance'],
    officialApiRequirements: 'No public third-party captain dispatch API documented; requires private B2B partner contract.',
    limitations: 'Notification observation and manual driver action only; no automated acceptance.',
  },
  ola: {
    platformSlug: 'ola',
    displayName: 'Ola Partner',
    packageNames: ['com.olacabs.oladriver'],
    supportsNotificationDetection: true,
    supportsOfficialApi: false,
    supportsAuthorizedAcceptance: false,
    integrationMode: 'notification_companion_only',
    integrationStatus: 'companion_only',
    parserVersion: 'phase4-v1.0.0',
    parserStatus: 'unverified_live',
    supportedFields: ['fare', 'pickup', 'destination'],
    officialApiRequirements: 'Closed proprietary partner platform; requires official Ola Fleet API credentials.',
    limitations: 'Notification observation and manual driver action only; no automated acceptance.',
  },
  namma_yatri: {
    platformSlug: 'namma_yatri',
    displayName: 'Namma Yatri Partner',
    packageNames: ['in.juspay.nammayatripartner'],
    supportsNotificationDetection: true,
    supportsOfficialApi: false,
    supportsAuthorizedAcceptance: false,
    integrationMode: 'notification_companion_only',
    integrationStatus: 'companion_only_ondc_candidate',
    parserVersion: 'phase4-v1.0.0',
    parserStatus: 'unverified_live',
    supportedFields: ['fare', 'pickup', 'destination', 'distance'],
    officialApiRequirements: 'Requires certified ONDC Beckn Mobility BPP onboarding, registry signing keys, and Juspay partner authorization.',
    limitations: 'Currently operates in notification-companion mode until official ONDC BPP credentials are provisioned.',
  },
  indrive: {
    platformSlug: 'indrive',
    displayName: 'inDrive',
    packageNames: ['sinet.startup.inDriver'],
    supportsNotificationDetection: true,
    supportsOfficialApi: false,
    supportsAuthorizedAcceptance: false,
    integrationMode: 'notification_companion_only',
    integrationStatus: 'companion_only',
    parserVersion: 'phase4-v1.0.0',
    parserStatus: 'unverified_live',
    supportedFields: ['fare', 'pickup', 'destination'],
    officialApiRequirements: 'No public third-party bidding or acceptance API available.',
    limitations: 'Notification observation and manual driver action only; bidding/acceptance must occur inside inDrive.',
  },
  porter: {
    platformSlug: 'porter',
    displayName: 'Porter Partner',
    packageNames: ['com.porter.driver'],
    supportsNotificationDetection: true,
    supportsOfficialApi: false,
    supportsAuthorizedAcceptance: false,
    integrationMode: 'notification_companion_only',
    integrationStatus: 'companion_only',
    parserVersion: 'phase4-v1.0.0',
    parserStatus: 'unverified_live',
    supportedFields: ['fare', 'pickup', 'destination', 'distance'],
    officialApiRequirements: 'Porter public APIs cover enterprise customer order creation, not third-party driver-partner dispatch acceptance.',
    limitations: 'Notification observation and manual driver action only; no driver-side acceptance API.',
  },
};

class CompanionOnlyPlatformBoundary implements AuthorizedPlatformDispatchAdapter {
  public readonly mode: DispatchIntegrationMode = 'notification_companion_only';
  public readonly supportsAuthorizedAcceptance = false;
  public readonly capability: PlatformCapabilityRecord;

  constructor(public readonly platformSlug: SupportedPlatformSlug) {
    this.capability = CAPABILITY_REGISTRY[platformSlug];
  }

  async acceptRideOffer(
    _request: AuthorizedRideAcceptanceRequest
  ): Promise<AuthorizedRideAcceptanceResult> {
    return {
      accepted: false,
      authorized: false,
      mode: this.mode,
      code: 'AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE',
      message: `Platform '${this.platformSlug}' has no authorized third-party ride-acceptance API integrated. RideAssist delivers companion alerts only; the driver must review and accept manually in the partner app.`,
    };
  }
}

const ADAPTER_REGISTRY: Record<SupportedPlatformSlug, AuthorizedPlatformDispatchAdapter> = {
  uber: new CompanionOnlyPlatformBoundary('uber'),
  rapido: new CompanionOnlyPlatformBoundary('rapido'),
  ola: new CompanionOnlyPlatformBoundary('ola'),
  namma_yatri: new CompanionOnlyPlatformBoundary('namma_yatri'),
  indrive: new CompanionOnlyPlatformBoundary('indrive'),
  porter: new CompanionOnlyPlatformBoundary('porter'),
};

export function getAuthorizedPlatformAdapter(
  platformSlug: SupportedPlatformSlug
): AuthorizedPlatformDispatchAdapter {
  return ADAPTER_REGISTRY[platformSlug];
}

export function getPlatformCapabilityRegistry(): PlatformCapabilityRecord[] {
  return Object.values(CAPABILITY_REGISTRY);
}

export function getPlatformCapability(platformSlug: string): PlatformCapabilityRecord | null {
  const key = platformSlug.trim().toLowerCase() as SupportedPlatformSlug;
  return CAPABILITY_REGISTRY[key] ?? null;
}

export function detectPlatformFromPackage(packageName: string): SupportedPlatformSlug | null {
  const normalized = packageName.trim().toLowerCase();
  for (const record of Object.values(CAPABILITY_REGISTRY)) {
    if (record.packageNames.some((pkg) => pkg.toLowerCase() === normalized)) {
      return record.platformSlug;
    }
  }
  return null;
}
