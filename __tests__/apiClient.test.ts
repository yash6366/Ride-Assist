import { DEFAULT_API_BASE_URL, SUBSCRIPTION_WEBSITE_URL } from '../src/constants/config';
import { getApiBaseUrl, initializeApiClient, rideAssistApi, setAuthTokens } from '../src/services/api';

describe('Android API client backend integration', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true, data: {} }),
    }) as unknown as typeof fetch;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await setAuthTokens(null, null);
  });

  it('uses the versioned /api/v1 backend base URL and configured subscription website URL', async () => {
    expect(DEFAULT_API_BASE_URL).toMatch(/\/api\/v1$/);
    expect(SUBSCRIPTION_WEBSITE_URL).toBe('https://rideassist-theta.vercel.app');
    await initializeApiClient();
    expect(getApiBaseUrl()).toMatch(/\/api\/v1$/);
  });

  it('targets the expected backend /api/v1 endpoints for auth, subscriptions, rides, and support', async () => {
    await setAuthTokens('access-token-123', 'refresh-token-456');

    await rideAssistApi.getSubscriptionPlans();
    await rideAssistApi.getCurrentSubscription();
    await rideAssistApi.redeemCoupon('123456');
    await rideAssistApi.getPreferences();
    await rideAssistApi.getPlatforms();
    await rideAssistApi.listVehicles();
    await rideAssistApi.listSupportTickets();

    const calledUrls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(calledUrls).toEqual([
      `${getApiBaseUrl()}/subscriptions/plans`,
      `${getApiBaseUrl()}/subscriptions/current`,
      `${getApiBaseUrl()}/subscriptions/redeem-coupon`,
      `${getApiBaseUrl()}/rides/preferences`,
      `${getApiBaseUrl()}/rides/platforms`,
      `${getApiBaseUrl()}/vehicles`,
      `${getApiBaseUrl()}/support/tickets`,
    ]);
  });
});
