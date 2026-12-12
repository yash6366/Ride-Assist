import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_API_BASE_URL, UI_PREF_KEYS } from '../constants/config';
import { RideAssistNative } from '../android/RideAssistNative';
import { SecureTokenVault } from '../storage/secureVault';
import {
  AuthUser,
  DriverAnalytics,
  DriverProfile,
  DriverVehicle,
  OpportunityAnalytics,
  PaymentHistoryItem,
  PlatformCapability,
  RideActivityItem,
  RideOpportunityEvent,
  RideOpportunityItem,
  RidePreferences,
  SubscriptionHistoryItem,
  SubscriptionPlan,
  SupportTicket,
  SupportedPlatform,
  UserSubscription,
  VehicleStatus,
  VehicleType,
  RideCategory,
  SmartMatchDecision,
} from '../types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let cachedBaseUrl = DEFAULT_API_BASE_URL;
let cachedAccessToken: string | null = null;
let cachedRefreshToken: string | null = null;
let inFlightRefresh: Promise<boolean> | null = null;
let sessionExpiredListener: (() => void) | null = null;

export function setSessionExpiredListener(listener: (() => void) | null): void {
  sessionExpiredListener = listener;
}

export async function initializeApiClient(): Promise<{ hasSession: boolean }> {
  const [nativeConfig, savedUrl, tokens] = await Promise.all([
    RideAssistNative.getAppConfig(),
    AsyncStorage.getItem(UI_PREF_KEYS.API_BASE_URL),
    SecureTokenVault.loadTokens(),
  ]);

  const isDevMode = typeof __DEV__ !== 'undefined' && __DEV__;
  if (isDevMode && savedUrl) {
    cachedBaseUrl = savedUrl.replace(/\/+$/, '');
  } else if (nativeConfig?.apiBaseUrl) {
    const candidate = nativeConfig.apiBaseUrl.replace(/\/+$/, '');
    if (isDevMode || candidate.startsWith('https://')) {
      cachedBaseUrl = candidate;
    }
  }

  cachedAccessToken = tokens.accessToken;
  cachedRefreshToken = tokens.refreshToken;
  return { hasSession: Boolean(cachedAccessToken || cachedRefreshToken) };
}

export async function setApiBaseUrl(url: string): Promise<void> {
  const isDevMode = typeof __DEV__ !== 'undefined' && __DEV__;
  if (!isDevMode) {
    return;
  }
  cachedBaseUrl = url.replace(/\/+$/, '');
  await AsyncStorage.setItem(UI_PREF_KEYS.API_BASE_URL, cachedBaseUrl);
}

export function getApiBaseUrl(): string {
  return cachedBaseUrl;
}

export async function setAuthTokens(
  accessToken: string | null,
  refreshToken: string | null
): Promise<void> {
  cachedAccessToken = accessToken;
  cachedRefreshToken = refreshToken;
  if (accessToken && refreshToken) {
    await SecureTokenVault.saveTokens(accessToken, refreshToken);
  } else {
    await SecureTokenVault.clearTokens();
  }
}

export function hasAuthToken(): boolean {
  return Boolean(cachedAccessToken);
}

