import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import type {
  ActiveSessionRecord,
  AdminAccountRecord,
  AdminCouponDetail,
  AdminCouponItem,
  CouponWhatsappResendResult,
  GeneratedTestCoupon,
  AdminOverviewData,
  AdminPaymentDetail,
  AdminPaymentItem,
  AdminPlatformItem,
  AdminRideActivityItem,
  AdminRole,
  AdminSubscriptionItem,
  AdminSupportTicketItem,
  AdminUser,
  ApiEnvelope,
  DriverDetailData,
  DriverListResponse,
  PaginatedResponse,
} from '../types/admin';
import { resolveAdminApiBaseUrl } from './apiBaseUrl';

const resolvedBase = resolveAdminApiBaseUrl({
  configured: import.meta.env.VITE_API_BASE_URL,
  isProd: import.meta.env.PROD,
  allowDirect: import.meta.env.VITE_API_DIRECT === 'true',
  currentOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
});
if (resolvedBase.warning) {
  console.warn(`[RideAssist Admin] ${resolvedBase.warning}`);
}
export const API_BASE_URL = resolvedBase.baseUrl;

/**
 * SECURITY: Access token is kept STRICTLY in module memory — never in localStorage or sessionStorage.
 * Refresh tokens are managed exclusively by the backend via HttpOnly, SameSite=Lax cookies.
 */
let inMemoryAccessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let inFlightRefreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function registerUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function extractApiErrorMessage(err: unknown, fallback = 'Request failed. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as ApiEnvelope<unknown> | undefined;
    if (data?.error?.message) {
      return data.error.message;
    }
    if (err.response?.status === 403) {
      return 'You do not have permission to perform this action.';
    }
    if (err.response?.status === 401) {
      return 'Your session has expired or was revoked. Please sign in again.';
    }
    if (err.code === 'ERR_NETWORK') {
      return 'Cannot reach the RideAssist backend API. Verify the server is running and CORS is configured.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // Send HttpOnly SameSite refresh cookie cleanly
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'RideAssistAdmin',
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  return config;
});

async function refreshAccessTokenViaCookie(): Promise<string | null> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  inFlightRefreshPromise = axios
    .post<ApiEnvelope<{ accessToken: string }>>(
      `${API_BASE_URL}/auth/refresh`,
      {},
      {
        withCredentials: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RideAssistAdmin',
        },
      }
    )
    .then((res) => {
      const nextToken = res.data?.data?.accessToken ?? null;
      inMemoryAccessToken = nextToken;
      return nextToken;
    })
    .catch(() => {
      inMemoryAccessToken = null;
      return null;
    })
    .finally(() => {
      inFlightRefreshPromise = null;
    });

  return inFlightRefreshPromise;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as
      | (InternalAxiosRequestConfig & { _retry?: boolean })
      | undefined;

    const status = error.response?.status;
    const url = originalRequest?.url ?? '';

    const isAuthRoute =
      url.includes('/auth/admin-login') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/logout');

    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthRoute) {
      originalRequest._retry = true;
      const newToken = await refreshAccessTokenViaCookie();
      if (newToken) {
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return apiClient(originalRequest);
      }
      if (unauthorizedHandler) {
        unauthorizedHandler();
      }
    }

    return Promise.reject(error);
  }
);

/** Smart Match reporting from /admin/diagnostics (see backend summarizeSmartMatch). */
export interface SmartMatchSummary {
  offersWithDecision: number;
  decisionCounts: Record<string, number>;
  matchingAccuracy: {
    driverJudgedOffers: number;
    agreementRate: number | null;
    matchedButDriverDeclined: number;
    notMatchedButDriverAccepted: number;
  };
  autoAccept: {
    statusCounts: Record<string, number>;
    authorizedAttempts: number;
    verifiedAcceptances: number;
    unsupportedPlatformOffers: number;
  };
}

