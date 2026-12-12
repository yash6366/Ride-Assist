import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { RideAssistNative } from '../android/RideAssistNative';
import { bufferOffer, FlushResult, flushBufferedOffers, isRetryableIngestError } from '../services/offerBuffer';
import { UI_PREF_KEYS } from '../constants/config';
import {
  ApiError,
  hasAuthToken,
  initializeApiClient,
  rideAssistApi,
  setAuthTokens,
  setSessionExpiredListener,
} from '../services/api';
import {
  AndroidPermissionStatus,
  AuthUser,
  DriverAnalytics,
  DriverVehicle,
  FareComparisonMethod,
  OpportunityAnalytics,
  PaymentHistoryItem,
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
} from '../types';

export interface FareLocationFilterInput {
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
  minTripDistanceKm?: number | null;
  minEarningsPerHourInr?: number | null;
  preferredRideCategories?: RideCategory[];
  autoAcceptEnabled?: boolean;
  maxDurationMin?: number | null;
  minimumOpportunityScore?: number;
}

interface ScopedLocalVehicleCache {
  ownerUserId: string;
  vehicles: DriverVehicle[];
}

const DEFAULT_PREFERENCES: RidePreferences = {
  minimumFareInr: 300,
  maximumFareInr: null,
  fareComparisonMethod: 'gte',
  notificationDelaySeconds: 1,
  locationFilterEnabled: false,
  fromLocation: null,
  toLocation: null,
  minimumFarePerKmInr: null,
  maxDistanceKm: null,
  maxPickupDistanceKm: null,
  minTripDistanceKm: null,
  minEarningsPerHourInr: null,
  preferredRideCategories: [],
  autoAcceptEnabled: false,
  maxDurationMin: null,
  minimumOpportunityScore: 0,
  scoringWeights: { fareWeight: 45, routeWeight: 25, confidenceWeight: 15, detailWeight: 15 },
  filterConfigured: false,
  assistantActive: false,
  floatingOverlayEnabled: false,
  soundAlertsEnabled: true,
  vibrationAlertsEnabled: true,
  quietHoursEnabled: false,
  quietHoursStart: null,
  quietHoursEnd: null,
  alertSnoozedUntil: null,
  alertSnoozeMinutes: 15,
  lockscreenPrivacyMode: true,
  diagnosticModeEnabled: false,
  themeMode: 'system',
};

const DEFAULT_PERMISSIONS: AndroidPermissionStatus = {
  overlayPermissionGranted: false,
  notificationListenerGranted: false,
  notificationListenerConnected: false,
  postNotificationsGranted: false,
  locationPermissionGranted: false,
  floatingServiceRunning: false,
  assistantServiceActive: false,
  entitlementValid: false,
};

const DEFAULT_PLATFORMS: SupportedPlatform[] = [
  {
    platformId: 'uber',
    slug: 'uber',
    name: 'Uber Driver',
    androidPackageName: 'com.ubercab.driver',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. No unauthorized API integration or automatic ride acceptance.',
    brandColor: '#111827',
    isEnabled: true,
    notificationPermissionGranted: false,
    connectionStatus: 'not_connected',
    lastEventAt: null,
  },
  {
    platformId: 'rapido',
    slug: 'rapido',
    name: 'Rapido Captain',
    androidPackageName: 'com.rapido.rider',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in Rapido.',
    brandColor: '#F59E0B',
    isEnabled: true,
    notificationPermissionGranted: false,
    connectionStatus: 'not_connected',
    lastEventAt: null,
  },
  {
    platformId: 'namma_yatri',
    slug: 'namma_yatri',
    name: 'Namma Yatri Driver',
    androidPackageName: 'in.juspay.nammayatripartner',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in Namma Yatri.',
    brandColor: '#10B981',
    isEnabled: true,
    notificationPermissionGranted: false,
    connectionStatus: 'not_connected',
    lastEventAt: null,
  },
  {
    platformId: 'ola',
    slug: 'ola',
    name: 'Ola Driver',
    androidPackageName: 'com.olacabs.oladriver',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in Ola.',
    brandColor: '#84CC16',
    isEnabled: false,
    notificationPermissionGranted: false,
    connectionStatus: 'disabled',
    lastEventAt: null,
  },
  {
    platformId: 'indrive',
    slug: 'indrive',
    name: 'inDrive Driver',
    androidPackageName: 'sinet.startup.inDriver',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in inDrive.',
    brandColor: '#22C55E',
    isEnabled: false,
    notificationPermissionGranted: false,
    connectionStatus: 'disabled',
    lastEventAt: null,
  },
  {
    platformId: 'porter',
    slug: 'porter',
    name: 'Porter Partner',
    androidPackageName: 'com.theporter.android.driverapp',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually reviews and accepts orders in Porter Partner.',
    brandColor: '#1D4ED8',
    isEnabled: false,
    notificationPermissionGranted: false,
    connectionStatus: 'disabled',
    lastEventAt: null,
  },
];

async function persistFilterPreferencesLocally(
  userId: string | null,
  prefs: RidePreferences
): Promise<void> {
  if (!userId) return;
  const snapshot = {
    ownerUserId: userId,
    minimumFareInr: prefs.minimumFareInr,
    fareComparisonMethod: prefs.fareComparisonMethod,
    notificationDelaySeconds: prefs.notificationDelaySeconds,
    locationFilterEnabled: prefs.locationFilterEnabled,
    fromLocation: prefs.fromLocation,
    toLocation: prefs.toLocation,
    filterConfigured: prefs.filterConfigured,
  };
  await AsyncStorage.setItem(UI_PREF_KEYS.FILTER_CONFIG, JSON.stringify(snapshot)).catch(() => undefined);
}

/**
 * Safely migrates locally cached vehicles to backend ONLY if they explicitly carry matching ownerUserId.
 * Anonymous or other-user local records are never silently assigned to a different driver account.
 */
