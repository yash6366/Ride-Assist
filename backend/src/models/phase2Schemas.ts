import { z } from 'zod';

export const cancelSubscriptionSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const createPaymentOrderSchema = z.object({
  planCode: z.enum(['monthly_199', 'yearly_1999']),
  explicitConsent: z.boolean(),
  idempotencyKey: z.string().trim().min(6).max(120).optional(),
});

export const verifyPaymentSchema = z.object({
  razorpayOrderId: z.string().trim().min(4).max(120),
  razorpayPaymentId: z.string().trim().min(4).max(120),
  razorpaySignature: z.string().trim().min(16).max(256),
});

export const recordPaymentFailureSchema = z.object({
  razorpayOrderId: z.string().trim().min(4).max(120),
  reason: z.string().trim().min(1).max(500),
});

export const adminRefundSchema = z.object({
  amountPaise: z.number().int().positive().optional(),
  reason: z.string().trim().min(3).max(300).default('Admin initiated refund'),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

/** Canonical ride categories — must match RideAssistFareParser.RIDE_CATEGORIES on Android. */
export const RIDE_CATEGORIES = ['parcel', 'rental', 'intercity', 'suv', 'auto', 'bike', 'sedan', 'mini'] as const;
export const MATCH_DECISIONS = ['MATCHED', 'NOT_MATCHED', 'INSUFFICIENT_DATA', 'EXPIRED', 'PLATFORM_UNSUPPORTED'] as const;
export const AUTO_ACCEPT_STATUSES = [
  'NOT_ATTEMPTED', 'DISABLED_BY_DRIVER', 'EMERGENCY_STOPPED', 'NOT_MATCHED', 'NOT_ENTITLED',
  'UNSUPPORTED_FOR_AUTO_ACCEPT', 'EXPIRED', 'DUPLICATE_ATTEMPT', 'ACCEPTED_VERIFIED',
  'REJECTED_BY_PLATFORM', 'NOT_VERIFIED', 'TIMED_OUT',
] as const;
/** Statuses that claim a request reached a platform — only credible for AUTHORIZED platforms. */
export const AUTO_ACCEPT_ATTEMPT_STATUSES: ReadonlySet<string> = new Set([
  'DUPLICATE_ATTEMPT', 'ACCEPTED_VERIFIED', 'REJECTED_BY_PLATFORM', 'NOT_VERIFIED', 'TIMED_OUT',
]);

export const updateRidePreferencesSchema = z.object({
  minimumFareInr: z.number().int().min(1).max(50000).optional(),
  maximumFareInr: z.number().int().min(1).max(50000).nullable().optional(),
  fareComparisonMethod: z.enum(['gte', 'gt', 'eq']).optional(),
  notificationDelaySeconds: z.number().int().min(1).max(5).optional(),
  locationFilterEnabled: z.boolean().optional(),
  fromLocation: z.string().trim().max(200).nullable().optional(),
  toLocation: z.string().trim().max(200).nullable().optional(),
  minimumFarePerKmInr: z.number().finite().min(1).max(500).nullable().optional(),
  maxDistanceKm: z.number().finite().min(0.5).max(500).nullable().optional(),
  maxPickupDistanceKm: z.number().finite().min(0.1).max(50).nullable().optional(),
  minTripDistanceKm: z.number().finite().min(0.1).max(500).nullable().optional(),
  minEarningsPerHourInr: z.number().finite().min(1).max(10000).nullable().optional(),
  preferredRideCategories: z.array(z.enum(RIDE_CATEGORIES)).max(RIDE_CATEGORIES.length).optional(),
  autoAcceptEnabled: z.boolean().optional(),
  maxDurationMin: z.number().int().min(1).max(720).nullable().optional(),
  minimumOpportunityScore: z.number().int().min(0).max(100).optional(),
  scoringWeights: z
    .object({
      fareWeight: z.number().min(0).max(100),
      routeWeight: z.number().min(0).max(100),
      confidenceWeight: z.number().min(0).max(100),
      detailWeight: z.number().min(0).max(100),
    })
    .optional(),
  filterConfigured: z.boolean().optional(),
  assistantActive: z.boolean().optional(),
  floatingOverlayEnabled: z.boolean().optional(),
  soundAlertsEnabled: z.boolean().optional(),
  vibrationAlertsEnabled: z.boolean().optional(),
  quietHoursEnabled: z.boolean().optional(),
  quietHoursStart: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  quietHoursEnd: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  alertSnoozedUntil: z.string().datetime().nullable().optional(),
  alertSnoozeMinutes: z.number().int().min(1).max(240).optional(),
  lockscreenPrivacyMode: z.boolean().optional(),
  diagnosticModeEnabled: z.boolean().optional(),
  themeMode: z.enum(['light', 'dark', 'system']).optional(),
});

export const createVehicleSchema = z.object({
  registrationNumber: z
    .string()
    .trim()
    .min(4, 'Enter a valid vehicle registration number.')
    .max(30)
    .regex(/^[A-Za-z0-9\s\-]+$/, 'Registration number can only contain letters, numbers, spaces, or hyphens.'),
  vehicleType: z.enum(['auto', 'bike', 'cab_mini', 'cab_sedan', 'cab_suv', 'ev', 'other']),
  vehicleModel: z.string().trim().min(2, 'Enter vehicle model name.').max(100),
  status: z.enum(['active', 'inactive', 'maintenance']).optional().default('active'),
  isPrimary: z.boolean().optional().default(false),
});

export const updateVehicleSchema = z.object({
  registrationNumber: z
    .string()
    .trim()
    .min(4)
    .max(30)
    .regex(/^[A-Za-z0-9\s\-]+$/)
    .optional(),
  vehicleType: z.enum(['auto', 'bike', 'cab_mini', 'cab_sedan', 'cab_suv', 'ev', 'other']).optional(),
  vehicleModel: z.string().trim().min(2).max(100).optional(),
  status: z.enum(['active', 'inactive', 'maintenance']).optional(),
  isPrimary: z.boolean().optional(),
});

export const updatePlatformPreferenceSchema = z.object({
  isEnabled: z.boolean().optional(),
  notificationPermissionGranted: z.boolean().optional(),
});

export const ingestRideNotificationSchema = z.object({
  platformSlug: z.string().trim().max(40).optional(),
  platformName: z.string().trim().min(1).max(80).optional(),
  packageName: z.string().trim().max(160).optional(),
  sourceType: z.enum(['notification_listener', 'official_api', 'manual_entry']).optional(),
  detectedFareInr: z.number().finite().min(0).max(100000).optional(),
  rawTitle: z.string().max(300).optional(),
  rawBody: z.string().max(1000).optional(),
  pickupInfo: z.string().max(300).optional(),
  dropInfo: z.string().max(300).optional(),
  estimatedDistanceKm: z.number().finite().min(0).max(1000).optional(),
  estimatedDurationMin: z.number().int().min(0).max(1440).optional(),
  notificationTimestamp: z.string().datetime().optional(),
  dedupeKey: z.string().trim().min(4).max(128).optional(),
  // Smart Match result computed on the device (never trusted for acceptance claims — see rideService).
  matchDecision: z.enum(MATCH_DECISIONS).optional(),
  decisionReason: z.string().trim().max(200).optional(),
  rideCategory: z.enum(RIDE_CATEGORIES).optional(),
  pickupDistanceKm: z.number().finite().min(0).max(100).optional(),
  offerExpiresInSec: z.number().int().min(1).max(600).optional(),
  pickupEtaMin: z.number().int().min(0).max(240).optional(),
  autoAcceptStatus: z.enum(AUTO_ACCEPT_STATUSES).optional(),
});

export const ingestRideBatchSchema = z.object({
  notifications: z
    .array(
      ingestRideNotificationSchema.extend({
        // Set by the app's offline buffer: the offer was detected while the phone had no network.
        deliveredLate: z.boolean().optional(),
      })
    )
    .min(1)
    .max(25),
});

export const updateRideActivityStatusSchema = z.object({
  status: z.enum(['opened_in_app', 'driver_marked_completed', 'driver_dismissed']),
});

export const createSupportTicketSchema = z.object({
  category: z.enum(['billing', 'permissions', 'platforms', 'bug_report', 'account', 'general']),
  subject: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(2000),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
});

export const adminToggleDriverSchema = z.object({
  isActive: z.boolean(),
});

export const adminUpdateSubscriptionSchema = z.object({
  status: z.enum(['active', 'expired', 'cancelled', 'refunded']),
  extendDays: z.number().int().min(0).max(365).optional(),
  reason: z.string().trim().max(300).optional(),
});

export const adminUpdatePlatformSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  androidPackageName: z.string().trim().min(3).max(160).optional(),
  integrationDisclosure: z.string().trim().min(10).max(1000).optional(),
  notificationFormatVerified: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const adminRespondTicketSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
  adminResponse: z.string().trim().min(2).max(2000),
});