export const adminApi = {
  // Authentication & Session
  async login(email: string, password: string): Promise<{ accessToken: string; admin: AdminUser }> {
    const res = await apiClient.post<
      ApiEnvelope<{ accessToken: string; admin: AdminUser; authMode: string }>
    >('/auth/admin-login', { email, password });
    setAccessToken(res.data.data.accessToken);
    return {
      accessToken: res.data.data.accessToken,
      admin: res.data.data.admin,
    };
  },

  async restoreSession(): Promise<AdminUser | null> {
    const token = await refreshAccessTokenViaCookie();
    if (!token) {
      return null;
    }
    const me = await apiClient.get<
      ApiEnvelope<{ adminId: string; email: string | null; phoneNumber?: string; role: AdminRole }>
    >('/auth/admin/me');
    const data = me.data.data;
    return {
      id: data.adminId,
      email: data.email ?? '',
      phoneNumber: data.phoneNumber,
      role: data.role,
    };
  },

  async getAdminProfile(): Promise<AdminUser> {
    const me = await apiClient.get<
      ApiEnvelope<{ adminId: string; email: string | null; phoneNumber?: string; role: AdminRole }>
    >('/auth/admin/me');
    return {
      id: me.data.data.adminId,
      email: me.data.data.email ?? '',
      phoneNumber: me.data.data.phoneNumber,
      role: me.data.data.role,
    };
  },

  /**
   * Revokes the server session and clears the refresh cookie. /auth/logout needs a valid access token,
   * which is usually expired after 15 idle minutes, so refresh once via the cookie and retry. Never throws:
   * local state must always be cleared even if the server is unreachable.
   */
  async logout(): Promise<{ serverRevoked: boolean }> {
    let serverRevoked = false;
    try {
      await apiClient.post('/auth/logout', {});
      serverRevoked = true;
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        const fresh = await refreshAccessTokenViaCookie();
        if (fresh) {
          try {
            await apiClient.post('/auth/logout', {}, { headers: { Authorization: `Bearer ${fresh}` } });
            serverRevoked = true;
          } catch {
            serverRevoked = false;
          }
        }
      }
    } finally {
      setAccessToken(null);
    }
    return { serverRevoked };
  },

  async listSessions(): Promise<ActiveSessionRecord[]> {
    const res = await apiClient.get<ApiEnvelope<ActiveSessionRecord[]>>('/auth/sessions');
    return res.data.data;
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<{ passwordChanged: boolean; otherSessionsRevoked: boolean }> {
    const res = await apiClient.post<
      ApiEnvelope<{ passwordChanged: boolean; otherSessionsRevoked: boolean }>
    >('/auth/admin/change-password', { currentPassword, newPassword });
    return res.data.data;
  },

  // Overview
  async getOverview(): Promise<AdminOverviewData> {
    const res = await apiClient.get<ApiEnvelope<AdminOverviewData>>('/admin/overview');
    return res.data.data;
  },

  // Drivers
  async listDrivers(params: {
    search?: string;
    city?: string;
    vehicleType?: string;
    subscriptionStatus?: string;
    page?: number;
    limit?: number;
  }): Promise<DriverListResponse> {
    const res = await apiClient.get<ApiEnvelope<DriverListResponse>>('/admin/drivers', { params });
    return res.data.data;
  },

  async getDriverDetail(userId: string): Promise<DriverDetailData> {
    const res = await apiClient.get<ApiEnvelope<DriverDetailData>>(`/admin/drivers/${userId}`);
    return res.data.data;
  },

  async toggleDriverStatus(userId: string, isActive: boolean): Promise<{ id: string; isActive: boolean; sessionsRevoked: boolean }> {
    const res = await apiClient.patch<
      ApiEnvelope<{ id: string; isActive: boolean; sessionsRevoked: boolean }>
    >(`/admin/drivers/${userId}/status`, { isActive });
    return res.data.data;
  },

  // Subscriptions
  async listSubscriptions(params: {
    status?: string;
    planCode?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<AdminSubscriptionItem>> {
    const res = await apiClient.get<ApiEnvelope<PaginatedResponse<AdminSubscriptionItem>>>(
      '/admin/subscriptions',
      { params }
    );
    return res.data.data;
  },

  async updateSubscription(
    subscriptionId: string,
    body: { status: 'active' | 'expired' | 'cancelled' | 'refunded'; extendDays?: number; reason?: string }
  ): Promise<{ id: string; status: string; expiresAt: string }> {
    const res = await apiClient.patch<ApiEnvelope<{ id: string; status: string; expiresAt: string }>>(
      `/admin/subscriptions/${subscriptionId}`,
      body
    );
    return res.data.data;
  },

  // Payments
  async listPayments(params: {
    status?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<AdminPaymentItem>> {
    const res = await apiClient.get<ApiEnvelope<PaginatedResponse<AdminPaymentItem>>>(
      '/admin/payments',
      { params }
    );
    return res.data.data;
  },

  async getPaymentDetail(transactionId: string): Promise<AdminPaymentDetail> {
    const res = await apiClient.get<ApiEnvelope<AdminPaymentDetail>>(
      `/admin/payments/${transactionId}`
    );
    return res.data.data;
  },

  async refundPayment(
    transactionId: string,
    body: { amountPaise?: number; reason: string }
  ): Promise<unknown> {
    const res = await apiClient.post<ApiEnvelope<unknown>>(
      `/admin/payments/${transactionId}/refund`,
      body
    );
    return res.data.data;
  },

  // Ride Activity & Phase 3 Smart Diagnostics
  async listRideActivity(params: {
    platform?: string;
    city?: string;
    fromDate?: string;
    toDate?: string;
    eligibility?: string;
    driverId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<AdminRideActivityItem>> {
    const res = await apiClient.get<ApiEnvelope<PaginatedResponse<AdminRideActivityItem>>>(
      '/admin/ride-activity',
      { params }
    );
    return res.data.data;
  },

  async getSmartDiagnostics(): Promise<{
    smartMatch?: SmartMatchSummary;
    algorithmVersion: string;
    totalEvaluatedOpportunities: number;
    averageScore: number;
    incompleteOrErrorCount: number;
    classificationCounts: Record<string, number>;
    parserHealthCounts: Record<string, number>;
    platformMetrics: Array<{
      platformSlug: string;
      platformName: string;
      total: number;
      eligible: number;
      incomplete: number;
      averageScore: number;
      averageConfidence: number;
    }>;
    platformHealthMetrics?: Array<{
      platformSlug: string;
      platformName: string;
      integrationMode: string;
      supportsNotificationDetection: boolean;
      supportsOfficialApi: boolean;
      integrationStatus: string;
      parserVersion: string;
      parserStatus: string;
      supportedFields: string[];
      successfulParseCount: number;
      failedParseCount: number;
      unsupportedFormatCount: number;
      lastObservedAt: string | null;
      lastDiagnosticAt: string;
    }>;
    alertDeliverySummary?: {
      totalLogs: number;
      byStatus: Record<string, number>;
      averageProcessingLatencyMs: number | null;
    };
    apiHealth?: {
      status: string;
      authorizedAutoAcceptanceAvailable: boolean;
      version: string;
    };
    privacyNotice: string;
  }> {
    const res = await apiClient.get<
      ApiEnvelope<{
        algorithmVersion: string;
        totalEvaluatedOpportunities: number;
        averageScore: number;
        incompleteOrErrorCount: number;
        classificationCounts: Record<string, number>;
        parserHealthCounts: Record<string, number>;
        platformMetrics: Array<{
          platformSlug: string;
          platformName: string;
          total: number;
          eligible: number;
          incomplete: number;
          averageScore: number;
          averageConfidence: number;
        }>;
        privacyNotice: string;
      }>
    >('/admin/diagnostics');
    return res.data.data;
  },

  // Platforms
  async listPlatforms(): Promise<AdminPlatformItem[]> {
    const res = await apiClient.get<ApiEnvelope<AdminPlatformItem[]>>('/admin/platforms');
    return res.data.data;
  },

  async updatePlatform(
    platformId: string,
    body: {
      name?: string;
      androidPackageName?: string;
      integrationDisclosure?: string;
      notificationFormatVerified?: boolean;
      isActive?: boolean;
    }
  ): Promise<AdminPlatformItem[]> {
    const res = await apiClient.patch<ApiEnvelope<AdminPlatformItem[]>>(
      `/admin/platforms/${platformId}`,
      body
    );
    return res.data.data;
  },

  // Support Tickets
  async listSupportTickets(status?: string): Promise<AdminSupportTicketItem[]> {
    const res = await apiClient.get<ApiEnvelope<AdminSupportTicketItem[]>>(
      '/admin/support-tickets',
      { params: status && status !== 'all' ? { status } : undefined }
    );
    return res.data.data;
  },

  async respondSupportTicket(
    ticketId: string,
    body: { status: 'open' | 'in_progress' | 'resolved' | 'closed'; adminResponse: string }
  ): Promise<{ id: string; status: string; adminResponse: string }> {
    const res = await apiClient.patch<
      ApiEnvelope<{ id: string; status: string; adminResponse: string }>
    >(`/admin/support-tickets/${ticketId}`, body);
    return res.data.data;
  },

  // Admin Users (super_admin only)
  async listAdminUsers(): Promise<AdminAccountRecord[]> {
    const res = await apiClient.get<ApiEnvelope<AdminAccountRecord[]>>('/admin/admin-users');
    return res.data.data;
  },

  async createAdminUser(body: {
    email: string;
    phoneNumber: string;
    password: string;
    role: AdminRole;
  }): Promise<AdminAccountRecord> {
    const res = await apiClient.post<ApiEnvelope<AdminAccountRecord>>('/admin/admin-users', body);
    return res.data.data;
  },

  async toggleAdminUserStatus(
    adminId: string,
    isActive: boolean
  ): Promise<{ id: string; role: AdminRole; isActive: boolean; sessionsRevoked: boolean }> {
    const res = await apiClient.patch<
      ApiEnvelope<{ id: string; role: AdminRole; isActive: boolean; sessionsRevoked: boolean }>
    >(`/admin/admin-users/${adminId}/status`, { isActive });
    return res.data.data;
  },

  // Subscription Coupons
  async listCoupons(params: {
    page?: number;
    limit?: number;
    status?: string;
    planCode?: string;
    paymentId?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
  }): Promise<PaginatedResponse<AdminCouponItem>> {
    const res = await apiClient.get<ApiEnvelope<PaginatedResponse<AdminCouponItem>>>(
      '/admin/coupons',
      { params }
    );
    return res.data.data;
  },

  async getCouponDetail(couponId: string): Promise<AdminCouponDetail> {
    const res = await apiClient.get<ApiEnvelope<AdminCouponDetail>>(`/admin/coupons/${couponId}`);
    return res.data.data;
  },

  async revealCouponCode(couponId: string): Promise<{ couponId: string; couponCode: string }> {
    const res = await apiClient.post<ApiEnvelope<{ couponId: string; couponCode: string }>>(
      `/admin/coupons/${couponId}/reveal`
    );
    return res.data.data;
  },

  async resendCouponWhatsapp(couponId: string): Promise<CouponWhatsappResendResult> {
    const res = await apiClient.post<ApiEnvelope<CouponWhatsappResendResult>>(
      `/admin/coupons/${couponId}/resend-whatsapp`
    );
    return res.data.data;
  },

  async generateTestCoupon(payload: {
    planCode: 'monthly_199' | 'yearly_1999';
    validityHours?: number;
    note?: string;
  }): Promise<GeneratedTestCoupon> {
    const res = await apiClient.post<ApiEnvelope<GeneratedTestCoupon>>('/admin/coupons/test', payload);
    return res.data.data;
  },

  async revokeCoupon(
    couponId: string,
    reason: string
  ): Promise<{ couponId: string; status: string; revocationReason: string }> {
    const res = await apiClient.post<
      ApiEnvelope<{ couponId: string; status: string; revocationReason: string }>
    >(`/admin/coupons/${couponId}/revoke`, { reason });
    return res.data.data;
  },
};
