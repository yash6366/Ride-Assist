/**
 * Real-PostgreSQL verification (pg-mem ignores ROLLBACK, so transaction persistence cannot be proven in vitest).
 *
 * Creates a throwaway database next to DATABASE_URL's, runs every migration (incl. 028) with RLS enforced,
 * exercises the paths whose correctness depends on real COMMIT/ROLLBACK, then drops the database.
 *
 *   VERIFY_PG_ADMIN_URL=postgresql://user:pass@localhost:5432/postgres npx tsx scripts/verifyRealPostgres.ts
 * (or omit VERIFY_PG_ADMIN_URL to derive it from DATABASE_URL in backend/.env). Exit code 1 on any failure.
 */
import dotenv from 'dotenv';
import { Client } from 'pg';

dotenv.config();

const DB_NAME = `rideassist_verify_${Date.now()}`;
const results: { name: string; ok: boolean; detail: string }[] = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

function withDatabase(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

async function main() {
  const base = process.env.VERIFY_PG_ADMIN_URL || process.env.DATABASE_URL;
  if (!base) throw new Error('Set VERIFY_PG_ADMIN_URL or DATABASE_URL.');
  const adminUrl = withDatabase(base, 'postgres');
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  const ver = await admin.query<{ server_version: string }>('SHOW server_version');
  console.log(`PostgreSQL ${ver.rows[0].server_version}; throwaway database ${DB_NAME}`);
  await admin.query(`CREATE DATABASE ${DB_NAME}`);

  // Production-like settings; must be set before the app modules read env.
  Object.assign(process.env, {
    NODE_ENV: 'development',
    USE_IN_MEMORY_DB: 'false',
    DATABASE_URL: withDatabase(base, DB_NAME),
    DB_SSL: 'false',
    DB_ENFORCE_RLS: 'true',
    REDIS_URL: '',
    TRIAL_GRANTS_PER_NETWORK_PER_DAY: '2',
    COUPON_MAX_FAILED_ATTEMPTS: '5',
    COUPON_LOCKOUT_MINUTES: '60',
    WHATSAPP_PROVIDER: 'log',
  });

  try {
    const db = await import('../src/config/database');
    const { initializeRateLimitStore } = await import('../src/middleware/rateLimit');
    const { createApp } = await import('../src/app');
    const request = (await import('supertest')).default;

    // ---- migrations ----
    const applied = await db.runMigrations();
    check('all migrations apply on real PostgreSQL', applied.includes('028_phase2_detection_and_abuse_hardening.sql'), `${applied.length} applied`);
    const again = await db.runMigrations();
    check('migrations are idempotent (second run applies nothing)', again.length === 0, `${again.length} applied`);
    const cols = await db.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE (table_name, column_name) IN (('ride_preferences','max_pickup_distance_km'),('payment_transactions','order_access_token_hash'),
         ('trial_redemptions','network_hash'),('users','coupon_failed_attempts'),('users','coupon_locked_until'))`,
      [],
      { role: 'system_auth' }
    );
    check('migration 028 columns exist', cols.rows.length === 5, cols.rows.map((r) => `${r.table_name}.${r.column_name}`).join(', '));
    let checkRejected = false;
    try {
      await db.query(`UPDATE ride_preferences SET max_pickup_distance_km = 99 WHERE false`, [], { role: 'system_auth' });
      await db.withTransaction(async (c) => {
        await c.query(`CREATE TEMP TABLE t_chk (v NUMERIC(5,2) CHECK (v IS NULL OR (v >= 0.1 AND v <= 50)))`);
        await c.query(`INSERT INTO t_chk VALUES (99)`);
      }, { role: 'system_auth' });
    } catch {
      checkRejected = true;
    }
    const constraint = await db.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'ride_preferences'::regclass AND pg_get_constraintdef(oid) ILIKE '%max_pickup_distance_km%'`,
      [],
      { role: 'system_auth' }
    );
    check('max_pickup_distance_km CHECK constraint present', constraint.rows.length === 1 && checkRejected, constraint.rows[0]?.def ?? 'missing');

    // ---- commit vs rollback semantics ----
    await db.query(`CREATE TABLE IF NOT EXISTS verify_tx (id TEXT PRIMARY KEY)`, [], { role: 'system_auth' });
    await db.withTransaction(async (c) => {
      await c.query(`INSERT INTO verify_tx VALUES ('plain')`);
      throw new Error('plain failure');
    }, { role: 'system_auth' }).catch(() => undefined);
    await db.withTransaction(async (c) => {
      await c.query(`INSERT INTO verify_tx VALUES ('ctt')`);
      throw db.commitThenThrow(new Error('recorded failure'));
    }, { role: 'system_auth' }).catch(() => undefined);
    const rows = await db.query<{ id: string }>(`SELECT id FROM verify_tx ORDER BY id`, [], { role: 'system_auth' });
    const ids = rows.rows.map((r) => r.id);
    check('plain throw ROLLS BACK on real PostgreSQL', !ids.includes('plain'), ids.join(',') || 'none');
    check('commitThenThrow COMMITS then rethrows', ids.includes('ctt'));

    await initializeRateLimitStore({ redisUrl: '', overrides: { authMax: 1000, globalMax: 10000, couponMax: 100 } });
    const app = createApp();

    // ---- activation-code lockout persists across real ROLLBACK ----
    const reg = await request(app).post('/api/v1/auth/register').set('X-Forwarded-For', '198.51.100.20').send({ phoneNumber: '9876598765', pin: '1357' });
    check('driver registration', reg.status === 200, `HTTP ${reg.status}`);
    const token = reg.body.data?.accessToken as string;
    const userId = reg.body.data?.user?.id as string;
    const statuses: number[] = [];
    for (const code of ['111111', '222222', '333333', '444444', '555555', '666666']) {
      const r = await request(app).post('/api/v1/subscriptions/redeem-coupon').set('Authorization', `Bearer ${token}`).send({ couponCode: code });
      statuses.push(r.status);
    }
    check('5 wrong codes -> 400, 6th -> 429 locked', JSON.stringify(statuses) === JSON.stringify([400, 400, 400, 400, 400, 429]), statuses.join(','));
    const lock = await db.query<{ coupon_failed_attempts: number; coupon_locked_until: Date | null }>(
      `SELECT coupon_failed_attempts, coupon_locked_until FROM users WHERE id = $1`,
      [userId],
      { role: 'system_auth' }
    );
    check(
      'failed-attempt counter and lock persisted (committed) in users row',
      Number(lock.rows[0]?.coupon_failed_attempts) === 5 && lock.rows[0]?.coupon_locked_until !== null,
      `attempts=${lock.rows[0]?.coupon_failed_attempts}, locked_until=${lock.rows[0]?.coupon_locked_until ? 'set' : 'null'}`
    );

    // ---- per-network trial quota ----
    const trials: boolean[] = [];
    for (let i = 0; i < 3; i += 1) {
      const g = await request(app).post('/api/v1/auth/guest').set('X-Forwarded-For', '203.0.113.77').send({ deviceId: `verify-device-${Date.now()}-${i}` });
      trials.push(Boolean(g.body.data?.trialGranted));
    }
    check('per-network trial cap (2/day) on real PostgreSQL', JSON.stringify(trials) === '[true,true,false]', trials.join(','));

    // ---- extended session: 8 h of 10-minute keep-alives (48 refresh + subscription cycles) ----
    const g = await request(app).post('/api/v1/auth/guest').set('X-Forwarded-For', '192.0.2.99').send({ deviceId: `verify-long-${Date.now()}` });
    let access = g.body.data.accessToken as string;
    let refresh = g.body.data.refreshToken as string;
    const firstRefresh = refresh;
    let cyclesOk = 0;
    let lastLeaseId = '';
    let distinctLeases = 0;
    for (let i = 0; i < 48; i += 1) {
      const sub = await request(app).get('/api/v1/subscriptions/current').set('Authorization', `Bearer ${access}`);
      const lease = sub.body.data?.entitlement;
      if (sub.status === 200 && lease?.hasAccess && lease.remainingSeconds > 0) cyclesOk += 1;
      if (lease?.leaseId && lease.leaseId !== lastLeaseId) {
        distinctLeases += 1;
        lastLeaseId = lease.leaseId;
      }
      const r = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: refresh });
      if (r.status !== 200) break;
      access = r.body.data.accessToken;
      refresh = r.body.data.refreshToken;
    }
    check('48 keep-alive cycles: every lease valid, every refresh rotates', cyclesOk === 48, `${cyclesOk}/48 ok, ${distinctLeases} fresh leases`);
    const reuse = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: firstRefresh });
    check('reused (rotated-out) refresh token rejected', reuse.status === 401, `HTTP ${reuse.status}`);
    const afterReuse = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: refresh });
    check('reuse detection revoked the session family (persisted despite error)', afterReuse.status === 401, `HTTP ${afterReuse.status}`);

    await db.closeDatabasePool();
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`).catch((e) => console.log(`cleanup: ${e.message}`));
    await admin.end();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error('VERIFY ERROR:', e instanceof Error ? e.message : e);
  process.exit(1);
});