export const adminCreateAdminUserSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(255),
  phoneNumber: z.string().trim().min(10).max(20),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be at most 128 characters.'),
  role: z.enum(['admin', 'super_admin']),
});

export const adminToggleAdminUserSchema = z.object({
  isActive: z.boolean(),
});

export const opportunityDecisionSchema = z.object({
  action: z.enum([
    'view',
    'open_partner_app',
    'dismiss',
    'snooze',
    'confirm_accepted',
    'confirm_rejected',
    'mark_outcome_unknown',
  ]),
  snoozeMinutes: z.number().int().min(1).max(240).optional(),
  notes: z.string().trim().max(240).optional(),
});

export const snoozeAlertsSchema = z.object({
  minutes: z.number().int().min(0).max(240),
});

export const recordDeliveryDiagnosticSchema = z.object({
  opportunityId: z.string().uuid().optional(),
  platformSlug: z.string().trim().min(1).max(40),
  deliveryChannel: z.string().trim().min(1).max(40).default('android_notification'),
  deliveryStatus: z.enum([
    'delivered',
    'suppressed_quiet_hours',
    'suppressed_snoozed',
    'suppressed_score',
    'suppressed_permission',
    'cancelled_assistant_off',
    'failed',
  ]),
  suppressionReason: z.string().trim().max(120).optional(),
  processingLatencyMs: z.number().int().min(0).max(60000).optional(),
});

