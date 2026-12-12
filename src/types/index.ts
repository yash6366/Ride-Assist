export type ThemeMode = 'light' | 'dark' | 'system';

export type VehicleType =
  | 'auto'
  | 'bike'
  | 'cab_mini'
  | 'cab_sedan'
  | 'cab_suv'
  | 'ev'
  | 'other';

export type SubscriptionStatus =
  | 'trial'
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'refunded'
  | 'pending_payment';

export type RideActivityStatus =
  | 'eligible_alerted'
  | 'filtered_below_min'
  | 'opened_in_app'
  | 'driver_marked_completed'
  | 'driver_dismissed';

export interface DriverProfile {
  fullName: string;
  city: string;
  vehicleType: VehicleType;
  vehicleNumber: string | null;
  preferredLanguage?: string;
}

export interface SignedEntitlementLease {
  version: 2;
  algorithm: 'ES256';
  leaseId: string;
  userId: string;
  subscriptionId: string | null;
  planCode: string;
  status: SubscriptionStatus;
  hasAccess: boolean;
  issuedAtMs: number;
  serverNowMs: number;
  expiresAtMs: number;
  remainingSeconds: number;
  maxOfflineGraceSeconds: number;
  signature: string;
}

export interface UserSubscription {
  subscriptionId: string | null;
  planCode: string;
  planName: string;
  billingCycle?: 'trial' | 'monthly' | 'yearly';
  status: SubscriptionStatus;
  hasAccess: boolean;
  isTrial?: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  remainingSeconds: number;
  autoRenew?: boolean;
  cancelledAt?: string | null;
  revokedReason?: string | null;
  verifiedByBackendAt?: string;
  entitlement?: SignedEntitlementLease;
}

export interface AuthUser {
  id: string;
  phoneNumber: string;
  email: string | null;
  role: 'driver' | 'admin' | 'super_admin';
  isGuest?: boolean;
  isPhoneVerified: boolean;
  profileCompleted: boolean;
  profile: DriverProfile | null;
  createdAt?: string;
}

export type FareComparisonMethod = 'gte' | 'gt' | 'eq';

export type RouteMatchStatus = 'not_applicable' | 'matched' | 'mismatch' | 'route_info_unavailable';

export type VehicleStatus = 'active' | 'inactive' | 'maintenance';