async function syncOwnedLocalVehiclesToBackend(authenticatedUserId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(UI_PREF_KEYS.LOCAL_VEHICLES);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<ScopedLocalVehicleCache> | DriverVehicle[];

    // Reject unscoped/anonymous legacy arrays or another driver's cached records
    if (Array.isArray(parsed) || parsed.ownerUserId !== authenticatedUserId || !Array.isArray(parsed.vehicles)) {
      await AsyncStorage.removeItem(UI_PREF_KEYS.LOCAL_VEHICLES).catch(() => undefined);
      return;
    }

    const remote = await rideAssistApi.listVehicles();
    const existingRegs = new Set(remote.map((v) => v.registrationNumber.replace(/[\s\-]+/g, '').toUpperCase()));

    for (const localVeh of parsed.vehicles) {
      const reg = localVeh.registrationNumber.replace(/[\s\-]+/g, '').toUpperCase();
      if (!reg || existingRegs.has(reg)) continue;
      try {
        await rideAssistApi.createVehicle({
          registrationNumber: reg,
          vehicleType: localVeh.vehicleType,
          vehicleModel: localVeh.vehicleModel,
          status: localVeh.status,
          isPrimary: localVeh.isPrimary,
        });
        existingRegs.add(reg);
      } catch {
        // Ignore individual duplicate/validation conflict during best-effort migration
      }
    }

    await AsyncStorage.removeItem(UI_PREF_KEYS.LOCAL_VEHICLES).catch(() => undefined);
  } catch {
    // Non-fatal
  }
}

const CACHED_SESSION_KEY = '@rideassist/ui/cached_session_v1';
const activePermissionTimers = new Set<ReturnType<typeof setTimeout>>();
let inFlightRefreshAll: Promise<void> | null = null;

async function persistSessionSnapshot(
  user: AuthUser,
  subscription: UserSubscription | null,
  preferences: RidePreferences
): Promise<void> {
  await AsyncStorage.setItem(
    CACHED_SESSION_KEY,
    JSON.stringify({ user, subscription, preferences })
  ).catch(() => undefined);
}

async function loadCachedSessionSnapshot(): Promise<{
  user: AuthUser;
  subscription: UserSubscription | null;
  preferences?: RidePreferences;
} | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHED_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      user?: AuthUser;
      subscription?: UserSubscription | null;
      preferences?: RidePreferences;
    };
    if (!parsed?.user?.id) return null;
    return {
      user: parsed.user,
      subscription: parsed.subscription ?? null,
      preferences: parsed.preferences,
    };
  } catch {
    return null;
  }
}

async function clearUserCachedStorage(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(UI_PREF_KEYS.FILTER_CONFIG).catch(() => undefined),
    AsyncStorage.removeItem(UI_PREF_KEYS.LOCAL_VEHICLES).catch(() => undefined),
    AsyncStorage.removeItem(CACHED_SESSION_KEY).catch(() => undefined),
  ]);
}

async function pushNativeSync(
  userId: string | null,
  prefs: RidePreferences,
  platforms: SupportedPlatform[],
  subscription: UserSubscription | null
): Promise<boolean> {
  if (!RideAssistNative.isAvailable()) return Boolean(subscription?.hasAccess);
  if (!userId) {
    await Promise.all([
      RideAssistNative.setActiveUserId(null).catch(() => undefined),
      RideAssistNative.clearEntitlementLease().catch(() => undefined),
      RideAssistNative.stopFloatingAssistant().catch(() => undefined),
    ]);
    return false;
  }
  const enabledPackages = platforms.filter((p) => p.isEnabled).map((p) => p.androidPackageName);
  await RideAssistNative.setActiveUserId(userId).catch(() => undefined);
  const [leaseSynced] = await Promise.all([
    RideAssistNative.syncEntitlementLease(subscription?.entitlement ?? null, userId).catch(() => false),
    RideAssistNative.syncAssistantConfig({
      minimumFareInr: prefs.minimumFareInr,
      maximumFareInr: prefs.maximumFareInr ?? null,
      fareComparisonMethod: prefs.fareComparisonMethod,
      notificationDelaySeconds: prefs.notificationDelaySeconds,
      locationFilterEnabled: prefs.locationFilterEnabled,
      fromLocation: prefs.fromLocation,
      toLocation: prefs.toLocation,
      minimumFarePerKmInr: prefs.minimumFarePerKmInr ?? null,
      maxDistanceKm: prefs.maxDistanceKm ?? null,
      maxPickupDistanceKm: prefs.maxPickupDistanceKm ?? null,
      minTripDistanceKm: prefs.minTripDistanceKm ?? null,
      minEarningsPerHourInr: prefs.minEarningsPerHourInr ?? null,
      preferredRideCategories: prefs.preferredRideCategories ?? [],
      autoAcceptAuthorized: prefs.autoAcceptEnabled === true,
      maxDurationMin: prefs.maxDurationMin ?? null,
      minimumOpportunityScore: prefs.minimumOpportunityScore ?? 0,
      filterConfigured: prefs.filterConfigured,
      assistantActive: prefs.assistantActive,
      floatingOverlayEnabled: prefs.floatingOverlayEnabled,
      enabledPackages,
      soundAlertsEnabled: prefs.soundAlertsEnabled,
      vibrationAlertsEnabled: prefs.vibrationAlertsEnabled,
      quietHoursEnabled: prefs.quietHoursEnabled,
      quietHoursStart: prefs.quietHoursStart,
      quietHoursEnd: prefs.quietHoursEnd,
      alertSnoozeMinutes: prefs.alertSnoozeMinutes ?? 15,
      lockscreenPrivacyMode: prefs.lockscreenPrivacyMode ?? true,
      diagnosticModeEnabled: prefs.diagnosticModeEnabled ?? false,
    }).catch(() => undefined),
  ]);
  return Boolean(leaseSynced);
}

