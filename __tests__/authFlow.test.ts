import AsyncStorage from '@react-native-async-storage/async-storage';
import { RideAssistNative } from '../src/android/RideAssistNative';
import {
  ensureValidAccessToken,
  hasAuthToken,
  initializeApiClient,
  setAuthTokens,
  setSessionExpiredListener,
} from '../src/services/api';
import { SecureTokenVault } from '../src/storage/secureVault';
import { useAppStore } from '../src/store/useAppStore';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

const mockUser = {
  id: 'user-123',
  phoneNumber: '+919876543210',
  email: null,
  role: 'driver' as const,
  isGuest: false,
  isPhoneVerified: true,
  profileCompleted: true,
  profile: {
    fullName: 'Ramesh Kumar',
    city: 'Bengaluru',
    vehicleType: 'auto' as const,
    vehicleNumber: 'KA01AB1234',
    preferredLanguage: 'en',
  },
};

const mockSubscription = {
  subscriptionId: 'sub-1',
  planCode: 'free_trial_24h',
  planName: '24-Hour Free Trial',
  status: 'trial' as const,
  hasAccess: true,
  startsAt: '2026-12-14T00:00:00.000Z',
  expiresAt: '2026-12-15T00:00:00.000Z',
  remainingSeconds: 86400,
};

const mockPreferences = {
  minimumFareInr: 300,
  fareComparisonMethod: 'gte' as const,
  notificationDelaySeconds: 1,
  locationFilterEnabled: false,
  fromLocation: null,
  toLocation: null,
  filterConfigured: false,
  assistantActive: false,
  floatingOverlayEnabled: false,
  soundAlertsEnabled: true,
  vibrationAlertsEnabled: true,
  quietHoursEnabled: false,
  quietHoursStart: null,
  quietHoursEnd: null,
  themeMode: 'system' as const,
};

describe('RideAssist Authentication & Session Persistence', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await SecureTokenVault.clearTokens();
    await setAuthTokens(null, null);
    setSessionExpiredListener(null);
    useAppStore.getState().resetSessionLocally();
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('persists tokens in Android Keystore vault and restores session on bootstrap', async () => {
    await SecureTokenVault.saveTokens('valid-access-token', 'valid-refresh-token');

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/subscriptions/plans')) return jsonResponse({ success: true, data: [] });
      if (url.endsWith('/auth/me')) return jsonResponse({ success: true, data: { ...mockUser, subscription: mockSubscription } });
      if (url.endsWith('/subscriptions/current')) return jsonResponse({ success: true, data: mockSubscription });
      if (url.endsWith('/rides/preferences')) return jsonResponse({ success: true, data: mockPreferences });
      if (url.endsWith('/rides/platforms')) return jsonResponse({ success: true, data: [] });
      if (url.endsWith('/vehicles')) return jsonResponse({ success: true, data: [] });
      if (url.endsWith('/subscriptions/history')) return jsonResponse({ success: true, data: [] });
      if (url.includes('/rides/activity')) {
        return jsonResponse({ success: true, data: { items: [], pagination: { page: 1, limit: 50, total: 0, hasMore: false } } });
      }
      if (url.endsWith('/rides/analytics')) {
        return jsonResponse({ success: true, data: null });
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    }) as typeof fetch;

    await useAppStore.getState().bootstrap();

    const state = useAppStore.getState();
    expect(state.bootstrapping).toBe(false);
    expect(state.isAuthenticated).toBe(true);
    expect(state.user?.id).toBe('user-123');
    expect(hasAuthToken()).toBe(true);
    expect(RideAssistNative.saveSecureItem).toHaveBeenCalled();
  });

  it('recovers missing access token using stored refresh token', async () => {
    await RideAssistNative.saveSecureItem('auth_refresh_token', 'valid-refresh-token');
    const init = await initializeApiClient();
    expect(init.hasSession).toBe(true);
    expect(hasAuthToken()).toBe(false);

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse({
          success: true,
          data: { accessToken: 'new-access-token', refreshToken: 'new-refresh-token' },
        });
      }
      return jsonResponse({ success: false }, 404);
    }) as typeof fetch;

    const ok = await ensureValidAccessToken();
    expect(ok).toBe(true);
    expect(hasAuthToken()).toBe(true);
  });

  it('rejects expired/revoked session on bootstrap even if cached snapshot exists', async () => {
    await SecureTokenVault.saveTokens('expired-access', 'revoked-refresh');
    await AsyncStorage.setItem(
      '@rideassist/ui/cached_session_v1',
      JSON.stringify({ user: mockUser, subscription: mockSubscription, preferences: mockPreferences })
    );

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/subscriptions/plans')) return jsonResponse({ success: true, data: [] });
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse({ success: false, error: { code: 'SESSION_REVOKED', message: 'Revoked' } }, 401);
      }
      return jsonResponse({ success: false, error: { code: 'INVALID_TOKEN', message: 'Expired' } }, 401);
    }) as typeof fetch;

    await useAppStore.getState().bootstrap();

    const state = useAppStore.getState();
    expect(state.bootstrapping).toBe(false);
    expect(state.isAuthenticated).toBe(false);
    expect(state.user).toBeNull();
    expect(hasAuthToken()).toBe(false);
  });

  it('survives temporary network outage on bootstrap using cached snapshot', async () => {
    await SecureTokenVault.saveTokens('valid-access', 'valid-refresh');
    await AsyncStorage.setItem(
      '@rideassist/ui/cached_session_v1',
      JSON.stringify({ user: mockUser, subscription: mockSubscription, preferences: mockPreferences })
    );

    globalThis.fetch = jest.fn(async () => {
      throw new Error('Network request failed');
    }) as typeof fetch;

    await useAppStore.getState().bootstrap();

    const state = useAppStore.getState();
    expect(state.bootstrapping).toBe(false);
    expect(state.isAuthenticated).toBe(true);
    expect(state.user?.id).toBe('user-123');
    expect(hasAuthToken()).toBe(true);
  });

  it('clears tokens, cached storage, and native state on logout', async () => {
    await SecureTokenVault.saveTokens('valid-access', 'valid-refresh');
    await setAuthTokens('valid-access', 'valid-refresh');
    useAppStore.setState({ isAuthenticated: true, user: mockUser, subscription: mockSubscription });

    globalThis.fetch = jest.fn(async () => jsonResponse({ success: true, data: { loggedOut: true } })) as typeof fetch;

    await useAppStore.getState().logout();

    const state = useAppStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.user).toBeNull();
    expect(hasAuthToken()).toBe(false);
    expect(RideAssistNative.clearSecureVault).toHaveBeenCalled();
    expect(RideAssistNative.stopFloatingAssistant).toHaveBeenCalled();
  });
});
