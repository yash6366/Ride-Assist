import { ensureDefaultAdminAccount, getPool, query, runMigrations } from './database';
import { env } from './env';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../utils/crypto';
import { logger } from '../utils/logger';

async function bootstrapAdminFromEnv(): Promise<void> {
  if (!env.INITIAL_ADMIN_EMAIL || !env.INITIAL_ADMIN_PHONE || !env.INITIAL_ADMIN_PASSWORD) {
    logger.info('Skipping admin bootstrap (INITIAL_ADMIN_* env vars not configured)');
    return;
  }

  const normalizedPhone = normalizeIndianPhone(env.INITIAL_ADMIN_PHONE);
  const phoneHash = hashPhoneNumber(normalizedPhone);
  const email = env.INITIAL_ADMIN_EMAIL.trim().toLowerCase();

  const existing = await query<{ id: string }>(
    `SELECT id FROM users WHERE (LOWER(email) = $1 OR phone_number = $2) AND deleted_at IS NULL LIMIT 1`,
    [email, normalizedPhone],
    { role: 'system_auth' }
  );

  if (existing.rows.length > 0) {
    logger.info('Initial admin account already exists');
    return;
  }

  const passwordHash = await hashPassword(env.INITIAL_ADMIN_PASSWORD);
  await query(
    `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
     VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
    [normalizedPhone, phoneHash, email, passwordHash],
    { role: 'system_auth' }
  );
  logger.info('Bootstrapped initial super_admin account from environment variables');
}

async function main(): Promise<void> {
  try {
    const applied = await runMigrations();
    await ensureDefaultAdminAccount();
    await bootstrapAdminFromEnv();
    logger.info('Migration runner finished', { appliedCount: applied.length });
  } catch (err) {
    logger.error('Migration runner failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exitCode = 1;
  } finally {
    const p = await getPool();
    await p.end().catch(() => undefined);
  }
}

void main();
