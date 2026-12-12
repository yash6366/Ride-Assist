import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { getRazorpayKeySecret, setRazorpayGatewayForTesting } from '../src/config/razorpay';
import { initializeRateLimitStore } from '../src/middleware/rateLimit';
import { computeRazorpayOrderSignature } from '../src/services/paymentService';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../src/utils/crypto';

const ADMIN_EMAIL = 'audit-admin@rideassist.test';
const ADMIN_PASSWORD = 'Audit#Admin2026!';
const DRIVER_PHONE = '9876543210';
const DRIVER_PIN = '4321';

const app = createApp();

describe('Audit Regression Suite — Security, Refunds, Payments, Opportunities & Pagination', () => {
  let adminToken = '';
  const previousRzpKeyId = env.RAZORPAY_KEY_ID;
  const previousRzpKeySecret = env.RAZORPAY_KEY_SECRET;

  beforeAll(async () => {
    env.RAZORPAY_KEY_ID = env.RAZORPAY_KEY_ID || 'rzp_test_audit_key';
    env.RAZORPAY_KEY_SECRET = env.RAZORPAY_KEY_SECRET || 'rzp_test_audit_secret';
    await resetTestDatabase();
    await initializeRateLimitStore({ redisUrl: '' });

    const phone = normalizeIndianPhone('+919000099999');
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [phone, hashPhoneNumber(phone), ADMIN_EMAIL, await hashPassword(ADMIN_PASSWORD)]
    );

    const orders = new Map<string, number>();
    setRazorpayGatewayForTesting({
      async createOrder(p: { amount: number; receipt: string }) {
        const id = `order_AUDIT${orders.size + 1}`;
        orders.set(id, p.amount);
        return { id, amount: p.amount, currency: 'INR', receipt: p.receipt, status: 'created' };
      },
      async fetchPayment(id: string) {
        const orderId = [...orders.keys()].pop()!;
        return {
          id,
          order_id: orderId,
          amount: orders.get(orderId)!,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        };
      },
      async capturePayment() {
        throw new Error('not used');
      },
      async createRefund(paymentId: string, params: { amount?: number }) {
        return {
          id: `rfnd_${paymentId}`,
          payment_id: paymentId,
          amount: params.amount ?? 19900,
          currency: 'INR',
          status: 'processed',
        };
      },
    } as never);

    const loginRes = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.data.accessToken;
  });

  afterAll(() => {
    setRazorpayGatewayForTesting(null);
    env.RAZORPAY_KEY_ID = previousRzpKeyId;
    env.RAZORPAY_KEY_SECRET = previousRzpKeySecret;
  });

  it('shows unredeemed website payments in admin payments list & detail and revokes redeemed coupon on full refund', async () => {
    const orderRes = await request(app)
      .post('/api/v1/website/payments/create-order')
      .send({
        planCode: 'monthly_199',
        customerName: 'Website Buyer',
        customerEmail: 'buyer@rideassist.test',
        customerPhone: '+919876500002',
        idempotencyKey: 'audit-idem-0001',
      });
    expect(orderRes.status).toBe(201);
    const { orderId, transactionId } = orderRes.body.data;

    const sig = computeRazorpayOrderSignature(orderId, 'pay_AUDIT0001', getRazorpayKeySecret());
    const verifyRes = await request(app)
      .post('/api/v1/website/payments/verify')
      .send({ razorpayOrderId: orderId, razorpayPaymentId: 'pay_AUDIT0001', razorpaySignature: sig });
    expect(verifyRes.status).toBe(200);
    const couponCode = verifyRes.body.data.couponCode as string;

    // Unredeemed website payment MUST appear in admin payments list and detail
    const listRes = await request(app)
      .get('/api/v1/admin/payments')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items.some((p: { id: string }) => p.id === transactionId)).toBe(true);
    expect(listRes.body.data.pagination.total).toBeGreaterThanOrEqual(listRes.body.data.items.length);

    const detailRes = await request(app)
      .get(`/api/v1/admin/payments/${transactionId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.id).toBe(transactionId);

    // Driver registers and redeems the coupon
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ phoneNumber: DRIVER_PHONE, pin: DRIVER_PIN });
    expect(regRes.status).toBe(200);
    const driverToken = regRes.body.data.accessToken as string;

    const redeemRes = await request(app)
      .post('/api/v1/subscriptions/redeem-coupon')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ couponCode });
    expect(redeemRes.status).toBe(200);
    expect(redeemRes.body.data.status).toBe('active');

    // Full refund revokes both the redeemed coupon and the subscription
    const refundRes = await request(app)
      .post(`/api/v1/admin/payments/${transactionId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Customer requested refund' });
    expect(refundRes.status).toBe(200);

    const subAfter = await request(app)
      .get('/api/v1/subscriptions/current')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(subAfter.status).toBe(200);
    expect(subAfter.body.data.hasAccess).toBe(false);
  });

  it('prevents PIN login enumeration and blocks guest change-pin', async () => {
    const missingRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ phoneNumber: '9999988888', pin: '1111' });
    const adminPhoneRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ phoneNumber: '9000099999', pin: '1111' });
    const wrongPinRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ phoneNumber: DRIVER_PHONE, pin: '0000' });

    expect(missingRes.status).toBe(401);
    expect(adminPhoneRes.status).toBe(401);
    expect(wrongPinRes.status).toBe(401);
    expect(missingRes.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(adminPhoneRes.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPinRes.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPinRes.body.error.details).toBeUndefined();

    // Guest cannot call change-pin without a real PIN
    const guestRes = await request(app)
      .post('/api/v1/auth/guest')
      .send({ deviceId: 'audit-guest-device-01' });
    expect(guestRes.status).toBe(200);
    const changePinRes = await request(app)
      .post('/api/v1/auth/change-pin')
      .set('Authorization', `Bearer ${guestRes.body.data.accessToken}`)
      .send({ currentPin: '0000', newPin: '1234' });
    expect(changePinRes.status).toBe(403);
    expect(changePinRes.body.error.code).toBe('PIN_CHANGE_NOT_ALLOWED');
  });

  it('safely handles non-numeric page/limit query parameters without 500 errors', async () => {
    const endpoints = [
      '/api/v1/admin/drivers?page=abc&limit=xyz',
      '/api/v1/admin/subscriptions?page=abc&limit=xyz',
      '/api/v1/admin/payments?page=abc&limit=xyz',
      '/api/v1/admin/ride-activity?page=abc&limit=xyz',
      '/api/v1/admin/coupons?page=abc&limit=xyz',
    ];
    for (const url of endpoints) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
    }
  });

  it('returns post-commit opportunity decision and verifies earnings on confirm_accepted', async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ phoneNumber: '9876543299', pin: DRIVER_PIN });
    expect(regRes.status).toBe(200);
    const driverToken = regRes.body.data.accessToken as string;

    // Activate a fresh test coupon so driver has active subscription
    const testCouponRes = await request(app)
      .post('/api/v1/admin/coupons/test')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ planCode: 'monthly_199', validityHours: 24 });
    expect(testCouponRes.status).toBe(201);

    const redeemRes = await request(app)
      .post('/api/v1/subscriptions/redeem-coupon')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ couponCode: testCouponRes.body.data.couponCode });
    expect(redeemRes.status).toBe(200);

    const ingestRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        platformSlug: 'uber',
        platformName: 'Uber Driver',
        detectedFareInr: 450,
        pickupInfo: 'Indiranagar',
        dropInfo: 'Airport',
        dedupeKey: 'audit-opp-dedupe-1',
      });
    expect(ingestRes.status).toBe(201);
    const opportunityId = ingestRes.body.data.opportunityId as string;

    const decisionRes = await request(app)
      .post(`/api/v1/rides/opportunities/${opportunityId}/decision`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ action: 'confirm_accepted' });
    expect(decisionRes.status).toBe(200);
    expect(decisionRes.body.data.driverStatus).toBe('ACCEPTED_CONFIRMED');

    const analyticsRes = await request(app)
      .get('/api/v1/rides/analytics')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.daily.completedConfirmedCount).toBeGreaterThanOrEqual(1);
    expect(analyticsRes.body.data.daily.verifiedEarningsInr).toBeGreaterThanOrEqual(450);

    // PF-07: Duplicate dedupeKey ingestion returns clean response without 500
    const dupIngestRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        platformSlug: 'uber',
        platformName: 'Uber Driver',
        detectedFareInr: 450,
        pickupInfo: 'Indiranagar',
        dropInfo: 'Airport',
        dedupeKey: 'audit-opp-dedupe-1',
      });
    expect([200, 201]).toContain(dupIngestRes.status);
    expect(dupIngestRes.body.data.duplicate).toBe(true);

    // NEW-05: Float pagination parameters on /rides/opportunities do not throw 500
    const oppListRes = await request(app)
      .get('/api/v1/rides/opportunities?page=1.5&limit=10.5')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(oppListRes.status).toBe(200);

    // NEW-18: Foreign/unknown opportunityId in delivery tracking returns 404
    const deliveryErrRes = await request(app)
      .post('/api/v1/rides/notifications/delivery')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        opportunityId: '00000000-0000-4000-8000-000000000099',
        deliveryChannel: 'overlay',
        delivered: true,
      });
    expect(deliveryErrRes.status).toBe(404);
  });

  it('blocks guest accounts from privileged endpoints and allows upgrade-guest (PF-06)', async () => {
    const guestRes = await request(app)
      .post('/api/v1/auth/guest')
      .send({ deviceId: 'guest-device-regression-001', deviceLabel: 'Pixel Test' });
    expect(guestRes.status).toBe(200);
    const guestToken = guestRes.body.data.accessToken as string;

    const blockedEndpoints: Array<{ method: 'post'; url: string; body: Record<string, unknown> }> = [
      { method: 'post', url: '/api/v1/subscriptions/redeem-coupon', body: { couponCode: 'TEST1234' } },
      { method: 'post', url: '/api/v1/payments/create-order', body: { planCode: 'monthly_199' } },
      {
        method: 'post',
        url: '/api/v1/vehicles',
        body: { vehicleType: 'auto', registrationNumber: 'KA01AB1234' },
      },
      {
        method: 'post',
        url: '/api/v1/support/tickets',
        body: { subject: 'Help', description: 'Guest ticket should be blocked' },
      },
    ];

    for (const ep of blockedEndpoints) {
      const res = await request(app)
        [ep.method](ep.url)
        .set('Authorization', `Bearer ${guestToken}`)
        .send(ep.body);
      expect(res.status).toBe(403);
    }

    // NEW-06: snoozeDriverAlerts works cleanly even before preferences are manually saved
    const snoozeRes = await request(app)
      .post('/api/v1/rides/alerts/snooze')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ minutes: 15 });
    expect(snoozeRes.status).toBe(200);

    // Upgrade guest to registered driver
    const upgradeRes = await request(app)
      .post('/api/v1/auth/upgrade-guest')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ phoneNumber: '+919876540011', pin: '4321', fullName: 'Upgraded Driver' });
    expect(upgradeRes.status).toBe(200);
    expect(upgradeRes.body.data.isGuest).toBe(false);
  });

  it('locks /change-pin after repeated invalid currentPin attempts (NEW-01) and rejects ambiguous refresh (PF-09)', async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ phoneNumber: '+919876540022', pin: '1357', fullName: 'Pin Lockout User' });
    expect(regRes.status).toBe(200);
    const token = regRes.body.data.accessToken as string;

    for (let i = 0; i < 5; i += 1) {
      const badRes = await request(app)
        .post('/api/v1/auth/change-pin')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPin: '0000', newPin: '2468' });
      expect([401, 423, 429]).toContain(badRes.status);
    }

    const lockedRes = await request(app)
      .post('/api/v1/auth/change-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPin: '1357', newPin: '2468' });
    expect([423, 429]).toContain(lockedRes.status);

    // PF-09: Rejects mixed cookie + body refresh token
    const mixedRefreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', ['ra_refresh_token=cookie-tok-123'])
      .send({ refreshToken: 'body-tok-456' });
    expect(mixedRefreshRes.status).toBe(400);
  });

  it('filters drivers by subscriptionStatus via SQL EXISTS (PF-05)', async () => {
    const activeRes = await request(app)
      .get('/api/v1/admin/drivers?subscriptionStatus=active')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activeRes.status).toBe(200);
    expect(Array.isArray(activeRes.body.data.items)).toBe(true);
  });
});
