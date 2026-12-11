/**
 * Coupon redemption must keep two facts apart:
 *   1. the SERVER activated the subscription (code consumed), and
 *   2. THIS DEVICE verified the backend-signed entitlement (ECDSA P-256, checked natively).
 * A device verification failure must not be reported as "activation failed".
 */
const mockApi = {
  redeemCoupon: jest.fn(),
  getCurrentSubscription: jest.fn(),
  getSubscriptionHistory: jest.fn().mockResolvedValue([]),
  getPaymentHistory: jest.fn().mockResolvedValue({ items: [] }),
};
const mockNative = {
  isAvailable: jest.fn(() => true),
  syncEntitlementLease: jest.fn(),
  clearEntitlementLease: jest.fn().mockResolvedValue(true),
};

jest.mock('../src/services/api', () => {
  return {
    ApiError: Error,
    rideAssistApi: new Proxy(mockApi, {
      get: (target, prop: string) => (prop in target ? (target as Record<string, unknown>)[prop] : jest.fn().mockResolvedValue(undefined)),
    }),
    hasAuthToken: () => true,
    setAuthTokens: jest.fn(),
    clearAuthTokens: jest.fn(),
    initializeApiClient: jest.fn(),
    setSessionExpiredListener: jest.fn(),
  };
});
jest.mock('../src/android/RideAssistNative', () => ({
  RideAssistNative: new Proxy(mockNative, {
    get: (target, prop: string) => (prop in target ? (target as Record<string, unknown>)[prop] : jest.fn().mockResolvedValue(undefined)),
  }),
}));
jest.mock('../src/storage/secureVault', () => ({ SecureTokenVault: {} }));

// require (not import) so the store loads after the mock objects above exist
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { useAppStore } = require('../src/store/useAppStore') as typeof import('../src/store/useAppStore');

const activeSub = {
  subscriptionId: 'sub-1',
  planCode: 'monthly_199',
  planName: 'Monthly Pro',
  billingCycle: 'monthly',
  status: 'active',
  hasAccess: true,
  startsAt: '2026-12-11T00:00:00Z',
  expiresAt: '2027-01-10T00:00:00Z',
  remainingSeconds: 2592000,
  entitlement: { version: 2, algorithm: 'ES256', leaseId: 'l1', userId: 'driver-1', signature: 'MEQCIA==' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockNative.isAvailable.mockReturnValue(true);
  useAppStore.setState({ user: { id: 'driver-1' } as never, subscription: null, deviceEntitlement: null });
});

test('server activation + device verification succeeds → verified', async () => {
  mockApi.redeemCoupon.mockResolvedValue({});
  mockApi.getCurrentSubscription.mockResolvedValue(activeSub);
  mockNative.syncEntitlementLease.mockResolvedValue(true);

  const result = await useAppStore.getState().redeemCoupon(' 431706 ');
  expect(mockApi.redeemCoupon).toHaveBeenCalledWith('431706');
  expect(mockNative.syncEntitlementLease).toHaveBeenCalledWith(activeSub.entitlement, 'driver-1');
  expect(result.deviceEntitlement).toBe('verified');
  expect(useAppStore.getState().deviceEntitlement).toBe('verified');
  expect(useAppStore.getState().subscription).toEqual(activeSub);
});

test('device rejects the signature → still reports the active subscription, flags the device, does not throw', async () => {
  mockApi.redeemCoupon.mockResolvedValue({});
  mockApi.getCurrentSubscription.mockResolvedValue(activeSub);
  mockNative.syncEntitlementLease.mockResolvedValue(false);

  const result = await useAppStore.getState().redeemCoupon('431706');
  expect(result.subscription.status).toBe('active');
  expect(result.deviceEntitlement).toBe('failed');
  expect(mockNative.clearEntitlementLease).toHaveBeenCalled(); // fail closed on the device
  expect(useAppStore.getState().deviceEntitlement).toBe('failed');
});

test('missing signature from the server → device flagged as failed, never treated as verified', async () => {
  mockApi.redeemCoupon.mockResolvedValue({});
  mockApi.getCurrentSubscription.mockResolvedValue({ ...activeSub, entitlement: undefined });

  const result = await useAppStore.getState().redeemCoupon('431706');
  expect(result.deviceEntitlement).toBe('failed');
  expect(mockNative.syncEntitlementLease).not.toHaveBeenCalled();
});

test('native layer throws → treated as failed, not verified', async () => {
  mockApi.redeemCoupon.mockResolvedValue({});
  mockApi.getCurrentSubscription.mockResolvedValue(activeSub);
  mockNative.syncEntitlementLease.mockRejectedValue(new Error('native crash'));

  const result = await useAppStore.getState().redeemCoupon('431706');
  expect(result.deviceEntitlement).toBe('failed');
});

test('server rejects the code → throws and nothing is marked active', async () => {
  mockApi.redeemCoupon.mockRejectedValue(Object.assign(new Error('expired'), { code: 'COUPON_EXPIRED' }));

  await expect(useAppStore.getState().redeemCoupon('111111')).rejects.toThrow('expired');
  expect(mockApi.getCurrentSubscription).not.toHaveBeenCalled();
  expect(useAppStore.getState().subscription).toBeNull();
  expect(useAppStore.getState().deviceEntitlement).toBeNull();
});

test('no native module (non-Android) → not_applicable', async () => {
  mockNative.isAvailable.mockReturnValue(false);
  mockApi.redeemCoupon.mockResolvedValue({});
  mockApi.getCurrentSubscription.mockResolvedValue(activeSub);

  const result = await useAppStore.getState().redeemCoupon('431706');
  expect(result.deviceEntitlement).toBe('not_applicable');
});