interface AppStoreState {
  bootstrapping: boolean;
  onboardingCompleted: boolean;
  isAuthenticated: boolean;
  user: AuthUser | null;
  subscription: UserSubscription | null;
  /** null until the first sync after sign-in */
  deviceEntitlement: DeviceEntitlementStatus | null;
  subscriptionPlans: SubscriptionPlan[];
  subscriptionHistory: SubscriptionHistoryItem[];
  vehicles: DriverVehicle[];
  preferences: RidePreferences;
  platforms: SupportedPlatform[];
  recentActivity: RideActivityItem[];
  opportunities: RideOpportunityItem[];
  analytics: DriverAnalytics | null;
  opportunityAnalytics: OpportunityAnalytics | null;
  paymentHistory: PaymentHistoryItem[];
  supportTickets: SupportTicket[];
  latestEligibleOpportunity: RideOpportunityEvent | null;
  androidPermissions: AndroidPermissionStatus;
  loadingData: boolean;
  dataError: string | null;

  bootstrap: () => Promise<void>;
  completeOnboarding: () => Promise<void>;
  setSessionAfterAuth: (payload: {
    accessToken: string;
    refreshToken: string;
    user: AuthUser;
    subscription: UserSubscription;
  }) => Promise<void>;
  refreshAll: () => Promise<void>;
  /** Redeems a 6-digit website coupon and returns the newly active subscription */
  redeemCoupon: (couponCode: string) => Promise<RedeemCouponResult>;
  refreshSubscription: () => Promise<UserSubscription | null>;
  refreshPermissions: () => Promise<AndroidPermissionStatus>;
  loadPlans: () => Promise<void>;
  loadPaymentHistory: () => Promise<void>;
  loadSubscriptionHistory: () => Promise<void>;
  loadVehicles: () => Promise<void>;
  addVehicle: (payload: {
    registrationNumber: string;
    vehicleType: VehicleType;
    vehicleModel: string;
    status?: VehicleStatus;
    isPrimary?: boolean;
  }) => Promise<DriverVehicle>;
  updateVehicle: (
    vehicleId: string,
    payload: {
      registrationNumber?: string;
      vehicleType?: VehicleType;
      vehicleModel?: string;
      status?: VehicleStatus;
      isPrimary?: boolean;
    }
  ) => Promise<DriverVehicle>;
  deleteVehicle: (vehicleId: string) => Promise<void>;
  loadSupportTickets: () => Promise<void>;
  updateMinimumFare: (amountInr: number) => Promise<void>;
  saveFareFilterConfig: (config: FareLocationFilterInput) => Promise<RidePreferences>;
  confirmAndActivateAssistant: (
    config: FareLocationFilterInput
  ) => Promise<{ ok: boolean; error?: string; code?: string; overlayStarted?: boolean }>;
  toggleAssistant: (
    nextActive: boolean,
    options?: { keepOverlayOpen?: boolean }
  ) => Promise<{ ok: boolean; error?: string; code?: string }>;
  toggleFloatingOverlay: (enable: boolean) => Promise<{ ok: boolean; error?: string; code?: string }>;
  syncOverlayStateFromNative: (running: boolean, active?: boolean) => void;
  updatePreferences: (updates: Partial<RidePreferences>) => Promise<void>;
  togglePlatform: (platformId: string, isEnabled: boolean) => Promise<void>;
  /** Sends offers buffered while offline (history only; never re-alerts). */
  flushOfferBuffer: () => Promise<FlushResult>;
  ingestRideNotification: (
    payload: Parameters<typeof rideAssistApi.ingestRideNotification>[0]
  ) => Promise<RideOpportunityEvent>;
  markActivityStatus: (
    activityId: string,
    status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed'
  ) => Promise<void>;
  applyOpportunityDecision: (
    opportunityId: string,
    action:
      | 'view'
      | 'open_partner_app'
      | 'dismiss'
      | 'snooze'
      | 'confirm_accepted'
      | 'confirm_rejected'
      | 'mark_outcome_unknown',
    options?: { snoozeMinutes?: number; notes?: string }
  ) => Promise<RideOpportunityItem>;
  snoozeAlerts: (minutes: number) => Promise<RidePreferences>;
  setLatestOpportunity: (event: RideOpportunityEvent | null) => void;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  resetSessionLocally: () => void;
}

/**
 * Whether THIS DEVICE accepted the backend's signed entitlement (ECDSA P-256, verified natively).
 * Server activation and on-device verification are separate facts: a subscription can be active on the
 * account while the device rejects the lease (e.g. the APK was built without the matching
 * RIDEASSIST_ENTITLEMENT_PUBLIC_KEY), in which case ride assistance stays locked on this phone.
 */
export type DeviceEntitlementStatus = 'verified' | 'failed' | 'not_applicable';

export interface RedeemCouponResult {
  subscription: UserSubscription;
  deviceEntitlement: DeviceEntitlementStatus;
}

