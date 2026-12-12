import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppStore } from '../src/store/useAppStore';
import * as apiModule from '../src/services/api';
import { RideAssistNative } from '../src/android/RideAssistNative';

const CACHED_SESSION_KEY = '@rideassist/ui/cached_session_v1';

describe('useAppStore offline & notification regression tests', () => {
  beforeEach(() => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(null);
    jest.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
    jest.mocked(AsyncStorage.removeItem).mockResolvedValue(undefined);
    useAppStore.setState({
      isAuthenticated: false,
      user: null,
      subscription: null,
      dataError: null,
      opportunities: [],
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('preserves cached user session when bootstrap encounters a transient NETWORK_ERROR', async () => {
    const cachedSnapshot = {
      user: {
        id: 'u1',
        phoneNumber: '+919876543210',
        fullName: 'Test Driver',
        role: 'driver',
        status: 'active',
        city: 'Bengaluru',
        isGuest: false,
      },
      subscription: null,
      preferences: null,
      cachedAtMs: Date.now(),
    };
    jest.mocked(AsyncStorage.getItem).mockImplementation(async (key) => {
      if (key === CACHED_SESSION_KEY) {
        return JSON.stringify(cachedSnapshot);
      }
      return null;
    });
    jest.spyOn(apiModule, 'initializeApiClient').mockResolvedValue({ hasSession: true });
    jest.spyOn(apiModule, 'hasAuthToken').mockReturnValue(true);
    const setTokensSpy = jest.spyOn(apiModule, 'setAuthTokens').mockResolvedValue(undefined);
    jest.spyOn(apiModule.rideAssistApi, 'getSubscriptionPlans').mockResolvedValue([]);
    jest
      .spyOn(apiModule.rideAssistApi, 'getMe')
      .mockRejectedValue(new apiModule.ApiError('Network error', 0, 'NETWORK_ERROR'));

    await useAppStore.getState().bootstrap();

    expect(setTokensSpy).not.toHaveBeenCalledWith(null, null);
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(useAppStore.getState().user?.id).toBe('u1');
    expect(useAppStore.getState().dataError).toBe('Network error');
  });

  it('does not mark authenticated with null user when offline and no cached session exists', async () => {
    jest.spyOn(apiModule, 'initializeApiClient').mockResolvedValue({ hasSession: true });
    jest.spyOn(apiModule, 'hasAuthToken').mockReturnValue(true);
    jest.spyOn(apiModule.rideAssistApi, 'getSubscriptionPlans').mockResolvedValue([]);
    jest
      .spyOn(apiModule.rideAssistApi, 'getMe')
      .mockRejectedValue(new apiModule.ApiError('Network error', 0, 'NETWORK_ERROR'));

    await useAppStore.getState().bootstrap();

    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(useAppStore.getState().user).toBeNull();
  });

  it('logs out cleanly and clears cached session when bootstrap encounters 401 unauthorized', async () => {
    jest.spyOn(apiModule, 'initializeApiClient').mockResolvedValue({ hasSession: true });
    jest.spyOn(apiModule, 'hasAuthToken').mockReturnValue(true);
    const setTokensSpy = jest.spyOn(apiModule, 'setAuthTokens').mockResolvedValue(undefined);
    jest.spyOn(apiModule.rideAssistApi, 'getSubscriptionPlans').mockResolvedValue([]);
    jest
      .spyOn(apiModule.rideAssistApi, 'getMe')
      .mockRejectedValue(new apiModule.ApiError('Unauthorized', 401, 'UNAUTHORIZED'));

    await useAppStore.getState().bootstrap();

    expect(setTokensSpy).toHaveBeenCalledWith(null, null);
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(CACHED_SESSION_KEY);
    expect(useAppStore.getState().isAuthenticated).toBe(false);
  });

  it('ignores ingestRideNotification when no user is logged in', async () => {
    const ingestSpy = jest.spyOn(apiModule.rideAssistApi, 'ingestRideNotification');
    await expect(
      useAppStore.getState().ingestRideNotification({
        packageName: 'com.ubercab.driver',
        platformSlug: 'uber',
      })
    ).rejects.toThrow('Authentication required to ingest ride notifications.');
    expect(ingestSpy).not.toHaveBeenCalled();
  });

  it('exposes RideAssistNative bridge methods with expected signatures', async () => {
    expect(typeof RideAssistNative.triggerEmergencyStop).toBe('function');
    expect(typeof RideAssistNative.getCurrentRideState).toBe('function');
    const state = await RideAssistNative.getCurrentRideState();
    expect(state === null || ('emergencyStopped' in state && 'state' in state)).toBe(true);
  });
});
