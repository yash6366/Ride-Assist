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
    statement_timeout: 30000,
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

  if (env.DB_ENFORCE_RLS) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(env.DB_RLS_ROLE)) {
      throw new Error(`Invalid DB_RLS_ROLE identifier: ${env.DB_RLS_ROLE}`);
    }
    await client.query(`SET LOCAL ROLE ${env.DB_RLS_ROLE}`);
  }
  await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [ctx?.userId ?? '']);
  await client.query(`SELECT set_config('app.current_user_role', $1, true)`, [ctx?.role ?? 'anonymous']);
}

/**
 * Wrap an error thrown inside withTransaction to COMMIT the work done so far before re-throwing the inner
 * error. Needed for security bookkeeping that must persist even though the request fails (failed-PIN
 * counters, revoking a token family on refresh-token replay). A plain throw would ROLLBACK those writes.
 */
export class CommitThenThrow extends Error {
  constructor(public readonly inner: Error) {
    super(inner.message);
    this.name = 'CommitThenThrow';
  }
}

export function commitThenThrow(inner: Error): CommitThenThrow {
  return new CommitThenThrow(inner);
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
    if (err instanceof CommitThenThrow) {
      await client.query('COMMIT');
      throw err.inner;
    }
    await client.query('ROLLBACK').catch(() => undefined);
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
    .replace(/-- pg-mem:skip-begin[\s\S]*?-- pg-mem:skip-end/g, '')
    .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/gi, '')
    .replace(/CREATE UNIQUE INDEX IF NOT EXISTS uq_users_active_email[\s\S]*?;/gi, '');
}

const MIGRATION_ADVISORY_LOCK_KEY = 74829104;

export const EXPECTED_IN_MEMORY_MIGRATIONS = [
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
  '026_audit_hardening_indexes.sql',
  '028_phase2_detection_and_abuse_hardening.sql',
  '029_smart_match_and_authorized_acceptance.sql',
  '030_remove_smart_opportunity_scoring.sql',
] as const;

export const EXPECTED_POSTGRES_MIGRATIONS = [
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
  '026_audit_hardening_indexes.sql',
  '027_rls_audit_hardening.sql',
  '028_phase2_detection_and_abuse_hardening.sql',
  '029_smart_match_and_authorized_acceptance.sql',
  '030_remove_smart_opportunity_scoring.sql',
] as const;

export async function runMigrations(): Promise<string[]> {
  const p = await getPool();
  const migrationsDir = path.resolve(__dirname, '../../migrations');
  const inMem = isUsingInMemoryDb();
  const migrationFiles = inMem ? EXPECTED_IN_MEMORY_MIGRATIONS : EXPECTED_POSTGRES_MIGRATIONS;

  if (inMem) {
    let alreadyApplied = new Set<string>();
    try {
      const appliedRes = await p.query<{ version: string }>('SELECT version FROM schema_migrations');
      alreadyApplied = new Set(appliedRes.rows.map((r) => r.version));
    } catch {
      alreadyApplied = new Set<string>();
    }

    const applied: string[] = [];
    for (const file of migrationFiles) {
      if (alreadyApplied.has(file)) {
        continue;
      }
      const fullPath = path.join(migrationsDir, file);
      const sql = adaptSchemaSqlForPgMem(fs.readFileSync(fullPath, 'utf8'));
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

  // Real PostgreSQL: serialize migration execution across replicas/deployments via advisory lock
  const client = await p.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);

    let alreadyApplied = new Set<string>();
    try {
      const appliedRes = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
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
      const sql = fs.readFileSync(fullPath, 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
          [file]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      }
      applied.push(file);
      logger.info('Applied database migration', { version: file });
    }

    ready = true;
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}

export async function verifyMigrationsApplied(): Promise<{ appliedCount: number; missing: string[] }> {
  const p = await getPool();
  const expected = isUsingInMemoryDb() ? EXPECTED_IN_MEMORY_MIGRATIONS : EXPECTED_POSTGRES_MIGRATIONS;
  const appliedRes = await p.query<{ version: string }>('SELECT version FROM schema_migrations');
  const appliedSet = new Set(appliedRes.rows.map((r) => r.version));
  const missing = expected.filter((file) => !appliedSet.has(file));
  return { appliedCount: appliedSet.size, missing };
}

export async function verifyRlsRoleConfiguration(): Promise<void> {
  if (isUsingInMemoryDb() || !env.DB_ENFORCE_RLS) return;
  const p = await getPool();
  const res = await p.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
    `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1 LIMIT 1`,
    [env.DB_RLS_ROLE]
  );
  if (res.rows.length === 0) {
    throw new Error(`Configured DB_RLS_ROLE "${env.DB_RLS_ROLE}" does not exist in PostgreSQL.`);
  }
  const roleRow = res.rows[0];
  if (roleRow.rolsuper || roleRow.rolbypassrls) {
    throw new Error(
      `Configured DB_RLS_ROLE "${env.DB_RLS_ROLE}" must not have SUPERUSER or BYPASSRLS privileges.`
    );
  }
}

export async function ensureDatabaseReady(): Promise<void> {
  if (ready) return;
  if (isUsingInMemoryDb()) {
    await runMigrations();
    if (env.INITIAL_ADMIN_EMAIL && env.INITIAL_ADMIN_PHONE && env.INITIAL_ADMIN_PASSWORD) {
      const normalizedPhone = normalizeIndianPhone(env.INITIAL_ADMIN_PHONE);
      const phoneHash = hashPhoneNumber(normalizedPhone);
      const email = env.INITIAL_ADMIN_EMAIL.trim().toLowerCase();
      const existingSuperAdmin = await query<{ id: string }>(
        `SELECT id FROM users WHERE role = 'super_admin' AND deleted_at IS NULL LIMIT 1`
      );
      if (existingSuperAdmin.rows.length === 0) {
        if (env.NODE_ENV !== 'test' && env.INITIAL_ADMIN_PASSWORD.length < 8) {
          throw new Error('INITIAL_ADMIN_PASSWORD must be at least 8 characters.');
        }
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
    const { missing } = await verifyMigrationsApplied();
    if (missing.length > 0) {
      throw new Error(
        `Database migrations are incomplete (missing: ${missing.join(', ')}). Run "npm run migrate" before starting the server.`
      );
    }
    await verifyRlsRoleConfiguration();
    ready = true;
  }
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; error?: string }> {
  try {
    const p = await getPool();
    await p.query('SELECT 1');
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Database connectivity check failed',
    };
  }
}

export async function closeDatabasePool(): Promise<void> {
  if (pool) {
    const activePool = pool;
    pool = null;
    ready = false;
    await activePool.end().catch(() => undefined);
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