export interface DriverVehicle {
  id: string;
  registrationNumber: string;
  vehicleType: VehicleType;
  vehicleModel: string;
  status: VehicleStatus;
  isPrimary: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface SubscriptionHistoryItem {
  id: string;
  planCode: string;
  planName: string;
  billingCycle: 'trial' | 'monthly' | 'yearly';
  startsAt: string;
  expiresAt: string;
  amountPaidInr: number;
  paymentStatus: string;
  refundStatus: string;
  paymentId: string | null;
  subscriptionStatus: SubscriptionStatus | string;
  cancelledAt: string | null;
  revokedReason: string | null;
  createdAt: string;
}

export type OpportunityClassification =
  | 'STRONG_MATCH'
  | 'GOOD_MATCH'
  | 'LOW_MATCH'
  | 'REJECTED'
  | 'NEEDS_REVIEW'
  | 'INCOMPLETE_DATA'
  | 'DUPLICATE';

export interface ScoringWeights {
  fareWeight: number;
  routeWeight: number;
  confidenceWeight: number;
  detailWeight: number;
}

export interface RidePreferences {
  minimumFareInr: number;
  maximumFareInr?: number | null;
  fareComparisonMethod: FareComparisonMethod;
  notificationDelaySeconds: number;
  locationFilterEnabled: boolean;
  fromLocation: string | null;
  toLocation: string | null;
  minimumFarePerKmInr?: number | null;
  maxDistanceKm?: number | null;
  maxPickupDistanceKm?: number | null;
  /** Smart Match: minimum trip distance (km). */
  minTripDistanceKm?: number | null;
  /** Smart Match: minimum estimated earnings per hour (₹). */
  minEarningsPerHourInr?: number | null;
  /** Smart Match: canonical categories (see RIDE_CATEGORIES). Empty = any. */
  preferredRideCategories?: RideCategory[];
  /** Smart Auto-Accept switch. Acts only through authorized platform integrations (none exist today). */
  autoAcceptEnabled?: boolean;
  maxDurationMin?: number | null;
  minimumOpportunityScore?: number;
  scoringWeights?: ScoringWeights;
  filterConfigured: boolean;
  assistantActive: boolean;
  floatingOverlayEnabled: boolean;
  soundAlertsEnabled: boolean;
  vibrationAlertsEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  alertSnoozedUntil?: string | null;
  alertSnoozeMinutes?: number;
  lockscreenPrivacyMode?: boolean;
  diagnosticModeEnabled?: boolean;
  themeMode: ThemeMode;
  updatedAt?: string;
}

export type OpportunityDriverStatus =
  | 'DETECTED'
  | 'MATCHED'
  | 'ALERTED'
  | 'VIEWED'
  | 'DISMISSED'
  | 'SNOOZED'
  | 'OPENED_PARTNER_APP'
  | 'ACCEPTED_CONFIRMED'
  | 'REJECTED_CONFIRMED'
  | 'OUTCOME_UNKNOWN';

export type OpportunityDriverAction =
  | 'view'
  | 'open_partner_app'
  | 'dismiss'
  | 'snooze'
  | 'confirm_accepted'
  | 'confirm_rejected'
  | 'mark_outcome_unknown';

export interface OpportunityDecisionEvent {
  id: string;
  previousStatus: string;
  newStatus: OpportunityDriverStatus;
  actionSource: string;
  notes: string | null;
  createdAt: string;
}

export interface PlatformCapability {
  platformSlug: string;
  displayName: string;
  packageNames: string[];
  supportsNotificationDetection: boolean;
  supportsOfficialApi: boolean;
  supportsAuthorizedAcceptance: boolean;
  integrationMode: 'notification_companion_only' | 'official_partner_api' | 'ondc_beckn_bpp';
  integrationStatus: string;
  parserVersion: string;
  parserStatus: string;
  supportedFields: string[];
  officialApiRequirements?: string;
  limitations: string;
  successfulParseCount?: number;
  failedParseCount?: number;
  unsupportedFormatCount?: number;
  lastObservedAt?: string | null;
}

export interface SupportedPlatform {
  platformId: string;
  slug: string;
  name: string;
  androidPackageName: string;
  integrationMode: 'notification_listener' | 'official_api' | 'manual_companion';
  notificationFormatVerified: boolean;
  integrationDisclosure: string;
  brandColor: string;
  isEnabled: boolean;
  notificationPermissionGranted: boolean;
  connectionStatus: 'not_connected' | 'notification_ready' | 'authorized_api' | 'disabled';
  lastEventAt: string | null;
}

export interface RideOpportunityEvent {
  accepted?: boolean;
  duplicate?: boolean;
  opportunityId?: string;
  notificationId?: string;
  activityId?: string;
  platformSlug?: string | null;
  platformName: string;
  packageName?: string;
  notificationFormatVerified?: boolean;
  detectedFareInr: number;
  detectedFarePaise?: number;
  currency?: string;
  appliedMinimumFareInr: number;
  appliedComparisonMethod?: FareComparisonMethod;
  routeMatchStatus?: RouteMatchStatus;
  parsingStatus?: string;
  extractionConfidence?: number;
  score?: number;
  classification?: OpportunityClassification;
  algorithmVersion?: string;
  recommendation?: string;
  explanation?: {
    fareScore?: number;
    routeScore?: number;
    confidenceScore?: number;
    detailScore?: number;
    recommendation?: string;
    reasons?: string[];
    missingFields?: string[];
  };
  isEligible: boolean;
  shouldAlertDriver?: boolean;
  pickupInfo?: string | null;
  dropInfo?: string | null;
  rawTitle?: string | null;
  rawBody?: string | null;
  estimatedDistanceKm?: number | null;
  estimatedDurationMin?: number | null;
  farePerKmInr?: number | null;
  dedupeKey?: string;
  receivedAt: string;
  matchDecision?: SmartMatchDecision;
  decisionReason?: string;
  autoAcceptStatus?: string;
  rideCategory?: RideCategory;
  pickupDistanceKm?: number;
  offerExpiresInSec?: number;
  pickupEtaMin?: number;
  /** fare ÷ (pickup ETA + trip time); only present when both times were shown. */
  estimatedEarningsPerHourInr?: number;
}

export const RIDE_CATEGORIES = ['auto', 'bike', 'mini', 'sedan', 'suv', 'parcel', 'rental', 'intercity'] as const;
export type RideCategory = (typeof RIDE_CATEGORIES)[number];
export type SmartMatchDecision = 'MATCHED' | 'NOT_MATCHED' | 'INSUFFICIENT_DATA' | 'EXPIRED' | 'PLATFORM_UNSUPPORTED';

export interface RideOpportunityItem {
  id: string;
  activityId: string | null;
  platformSlug: string;
  platformName: string;
  detectedFarePaise: number;
  detectedFareInr: number;
  currency: string;
  pickupLocation: string | null;
  destinationLocation: string | null;
  distanceKm: number | null;
  durationMin: number | null;
  farePerKmInr: number | null;
  extractionConfidence: number;
  parsingStatus: string;
  routeMatchStatus: RouteMatchStatus;
  score: number;
  classification: OpportunityClassification;
  isEligible: boolean;
  processingStatus: string;
  driverStatus?: OpportunityDriverStatus;
  openedPartnerAppAt?: string | null;
  outcomeConfirmedAt?: string | null;
  outcomeSource?: string | null;
  algorithmVersion: string;
  explanation: {
    fareScore?: number;
    routeScore?: number;
    confidenceScore?: number;
    detailScore?: number;
    recommendation?: string;
    reasons?: string[];
    missingFields?: string[];
  };
  notificationTimestamp: string;
  detectedAt: string;
  decisionHistory?: OpportunityDecisionEvent[];
}

export interface OpportunityAnalytics {
  algorithmVersion: string;
  totalDetected: number;
  eligibleCount: number;
  rejectedCount: number;
  strongMatches: number;
  goodMatches: number;
  lowMatches: number;
  needsReviewCount: number;
  incompleteDataCount: number;
  averageFareInr: number;
  averageScore: number;
  scoreDistribution: {
    '0_39': number;
    '40_59': number;
    '60_79': number;
    '80_100': number;
  };
  byPlatform: Array<{
    platformSlug: string;
    platformName: string;
    total: number;
    eligible: number;
    strongMatches: number;
    averageFareInr: number;
    averageScore: number;
  }>;
  outcomeDisclaimer: string;
}

export interface RideActivityItem {
  id: string;
  platformName: string;
  fareInr: number;
  status: RideActivityStatus;
  pickupInfo: string | null;
  dropInfo: string | null;
  estimatedDistanceKm: number | null;
  estimatedDurationMin: number | null;
  earningsVerified: boolean;
  activityDateIst: string;
  createdAt: string;
}

export interface AnalyticsBucket {
  totalOpportunities: number;
  eligibleCount: number;
  filteredOutCount: number;
  openedInAppCount: number;
  completedConfirmedCount: number;
  verifiedEarningsInr: number | null;
  earningsDataAvailable: boolean;
  avgEligibleFareInr: number;
}

export interface DriverAnalytics {
  timezone: string;
  todayDateIst: string;
  daily: AnalyticsBucket;
  weekly: AnalyticsBucket;
  monthly: AnalyticsBucket;
  platformBreakdown: Array<{
    platformName: string;
    total: number;
    eligible: number;
    avgFareInr: number;
  }>;
  earningsDisclaimer: string;
}

export interface SubscriptionPlan {
  id: string;
  code: 'free_trial_24h' | 'monthly_199' | 'yearly_1999';
  name: string;
  description: string;
  billingCycle: 'trial' | 'monthly' | 'yearly';
  priceInr: number;
  pricePaise: number;
  durationHours: number;
  features: string[];
}

export interface PaymentHistoryItem {
  id: string;
  orderId: string;
  paymentId: string | null;
  amountPaise: number;
  amountInr: number;
  refundedAmountPaise: number;
  refundedAmountInr: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded' | 'partially_refunded';
  refundStatus: 'none' | 'pending' | 'processed' | 'failed';
  refundId: string | null;
  failureReason: string | null;
  verifiedServerSide: boolean;
  webhookVerified: boolean;
  planName: string;
  planCode: string;
  paidAt: string | null;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  category: 'billing' | 'permissions' | 'platforms' | 'bug_report' | 'account' | 'general';
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  adminResponse?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

export type AssistantOperationalState =
  | 'active'
  | 'listener_reconnecting'
  | 'permission_required'
  | 'entitlement_expired'
  | 'off';

export interface AndroidPermissionStatus {
  overlayPermissionGranted: boolean;
  notificationListenerGranted: boolean;
  notificationListenerConnected?: boolean;
  postNotificationsGranted: boolean;
  locationPermissionGranted?: boolean;
  floatingServiceRunning: boolean;
  assistantServiceActive?: boolean;
  operationalState?: AssistantOperationalState;
  entitlementValid: boolean;
}
