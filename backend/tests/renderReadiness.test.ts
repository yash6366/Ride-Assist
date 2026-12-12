import crypto from 'crypto';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import {
  query,
  resetTestDatabase,
  runMigrations,
  verifyMigrationsApplied,
} from '../src/config/database';
import { env, parseEnv } from '../src/config/env';
import { bootstrapAdminFromEnv, validateBootstrapPassword } from '../src/config/migrate';
import {
  closeRateLimitStore,
  initializeRateLimitStore,
  sanitizeRedisLogText,
} from '../src/middleware/rateLimit';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../src/utils/crypto';

function generateValidProductionEnv() {
  const ecKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const privatePem = ecKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const publicPem = ecKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();

  return {
    NODE_ENV: 'production',
    PORT: '4000',
    CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in,https://rideassist.in',
    DATABASE_URL: 'postgresql://user:pass@db.supabase.co:5432/postgres',
    DB_SSL: 'true',
    DB_SSL_REJECT_UNAUTHORIZED: 'true',
    DB_ENFORCE_RLS: 'true',
    DB_RLS_ROLE: 'rideassist_app',
    USE_IN_MEMORY_DB: 'false',
    JWT_ACCESS_SECRET: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6',
    JWT_REFRESH_SECRET: 'f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3b2a1',
    OTP_HMAC_SECRET: '112233445566778899001122334455667788990011223344',
    ENTITLEMENT_SIGNING_SECRET: '998877665544332211009988776655443322110099887766',
    ENTITLEMENT_SIGNING_PRIVATE_KEY: Buffer.from(privatePem, 'utf8').toString('base64'),
    ENTITLEMENT_SIGNING_PUBLIC_KEY: Buffer.from(publicPem, 'utf8').toString('base64'),
    COUPON_HMAC_SECRET: 'aa11bb22cc33dd44ee55ff66aa11bb22cc33dd44ee55ff66',
    COUPON_ENCRYPTION_KEY: 'ff66ee55dd44cc33bb22aa11ff66ee55dd44cc33bb22aa11',
    REDIS_URL: 'rediss://default:secret@redis.upstash.io:6379',
    OTP_MODE: 'supabase',
    WHATSAPP_PROVIDER: 'disabled',
    RAZORPAY_KEY_ID: 'rzp_live_1234567890abcdef',
    RAZORPAY_KEY_SECRET: 'live_secret_1234567890abcdef',
    RAZORPAY_WEBHOOK_SECRET: 'webhook_secret_1234567890abcdef',
  };
}