async function syncDeviceEntitlement(
  sub: UserSubscription,
  userId: string | undefined
): Promise<DeviceEntitlementStatus> {
  if (!RideAssistNative.isAvailable() || !userId) return 'not_applicable';
  if (!sub.hasAccess) {
    await RideAssistNative.clearEntitlementLease().catch(() => undefined);
    return 'not_applicable';
  }
  if (!sub.entitlement || !sub.entitlement.signature) {
    await RideAssistNative.clearEntitlementLease().catch(() => undefined);
    return 'failed';
  }
  const verified = await RideAssistNative.syncEntitlementLease(sub.entitlement, userId).catch(() => false);
  if (!verified) {
    await RideAssistNative.clearEntitlementLease().catch(() => undefined);
    return 'failed';
  }
  return 'verified';
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  bootstrapping: true,
  onboardingCompleted: false,
  isAuthenticated: false,
  user: null,
  subscription: null,
  deviceEntitlement: null,
  subscriptionPlans: [],
  subscriptionHistory: [],
  vehicles: [],
  preferences: DEFAULT_PREFERENCES,
  platforms: DEFAULT_PLATFORMS,
  recentActivity: [],
  opportunities: [],
  analytics: null,
  opportunityAnalytics: null,
  paymentHistory: [],
  supportTickets: [],
  latestEligibleOpportunity: null,
  androidPermissions: DEFAULT_PERMISSIONS,
  loadingData: false,
  dataError: null,

  bootstrap: async () => {
    setSessionExpiredListener(() => {
      void clearUserCachedStorage();
      if (RideAssistNative.isAvailable()) {
        void RideAssistNative.stopFloatingAssistant().catch(() => undefined);
        void RideAssistNative.setActiveUserId(null).catch(() => undefined);
        void RideAssistNative.clearEntitlementLease().catch(() => undefined);
      }
      get().resetSessionLocally();
    });

    try {
      const [{ hasSession }, perms, onboardingRaw] = await Promise.all([
        initializeApiClient(),
        RideAssistNative.getPermissionStatus(),
        AsyncStorage.getItem(UI_PREF_KEYS.ONBOARDING_DONE).catch(() => null),
      ]);

      set({
        onboardingCompleted: onboardingRaw === 'true',
        androidPermissions: perms,
      });

      await get().loadPlans().catch(() => undefined);

      if (hasSession) {
        // Validate session against authoritative backend (auto-refreshes expired access token via refresh token)
        try {
          await get().refreshAll();
          if (get().user && hasAuthToken()) {
            set({ isAuthenticated: true });
          } else if (!hasAuthToken()) {
            await setAuthTokens(null, null);
            await clearUserCachedStorage();
            await pushNativeSync(null, DEFAULT_PREFERENCES, DEFAULT_PLATFORMS, null);
            get().resetSessionLocally();
          } else {
            // Transient network error on startup: restore cached session snapshot if available
            const cached = await loadCachedSessionSnapshot();
            if (cached) {
              set({
                isAuthenticated: true,
                user: cached.user,
                subscription: cached.subscription,
                preferences: cached.preferences ?? get().preferences,
              });
            } else {
              set({ isAuthenticated: false, user: null });
            }
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            await setAuthTokens(null, null);
            await clearUserCachedStorage();
            await pushNativeSync(null, DEFAULT_PREFERENCES, DEFAULT_PLATFORMS, null);
            get().resetSessionLocally();
          } else if (hasAuthToken()) {
            const cached = await loadCachedSessionSnapshot();
            if (cached) {
              set({
                isAuthenticated: true,
                user: cached.user,
                subscription: cached.subscription,
                preferences: cached.preferences ?? get().preferences,
                dataError: err instanceof Error ? err.message : 'Unable to reach server on startup.',
              });
            } else {
              set({
                isAuthenticated: false,
                user: null,
                dataError: err instanceof Error ? err.message : 'Unable to reach server on startup.',
              });
            }
          } else {
            get().resetSessionLocally();
          }
        }
      } else {
        // Unauthenticated launch: NEVER mint local free trials or enable native services
        await pushNativeSync(null, DEFAULT_PREFERENCES, DEFAULT_PLATFORMS, null);
        get().resetSessionLocally();
      }
    } catch {
      await pushNativeSync(null, DEFAULT_PREFERENCES, DEFAULT_PLATFORMS, null);
      get().resetSessionLocally();
    } finally {
      set({ bootstrapping: false });
    }
  },

  completeOnboarding: async () => {
    set({ onboardingCompleted: true });
    await AsyncStorage.setItem(UI_PREF_KEYS.ONBOARDING_DONE, 'true').catch(() => undefined);
  },

  setSessionAfterAuth: async ({ accessToken, refreshToken, user, subscription }) => {
    await setAuthTokens(accessToken, refreshToken);
    if (RideAssistNative.isAvailable()) {
      await RideAssistNative.setActiveUserId(user.id).catch(() => undefined);
    }
    set({
      isAuthenticated: true,
      user,
      subscription,
      dataError: null,
    });
    await persistSessionSnapshot(user, subscription, get().preferences);
    // Safely migrate any locally stored vehicles explicitly belonging to this same user ID
    await syncOwnedLocalVehiclesToBackend(user.id);
    await get().refreshAll();
  },

  refreshSubscription: async () => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      set({ subscription: null });
      await RideAssistNative.clearEntitlementLease().catch(() => undefined);
      return null;
    }
    try {
      const sub = await rideAssistApi.getCurrentSubscription();
      const deviceEntitlement = await syncDeviceEntitlement(sub, user.id);
      set({ subscription: sub, deviceEntitlement });
      return sub;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        get().resetSessionLocally();
        return null;
      }
      return get().subscription;
    }
  },

  refreshPermissions: async () => {
    const perms = await RideAssistNative.getPermissionStatus();
    const updatedPlatforms = get().platforms.map((p) => ({
      ...p,
      notificationPermissionGranted: perms.notificationListenerGranted,
      connectionStatus: !p.isEnabled
        ? ('disabled' as const)
        : perms.notificationListenerGranted
          ? ('notification_ready' as const)
          : ('not_connected' as const),
    }));
    const currentPrefs = get().preferences;
    const syncedPrefs: RidePreferences = RideAssistNative.isAvailable()
      ? {
          ...currentPrefs,
          assistantActive: Boolean(perms.assistantServiceActive),
          floatingOverlayEnabled: Boolean(perms.floatingServiceRunning),
        }
      : currentPrefs;

    set({
      androidPermissions: perms,
      platforms: updatedPlatforms,
      preferences: syncedPrefs,
    });
    return perms;
  },

  loadPlans: async () => {
    const plans = await rideAssistApi.getSubscriptionPlans();
    set({ subscriptionPlans: plans });
  },

  loadPaymentHistory: async () => {
    if (!hasAuthToken() || !get().user) {
      set({ paymentHistory: [] });
      return;
    }
    const res = await rideAssistApi.getPaymentHistory(1, 50);
    set({ paymentHistory: res.items });
  },

  loadSubscriptionHistory: async () => {
    if (!hasAuthToken() || !get().user) {
      set({ subscriptionHistory: [] });
      return;
    }
    const items = await rideAssistApi.getSubscriptionHistory();
    set({ subscriptionHistory: items });
  },

  loadVehicles: async () => {
    if (!hasAuthToken() || !get().user) {
      set({ vehicles: [] });
      return;
    }
    const items = await rideAssistApi.listVehicles();
    set({ vehicles: items });
  },

  addVehicle: async (payload) => {
    if (!hasAuthToken() || !get().user) {
      throw new Error('Authentication required. Please sign in to manage vehicles.');
    }
    const normalizedReg = payload.registrationNumber.replace(/[\s\-]+/g, '').toUpperCase();
    const created = await rideAssistApi.createVehicle({
      ...payload,
      registrationNumber: normalizedReg,
    });
    await get().loadVehicles();
    return created;
  },

  updateVehicle: async (vehicleId, payload) => {
    if (!hasAuthToken() || !get().user) {
      throw new Error('Authentication required. Please sign in to update vehicles.');
    }
    const normalizedReg = payload.registrationNumber
      ? payload.registrationNumber.replace(/[\s\-]+/g, '').toUpperCase()
      : undefined;
    const updated = await rideAssistApi.updateVehicle(vehicleId, {
      ...payload,
      registrationNumber: normalizedReg,
    });
    await get().loadVehicles();
    return updated;
  },

  deleteVehicle: async (vehicleId) => {
    if (!hasAuthToken() || !get().user) {
      throw new Error('Authentication required. Please sign in to delete vehicles.');
    }
    await rideAssistApi.deleteVehicle(vehicleId);
    await get().loadVehicles();
  },

  loadSupportTickets: async () => {
    if (!hasAuthToken() || !get().user) {
      set({ supportTickets: [] });
      return;
    }
    const tickets = await rideAssistApi.listSupportTickets();
    set({ supportTickets: tickets });
  },

  redeemCoupon: async (couponCode: string) => {
    // Throws only when the SERVER rejects the code (invalid, expired, used, ...)
    await rideAssistApi.redeemCoupon(couponCode.trim());
    // From here the code is consumed and the plan is active on the account. Re-read the authoritative
    // subscription, then verify its signed lease on this device; a device failure is reported, not thrown,
    // so the driver is never told "activation failed" for a subscription that is actually active.
    const sub = await rideAssistApi.getCurrentSubscription();
    const deviceEntitlement = await syncDeviceEntitlement(sub, get().user?.id);
    set({ subscription: sub, deviceEntitlement });
    await Promise.allSettled([get().loadSubscriptionHistory(), get().loadPaymentHistory()]);
    return { subscription: sub, deviceEntitlement };
  },

  refreshAll: async () => {
    if (!hasAuthToken()) {
      set({ isAuthenticated: false, user: null, subscription: null });
      return;
    }
    if (inFlightRefreshAll) {
      return inFlightRefreshAll;
    }
    inFlightRefreshAll = (async () => {
      set({ loadingData: true, dataError: null });
      try {
        const [me, sub, prefs, plats, perms, vehicles, subHist] = await Promise.all([
          rideAssistApi.getMe(),
          rideAssistApi.getCurrentSubscription(),
          rideAssistApi.getPreferences(),
          rideAssistApi.getPlatforms(),
          RideAssistNative.getPermissionStatus(),
          rideAssistApi.listVehicles().catch(() => []),
          rideAssistApi.getSubscriptionHistory().catch(() => []),
        ]);

        const { subscription: _meSub, ...authUser } = me;
        const syncedPrefs: RidePreferences = {
          ...DEFAULT_PREFERENCES,
          ...prefs,
          ...(RideAssistNative.isAvailable()
            ? {
                assistantActive: Boolean(perms.assistantServiceActive && sub.hasAccess),
                floatingOverlayEnabled: Boolean(perms.floatingServiceRunning && sub.hasAccess),
              }
            : {}),
        };

        set({
          isAuthenticated: true,
          user: authUser,
          subscription: sub,
          preferences: syncedPrefs,
          platforms: plats,
          androidPermissions: perms,
          vehicles,
          subscriptionHistory: subHist,
        });

        await Promise.all([
          persistFilterPreferencesLocally(authUser.id, syncedPrefs),
          persistSessionSnapshot(authUser, sub, syncedPrefs),
        ]);
        const [, deviceEntitlement] = await Promise.all([
          pushNativeSync(authUser.id, syncedPrefs, plats, sub),
          syncDeviceEntitlement(sub, authUser.id),
        ]);
        set({ deviceEntitlement });

        if (sub.hasAccess) {
          const [actRes, stats, oppRes, oppStats] = await Promise.all([
            rideAssistApi.getRideActivity({ page: 1, limit: 50 }),
            rideAssistApi.getAnalytics(),
            rideAssistApi.getOpportunities({ page: 1, limit: 50 }).catch(() => ({ items: [] })),
            rideAssistApi.getOpportunityAnalytics().catch(() => null),
          ]);
          set({
            recentActivity: actRes.items,
            analytics: stats,
            opportunities: oppRes.items,
            opportunityAnalytics: oppStats,
          });
        } else {
          if (RideAssistNative.isAvailable()) {
            await RideAssistNative.stopFloatingAssistant().catch(() => undefined);
            await RideAssistNative.clearEntitlementLease().catch(() => undefined);
          }
          set({ recentActivity: [], opportunities: [], analytics: null, opportunityAnalytics: null });
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await setAuthTokens(null, null);
          await clearUserCachedStorage();
          await pushNativeSync(null, DEFAULT_PREFERENCES, DEFAULT_PLATFORMS, null);
          get().resetSessionLocally();
          throw err;
        }
        set({
          dataError: err instanceof Error ? err.message : 'Unable to synchronize driver data.',
        });
      } finally {
        inFlightRefreshAll = null;
        set({ loadingData: false });
      }
    })();
    return inFlightRefreshAll;
  },

  updateMinimumFare: async (amountInr) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      throw new Error('Authentication required to update minimum fare.');
    }
    const updated = await rideAssistApi.updatePreferences({
      minimumFareInr: amountInr,
      filterConfigured: true,
    });
    const merged = { ...DEFAULT_PREFERENCES, ...updated };
    set({ preferences: merged });
    await persistFilterPreferencesLocally(user.id, merged);
    await pushNativeSync(user.id, merged, get().platforms, get().subscription);
  },

  saveFareFilterConfig: async (config) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      throw new Error('Authentication required to save fare filter settings.');
    }
    const payload = {
      minimumFareInr: Math.round(config.minimumFareInr),
      maximumFareInr: config.maximumFareInr ? Math.round(config.maximumFareInr) : null,
      fareComparisonMethod: config.fareComparisonMethod,
      notificationDelaySeconds: Math.min(5, Math.max(1, Math.round(config.notificationDelaySeconds))),
      locationFilterEnabled: config.locationFilterEnabled,
      fromLocation: config.fromLocation?.trim() || null,
      toLocation: config.toLocation?.trim() || null,
      minimumFarePerKmInr: config.minimumFarePerKmInr ?? null,
      maxDistanceKm: config.maxDistanceKm ?? null,
      maxPickupDistanceKm: config.maxPickupDistanceKm ?? null,
      minTripDistanceKm: config.minTripDistanceKm ?? null,
      minEarningsPerHourInr: config.minEarningsPerHourInr ?? null,
      ...(config.preferredRideCategories !== undefined ? { preferredRideCategories: config.preferredRideCategories } : {}),
      ...(config.autoAcceptEnabled !== undefined ? { autoAcceptEnabled: config.autoAcceptEnabled } : {}),
      maxDurationMin: config.maxDurationMin ? Math.round(config.maxDurationMin) : null,
      minimumOpportunityScore:
        config.minimumOpportunityScore !== undefined
          ? Math.max(0, Math.min(100, Math.round(config.minimumOpportunityScore)))
          : 0,
      filterConfigured: true,
    };

    const updated: RidePreferences = {
      ...DEFAULT_PREFERENCES,
      ...(await rideAssistApi.updatePreferences(payload)),
    };

    set({ preferences: updated });
    await persistFilterPreferencesLocally(user.id, updated);
    await pushNativeSync(user.id, updated, get().platforms, get().subscription);
    return updated;
  },

  confirmAndActivateAssistant: async (config) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      return {
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to your RideAssist account before activating the assistant.',
      };
    }

    // 1. Validate inputs before touching saved state
    if (!Number.isFinite(config.minimumFareInr) || config.minimumFareInr < 1 || config.minimumFareInr > 50000) {
      return { ok: false, code: 'INVALID_FARE', error: 'Enter a valid minimum fare between ₹1 and ₹50,000.' };
    }
    if (!['gte', 'gt', 'eq'].includes(config.fareComparisonMethod)) {
      return { ok: false, code: 'INVALID_METHOD', error: 'Select a valid fare comparison method.' };
    }
    if (
      !Number.isFinite(config.notificationDelaySeconds) ||
      config.notificationDelaySeconds < 1 ||
      config.notificationDelaySeconds > 5
    ) {
      return { ok: false, code: 'INVALID_DELAY', error: 'Notification delay must be between 1 and 5 seconds.' };
    }
    if (config.locationFilterEnabled) {
      const from = config.fromLocation?.trim() ?? '';
      const to = config.toLocation?.trim() ?? '';
      if (!from && !to) {
        return {
          ok: false,
          code: 'LOCATION_REQUIRED',
          error: 'Enter at least a pickup (From) or destination (To) location, or disable location filtering.',
        };
      }
    }

    // 2. Verify authoritative backend subscription/trial entitlement
    const latestSub = await get().refreshSubscription();
    if (!latestSub?.hasAccess) {
      return {
        ok: false,
        code: 'SUBSCRIPTION_REQUIRED',
        error: 'An active free trial or paid subscription is required before activating RideAssist.',
      };
    }

    // 3. Check Android Notification Listener permission on real Android runtime
    if (RideAssistNative.isAvailable()) {
      const perms = await get().refreshPermissions();
      if (!perms.notificationListenerGranted) {
        return {
          ok: false,
          code: 'NOTIFICATION_LISTENER_REQUIRED',
          error: 'Notification Access permission is required so RideAssist can filter ride alerts. Grant permission first.',
        };
      }
    }

    // 4. Save settings & activate atomically against backend
    try {
      const payload = {
        minimumFareInr: Math.round(config.minimumFareInr),
        maximumFareInr: config.maximumFareInr ? Math.round(config.maximumFareInr) : null,
        fareComparisonMethod: config.fareComparisonMethod,
        notificationDelaySeconds: Math.round(config.notificationDelaySeconds),
        locationFilterEnabled: config.locationFilterEnabled,
        fromLocation: config.fromLocation?.trim() || null,
        toLocation: config.toLocation?.trim() || null,
        minimumFarePerKmInr: config.minimumFarePerKmInr ?? null,
        maxDistanceKm: config.maxDistanceKm ?? null,
        maxPickupDistanceKm: config.maxPickupDistanceKm ?? null,
        minTripDistanceKm: config.minTripDistanceKm ?? null,
      minEarningsPerHourInr: config.minEarningsPerHourInr ?? null,
        ...(config.preferredRideCategories !== undefined ? { preferredRideCategories: config.preferredRideCategories } : {}),
        ...(config.autoAcceptEnabled !== undefined ? { autoAcceptEnabled: config.autoAcceptEnabled } : {}),
        maxDurationMin: config.maxDurationMin ? Math.round(config.maxDurationMin) : null,
        minimumOpportunityScore:
          config.minimumOpportunityScore !== undefined
            ? Math.max(0, Math.min(100, Math.round(config.minimumOpportunityScore)))
            : 0,
        filterConfigured: true,
        assistantActive: true,
      };

      const savedPrefs: RidePreferences = {
        ...DEFAULT_PREFERENCES,
        ...(await rideAssistApi.updatePreferences(payload)),
      };

      await persistFilterPreferencesLocally(user.id, savedPrefs);
      await pushNativeSync(user.id, savedPrefs, get().platforms, latestSub);

      let overlayStarted = false;
      if (RideAssistNative.isAvailable()) {
        const perms = await RideAssistNative.getPermissionStatus();
        if (perms.overlayPermissionGranted && perms.entitlementValid) {
          if (!perms.postNotificationsGranted) {
            await RideAssistNative.requestPostNotificationsPermission().catch(() => undefined);
          }
          await RideAssistNative.startFloatingAssistant();
          overlayStarted = true;
        }
        const refreshedPerms = await get().refreshPermissions();
        const effectiveOverlayRunning = overlayStarted || Boolean(refreshedPerms.floatingServiceRunning);
        set({
          androidPermissions: {
            ...refreshedPerms,
            floatingServiceRunning: effectiveOverlayRunning,
          },
          preferences: {
            ...savedPrefs,
            assistantActive: Boolean(refreshedPerms.assistantServiceActive),
            floatingOverlayEnabled: effectiveOverlayRunning,
          },
        });
        if (overlayStarted) {
          const t = setTimeout(() => {
            activePermissionTimers.delete(t);
            if (hasAuthToken() && get().user) {
              void get().refreshPermissions();
            }
          }, 400);
          activePermissionTimers.add(t);
        }
      } else {
        set({ preferences: savedPrefs });
      }

      return { ok: true, overlayStarted };
    } catch (err) {
      return {
        ok: false,
        code: (err as { code?: string })?.code ?? 'ACTIVATION_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save settings and activate assistant.',
      };
    }
  },

  toggleAssistant: async (nextActive, options) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      return {
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to your RideAssist account first.',
      };
    }

    try {
      if (nextActive) {
        const latestSub = await get().refreshSubscription();
        if (!latestSub?.hasAccess) {
          return {
            ok: false,
            code: 'SUBSCRIPTION_REQUIRED',
            error: 'An active trial or paid subscription is required to activate RideAssist.',
          };
        }
        if (RideAssistNative.isAvailable()) {
          const perms = await get().refreshPermissions();
          if (!perms.notificationListenerGranted) {
            return {
              ok: false,
              code: 'NOTIFICATION_LISTENER_REQUIRED',
              error: 'Grant Android Notification Access permission to activate monitoring.',
            };
          }
        }
      }

      const keepOverlayOpen = Boolean(options?.keepOverlayOpen);
      const nextFloating = nextActive
        ? get().preferences.floatingOverlayEnabled
        : keepOverlayOpen
          ? get().preferences.floatingOverlayEnabled
          : false;

      const updated: RidePreferences = {
        ...DEFAULT_PREFERENCES,
        ...(await rideAssistApi.updatePreferences({
          assistantActive: nextActive,
          floatingOverlayEnabled: nextFloating,
        })),
      };

      await pushNativeSync(user.id, updated, get().platforms, get().subscription);

      if (RideAssistNative.isAvailable()) {
        const perms = await RideAssistNative.getPermissionStatus();
        if (nextActive && perms.overlayPermissionGranted && perms.entitlementValid) {
          await RideAssistNative.startFloatingAssistant().catch(() => undefined);
        } else if (!nextActive && !keepOverlayOpen) {
          await RideAssistNative.stopFloatingAssistant().catch(() => undefined);
        }
        await get().refreshPermissions();
      } else {
        set({ preferences: updated });
      }
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string })?.code;
      return {
        ok: false,
        code,
        error: err instanceof Error ? err.message : 'Failed to update assistant status.',
      };
    }
  },

  toggleFloatingOverlay: async (enable) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      return {
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to your RideAssist account first.',
      };
    }

    try {
      if (enable) {
        const latestSub = await get().refreshSubscription();
        if (!latestSub?.hasAccess) {
          return {
            ok: false,
            code: 'SUBSCRIPTION_REQUIRED',
            error: 'Active subscription required to start Floating Assistant.',
          };
        }
        if (RideAssistNative.isAvailable()) {
          const perms = await get().refreshPermissions();
          if (!perms.overlayPermissionGranted) {
            return {
              ok: false,
              code: 'OVERLAY_PERMISSION_REQUIRED',
              error: 'Grant Android "Display over other apps" permission first.',
            };
          }
        }
      }

      const updated: RidePreferences = {
        ...DEFAULT_PREFERENCES,
        ...(await rideAssistApi.updatePreferences({ floatingOverlayEnabled: enable })),
      };

      set({ preferences: updated });
      await pushNativeSync(user.id, updated, get().platforms, get().subscription);

      if (RideAssistNative.isAvailable()) {
        if (enable) {
          const perms = await RideAssistNative.getPermissionStatus();
          if (!perms.postNotificationsGranted) {
            await RideAssistNative.requestPostNotificationsPermission().catch(() => undefined);
          }
          await RideAssistNative.startFloatingAssistant();
          set({
            androidPermissions: {
              ...get().androidPermissions,
              floatingServiceRunning: true,
            },
            preferences: {
              ...get().preferences,
              floatingOverlayEnabled: true,
            },
          });
          const t = setTimeout(() => {
            activePermissionTimers.delete(t);
            if (hasAuthToken() && get().user) {
              void get().refreshPermissions();
            }
          }, 400);
          activePermissionTimers.add(t);
        } else {
          await RideAssistNative.stopFloatingAssistant();
          set({
            androidPermissions: {
              ...get().androidPermissions,
              floatingServiceRunning: false,
            },
            preferences: {
              ...get().preferences,
              floatingOverlayEnabled: false,
            },
          });
          const t = setTimeout(() => {
            activePermissionTimers.delete(t);
            if (hasAuthToken() && get().user) {
              void get().refreshPermissions();
            }
          }, 300);
          activePermissionTimers.add(t);
        }
      }
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string })?.code;
      return {
        ok: false,
        code,
        error: err instanceof Error ? err.message : 'Unable to update floating overlay.',
      };
    }
  },

  syncOverlayStateFromNative: (running, active) => {
    set((state) => ({
      androidPermissions: {
        ...state.androidPermissions,
        floatingServiceRunning: running,
        assistantServiceActive: active !== undefined ? active : state.androidPermissions.assistantServiceActive,
      },
      preferences: {
        ...state.preferences,
        floatingOverlayEnabled: running,
        assistantActive: active !== undefined ? active : state.preferences.assistantActive,
      },
    }));
    if (hasAuthToken() && get().user) {
      void rideAssistApi
        .updatePreferences({
          floatingOverlayEnabled: running,
          ...(active !== undefined ? { assistantActive: active } : {}),
        })
        .catch(() => undefined);
    }
  },

  updatePreferences: async (updates) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      throw new Error('Authentication required to update preferences.');
    }
    const updated: RidePreferences = {
      ...DEFAULT_PREFERENCES,
      ...(await rideAssistApi.updatePreferences(updates)),
    };
    set({ preferences: updated });
    await persistFilterPreferencesLocally(user.id, updated);
    await pushNativeSync(user.id, updated, get().platforms, get().subscription);
  },

  togglePlatform: async (platformId, isEnabled) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      throw new Error('Authentication required to update monitored platforms.');
    }
    const perms = await RideAssistNative.getPermissionStatus();
    const updated = await rideAssistApi.updatePlatformPreference(platformId, {
      isEnabled,
      notificationPermissionGranted: perms.notificationListenerGranted,
    });
    set({ platforms: updated });
    await pushNativeSync(user.id, get().preferences, updated, get().subscription);
  },

  ingestRideNotification: async (payload) => {
    const activeUser = get().user;
    if (!hasAuthToken() || !activeUser) {
      throw new Error('Authentication required to ingest ride notifications.');
    }
    const activeUserId = activeUser.id;
    let result: Awaited<ReturnType<typeof rideAssistApi.ingestRideNotification>>;
    try {
      result = await rideAssistApi.ingestRideNotification(payload);
    } catch (err) {
      // Offline or server down: keep the offer for history instead of losing it.
      if (isRetryableIngestError(err)) {
        await bufferOffer(activeUserId, payload).catch(() => undefined);
      }
      throw err;
    }
    // The network is back: send anything buffered earlier.
    void get().flushOfferBuffer();
    if (result.shouldAlertDriver) {
      set({ latestEligibleOpportunity: result });
    }
    // Refresh only ride feeds instead of triggering a full 7-endpoint refreshAll() storm
    void Promise.all([
      rideAssistApi.getRideActivity({ page: 1, limit: 50 }).catch(() => null),
      rideAssistApi.getAnalytics().catch(() => null),
      rideAssistApi.getOpportunities({ page: 1, limit: 50 }).catch(() => null),
    ]).then(([actRes, stats, oppRes]) => {
      if (!hasAuthToken() || get().user?.id !== activeUserId) return;
      set((state) => ({
        recentActivity: actRes ? actRes.items : state.recentActivity,
        analytics: stats ?? state.analytics,
        opportunities: oppRes ? oppRes.items : state.opportunities,
      }));
    });
    return result;
  },

  flushOfferBuffer: async () => {
    const activeUser = get().user;
    if (!hasAuthToken() || !activeUser) return { sent: 0, dropped: 0, remaining: 0 };
    return flushBufferedOffers(activeUser.id, (items) => rideAssistApi.ingestRideNotificationBatch(items));
  },

  markActivityStatus: async (activityId, status) => {
    if (!hasAuthToken() || !get().user) {
      throw new Error('Authentication required to update ride activity.');
    }
    await rideAssistApi.updateRideActivityStatus(activityId, status);
    await get().refreshAll();
  },

  applyOpportunityDecision: async (opportunityId, action, options) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      throw new Error('Authentication required to record opportunity decision.');
    }
    const updated = await rideAssistApi.applyOpportunityDecision(opportunityId, {
      action,
      snoozeMinutes: options?.snoozeMinutes,
      notes: options?.notes,
    });
    if (action === 'snooze' && RideAssistNative.isAvailable()) {
      await RideAssistNative.snoozeAlerts(options?.snoozeMinutes ?? 15).catch(() => undefined);
    }
    set((state) => ({
      opportunities: state.opportunities.map((o) => (o.id === opportunityId ? updated : o)),
    }));
    return updated;
  },

  snoozeAlerts: async (minutes) => {
    const user = get().user;
    if (!hasAuthToken() || !user) {
      throw new Error('Authentication required to snooze alerts.');
    }
    const updated = {
      ...DEFAULT_PREFERENCES,
      ...(await rideAssistApi.snoozeAlerts(minutes)),
    };
    set({ preferences: updated });
    await persistFilterPreferencesLocally(user.id, updated);
    if (RideAssistNative.isAvailable()) {
      if (minutes > 0) {
        await RideAssistNative.snoozeAlerts(minutes).catch(() => undefined);
      } else {
        await RideAssistNative.clearAlertSnooze().catch(() => undefined);
      }
    }
    return updated;
  },

  setLatestOpportunity: (event) => set({ latestEligibleOpportunity: event }),

  logout: async () => {
    try {
      if (hasAuthToken()) {
        await rideAssistApi.logout(false);
      }
    } catch {
      // Always proceed with full local/native teardown
    }
    if (RideAssistNative.isAvailable()) {
      await Promise.all([
        RideAssistNative.stopFloatingAssistant().catch(() => undefined),
        RideAssistNative.setActiveUserId(null).catch(() => undefined),
        RideAssistNative.clearEntitlementLease().catch(() => undefined),
      ]);
    }
    await setAuthTokens(null, null);
    await clearUserCachedStorage();
    get().resetSessionLocally();
  },

  deleteAccount: async () => {
    if (!hasAuthToken() || !get().user) {
      throw new Error('Authentication required to delete account.');
    }
    await rideAssistApi.deleteAccount();
    if (RideAssistNative.isAvailable()) {
      await Promise.all([
        RideAssistNative.stopFloatingAssistant().catch(() => undefined),
        RideAssistNative.setActiveUserId(null).catch(() => undefined),
        RideAssistNative.clearEntitlementLease().catch(() => undefined),
      ]);
    }
    await setAuthTokens(null, null);
    await clearUserCachedStorage();
    get().resetSessionLocally();
  },

  resetSessionLocally: () => {
    for (const t of activePermissionTimers) {
      clearTimeout(t);
    }
    activePermissionTimers.clear();
    inFlightRefreshAll = null;
    set({
      isAuthenticated: false,
      user: null,
      subscription: null,
      deviceEntitlement: null,
      subscriptionHistory: [],
      vehicles: [],
      preferences: DEFAULT_PREFERENCES,
      platforms: DEFAULT_PLATFORMS,
      recentActivity: [],
      opportunities: [],
      analytics: null,
      opportunityAnalytics: null,
      paymentHistory: [],
      supportTickets: [],
      latestEligibleOpportunity: null,
      dataError: null,
    });
  },
}));