async function refreshAccessTokenSingleFlight(): Promise<boolean> {
  if (!cachedRefreshToken) return false;
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const refreshToken = cachedRefreshToken;
  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${cachedBaseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        // Only a definitive auth rejection ends the session. 429 / 5xx / proxy errors are transient:
        // keep the refresh token so the next attempt can succeed instead of logging the driver out mid-shift.
        if (res.status === 401 || res.status === 403) {
          await setAuthTokens(null, null);
          sessionExpiredListener?.();
        }
        return false;
      }
      const json = (await res.json()) as {
        success?: boolean;
        data?: { accessToken: string; refreshToken: string };
      };
      if (json.success && json.data?.accessToken && json.data?.refreshToken) {
        await setAuthTokens(json.data.accessToken, json.data.refreshToken);
        return true;
      }
      await setAuthTokens(null, null);
      sessionExpiredListener?.();
      return false;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
  retried = false
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (options.auth !== false && cachedAccessToken) {
    headers.Authorization = `Bearer ${cachedAccessToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${cachedBaseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      'Unable to reach RideAssist server. Check your internet connection or API URL in Settings.',
      0,
      'NETWORK_ERROR'
    );
  }

  if (response.status === 401 && options.auth !== false && !retried) {
    const refreshed = await refreshAccessTokenSingleFlight();
    if (refreshed) {
      return request<T>(path, options, true);
    }
  }

  const text = await response.text();
  let parsed: { success?: boolean; data?: T; error?: { code?: string; message?: string } } = {};
  try {
    parsed = text ? (JSON.parse(text) as typeof parsed) : {};
  } catch {
    throw new ApiError('Unexpected response from server.', response.status, 'PARSE_ERROR');
  }

  if (!response.ok || !parsed.success) {
    throw new ApiError(
      parsed.error?.message ?? 'Request failed. Please try again.',
      response.status,
      parsed.error?.code ?? 'API_ERROR'
    );
  }

  return parsed.data as T;
}

export const rideAssistApi = {
  registerWithPin(phoneNumber: string, pin: string, deviceLabel?: string) {
    return request<{
      accessToken: string;
      refreshToken: string;
      sessionId: string;
      trialGranted: boolean;
      user: AuthUser;
      subscription: UserSubscription;
    }>('/auth/register', {
      method: 'POST',
      body: { phoneNumber, pin, deviceLabel },
      auth: false,
    });
  },

  loginWithPin(phoneNumber: string, pin: string, deviceLabel?: string) {
    return request<{
      accessToken: string;
      refreshToken: string;
      sessionId: string;
      trialGranted: boolean;
      user: AuthUser;
      subscription: UserSubscription;
    }>('/auth/login', {
      method: 'POST',
      body: { phoneNumber, pin, deviceLabel },
      auth: false,
    });
  },

  guestLogin(deviceId: string, deviceLabel?: string) {
    return request<{
      accessToken: string;
      refreshToken: string;
      sessionId: string;
      trialGranted: boolean;
      user: AuthUser;
      subscription: UserSubscription;
    }>('/auth/guest', {
      method: 'POST',
      body: { deviceId, deviceLabel },
      auth: false,
    });
  },

  changePin(currentPin: string, newPin: string) {
    return request<{ pinUpdated: boolean }>('/auth/change-pin', {
      method: 'POST',
      body: { currentPin, newPin },
    });
  },

  logout(allDevices = false) {
    return request<{ loggedOut: boolean; allDevices?: boolean; revokedCount?: number }>('/auth/logout', {
      method: 'POST',
      body: { allDevices },
    });
  },

  logoutAll() {
    return request<{ loggedOut: boolean; allDevices: boolean; revokedCount: number }>('/auth/logout-all', {
      method: 'POST',
    });
  },

  getMe() {
    return request<AuthUser & { subscription: UserSubscription }>('/auth/me');
  },

  updateProfile(input: {
    fullName: string;
    city: string;
    vehicleType: DriverProfile['vehicleType'];
    vehicleNumber?: string | null;
    email?: string;
    preferredPlatformSlugs?: string[];
  }) {
    return request<AuthUser & { subscription: UserSubscription }>('/auth/profile', {
      method: 'PUT',
      body: input,
    });
  },

  deleteAccount() {
    return request<{ deleted: boolean }>('/auth/account', { method: 'DELETE' });
  },

  getPreferences() {
    return request<RidePreferences>('/rides/preferences');
  },

  updatePreferences(updates: Partial<RidePreferences>) {
    return request<RidePreferences>('/rides/preferences', {
      method: 'PATCH',
      body: updates,
    });
  },

  getPlatforms() {
    return request<SupportedPlatform[]>('/rides/platforms');
  },

  updatePlatformPreference(
    platformId: string,
    payload: { isEnabled?: boolean; notificationPermissionGranted?: boolean }
  ) {
    return request<SupportedPlatform[]>(`/rides/platforms/${platformId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  ingestRideNotification(payload: {
    platformSlug?: string;
    platformName?: string;
    packageName?: string;
    sourceType?: 'notification_listener' | 'official_api' | 'manual_entry';
    detectedFareInr?: number;
    rawTitle?: string;
    rawBody?: string;
    pickupInfo?: string;
    dropInfo?: string;
    estimatedDistanceKm?: number;
    estimatedDurationMin?: number;
    notificationTimestamp?: string;
    dedupeKey?: string;
    matchDecision?: SmartMatchDecision;
    decisionReason?: string;
    autoAcceptStatus?: string;
    rideCategory?: RideCategory;
    pickupDistanceKm?: number;
    offerExpiresInSec?: number;
    pickupEtaMin?: number;
  }) {
    return request<RideOpportunityEvent>('/rides/notifications', {
      method: 'POST',
      body: payload,
    });
  },

  /** Offline-buffered offers (history only — the server never re-alerts items flagged deliveredLate). */
  ingestRideNotificationBatch(notifications: Array<Record<string, unknown> & { deliveredLate?: boolean }>) {
    return request<{ processedCount: number; rejectedCount: number }>('/rides/notifications/batch', {
      method: 'POST',
      body: { notifications },
    });
  },

  getRideActivity(params?: {
    status?: string;
    platform?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.status) query.append('status', params.status);
    if (params?.platform) query.append('platform', params.platform);
    if (params?.fromDate) query.append('fromDate', params.fromDate);
    if (params?.toDate) query.append('toDate', params.toDate);
    if (params?.page) query.append('page', String(params.page));
    if (params?.limit) query.append('limit', String(params.limit));
    const qs = query.toString();
    return request<{
      items: RideActivityItem[];
      pagination: { page: number; limit: number; total: number; hasMore: boolean };
    }>(`/rides/activity${qs ? `?${qs}` : ''}`);
  },

  updateRideActivityStatus(
    activityId: string,
    status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed'
  ) {
    return request<{ id: string; status: string; fareInr: number; earningsVerified: boolean }>(
      `/rides/activity/${activityId}`,
      { method: 'PATCH', body: { status } }
    );
  },

  getAnalytics() {
    return request<DriverAnalytics>('/rides/analytics');
  },

  getOpportunities(params?: {
    platform?: string;
    classification?: string;
    driverStatus?: string;
    fromDate?: string;
    toDate?: string;
    minFare?: number;
    maxFare?: number;
    minScore?: number;
    maxScore?: number;
    sortBy?: 'detected_at' | 'score';
    page?: number;
    limit?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.platform) query.append('platform', params.platform);
    if (params?.classification) query.append('classification', params.classification);
    if (params?.driverStatus) query.append('driverStatus', params.driverStatus);
    if (params?.fromDate) query.append('fromDate', params.fromDate);
    if (params?.toDate) query.append('toDate', params.toDate);
    if (params?.minFare !== undefined) query.append('minFare', String(params.minFare));
    if (params?.maxFare !== undefined) query.append('maxFare', String(params.maxFare));
    if (params?.minScore !== undefined) query.append('minScore', String(params.minScore));
    if (params?.maxScore !== undefined) query.append('maxScore', String(params.maxScore));
    if (params?.sortBy) query.append('sortBy', params.sortBy);
    if (params?.page) query.append('page', String(params.page));
    if (params?.limit) query.append('limit', String(params.limit));
    const qs = query.toString();
    return request<{
      items: RideOpportunityItem[];
      pagination: { page: number; limit: number; total: number; hasMore: boolean };
    }>(`/rides/opportunities${qs ? `?${qs}` : ''}`);
  },

  getOpportunityDetail(opportunityId: string) {
    return request<RideOpportunityItem>(`/rides/opportunities/${opportunityId}`);
  },

  applyOpportunityDecision(
    opportunityId: string,
    payload: {
      action:
        | 'view'
        | 'open_partner_app'
        | 'dismiss'
        | 'snooze'
        | 'confirm_accepted'
        | 'confirm_rejected'
        | 'mark_outcome_unknown';
      snoozeMinutes?: number;
      notes?: string;
    }
  ) {
    return request<RideOpportunityItem>(`/rides/opportunities/${opportunityId}/decision`, {
      method: 'POST',
      body: payload,
    });
  },

  getSimilarOpportunities(opportunityId: string) {
    return request<{
      referenceOpportunityId: string;
      items: Array<{
        id: string;
        platformSlug: string;
        platformName: string;
        detectedFareInr: number;
        pickupLocation: string | null;
        destinationLocation: string | null;
        score: number;
        classification: string;
        driverStatus: string;
        detectedAt: string;
      }>;
    }>(`/rides/opportunities/${opportunityId}/similar`);
  },

  snoozeAlerts(minutes: number) {
    return request<RidePreferences>('/rides/alerts/snooze', {
      method: 'POST',
      body: { minutes },
    });
  },

  getPlatformCapabilities() {
    return request<{ capabilities: PlatformCapability[]; authorizedAutoAcceptanceAvailable: boolean }>(
      '/rides/platforms/capabilities'
    );
  },

  getOperationalDiagnosticsExport() {
    return request<Record<string, unknown>>('/rides/diagnostics/export');
  },

  getOpportunityAnalytics() {
    return request<OpportunityAnalytics>('/rides/opportunities/analytics');
  },

  getSmartDiagnostics() {
    return request<{
      algorithmVersion: string;
      totalEvaluated: number;
      byClassification: Record<string, number>;
      byParsingStatus: Record<string, number>;
      authorizedAutoAcceptanceAvailable: boolean;
      safetyDisclosure: string;
    }>('/rides/diagnostics');
  },

  getSubscriptionPlans() {
    return request<SubscriptionPlan[]>('/subscriptions/plans', { auth: false });
  },

  getCurrentSubscription() {
    return request<UserSubscription>('/subscriptions/current');
  },

  getSubscriptionHistory() {
    return request<SubscriptionHistoryItem[]>('/subscriptions/history');
  },

  listVehicles() {
    return request<DriverVehicle[]>('/vehicles');
  },

  createVehicle(payload: {
    registrationNumber: string;
    vehicleType: VehicleType;
    vehicleModel: string;
    status?: VehicleStatus;
    isPrimary?: boolean;
  }) {
    return request<DriverVehicle>('/vehicles', {
      method: 'POST',
      body: payload,
    });
  },

  updateVehicle(
    vehicleId: string,
    payload: {
      registrationNumber?: string;
      vehicleType?: VehicleType;
      vehicleModel?: string;
      status?: VehicleStatus;
      isPrimary?: boolean;
    }
  ) {
    return request<DriverVehicle>(`/vehicles/${vehicleId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  deleteVehicle(vehicleId: string) {
    return request<{ deleted: boolean; id: string }>(`/vehicles/${vehicleId}`, {
      method: 'DELETE',
    });
  },

  cancelSubscription(reason?: string) {
    return request<UserSubscription>('/subscriptions/cancel', {
      method: 'POST',
      body: reason ? { reason } : {},
    });
  },

  /** Activates a Monthly/Yearly plan with the 6-digit code bought on the RideAssist website. */
  redeemCoupon(couponCode: string) {
    return request<UserSubscription>('/subscriptions/redeem-coupon', {
      method: 'POST',
      body: { couponCode },
    });
  },

  getPaymentHistory(page = 1, limit = 30) {
    return request<{
      items: PaymentHistoryItem[];
      pagination: { page: number; limit: number; total: number; hasMore: boolean };
    }>(`/payments/history?page=${page}&limit=${limit}`);
  },

  getPaymentOrderStatus(orderId: string) {
    return request<{
      id: string;
      orderId: string;
      paymentId: string | null;
      amountPaise: number;
      amountInr: number;
      refundedAmountPaise: number;
      currency: string;
      status: string;
      refundStatus: string;
      failureReason: string | null;
      verifiedServerSide: boolean;
      webhookVerified: boolean;
      planCode: string;
      planName: string;
      paidAt: string | null;
      createdAt: string;
    }>(`/payments/orders/${encodeURIComponent(orderId)}/status`);
  },

  listSupportTickets() {
    return request<SupportTicket[]>('/support/tickets');
  },

  createSupportTicket(payload: {
    category: SupportTicket['category'];
    subject: string;
    description: string;
    priority?: SupportTicket['priority'];
  }) {
    return request<SupportTicket>('/support/tickets', {
      method: 'POST',
      body: payload,
    });
  },
};
