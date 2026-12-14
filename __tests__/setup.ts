const mockStorage = new Map<string, string>();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStorage.delete(key);
    }),
    clear: jest.fn(async () => {
      mockStorage.clear();
    }),
  },
}));

const mockSecureVault = new Map<string, string>();

jest.mock('../src/android/RideAssistNative', () => ({
  RideAssistNative: {
    isAvailable: jest.fn(() => true),
    getAppConfig: jest.fn(async () => ({
      apiBaseUrl: 'https://ride-assist-dz9a.onrender.com/api/v1',
      appEnv: 'production',
    })),
    getDeviceId: jest.fn(async () => 'test-android-device-id-123456'),
    saveSecureItem: jest.fn(async (key: string, value: string) => {
      mockSecureVault.set(key, value);
      return true;
    }),
    getSecureItem: jest.fn(async (key: string) => mockSecureVault.get(key) ?? null),
    removeSecureItem: jest.fn(async (key: string) => {
      mockSecureVault.delete(key);
      return true;
    }),
    clearSecureVault: jest.fn(async () => {
      mockSecureVault.clear();
      return true;
    }),
    setActiveUserId: jest.fn(async () => true),
    syncEntitlementLease: jest.fn(async () => true),
    clearEntitlementLease: jest.fn(async () => true),
    syncAssistantConfig: jest.fn(async () => true),
    stopFloatingAssistant: jest.fn(async () => true),
    getPermissionStatus: jest.fn(async () => ({
      overlayPermissionGranted: false,
      notificationListenerGranted: false,
      notificationListenerConnected: false,
      postNotificationsGranted: false,
      locationPermissionGranted: false,
      floatingServiceRunning: false,
      assistantServiceActive: false,
      entitlementValid: false,
    })),
    snoozeAlerts: jest.fn(async () => true),
    clearAlertSnooze: jest.fn(async () => true),
    subscribeToRideNotifications: jest.fn(() => () => undefined),
    subscribeToAssistantToggle: jest.fn(() => () => undefined),
    subscribeToOverlayStateChanged: jest.fn(() => () => undefined),
    subscribeToFareUpdated: jest.fn(() => () => undefined),
    subscribeToListenerState: jest.fn(() => () => undefined),
  },
}));
