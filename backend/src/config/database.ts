import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { env } from './env';
import { DbRlsContext, getDbContext } from './requestContext';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../utils/crypto';
import { logger } from '../utils/logger';

export interface QueryExecutor {
  query: <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ) => Promise<QueryResult<T>>;
}

let pool: Pool | null = null;
let ready = false;

export function isUsingInMemoryDb(): boolean {
  return env.NODE_ENV === 'test' || env.USE_IN_MEMORY_DB;
}

async function createPool(): Promise<Pool> {
  if (isUsingInMemoryDb()) {
    const { newDb, DataType } = await import('pg-mem');
    const mem = newDb({ autoCreateForeignKeyIndices: true });
    mem.public.registerFunction({
      name: 'gen_random_uuid',
      returns: DataType.uuid,
      implementation: () => crypto.randomUUID(),
      impure: true,
    });
    const pgAdapter = mem.adapters.createPg();
    const MemPool = pgAdapter.Pool as unknown as typeof Pool;
    logger.info('Initialized hermetic PostgreSQL pg-mem engine for test mode');
    return new MemPool();
  }

  const realPool = new Pool({
    connectionString: env.DATABASE_URL,
    ssl: env.DB_SSL ? { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED } : undefined,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  realPool.on('error', (err) => {
    logger.error('PostgreSQL pool error', { error: err.message });
  });

  return realPool;
}

export async function getPool(): Promise<Pool> {
  if (!pool) {
    pool = await createPool();
  }
  return pool;
}

export async function applyTransactionRlsContext(
  client: QueryExecutor,
  explicitCtx?: DbRlsContext
): Promise<void> {
  if (isUsingInMemoryDb()) return;
  const ctx = explicitCtx ?? getDbContext();
  if (!ctx && !env.DB_ENFORCE_RLS) return;

  if (env.DB_ENFORCE_RLS && /^[a-z_][a-z0-9_]*$/i.test(env.DB_RLS_ROLE)) {
    await client.query(`SET LOCAL ROLE ${env.DB_RLS_ROLE}`);
  }
  await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [ctx?.userId ?? '']);
  await client.query(`SELECT set_config('app.current_user_role', $1, true)`, [ctx?.role ?? 'anonymous']);
}

export async function withTransaction<T>(
  fn: (client: QueryExecutor) => Promise<T>,
  rlsCtx?: DbRlsContext
): Promise<T> {
  const p = await getPool();
  const client: PoolClient = await p.connect();
  try {
    await client.query('BEGIN');
    await applyTransactionRlsContext(client, rlsCtx);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
  rlsCtx?: DbRlsContext
): Promise<QueryResult<T>> {
  const ctx = rlsCtx ?? getDbContext();
  if (!isUsingInMemoryDb() && (ctx || env.DB_ENFORCE_RLS)) {
    return withTransaction((client) => client.query<T>(text, params), ctx);
  }
  const p = await getPool();
  return p.query<T>(text, params);
}

function adaptSchemaSqlForPgMem(sql: string): string {
  // Strip pgcrypto extension & PL/pgSQL trigger definitions (unsupported by pg-mem, executed verbatim on PostgreSQL/Supabase)
  const triggerMarker = '-- Updated-at trigger function';
  const idx = sql.indexOf(triggerMarker);
  const body = idx >= 0 ? sql.slice(0, idx) : sql;
  return body
    .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/gi, '')
    .replace(/CREATE UNIQUE INDEX IF NOT EXISTS uq_users_active_email[\s\S]*?;/gi, '');
}

export async function runMigrations(): Promise<string[]> {
  const p = await getPool();
  const migrationsDir = path.resolve(__dirname, '../../migrations');
  const inMem = isUsingInMemoryDb();

  const migrationFiles = inMem
    ? [
        '001_initial_schema.sql',
        '003_seed_data.sql',
        '004_phase2_indexes_and_constraints.sql',
        '005_home_fare_location_vehicles.sql',
        '007_p0_security_and_rls_hardening.sql',
        '010_phase1_porter_and_defaults.sql',
        '011_phase2_payment_audit.sql',
        '013_phase3_smart_opportunities.sql',
        '015_phase4_platform_workflow_and_alerts.sql',
        '017_pin_auth.sql',
        '018_guest_device_auth.sql',
        '019_coupon_subscriptions.sql',
        '021_public_support_requests.sql',
        '023_coupon_whatsapp_notifications.sql',
        '025_admin_test_coupons_inmemory_compat.sql',
        '025_admin_test_coupons.sql',
      ]
    : [
        '001_initial_schema.sql',
        '002_rls_policies.sql',
        '003_seed_data.sql',
        '004_phase2_indexes_and_constraints.sql',
        '005_home_fare_location_vehicles.sql',
        '006_rls_driver_vehicles.sql',
        '007_p0_security_and_rls_hardening.sql',
        '008_p0_rls_hardening.sql',
        '009_p0_rls_role_grant.sql',
        '010_phase1_porter_and_defaults.sql',
        '011_phase2_payment_audit.sql',
        '012_phase2_rls_payment_audit.sql',
        '013_phase3_smart_opportunities.sql',
        '014_phase3_rls_smart_opportunities.sql',
        '015_phase4_platform_workflow_and_alerts.sql',
        '016_phase4_rls_and_retention.sql',
        '017_pin_auth.sql',
        '018_guest_device_auth.sql',
        '019_coupon_subscriptions.sql',
        '020_rls_coupon_subscriptions.sql',
        '021_public_support_requests.sql',
        '022_rls_public_support_requests.sql',
        '023_coupon_whatsapp_notifications.sql',
        '024_rls_coupon_whatsapp_notifications.sql',
        '025_admin_test_coupons.sql',
      ];

  // Query existing schema_migrations if the table has already been created by 001_initial_schema.sql
  let alreadyApplied = new Set<string>();
  try {
    const appliedRes = await p.query<{ version: string }>('SELECT version FROM schema_migrations');
    alreadyApplied = new Set(appliedRes.rows.map((r) => r.version));
  } catch {
    // Fresh database: 001_initial_schema.sql will create schema_migrations
    alreadyApplied = new Set<string>();
  }

  const applied: string[] = [];

  for (const file of migrationFiles) {
    if (alreadyApplied.has(file)) {
      continue;
    }
    const fullPath = path.join(migrationsDir, file);
    let sql = fs.readFileSync(fullPath, 'utf8');
    if (inMem) {
      sql = adaptSchemaSqlForPgMem(sql);
    }
    await p.query(sql);
    await p.query(
      `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
      [file]
    );
    applied.push(file);
    logger.info('Applied database migration', { version: file });
  }

  ready = true;
  return applied;
}

export const DEFAULT_ADMIN_EMAIL = 'admin@rideassist.in';
export const DEFAULT_ADMIN_PHONE = '+919999999999';
export const DEFAULT_ADMIN_PASSWORD = 'Admin@123';

export async function ensureDefaultAdminAccount(): Promise<void> {
  const normalizedPhone = normalizeIndianPhone(DEFAULT_ADMIN_PHONE);
  const phoneHash = hashPhoneNumber(normalizedPhone);
  const email = DEFAULT_ADMIN_EMAIL;
  const passwordHash = await hashPassword(DEFAULT_ADMIN_PASSWORD);

  const existing = await query<{ id: string }>(
    `SELECT id FROM users WHERE (LOWER(email) = $1 OR phone_number = $2) AND deleted_at IS NULL LIMIT 1`,
    [email, normalizedPhone],
    { role: 'system_auth' }
  );

  if (existing.rows.length > 0) {
    await query(
      `UPDATE users
       SET email = $1,
           password_hash = $2,
           role = 'super_admin',
           is_phone_verified = TRUE,
           is_active = TRUE,
           admin_failed_login_attempts = 0,
           admin_locked_until = NULL,
           updated_at = NOW()
       WHERE id = $3`,
      [email, passwordHash, existing.rows[0].id],
      { role: 'system_auth' }
    );
    return;
  }

  await query(
    `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
     VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
    [normalizedPhone, phoneHash, email, passwordHash],
    { role: 'system_auth' }
  );
  logger.info('Bootstrapped default super_admin account', { email });
}

export async function ensureDatabaseReady(): Promise<void> {
  if (ready) return;
  if (isUsingInMemoryDb()) {
    await runMigrations();
    if (env.INITIAL_ADMIN_EMAIL && env.INITIAL_ADMIN_PHONE && env.INITIAL_ADMIN_PASSWORD) {
      const normalizedPhone = normalizeIndianPhone(env.INITIAL_ADMIN_PHONE);
      const phoneHash = hashPhoneNumber(normalizedPhone);
      const email = env.INITIAL_ADMIN_EMAIL.trim().toLowerCase();
      const existing = await query<{ id: string }>(
        `SELECT id FROM users WHERE (LOWER(email) = $1 OR phone_number = $2) AND deleted_at IS NULL LIMIT 1`,
        [email, normalizedPhone]
      );
      if (existing.rows.length === 0) {
        const passwordHash = await hashPassword(env.INITIAL_ADMIN_PASSWORD);
        await query(
          `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
           VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
          [normalizedPhone, phoneHash, email, passwordHash]
        );
        logger.info('Bootstrapped initial super_admin account for in-memory dev server', { email });
      }
    }
  } else {
    const p = await getPool();
    await p.query('SELECT 1');
    try {
      await ensureDefaultAdminAccount();
    } catch (err) {
      logger.warn('Skipped default admin bootstrap during startup', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    ready = true;
  }
}

export async function resetTestDatabase(): Promise<void> {
  if (!isUsingInMemoryDb()) {
    throw new Error('resetTestDatabase may only be called in test/in-memory mode.');
  }
  if (pool) {
    await pool.end().catch(() => undefined);
  }
  pool = null;
  ready = false;
  await runMigrations();
}
