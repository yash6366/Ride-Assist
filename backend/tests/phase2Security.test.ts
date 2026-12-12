import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { getRazorpayKeySecret, setRazorpayGatewayForTesting } from '../src/config/razorpay';
import { initializeRateLimitStore } from '../src/middleware/rateLimit';
import { computeRazorpayOrderSignature } from '../src/services/paymentService';
import { networkKeyForIp } from '../src/utils/crypto';

/** Phase 2 security regressions: activation-code access, trial abuse, coupon brute force, proxy IP keys. */
const app = createApp();

describe('Phase 2 security', () => {
  const prev = {
    keyId: env.RAZORPAY_KEY_ID,
    secret: env.RAZORPAY_KEY_SECRET,
    trialCap: env.TRIAL_GRANTS_PER_NETWORK_PER_DAY,
    couponMax: env.COUPON_MAX_FAILED_ATTEMPTS,
  };

  beforeAll(async () => {
    env.RAZORPAY_KEY_ID = env.RAZORPAY_KEY_ID || 'rzp_test_phase2_key';
    env.RAZORPAY_KEY_SECRET = env.RAZORPAY_KEY_SECRET || 'rzp_test_phase2_secret';
    await resetTestDatabase();
    await initializeRateLimitStore({ redisUrl: '' });
    const orders = new Map<string, number>();
    setRazorpayGatewayForTesting({
      async createOrder(p: { amount: number; receipt: string }) {
        const id = `order_P2SEC${orders.size + 1}`;
        orders.set(id, p.amount);
        return { id, amount: p.amount, currency: 'INR', receipt: p.receipt, status: 'created' };
      },
      async fetchPayment(id: string) {
        const orderId = [...orders.keys()].pop()!;
        return { id, order_id: orderId, amount: orders.get(orderId)!, currency: 'INR', status: 'captured', amount_refunded: 0 };
      },
      async capturePayment() {
        throw new Error('not used');
      },
      async createRefund() {
        throw new Error('not used');
      },
    } as never);
  });

  afterAll(() => {
    env.RAZORPAY_KEY_ID = prev.keyId;
    env.RAZORPAY_KEY_SECRET = prev.secret;
    env.TRIAL_GRANTS_PER_NETWORK_PER_DAY = prev.trialCap;
    env.COUPON_MAX_FAILED_ATTEMPTS = prev.couponMax;
  });

  async function buyWebsitePlan(suffix: string) {
    const orderRes = await request(app).post('/api/v1/website/payments/create-order').send({
      planCode: 'monthly_199',
      customerName: 'Phase Two Buyer',
      customerEmail: `buyer${suffix}@rideassist.test`,
      customerPhone: '+919876511111',
      idempotencyKey: `p2-idem-${suffix}`,
    });
    expect(orderRes.status).toBe(201);
    return orderRes.body.data as { orderId: string; orderAccessToken: string };
  }

  it('releases the activation code only to the browser holding the order access token', async () => {
    const { orderId, orderAccessToken } = await buyWebsitePlan('a1');
    expect(typeof orderAccessToken).toBe('string');
    expect(orderAccessToken.length).toBeGreaterThanOrEqual(40);

    const sig = computeRazorpayOrderSignature(orderId, 'pay_P2SEC1', getRazorpayKeySecret());
    const verify = await request(app)
      .post('/api/v1/website/payments/verify')
      .send({ razorpayOrderId: orderId, razorpayPaymentId: 'pay_P2SEC1', razorpaySignature: sig });
    expect(verify.status).toBe(200);
    const code = verify.body.data.couponCode as string;

    const anonymous = await request(app).get(`/api/v1/website/payments/orders/${orderId}/status`);
    expect(anonymous.status).toBe(200);
    expect(anonymous.body.data.status).toBe('captured');
    expect(anonymous.body.data.couponCode).toBeNull();
    expect(anonymous.body.data.couponWithheld).toBe(true);
    expect(JSON.stringify(anonymous.body)).not.toContain(code);

    const wrong = await request(app)
      .get(`/api/v1/website/payments/orders/${orderId}/status`)
      .set('X-Order-Access-Token', 'x'.repeat(43));
    expect(wrong.body.data.couponCode).toBeNull();

    const owner = await request(app)
      .get(`/api/v1/website/payments/orders/${orderId}/status`)
      .set('X-Order-Access-Token', orderAccessToken);
    expect(owner.body.data.couponCode).toBe(code);
  });

  it('only the order owner can mark a website order as failed', async () => {
    const { orderId, orderAccessToken } = await buyWebsitePlan('a2');
    const stranger = await request(app)
      .post('/api/v1/website/payments/failure')
      .send({ razorpayOrderId: orderId, reason: 'griefing attempt' });
    expect(stranger.status).toBe(404);

    const owner = await request(app)
      .post('/api/v1/website/payments/failure')
      .set('X-Order-Access-Token', orderAccessToken)
      .send({ razorpayOrderId: orderId, reason: 'Checkout closed by customer' });
    expect(owner.status).toBe(200);
  });

  it('caps free trials per network per day while still creating the account', async () => {
    env.TRIAL_GRANTS_PER_NETWORK_PER_DAY = 2;
    const fromNetwork = (deviceId: string, ip: string) =>
      request(app).post('/api/v1/auth/guest').set('X-Forwarded-For', ip).send({ deviceId });

    const a = await fromNetwork('p2-trial-device-0001', '203.0.113.10');
    const b = await fromNetwork('p2-trial-device-0002', '203.0.113.10');
    const c = await fromNetwork('p2-trial-device-0003', '203.0.113.10'); // rotated device ID, same network
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(a.body.data.trialGranted).toBe(true);
    expect(b.body.data.trialGranted).toBe(true);
    expect(c.body.data.trialGranted).toBe(false);
    expect(c.body.data.accessToken).toBeTruthy(); // account still works

    // IPv6: rotating addresses inside the same /64 counts as the same network.
    const v6a = await fromNetwork('p2-trial-device-0004', '2001:db8:1:2::10');
    const v6b = await fromNetwork('p2-trial-device-0005', '2001:db8:1:2::99');
    const v6c = await fromNetwork('p2-trial-device-0006', '2001:db8:1:2:ffff::1');
    expect([v6a.body.data.trialGranted, v6b.body.data.trialGranted, v6c.body.data.trialGranted]).toEqual([
      true,
      true,
      false,
    ]);

    const other = await fromNetwork('p2-trial-device-0007', '198.51.100.7');
    expect(other.body.data.trialGranted).toBe(true);
  });

  it('locks activation-code redemption after repeated wrong codes, and the lock persists', async () => {
    env.COUPON_MAX_FAILED_ATTEMPTS = 3;
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .set('X-Forwarded-For', '192.0.2.200')
      .send({ phoneNumber: '9876512345', pin: '2468' });
    expect(reg.status).toBe(200);
    const token = reg.body.data.accessToken as string;
    const redeem = (couponCode: string) =>
      request(app).post('/api/v1/subscriptions/redeem-coupon').set('Authorization', `Bearer ${token}`).send({ couponCode });

    for (const guess of ['000001', '000002', '000003']) {
      const r = await redeem(guess);
      expect(r.status).toBe(400);
    }
    const locked = await redeem('000004');
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('COUPON_ATTEMPTS_LOCKED');

    const row = await query<{ coupon_failed_attempts: number; coupon_locked_until: Date | null }>(
      `SELECT coupon_failed_attempts, coupon_locked_until FROM users WHERE id = $1`,
      [reg.body.data.user.id]
    );
    expect(Number(row.rows[0].coupon_failed_attempts)).toBe(3);
    expect(row.rows[0].coupon_locked_until).not.toBeNull();
  });

  it('keys rate limits on the proxy-appended client IP, never a spoofed leftmost X-Forwarded-For entry', async () => {
    await initializeRateLimitStore({ redisUrl: '', overrides: { supportMax: 2, supportWindowMs: 60_000 } });
    const support = (xff: string) =>
      request(app)
        .post('/api/v1/website/support-requests')
        .set('X-Forwarded-For', xff)
        .send({ name: 'Limit Probe', phoneNumber: '9876500000', message: 'rate limit probe message' });

    // Same real client (rightmost hop appended by Render's proxy), different spoofed left entries: one bucket.
    const r1 = await support('1.1.1.1, 198.51.100.50');
    const r2 = await support('2.2.2.2, 198.51.100.50');
    const r3 = await support('3.3.3.3, 198.51.100.50');
    expect(r1.status).not.toBe(429);
    expect(r2.status).not.toBe(429);
    expect(r3.status).toBe(429);

    // A different real client has its own bucket.
    const other = await support('1.1.1.1, 198.51.100.51');
    expect(other.status).not.toBe(429);
    await initializeRateLimitStore({ redisUrl: '', overrides: {} });
  });

  it('normalises IPv6 rate-limit keys to the /64 prefix', () => {
    expect(networkKeyForIp('2001:db8:1:2::10')).toBe(networkKeyForIp('2001:db8:1:2:ffff::1'));
    expect(networkKeyForIp('::ffff:203.0.113.9')).toBe('203.0.113.9');
  });
});