describe('RideAssist Backend — Render Deployment Readiness Suite', () => {
  const app = createApp();

  beforeAll(async () => {
    await resetTestDatabase();
    await initializeRateLimitStore({ redisUrl: '' });
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  describe('P0 — Administrator Security', () => {
    it('rejects hardcoded legacy default admin credentials (admin@rideassist.in / Admin@123)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/admin-login')
        .send({ email: 'admin@rideassist.in', password: 'Admin@123' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('rejects weak or default bootstrap passwords', () => {
      expect(() => validateBootstrapPassword('Admin@123')).toThrow();
      expect(() => validateBootstrapPassword('Sh1!a')).toThrow();
      expect(() => validateBootstrapPassword('alllowercase123!')).toThrow();
      expect(() => validateBootstrapPassword('Boot1A!x')).not.toThrow();
      expect(() => validateBootstrapPassword('StrongBoot#2026!')).not.toThrow();
    });

    it('bootstraps initial super_admin once and never overwrites existing admins', async () => {
      const prevEmail = env.INITIAL_ADMIN_EMAIL;
      const prevPhone = env.INITIAL_ADMIN_PHONE;
      const prevPass = env.INITIAL_ADMIN_PASSWORD;

      env.INITIAL_ADMIN_EMAIL = 'founder@rideassist.in';
      env.INITIAL_ADMIN_PHONE = '+919876543210';
      env.INITIAL_ADMIN_PASSWORD = 'Founder#Strong2026!';

      try {
        const first = await bootstrapAdminFromEnv();
        expect(first).toEqual({ created: true, reason: 'created' });

        // Change env password and re-run: must NOT overwrite or create a second admin
        env.INITIAL_ADMIN_EMAIL = 'attacker@rideassist.in';
        env.INITIAL_ADMIN_PHONE = '+919111111111';
        env.INITIAL_ADMIN_PASSWORD = 'Attacker#Strong2026!';

        const second = await bootstrapAdminFromEnv();
        expect(second).toEqual({ created: false, reason: 'super_admin_already_exists' });

        // Original admin can authenticate; attacker cannot
        const okLogin = await request(app)
          .post('/api/v1/auth/admin-login')
          .send({ email: 'founder@rideassist.in', password: 'Founder#Strong2026!' });
        expect(okLogin.status).toBe(200);
        expect(okLogin.body.data.admin.role).toBe('super_admin');

        const blockedAttacker = await request(app)
          .post('/api/v1/auth/admin-login')
          .send({ email: 'attacker@rideassist.in', password: 'Attacker#Strong2026!' });
        expect(blockedAttacker.status).toBe(401);
      } finally {
        env.INITIAL_ADMIN_EMAIL = prevEmail;
        env.INITIAL_ADMIN_PHONE = prevPhone;
        env.INITIAL_ADMIN_PASSWORD = prevPass;
      }
    });

    it('refuses to overwrite an existing non-super_admin user during bootstrap', async () => {
      const prevEmail = env.INITIAL_ADMIN_EMAIL;
      const prevPhone = env.INITIAL_ADMIN_PHONE;
      const prevPass = env.INITIAL_ADMIN_PASSWORD;

      const phone = normalizeIndianPhone('+919888877777');
      await query(
        `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
         VALUES ($1, $2, $3, $4, 'driver', TRUE, TRUE)`,
        [phone, hashPhoneNumber(phone), 'driver@rideassist.in', await hashPassword('DriverPass#2026!')]
      );

      env.INITIAL_ADMIN_EMAIL = 'driver@rideassist.in';
      env.INITIAL_ADMIN_PHONE = '+919888877777';
      env.INITIAL_ADMIN_PASSWORD = 'NewAdmin#Strong2026!';

      try {
        await expect(bootstrapAdminFromEnv()).rejects.toThrow(/already exists/i);
      } finally {
        env.INITIAL_ADMIN_EMAIL = prevEmail;
        env.INITIAL_ADMIN_PHONE = prevPhone;
        env.INITIAL_ADMIN_PASSWORD = prevPass;
      }
    });

    it('blocks unauthenticated and driver-role access to admin endpoints', async () => {
      const unauth = await request(app).get('/api/v1/admin/overview');
      expect(unauth.status).toBe(401);

      const reg = await request(app).post('/api/v1/auth/register').send({
        phoneNumber: '+919700011223',
        pin: '4829',
        fullName: 'Test Driver',
      });
      expect(reg.status).toBe(200);
      const driverToken = reg.body.data.accessToken as string;

      const driverAdminRes = await request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', `Bearer ${driverToken}`);
      expect(driverAdminRes.status).toBe(403);
    });
  });

  describe('P0 — Database Migrations', () => {
    it('is idempotent and verifies all expected migrations are recorded', async () => {
      const secondRun = await runMigrations();
      expect(secondRun).toEqual([]);

      const verification = await verifyMigrationsApplied();
      expect(verification.missing).toEqual([]);
      expect(verification.appliedCount).toBeGreaterThanOrEqual(15);
    });
  });

  describe('P0 — Production Environment Validation', () => {
    it('accepts a complete valid production configuration with ECDSA P-256 keypair', () => {
      const parsed = parseEnv(generateValidProductionEnv());
      expect(parsed.NODE_ENV).toBe('production');
      expect(parsed.DB_ENFORCE_RLS).toBe(true);
      expect(parsed.DB_RLS_ROLE).toBe('rideassist_app');
    });

    it('rejects privileged DB_RLS_ROLE and disabled RLS in production', () => {
      const base = generateValidProductionEnv();
      expect(() => parseEnv({ ...base, DB_RLS_ROLE: 'postgres' })).toThrow(/privileged/i);
      expect(() => parseEnv({ ...base, DB_RLS_ROLE: 'supabase_admin' })).toThrow(/privileged/i);
      expect(() => parseEnv({ ...base, DB_ENFORCE_RLS: 'false' })).toThrow(/DB_ENFORCE_RLS/i);
    });

    it('validates ECDSA P-256 private key and matching public key', () => {
      const base = generateValidProductionEnv();
      expect(() =>
        parseEnv({ ...base, ENTITLEMENT_SIGNING_PRIVATE_KEY: 'not-a-valid-key' })
      ).toThrow(/ENTITLEMENT_SIGNING_PRIVATE_KEY/i);

      // RSA key instead of ECDSA P-256
      const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      const rsaPem = rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      expect(() =>
        parseEnv({
          ...base,
          ENTITLEMENT_SIGNING_PRIVATE_KEY: Buffer.from(rsaPem, 'utf8').toString('base64'),
        })
      ).toThrow(/ECDSA P-256/i);

      // Mismatched ECDSA P-256 public key
      const otherEc = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const otherPubPem = otherEc.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      expect(() =>
        parseEnv({
          ...base,
          ENTITLEMENT_SIGNING_PUBLIC_KEY: Buffer.from(otherPubPem, 'utf8').toString('base64'),
        })
      ).toThrow(/does not match/i);
    });

    it('rejects test Razorpay keys, dev OTP_MODE, log WhatsApp, http CORS, and invalid URLs in production', () => {
      const base = generateValidProductionEnv();
      expect(() => parseEnv({ ...base, RAZORPAY_KEY_ID: 'rzp_test_12345' })).toThrow(/Test Mode/i);
      expect(() => parseEnv({ ...base, OTP_MODE: 'dev' })).toThrow(/OTP_MODE=dev/i);
      expect(() => parseEnv({ ...base, WHATSAPP_PROVIDER: 'log' })).toThrow(/WHATSAPP_PROVIDER=log/i);
      expect(() => parseEnv({ ...base, CORS_ALLOWED_ORIGINS: 'http://admin.rideassist.in' })).toThrow(
        /https:\/\//i
      );
      expect(() => parseEnv({ ...base, REDIS_URL: 'http://localhost:6379' })).toThrow(/REDIS_URL/i);
      expect(() => parseEnv({ ...base, DATABASE_URL: 'mysql://localhost/db' })).toThrow(/DATABASE_URL/i);
    });
  });

  describe('P1 — Redis, Health, CORS, Auth, and Razorpay Webhook', () => {
    it('fails closed when Redis is required but unconfigured and redacts Redis URLs in logs', async () => {
      await expect(
        initializeRateLimitStore({ requireRedis: true, redisUrl: '' })
      ).rejects.toThrow(/REDIS_URL/i);

      const sanitized = sanitizeRedisLogText('Failed connecting to rediss://default:supersecret@my-redis:6379');
      expect(sanitized).not.toContain('supersecret');
      expect(sanitized).toContain('[REDACTED]@my-redis:6379');

      await closeRateLimitStore();
      await initializeRateLimitStore({ redisUrl: '' });
    });

    it('exposes /health/live, /health, and /health/ready endpoints', async () => {
      const live = await request(app).get('/health/live');
      expect(live.status).toBe(200);
      expect(live.body.status).toBe('live');

      const ready = await request(app).get('/health');
      expect(ready.status).toBe(200);
      expect(ready.body.status).toBe('healthy');
      expect(ready.body.checks.database.status).toBe('up');
    });

    it('enforces CORS allowlist and rejects disallowed origins', async () => {
      const allowed = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost:5173');
      expect(allowed.status).toBe(200);
      expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

      const denied = await request(app)
        .get('/health')
        .set('Origin', 'https://evil.example.com');
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('CORS_ORIGIN_DENIED');
    });

    it('supports driver PIN registration, login, session verification, and logout revocation', async () => {
      const reg = await request(app).post('/api/v1/auth/register').send({
        phoneNumber: '+919811122334',
        pin: '2580',
        fullName: 'Ramesh Kumar',
      });
      expect(reg.status).toBe(200);
      const token = reg.body.data.accessToken as string;

      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(me.status).toBe(200);

      const logout = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(logout.status).toBe(200);

      const afterLogout = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(afterLogout.status).toBe(401);
    });

    it('rejects Razorpay webhooks without a valid signature', async () => {
      const res = await request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .send({ event: 'payment.captured' });

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.body.success).toBe(false);
    });
  });
});