export const redeemCouponSchema = z.object({
  couponCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Coupon code must be exactly 6 numeric digits.'),
});

export const websiteSupportRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(255),
  topic: z.enum(['Subscription support', 'Installation support', 'Account support']),
  message: z.string().trim().min(10, 'Message must be at least 10 characters.').max(2000),
});

export const createWebsiteOrderSchema = z.object({
  planCode: z.enum(['monthly_199', 'yearly_1999']),
  customerName: z.string().trim().min(1).max(120).optional(),
  customerEmail: z.string().trim().email().max(255).optional(),
  customerPhone: z.string().trim().min(8).max(24).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const verifyWebsitePaymentSchema = z.object({
  razorpayOrderId: z.string().trim().min(6).max(120),
  razorpayPaymentId: z.string().trim().min(6).max(120),
  razorpaySignature: z.string().trim().min(16).max(256),
});

export const websitePaymentFailureSchema = z.object({
  razorpayOrderId: z.string().trim().min(6).max(120),
  reason: z.string().trim().min(2).max(500),
});

export const adminTestCouponSchema = z.object({
  planCode: z.enum(['monthly_199', 'yearly_1999']),
  validityHours: z.number().int().min(1).max(168).optional(),
  note: z.string().trim().max(200).optional(),
});

export const adminRevokeCouponSchema = z.object({
  reason: z.string().trim().min(3, 'Revocation reason must be at least 3 characters.').max(500),
});
