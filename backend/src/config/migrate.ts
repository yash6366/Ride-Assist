import { closeDatabasePool, query, runMigrations } from './database';
import { env } from './env';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../utils/crypto';
import { logger } from '../utils/logger';

const WEAK_BOOTSTRAP_PASSWORDS = new Set([
  'admin@123',
  'password',
  'password123',
  '12345678',
  'changeme',
  'rideassist123',
]);

export function validateBootstrapPassword(password: string): void {
  if (password.length < 12) {
    throw new Error('INITIAL_ADMIN_PASSWORD must be at least 12 characters long.');
  }
  if (WEAK_BOOTSTRAP_PASSWORDS.has(password.trim().toLowerCase())) {
    throw new Error('INITIAL_ADMIN_PASSWORD must not be a known default or weak password.');
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
    throw new Error(
      'INITIAL_ADMIN_PASSWORD must include uppercase, lowercase, numeric, and special characters.'
    );
  }
}

export async function bootstrapAdminFromEnv(): Promise<{ created: boolean; reason: string }> {
  const existingSuperAdmin = await query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'super_admin' AND deleted_at IS NULL LIMIT 1`,
    [],
    { role: 'system_auth' }
  );

  if (existingSuperAdmin.rows.length > 0) {
    if (env.INITIAL_ADMIN_EMAIL || env.INITIAL_ADMIN_PASSWORD) {
      logger.warn(
        'A super_admin account already exists; skipping INITIAL_ADMIN_* bootstrap. Remove INITIAL_ADMIN_PASSWORD from production environment variables.'
      );
    }
    return { created: false, reason: 'super_admin_already_exists' };
  }

  if (!env.INITIAL_ADMIN_EMAIL || !env.INITIAL_ADMIN_PHONE || !env.INITIAL_ADMIN_PASSWORD) {
    logger.info('Skipping admin bootstrap (INITIAL_ADMIN_* env vars not configured)');
    return { created: false, reason: 'env_not_configured' };
  }

  validateBootstrapPassword(env.INITIAL_ADMIN_PASSWORD);

  const normalizedPhone = normalizeIndianPhone(env.INITIAL_ADMIN_PHONE);
  const phoneHash = hashPhoneNumber(normalizedPhone);
  const email = env.INITIAL_ADMIN_EMAIL.trim().toLowerCase();

  const conflictingUser = await query<{ id: string }>(
    `SELECT id FROM users WHERE (LOWER(email) = $1 OR phone_number = $2) AND deleted_at IS NULL LIMIT 1`,
    [email, normalizedPhone],
    { role: 'system_auth' }
  );

  if (conflictingUser.rows.length > 0) {
    throw new Error(
      'Cannot bootstrap initial super_admin: a non-super_admin user already exists with the configured email or phone.'
    );
  }

  const passwordHash = await hashPassword(env.INITIAL_ADMIN_PASSWORD);
  await query(
    `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
     VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
    [normalizedPhone, phoneHash, email, passwordHash],
    { role: 'system_auth' }
  );
  logger.info('Bootstrapped initial super_admin account from environment variables. Unset INITIAL_ADMIN_PASSWORD now.');
  return { created: true, reason: 'created' };
}

async function main(): Promise<void> {
  try {
    const applied = await runMigrations();
    const bootstrap = await bootstrapAdminFromEnv();
    logger.info('Migration runner finished', {
      appliedCount: applied.length,
      adminBootstrap: bootstrap.reason,
    });
  } catch (err) {
    logger.error('Migration runner failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exitCode = 1;
  } finally {
    await closeDatabasePool();
  }
}

if (require.main === module) {
  void main();
}
