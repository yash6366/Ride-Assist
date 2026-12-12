/**
 * Production API contract regression suite.
 *
 * Exercises the REAL Express app from createApp() with its registered routers (no mocked routes).
 * Guards against the production 404s where the admin dashboard called `/auth/admin-login` instead of
 * `/api/v1/auth/admin-login` (see docs/deployment/PRODUCTION_API_INTEGRATION_REPORT.md).
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { setRazorpayGatewayForTesting, getRazorpayKeySecret } from '../src/config/razorpay';
import { initializeRateLimitStore } from '../src/middleware/rateLimit';
import { computeRazorpayOrderSignature } from '../src/services/paymentService';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../src/utils/crypto';

const ADMIN_ORIGIN = 'https://rideassist-admin.vercel.app';
const WEBSITE_ORIGIN = 'https://rideassist-theta.vercel.app';
const ADMIN_EMAIL = 'contract-admin@rideassist.test';
const ADMIN_PASSWORD = 'Contract#Admin2026!';

const previousCors = env.CORS_ALLOWED_ORIGINS;
const previousRzpKeyId = env.RAZORPAY_KEY_ID;
const previousRzpKeySecret = env.RAZORPAY_KEY_SECRET;
env.CORS_ALLOWED_ORIGINS = [ADMIN_ORIGIN, WEBSITE_ORIGIN];
const app = createApp();

function refreshCookieFrom(res: request.Response): string {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = raw.find((c) => c.startsWith('rideassist_admin_refresh='));
  if (!cookie) throw new Error('No admin refresh cookie was set');
  return cookie;
}

async function loginAdmin() {
  const res = await request(app)
    .post('/api/v1/auth/admin-login')
    .set('Origin', ADMIN_ORIGIN)
    .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  expect(res.status).toBe(200);
  return res;
}

describe('Production API contract — routes the deployed frontends call', () => {
  beforeAll(async () => {
    env.RAZORPAY_KEY_ID = env.RAZORPAY_KEY_ID || 'rzp_test_contract_key';
    env.RAZORPAY_KEY_SECRET = env.RAZORPAY_KEY_SECRET || 'rzp_test_contract_secret';
    await resetTestDatabase();
    await initializeRateLimitStore({ redisUrl: '' });
    const phone = normalizeIndianPhone('+919000012345');
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [phone, hashPhoneNumber(phone), ADMIN_EMAIL, await hashPassword(ADMIN_PASSWORD)]
    );

    const orders = new Map<string, number>();
    setRazorpayGatewayForTesting({
      async createOrder(p: { amount: number; receipt: string }) {
        const id = `order_CONTRACT${orders.size + 1}`;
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
    setRazorpayGatewayForTesting(null);
    env.CORS_ALLOWED_ORIGINS = previousCors;
    env.RAZORPAY_KEY_ID = previousRzpKeyId;
    env.RAZORPAY_KEY_SECRET = previousRzpKeySecret;
  });

  describe('Admin authentication (admin dashboard)', () => {
    it('POST /api/v1/auth/admin-login signs in and sets a first-party HttpOnly refresh cookie', async () => {
      const res = await loginAdmin();
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.accessToken).toBe('string');
      expect(res.body.data.admin.role).toBe('super_admin');
      // Refresh token must only travel in the cookie, never in the JSON body
      expect(JSON.stringify(res.body)).not.toMatch(/refreshToken/);
      const cookie = refreshCookieFrom(res);
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Lax/);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    });

    it('rejects invalid admin credentials with 401 (not 404)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/admin-login')
        .send({ email: ADMIN_EMAIL, password: 'Wrong#Password2026' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('POST /api/v1/auth/refresh rotates the session from the cookie', async () => {
      const login = await loginAdmin();
      const cookie = refreshCookieFrom(login).split(';')[0];
      const res = await request(app).post('/api/v1/auth/refresh').set('Origin', ADMIN_ORIGIN).set('Cookie', cookie).send({});
      expect(res.status).toBe(200);
      expect(typeof res.body.data.accessToken).toBe('string');
      expect(refreshCookieFrom(res)).toMatch(/HttpOnly/);
    });

    it('POST /api/v1/auth/refresh without a cookie is 401 REFRESH_TOKEN_MISSING', async () => {
      const res = await request(app).post('/api/v1/auth/refresh').send({});
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('REFRESH_TOKEN_MISSING');
    });

    it('POST /api/v1/auth/logout revokes the session and clears the cookie', async () => {
      const login = await loginAdmin();
      const cookie = refreshCookieFrom(login).split(';')[0];
      const res = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${login.body.data.accessToken}`)
        .set('Cookie', cookie)
        .send({});
      expect(res.status).toBe(200);
      expect(refreshCookieFrom(res)).toMatch(/Max-Age=0/);
      const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).send({});
      expect(reuse.status).toBe(401);
    });

    it('GET /api/v1/auth/admin/me works with the admin access token', async () => {
      const login = await loginAdmin();
      const res = await request(app)
        .get('/api/v1/auth/admin/me')
        .set('Authorization', `Bearer ${login.body.data.accessToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('RBAC on admin endpoints', () => {
    it('rejects anonymous requests with 401', async () => {
      const res = await request(app).get('/api/v1/admin/overview');
      expect(res.status).toBe(401);
    });

    it('rejects a driver token with 403', async () => {
      const guest = await request(app).post('/api/v1/auth/guest').send({ deviceId: 'contract-device-0001' });
      expect(guest.status).toBeLessThan(300);
      const res = await request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', `Bearer ${guest.body.data.accessToken}`);
      expect(res.status).toBe(403);
    });

    it('allows a super admin', async () => {
      const login = await loginAdmin();
      const res = await request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', `Bearer ${login.body.data.accessToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('Website payments (public website)', () => {
    it('POST /api/v1/website/payments/create-order validates input (400, not 404)', async () => {
      const res = await request(app).post('/api/v1/website/payments/create-order').set('Origin', WEBSITE_ORIGIN).send({});
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('creates an order and verifies the Razorpay signature server-side', async () => {
      const order = await request(app)
        .post('/api/v1/website/payments/create-order')
        .set('Origin', WEBSITE_ORIGIN)
        .send({
          planCode: 'monthly_199',
          customerName: 'Contract Buyer',
          customerEmail: 'buyer@rideassist.test',
          customerPhone: '+919876500001',
          idempotencyKey: 'contract-idem-key-0001',
        });
      expect(order.status).toBeLessThan(300);
      const { orderId, razorpayKeyId, amountPaise } = order.body.data;
      expect(orderId).toMatch(/^order_/);
      expect(amountPaise).toBe(19900);
      expect(typeof razorpayKeyId).toBe('string');
      // The key secret must never reach the browser
      expect(JSON.stringify(order.body)).not.toContain(getRazorpayKeySecret());

      const forged = await request(app)
        .post('/api/v1/website/payments/verify')
        .send({ razorpayOrderId: orderId, razorpayPaymentId: 'pay_CONTRACT0001', razorpaySignature: 'f'.repeat(64) });
      expect(forged.status).toBeGreaterThanOrEqual(400);
      expect(forged.status).toBeLessThan(500);

      const signature = computeRazorpayOrderSignature(orderId, 'pay_CONTRACT0001', getRazorpayKeySecret());
      const verified = await request(app)
        .post('/api/v1/website/payments/verify')
        .send({ razorpayOrderId: orderId, razorpayPaymentId: 'pay_CONTRACT0001', razorpaySignature: signature });
      expect(verified.status).toBe(200);
      expect(verified.body.data.couponCode).toMatch(/^\d{6}$/);
    });

    it('rejects unauthenticated in-app payment order requests with 401', async () => {
      const res = await request(app).post('/api/v1/payments/create-order').send({ planCode: 'monthly_199' });
      expect(res.status).toBe(401);
    });
  });

  describe('Unknown and unprefixed endpoints', () => {
    it.each([
      ['POST', '/auth/admin-login'],
      ['POST', '/auth/refresh'],
      ['POST', '/website/payments/create-order'],
      ['GET', '/api/v1/does-not-exist'],
    ])('%s %s returns a JSON 404 NOT_FOUND', async (method, path) => {
      const res = method === 'GET' ? await request(app).get(path) : await request(app).post(path).send({});
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Requested endpoint does not exist.' },
      });
    });
  });

  describe('CORS for the deployed frontends', () => {
    it.each([ADMIN_ORIGIN, WEBSITE_ORIGIN])('allows %s with credentials', async (origin) => {
      const res = await request(app)
        .options('/api/v1/auth/admin-login')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type,authorization');
      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('denies an unknown origin', async () => {
      const res = await request(app)
        .options('/api/v1/auth/admin-login')
        .set('Origin', 'https://evil.example.com')
        .set('Access-Control-Request-Method', 'POST');
      expect(res.status).toBe(403);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});
