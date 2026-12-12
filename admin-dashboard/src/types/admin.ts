export type AdminRole = 'admin' | 'super_admin';

export interface AdminUser {
  id: string;
  email: string;
  phoneNumber?: string;
  role: AdminRole;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface AdminOverviewData {
  totalRegisteredDrivers: number;
  activeDrivers: number;
  newRegistrationsLast7d: number;
  activeSubscriptions: number;
  freeTrialUsers: number;
  expiredSubscriptions: number;
  cancelledSubscriptions: number;
  refundedSubscriptions: number;
  monthlyRevenueInr: number;
  yearlyRevenueInr: number;
  totalNetRevenueInr: number;
  monthlyPlanRevenueInr: number;
  yearlyPlanRevenueInr: number;
  totalVerifiedPayments: number;
  openSupportTickets: number;
  totalRideOpportunitiesProcessed: number;
  totalEligibleRideAlerts: number;
  charts: {
    dailyRegistrations: Array<{ date: string; count: number }>;
    monthlyRegistrations: Array<{ month: string; count: number }>;
    subscriptionDistribution: Array<{ name: string; value: number }>;
    monthlyRevenue: Array<{ month: string; revenueInr: number }>;
    paymentStatusBreakdown: Array<{ status: string; count: number }>;
    rideOpportunitiesByPlatform: Array<{
      platform: string;
      total: number;
      eligible: number;
      rejected: number;
    }>;
  };
}

export interface DriverListItem {
  id: string;
  phoneNumber: string;
  email: string | null;
  isActive: boolean;
  isPhoneVerified: boolean;
  fullName: string;
  city: string;
  vehicleType: string;
  minimumFareInr: number;
  assistantActive: boolean;
  preferredPlatforms: string[];
  subscription: {
    planCode: string;
    status: string;
    expiresAt: string;
  };
  lastLoginAt: string | null;
  createdAt: string;
}

export interface DriverListResponse extends PaginatedResponse<DriverListItem> {
  availableCities: string[];
}

export interface DriverDetailData {
  profile: {
    id: string;
    phoneNumber: string;
    email: string | null;
    isActive: boolean;
    isPhoneVerified: boolean;
    fullName: string;
    city: string;
    vehicleType: string;
    vehicleNumber: string;
    preferredLanguage: string;
    profileCompleted: boolean;
    minimumFareInr: number;
    assistantActive: boolean;
    floatingOverlayEnabled: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  };
  platforms: Array<{
    name: string;
    slug: string;
    isEnabled: boolean;
    notificationPermissionGranted: boolean;
    connectionStatus: string;
  }>;
  subscriptions: Array<{
    id: string;
    planCode: string;
    planName: string;
    priceInr: number;
    status: string;
    startsAt: string;
    expiresAt: string;
    autoRenew: boolean;
    createdAt: string;
  }>;
  recentRideActivity: Array<{
    id: string;
    platformName: string;
    fareInr: number;
    minimumFareInr: number | null;
    isEligible: boolean;
    status: string;
    earningsVerified: boolean;
    pickupInfo: string | null;
    dropInfo: string | null;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    orderId: string;
    paymentId: string | null;
    amountInr: number;
    status: string;
    refundStatus: string;
    createdAt: string;
  }>;
}

export interface AdminSubscriptionItem {
  id: string;
  userId: string;
  phoneNumber: string;
  driverName: string;
  planCode: string;
  planName: string;
  priceInr: number;
  status: string;
  isTrial: boolean;
  autoRenew: boolean;
  paymentStatus: string;
  startsAt: string;
  expiresAt: string;
  revokedReason: string | null;
  createdAt: string;
}

export interface AdminPaymentItem {
  id: string;
  userId: string;
  phoneNumber: string;
  driverName: string;
  planName: string;
  planCode: string;
  orderId: string;
  paymentId: string | null;
  amountPaise: number;
  amountInr: number;
  refundedAmountPaise: number;
  refundedAmountInr: number;
  currency: string;
  status: string;
  refundStatus: string;
  verifiedServerSide: boolean;
  webhookVerified: boolean;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminPaymentDetail extends AdminPaymentItem {
  subscriptionId: string | null;
  city: string;
  refundId: string | null;
  failureReason: string | null;
  updatedAt: string;
}

export interface AdminRideActivityItem {
  id: string;
  userId: string;
  phoneNumber: string;
  driverName: string;
  city: string;
  platformName: string;
  detectedFareInr: number;
  minimumFareInr: number | null;
  isEligible: boolean;
  sourceType: string;
  status: string;
  earningsVerified: boolean;
  pickupInfo: string | null;
  dropInfo: string | null;
  notificationTimestamp: string;
  createdAt: string;
}

export interface AdminPlatformItem {
  id: string;
  slug: string;
  name: string;
  androidPackageName: string;
  integrationMode: string;
  notificationFormatVerified: boolean;
  integrationDisclosure: string;
  brandColor: string;
  isActive: boolean;
  displayOrder: number;
  updatedAt: string;
  autoAcceptSupport?: 'UNSUPPORTED_FOR_AUTO_ACCEPT' | 'AUTHORIZED';
  autoAcceptAssessedAt?: string | null;
}

export interface AdminSupportTicketItem {
  id: string;
  /** null for tickets filed from the public website contact form */
  userId: string | null;
  /** 'app' = logged-in driver, 'website' = public contact form */
  source?: 'app' | 'website';
  contactEmail?: string | null;
  /** Driver phone, or the visitor's reply-to email for website tickets */
  phoneNumber: string;
  driverName: string;
  category: string;
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  adminResponse: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface AdminAccountRecord {
  id: string;
  email: string | null;
  phoneNumber: string;
  role: AdminRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface ActiveSessionRecord {
  id: string;
  deviceLabel: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export type CouponStatus = 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'REVOKED';

export interface AdminCouponItem {
  id: string;
  couponCode: string;
  maskedCode: string;
  canReveal: boolean;
  paymentTransactionId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountPaise: number;
  amountInr: number;
  planCode: string;
  planName: string;
  billingCycle: string;
  status: CouponStatus;
  createdAt: string;
  expiresAt: string;
  /** Buyer details captured at website checkout */
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  redeemedAt: string | null;
  redeemedByUserId: string | null;
  redeemedByName: string | null;
  redeemedByPhone: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  /** Issued by a super admin without a payment (Razorpay test phase) */
  isTestCoupon?: boolean;
  issueNote?: string | null;
}

export interface GeneratedTestCoupon {
  couponId: string;
  couponCode: string;
  planCode: 'monthly_199' | 'yearly_1999';
  planName: string;
  expiresAt: string;
  isTestCoupon: true;
}

export interface CouponWhatsappDelivery {
  id: string;
  recipientType: 'buyer' | 'admin';
  recipient: string;
  status: 'sent' | 'failed' | 'skipped';
  provider: string;
  providerMessageId: string | null;
  errorMessage: string | null;
  triggeredBy: 'system' | 'admin_resend';
  createdAt: string;
}

export interface CouponWhatsappResendResult {
  couponId: string;
  status: 'sent' | 'failed' | 'skipped';
  provider: string;
  messageId?: string;
  error?: string;
}

export interface AdminCouponDetail extends AdminCouponItem {
  whatsappDeliveries: CouponWhatsappDelivery[];
  durationHours: number;
  paymentStatus: string;
  paidAt: string | null;
  subscriptionId: string | null;
  revokedBy: string | null;
  auditHistory: Array<{
    id: string;
    action: string;
    actorAdminId: string | null;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
}
