import crypto from 'crypto';
import {
  isUsingInMemoryDb,
  query,
  QueryExecutor,
  withTransaction,
  commitThenThrow,
} from '../config/database';
import { env } from '../config/env';
import {
  hashDeviceId,
  hashNetworkKey,
  hashPassword,
  hashPhoneNumber,
  hashRefreshToken,
  normalizeIndianPhone,
  verifyPassword,
} from '../utils/crypto';
import { AppError } from '../utils/errors';
import { signAccessToken, signRefreshToken, UserRole, verifyRefreshToken } from '../utils/jwt';
import { logger } from '../utils/logger';
import { DriverProfileInput } from '../models/authSchemas';
import { getAuthoritativeSubscription } from './subscriptionService';

// Precomputed dummy scrypt hash used for constant-time admin login verification when email does not exist
let cachedDummyPasswordHash: string | null = null;
async function getDummyPasswordHash(): Promise<string> {
  if (!cachedDummyPasswordHash) {
    cachedDummyPasswordHash = await hashPassword('RideAssistDummyTimingGuard!2026');
  }
  return cachedDummyPasswordHash;
}

// Per-phone/per-session mutexes to serialize concurrent OTP/refresh mutations even in single-process pg-mem tests
const inProcessLocks = new Map<string, Promise<unknown>>();
async function withKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = inProcessLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  inProcessLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (inProcessLocks.get(key) === chained) {
      inProcessLocks.delete(key);
    }
  }
}

export interface SessionMeta {
  deviceLabel?: string;
  userAgent?: string;
  ipAddress?: string;
}

const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;

async function createSessionTokens(
  client: QueryExecutor,
  user: { id: string; phoneNumber: string; role: UserRole },
  meta: SessionMeta
): Promise<{ sessionId: string; accessToken: string; refreshToken: string }> {
  const sessionId = crypto.randomUUID();
  const refreshToken = signRefreshToken({
    sub: user.id,
    sid: sessionId,
    role: user.role,
  });
  const refreshHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);

  await client.query(
    `INSERT INTO user_sessions (id, user_id, refresh_token_hash, device_label, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      sessionId,
      user.id,
      refreshHash,
      meta.deviceLabel ?? null,
      meta.userAgent?.slice(0, 255) ?? null,
      meta.ipAddress?.slice(0, 64) ?? null,
      expiresAt,
    ]
  );

  const accessToken = signAccessToken({
    sub: user.id,
    sid: sessionId,
    phoneNumber: user.phoneNumber,
    role: user.role,
  });

  return { sessionId, accessToken, refreshToken };
}

async function seedDriverDefaults(client: QueryExecutor, userId: string): Promise<void> {
  const pref = await client.query<{ id: string }>(
    'SELECT id FROM ride_preferences WHERE user_id = $1 LIMIT 1',
    [userId]
  );
  if (pref.rows.length === 0) {
    await client.query(
      `INSERT INTO ride_preferences (user_id, minimum_fare_inr, assistant_active, floating_overlay_enabled)
       VALUES ($1, 300, FALSE, FALSE)`,
      [userId]
    );
  }

  const platforms = await client.query<{ id: string; slug: string }>(
    'SELECT id, slug FROM supported_platforms WHERE is_active = TRUE'
  );
  if (platforms.rows.length > 0) {
    const existingPrefs = await client.query<{ platform_id: string }>(
      'SELECT platform_id FROM user_platform_preferences WHERE user_id = $1',
      [userId]
    );
    const existingIds = new Set(existingPrefs.rows.map((r) => r.platform_id));
    for (const p of platforms.rows) {
      if (!existingIds.has(p.id)) {
        const enabledByDefault = ['uber', 'rapido', 'namma_yatri'].includes(p.slug);
        await client.query(
          `INSERT INTO user_platform_preferences (user_id, platform_id, is_enabled, notification_permission_granted, connection_status)
           VALUES ($1, $2, $3, FALSE, $4)`,
          [userId, p.id, enabledByDefault, enabledByDefault ? 'not_connected' : 'disabled']
        );
      }
    }
  }
}

/**
 * Device IDs and (unverified) phone numbers are client-chosen and free to rotate, so free trials are also
 * capped per network per 24 h. Over the cap the account still works; it just starts without a trial.
 */
async function networkTrialQuotaExceeded(client: QueryExecutor, networkHash: string | null): Promise<boolean> {
  const cap = env.TRIAL_GRANTS_PER_NETWORK_PER_DAY;
  if (!networkHash || cap <= 0) return false;
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const res = await client.query<{ n: string | number }>(
    `SELECT COUNT(*) AS n FROM trial_redemptions WHERE network_hash = $1 AND redeemed_at > $2`,
    [networkHash, since]
  );
  return Number(res.rows[0]?.n ?? 0) >= cap;
}

async function provisionOneTimeFreeTrial(
  client: QueryExecutor,
  userId: string,
  phoneHash: string,
  networkHash: string | null = null
): Promise<boolean> {
  // Check whether this phone number has EVER redeemed a free trial (prevents delete & re-register abuse)
  const redeemed = await client.query<{ id: string }>(
    'SELECT id FROM trial_redemptions WHERE phone_hash = $1 LIMIT 1',
    [phoneHash]
  );
  if (redeemed.rows.length > 0) {
    return false;
  }
  if (await networkTrialQuotaExceeded(client, networkHash)) {
    logger.warn('Free trial withheld: per-network daily trial quota reached', { userId });
    return false;
  }

  const planRes = await client.query<{ id: string; duration_hours: number }>(
    `SELECT id, duration_hours FROM subscription_plans WHERE code = 'free_trial_24h' AND is_active = TRUE LIMIT 1`
  );
  const trialPlan = planRes.rows[0];
  if (!trialPlan) {
    throw new AppError('Free trial plan is not configured.', 500, 'TRIAL_PLAN_MISSING');
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + Number(trialPlan.duration_hours) * 3600 * 1000);

  await client.query(
    `INSERT INTO trial_redemptions (phone_hash, first_user_id, redeemed_at, network_hash)
     VALUES ($1, $2, $3, $4)`,
    [phoneHash, userId, now, networkHash]
  );

  await client.query(
    `INSERT INTO user_subscriptions (user_id, plan_id, plan_code, status, starts_at, expires_at, auto_renew, renewal_consent_granted)
     VALUES ($1, $2, 'free_trial_24h', 'trial', $3, $4, FALSE, FALSE)`,
    [userId, trialPlan.id, now, expiresAt]
  );

  return true;
}

async function getSubscriptionSummary(client: QueryExecutor, userId: string) {
  const res = await client.query<{
    id: string;
    plan_code: string;
    plan_name: string;
    billing_cycle: string;
    status: string;
    starts_at: Date;
    expires_at: Date;
  }>(
    `SELECT us.id, us.plan_code, sp.name AS plan_name, sp.billing_cycle, us.status, us.starts_at, us.expires_at
     FROM user_subscriptions us
     JOIN subscription_plans sp ON sp.id = us.plan_id
     WHERE us.user_id = $1
     ORDER BY us.created_at DESC
     LIMIT 1`,
    [userId]
  );

  const row = res.rows[0];
  const now = Date.now();

  if (!row) {
    return {
      subscriptionId: null,
      planCode: 'none',
      planName: 'No Active Plan',
      status: 'expired',
      hasAccess: false,
      remainingSeconds: 0,
      startsAt: null,
      expiresAt: null,
    };
  }

  const expiresMs = new Date(row.expires_at).getTime();
  const remainingSeconds = Math.max(0, Math.floor((expiresMs - now) / 1000));
  const effectiveStatus =
    (row.status === 'trial' || row.status === 'active') && remainingSeconds <= 0
      ? 'expired'
      : row.status;

  return {
    subscriptionId: row.id,
    planCode: row.plan_code,
    planName: row.plan_name,
    status: effectiveStatus,
    hasAccess: (effectiveStatus === 'trial' || effectiveStatus === 'active') && remainingSeconds > 0,
    remainingSeconds,
    startsAt: new Date(row.starts_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
  };
}

const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_SECONDS = 900;

async function buildDriverAuthResponse(
  client: QueryExecutor,
  user: { id: string; phone_number: string; email: string | null; role: UserRole },
  meta: SessionMeta,
  trialGranted: boolean,
  isGuest = false
) {
  const tokens = await createSessionTokens(
    client,
    { id: user.id, phoneNumber: user.phone_number, role: user.role },
    meta
  );

  const profileRes = await client.query<{
    full_name: string;
    city: string;
    vehicle_type: string;
    vehicle_number: string | null;
    preferred_language: string;
    profile_completed: boolean;
  }>(
    `SELECT full_name, city, vehicle_type, vehicle_number, preferred_language, profile_completed
     FROM driver_profiles WHERE user_id = $1 LIMIT 1`,
    [user.id]
  );

  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    sessionId: tokens.sessionId,
    trialGranted,
    user: {
      id: user.id,
      phoneNumber: user.phone_number,
      email: user.email,
      role: user.role,
      isGuest,
      isPhoneVerified: !isGuest,
      profileCompleted: isGuest ? true : Boolean(profileRes.rows[0]?.profile_completed),
      profile: profileRes.rows[0]
        ? {
          fullName: profileRes.rows[0].full_name,
          city: profileRes.rows[0].city,
          vehicleType: profileRes.rows[0].vehicle_type,
          vehicleNumber: profileRes.rows[0].vehicle_number,
          preferredLanguage: profileRes.rows[0].preferred_language,
        }
        : null,
    },
  };
}

export async function registerWithPin(
  rawPhone: string,
  pin: string,
  meta: SessionMeta
) {
  if (!/^\d{4}$/.test(pin)) {
    throw new AppError('PIN must be a 4-digit number.', 400, 'INVALID_PIN_FORMAT');
  }
  const phoneNumber = normalizeIndianPhone(rawPhone);
  const phoneHash = hashPhoneNumber(phoneNumber);
  const pinHash = await hashPassword(pin);

  const authResult = await withKeyLock(`pin:${phoneNumber}`, () =>
    withTransaction(async (client) => {
      const existingRes = await client.query<{ id: string; role: UserRole }>(
        `SELECT id, role FROM users WHERE phone_number = $1 AND deleted_at IS NULL LIMIT 1`,
        [phoneNumber]
      );
      if (existingRes.rows[0]) {
        if (existingRes.rows[0].role !== 'driver') {
          throw new AppError(
            'Administrator accounts must sign in using email and password.',
            403,
            'ADMIN_PIN_FORBIDDEN'
          );
        }
        throw new AppError(
          'An account with this mobile number already exists. Please sign in with your 4-digit PIN.',
          409,
          'ACCOUNT_ALREADY_EXISTS'
        );
      }

      const inserted = await client.query<{
        id: string;
        phone_number: string;
        email: string | null;
        role: UserRole;
      }>(
        `INSERT INTO users (phone_number, phone_hash, role, is_phone_verified, is_active, pin_hash, last_login_at)
         VALUES ($1, $2, 'driver', TRUE, TRUE, $3, NOW())
         RETURNING id, phone_number, email, role`,
        [phoneNumber, phoneHash, pinHash]
      );
      const user = inserted.rows[0];
      const trialGranted = await provisionOneTimeFreeTrial(
        client,
        user.id,
        phoneHash,
        meta.ipAddress ? hashNetworkKey(meta.ipAddress) : null
      );
      await seedDriverDefaults(client, user.id);

      logger.info('Driver 4-digit PIN registration succeeded', {
        userId: user.id,
        trialGranted,
      });

      return buildDriverAuthResponse(client, user, meta, trialGranted);
    }, { role: 'system_auth' })
  );

  const authoritativeSub = await getAuthoritativeSubscription(authResult.user.id);
  return {
    ...authResult,
    subscription: authoritativeSub,
  };
}

export async function loginWithPin(
  rawPhone: string,
  pin: string,
  meta: SessionMeta
) {
  if (!/^\d{4}$/.test(pin)) {
    throw new AppError('PIN must be a 4-digit number.', 400, 'INVALID_PIN_FORMAT');
  }
  const phoneNumber = normalizeIndianPhone(rawPhone);

  const authResult = await withKeyLock(`pin:${phoneNumber}`, () =>
    withTransaction(async (client) => {
      const existingRes = await client.query<{
        id: string;
        phone_number: string;
        email: string | null;
        role: UserRole;
        is_active: boolean;
        pin_hash: string | null;
        pin_failed_attempts: number;
        pin_locked_until: Date | null;
      }>(
        `SELECT id, phone_number, email, role, is_active, pin_hash, pin_failed_attempts, pin_locked_until
         FROM users
         WHERE phone_number = $1 AND deleted_at IS NULL
         LIMIT 1`,
        [phoneNumber]
      );

      const user = existingRes.rows[0];
      if (!user || user.role !== 'driver' || !user.pin_hash) {
        await verifyPassword(pin, await getDummyPasswordHash());
        throw new AppError('Invalid mobile number or 4-digit PIN.', 401, 'INVALID_CREDENTIALS');
      }
      if (user.pin_locked_until && new Date(user.pin_locked_until).getTime() > Date.now()) {
        await verifyPassword(pin, await getDummyPasswordHash());
        const retryAfterSeconds = Math.ceil(
          (new Date(user.pin_locked_until).getTime() - Date.now()) / 1000
        );
        throw new AppError(
          'Account temporarily locked due to failed PIN attempts. Please try again later.',
          429,
          'PIN_ACCOUNT_LOCKED',
          { retryAfterSeconds }
        );
      }

      const valid = await verifyPassword(pin, user.pin_hash);
      if (!valid) {
        const lockWindow = new Date(Date.now() + PIN_LOCKOUT_SECONDS * 1000);
        const failUpdate = await client.query<{ pin_failed_attempts: number }>(
          `UPDATE users
           SET pin_failed_attempts = CASE
                 WHEN pin_locked_until IS NOT NULL AND pin_locked_until <= NOW() THEN 1
                 ELSE pin_failed_attempts + 1
               END,
               pin_locked_until = CASE
                 WHEN (CASE WHEN pin_locked_until IS NOT NULL AND pin_locked_until <= NOW() THEN 1 ELSE pin_failed_attempts + 1 END) >= $1
                 THEN $2
                 ELSE NULL
               END,
               updated_at = NOW()
           WHERE id = $3
           RETURNING pin_failed_attempts`,
          [PIN_MAX_ATTEMPTS, lockWindow, user.id]
        );
        const nextAttempts = Number(failUpdate.rows[0]?.pin_failed_attempts ?? 1);
        // commitThenThrow: the failed-attempt counter must persist (a plain throw rolls it back).
        if (nextAttempts >= PIN_MAX_ATTEMPTS) {
          throw commitThenThrow(new AppError(
            'Maximum PIN attempts exceeded. Account locked for 15 minutes.',
            429,
            'PIN_ACCOUNT_LOCKED',
            { retryAfterSeconds: PIN_LOCKOUT_SECONDS }
          ));
        }
        throw commitThenThrow(new AppError('Invalid mobile number or 4-digit PIN.', 401, 'INVALID_CREDENTIALS'));
      }
      if (!user.is_active) {
        throw new AppError('This account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
      }

      await client.query(
        `UPDATE users
         SET pin_failed_attempts = 0,
             pin_locked_until = NULL,
             is_phone_verified = TRUE,
             last_login_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [user.id]
      );

      await seedDriverDefaults(client, user.id);

      logger.info('Driver 4-digit PIN login succeeded', { userId: user.id });

      return buildDriverAuthResponse(client, user, meta, false);
    }, { role: 'system_auth' })
  );

  const authoritativeSub = await getAuthoritativeSubscription(authResult.user.id);
  return {
    ...authResult,
    subscription: authoritativeSub,
  };
}

export async function changeDriverPin(userId: string, currentPin: string, newPin: string) {
  if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) {
    throw new AppError('PIN must be a 4-digit number.', 400, 'INVALID_PIN_FORMAT');
  }
  const newHash = await hashPassword(newPin);
  return withKeyLock(`pin-change:${userId}`, () =>
    withTransaction(async (client) => {
      const res = await client.query<{
        pin_hash: string | null;
        is_guest: boolean;
        pin_locked_until: Date | null;
      }>(
        `SELECT pin_hash, is_guest, pin_locked_until
         FROM users
         WHERE id = $1 AND role = 'driver' AND deleted_at IS NULL
         LIMIT 1`,
        [userId]
      );
      const row = res.rows[0];
      if (!row) {
        throw new AppError('Driver account not found.', 404, 'USER_NOT_FOUND');
      }
      if (row.is_guest || !row.pin_hash) {
        throw new AppError(
          'Guest accounts must register with a mobile number before changing a PIN.',
          403,
          'PIN_CHANGE_NOT_ALLOWED'
        );
      }
      if (row.pin_locked_until && new Date(row.pin_locked_until).getTime() > Date.now()) {
        const retryAfterSeconds = Math.ceil(
          (new Date(row.pin_locked_until).getTime() - Date.now()) / 1000
        );
        throw new AppError(
          'Account temporarily locked due to failed PIN attempts. Please try again later.',
          429,
          'PIN_ACCOUNT_LOCKED',
          { retryAfterSeconds }
        );
      }
      const valid = await verifyPassword(currentPin, row.pin_hash);
      if (!valid) {
        const lockWindow = new Date(Date.now() + PIN_LOCKOUT_SECONDS * 1000);
        const failUpdate = await client.query<{ pin_failed_attempts: number }>(
          `UPDATE users
           SET pin_failed_attempts = CASE
                 WHEN pin_locked_until IS NOT NULL AND pin_locked_until <= NOW() THEN 1
                 ELSE pin_failed_attempts + 1
               END,
               pin_locked_until = CASE
                 WHEN (CASE WHEN pin_locked_until IS NOT NULL AND pin_locked_until <= NOW() THEN 1 ELSE pin_failed_attempts + 1 END) >= $1
                 THEN $2
                 ELSE NULL
               END,
               updated_at = NOW()
           WHERE id = $3
           RETURNING pin_failed_attempts`,
          [PIN_MAX_ATTEMPTS, lockWindow, userId]
        );
        const nextAttempts = Number(failUpdate.rows[0]?.pin_failed_attempts ?? 1);
        // commitThenThrow: the failed-attempt counter must persist (a plain throw rolls it back).
        if (nextAttempts >= PIN_MAX_ATTEMPTS) {
          throw commitThenThrow(new AppError(
            'Maximum PIN attempts exceeded. Account locked for 15 minutes.',
            429,
            'PIN_ACCOUNT_LOCKED',
            { retryAfterSeconds: PIN_LOCKOUT_SECONDS }
          ));
        }
        throw commitThenThrow(new AppError('Current 4-digit PIN is incorrect.', 401, 'INVALID_PIN'));
      }
      await client.query(
        `UPDATE users SET pin_hash = $1, pin_failed_attempts = 0, pin_locked_until = NULL, updated_at = NOW() WHERE id = $2`,
        [newHash, userId]
      );
      return { pinUpdated: true };
    }, { role: 'system_auth' })
  );
}

export async function upgradeGuestAccount(userId: string, rawPhone: string, pin: string) {
  if (!/^\d{4}$/.test(pin)) {
    throw new AppError('PIN must be a 4-digit number.', 400, 'INVALID_PIN_FORMAT');
  }
  const phoneNumber = normalizeIndianPhone(rawPhone);
  const phoneHash = hashPhoneNumber(phoneNumber);
  const pinHash = await hashPassword(pin);

  await withKeyLock(`upgrade:${phoneNumber}`, () =>
    withTransaction(async (client) => {
      const userRes = await client.query<{ id: string; is_guest: boolean }>(
        `SELECT id, is_guest FROM users WHERE id = $1 AND role = 'driver' AND deleted_at IS NULL LIMIT 1`,
        [userId]
      );
      const current = userRes.rows[0];
      if (!current) {
        throw new AppError('Driver account not found.', 404, 'USER_NOT_FOUND');
      }
      if (!current.is_guest) {
        throw new AppError('This account is already registered with a mobile number.', 409, 'ALREADY_REGISTERED');
      }

      const phoneConflict = await client.query<{ id: string }>(
        `SELECT id FROM users WHERE phone_number = $1 AND id <> $2 AND deleted_at IS NULL LIMIT 1`,
        [phoneNumber, userId]
      );
      if (phoneConflict.rows.length > 0) {
        throw new AppError(
          'An account already exists with this mobile number. Please sign in instead.',
          409,
          'ACCOUNT_EXISTS'
        );
      }

      await client.query(
        `UPDATE users
         SET phone_number = $1,
             phone_hash = $2,
             pin_hash = $3,
             is_guest = FALSE,
             is_phone_verified = TRUE,
             guest_device_hash = NULL,
             pin_failed_attempts = 0,
             pin_locked_until = NULL,
             updated_at = NOW()
         WHERE id = $4`,
        [phoneNumber, phoneHash, pinHash, userId]
      );
    }, { userId, role: 'system_auth' })
  );

  return getDriverAccount(userId);
}

export async function guestLogin(rawDeviceId: string, meta: SessionMeta) {
  const trimmedDeviceId = rawDeviceId.trim();
  if (trimmedDeviceId.length < 8) {
    throw new AppError('Valid device identifier is required for guest login.', 400, 'INVALID_DEVICE_ID');
  }
  const deviceHash = hashDeviceId(trimmedDeviceId);

  const authResult = await withKeyLock(`guest:${deviceHash}`, () =>
    withTransaction(async (client) => {
      const existingRes = await client.query<{
        id: string;
        phone_number: string;
        email: string | null;
        role: UserRole;
        is_active: boolean;
      }>(
        `SELECT id, phone_number, email, role, is_active
         FROM users
         WHERE guest_device_hash = $1 AND deleted_at IS NULL
         LIMIT 1`,
        [deviceHash]
      );

      let user = existingRes.rows[0];
      let trialGranted = false;

      if (user) {
        if (!user.is_active) {
          throw new AppError('This guest session has been suspended.', 403, 'ACCOUNT_SUSPENDED');
        }
        await client.query(
          `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
          [user.id]
        );
      } else {
        const guestPhone = `guest_${deviceHash.slice(0, 14)}`;
        const inserted = await client.query<{
          id: string;
          phone_number: string;
          email: string | null;
          role: UserRole;
          is_active: boolean;
        }>(
          `INSERT INTO users (phone_number, phone_hash, role, is_phone_verified, is_active, is_guest, guest_device_hash, last_login_at)
           VALUES ($1, $2, 'driver', FALSE, TRUE, TRUE, $2, NOW())
           RETURNING id, phone_number, email, role, is_active`,
          [guestPhone, deviceHash]
        );
        user = inserted.rows[0];

        const redeemed = await client.query<{ id: string }>(
          `SELECT id FROM trial_redemptions WHERE device_hash = $1 OR phone_hash = $1 LIMIT 1`,
          [deviceHash]
        );
        const guestNetworkHash = meta.ipAddress ? hashNetworkKey(meta.ipAddress) : null;
        const quotaExceeded =
          redeemed.rows.length === 0 && (await networkTrialQuotaExceeded(client, guestNetworkHash));
        if (quotaExceeded) {
          logger.warn('Guest free trial withheld: per-network daily trial quota reached', { userId: user.id });
        }
        if (redeemed.rows.length === 0 && !quotaExceeded) {
          const planRes = await client.query<{ id: string; duration_hours: number }>(
            `SELECT id, duration_hours FROM subscription_plans WHERE code = 'free_trial_24h' AND is_active = TRUE LIMIT 1`
          );
          const trialPlan = planRes.rows[0];
          if (trialPlan) {
            const now = new Date();
            const expiresAt = new Date(now.getTime() + Number(trialPlan.duration_hours) * 3600 * 1000);
            await client.query(
              `INSERT INTO trial_redemptions (phone_hash, first_user_id, device_hash, redeemed_at, network_hash)
               VALUES ($1, $2, $1, $3, $4)`,
              [deviceHash, user.id, now, guestNetworkHash]
            );
            await client.query(
              `INSERT INTO user_subscriptions (user_id, plan_id, plan_code, status, starts_at, expires_at, auto_renew, renewal_consent_granted)
               VALUES ($1, $2, 'free_trial_24h', 'trial', $3, $4, FALSE, FALSE)`,
              [user.id, trialPlan.id, now, expiresAt]
            );
            trialGranted = true;
          }
        }
      }

      await seedDriverDefaults(client, user.id);

      logger.info('Guest device login succeeded', { userId: user.id, trialGranted });

      return buildDriverAuthResponse(client, user, meta, trialGranted, true);
    }, { role: 'system_auth' })
  );

  const authoritativeSub = await getAuthoritativeSubscription(authResult.user.id);
  return {
    ...authResult,
    subscription: authoritativeSub,
  };
}

export async function refreshSession(refreshToken: string, meta: SessionMeta) {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new AppError('Invalid or expired refresh token.', 401, 'INVALID_REFRESH_TOKEN');
  }

  const tokenHash = hashRefreshToken(refreshToken);

  return withKeyLock(`refresh:${payload.sid}`, () =>
    withTransaction(async (client) => {
      const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE OF s';
      const sessionRes = await client.query<{
        id: string;
        user_id: string;
        expires_at: Date;
        revoked_at: Date | null;
        replaced_by_session_id: string | null;
        phone_number: string;
        role: UserRole;
        is_active: boolean;
        deleted_at: Date | null;
      }>(
        `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, s.replaced_by_session_id,
                u.phone_number, u.role, u.is_active, u.deleted_at
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = $1 AND s.refresh_token_hash = $2
         LIMIT 1${forUpdateClause}`,
        [payload.sid, tokenHash]
      );

      const session = sessionRes.rows[0];
      if (!session) {
        throw new AppError('Refresh session not found.', 401, 'SESSION_NOT_FOUND');
      }

      // Reuse detection: if an already-rotated token is presented again, revoke all active user sessions
      if (session.replaced_by_session_id) {
        await client.query(
          `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [session.user_id]
        );
        logger.warn('Refresh token replay detected; revoked all sessions for user', {
          userId: session.user_id,
        });
        // commitThenThrow: the family-wide revocation above must persist despite the failed refresh.
        throw commitThenThrow(new AppError(
          'Refresh token reuse detected. All sessions have been revoked for security.',
          401,
          'REFRESH_TOKEN_REUSED'
        ));
      }

      if (session.deleted_at) {
        throw new AppError('Account has been deleted.', 401, 'ACCOUNT_DELETED');
      }
      if (!session.is_active) {
        throw new AppError('Account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
      }
      if (session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
        throw new AppError('Refresh session expired or revoked.', 401, 'SESSION_REVOKED');
      }

      const rotated = await createSessionTokens(
        client,
        { id: session.user_id, phoneNumber: session.phone_number, role: session.role },
        meta
      );

      const updated = await client.query<{ id: string }>(
        `UPDATE user_sessions
         SET revoked_at = NOW(), replaced_by_session_id = $1, updated_at = NOW()
         WHERE id = $2 AND revoked_at IS NULL AND replaced_by_session_id IS NULL
         RETURNING id`,
        [rotated.sessionId, session.id]
      );
      if (updated.rows.length === 0) {
        throw new AppError(
          'Refresh token reuse detected. All sessions have been revoked for security.',
          401,
          'REFRESH_TOKEN_REUSED'
        );
      }

      return {
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
        sessionId: rotated.sessionId,
      };
    }, { role: 'system_auth' })
  );
}

export async function logoutSession(userId: string, sessionId: string, allDevices: boolean) {
  if (allDevices) {
    const res = await query<{ id: string }>(
      `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL
       RETURNING id`,
      [userId],
      { userId, role: 'system_auth' }
    );
    return { loggedOut: true, allDevices: true, revokedCount: res.rows.length };
  }
  const res = await query<{ id: string }>(
    `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING id`,
    [sessionId, userId],
    { userId, role: 'system_auth' }
  );
  return { loggedOut: true, allDevices: false, revokedCount: res.rows.length };
}

export async function logoutAllSessions(userId: string) {
  const res = await query<{ id: string }>(
    `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
     WHERE user_id = $1 AND revoked_at IS NULL
     RETURNING id`,
    [userId],
    { userId, role: 'system_auth' }
  );
  logger.info('Revoked all active sessions for user', { userId, revokedCount: res.rows.length });
  return { loggedOut: true, allDevices: true, revokedCount: res.rows.length };
}

export async function adminLogin(email: string, password: string, meta: SessionMeta) {
  const normalizedEmail = email.trim().toLowerCase();

  return withKeyLock(`admin-login:${normalizedEmail}`, async () => {
    // Commit failed-attempt increments & lockouts cleanly before throwing errors
    const outcome = await withTransaction(async (client) => {
      const res = await client.query<{
        id: string;
        phone_number: string;
        email: string;
        password_hash: string | null;
        role: UserRole;
        is_active: boolean;
        admin_failed_login_attempts: number;
        admin_locked_until: Date | null;
      }>(
        `SELECT id, phone_number, email, password_hash, role, is_active,
                admin_failed_login_attempts, admin_locked_until
         FROM users
         WHERE LOWER(email) = $1 AND role IN ('admin', 'super_admin') AND deleted_at IS NULL
         LIMIT 1`,
        [normalizedEmail]
      );

      const admin = res.rows[0];
      if (!admin || !admin.password_hash) {
        // Constant-time dummy scrypt check prevents email timing enumeration
        await verifyPassword(password, await getDummyPasswordHash());
        return {
          ok: false as const,
          error: new AppError('Invalid administrator credentials.', 401, 'INVALID_CREDENTIALS'),
        };
      }

      if (admin.admin_locked_until && new Date(admin.admin_locked_until).getTime() > Date.now()) {
        await verifyPassword(password, await getDummyPasswordHash());
        return {
          ok: false as const,
          error: new AppError(
            'Administrator account is temporarily locked due to failed login attempts. Try again later.',
            429,
            'ADMIN_ACCOUNT_LOCKED'
          ),
        };
      }

      const valid = await verifyPassword(password, admin.password_hash);
      if (!valid || !admin.is_active) {
        const lockWindow = new Date(Date.now() + env.ADMIN_LOGIN_LOCKOUT_SECONDS * 1000);
        const failUpdate = await client.query<{ admin_failed_login_attempts: number }>(
          `UPDATE users
           SET admin_failed_login_attempts = CASE
                 WHEN admin_locked_until IS NOT NULL AND admin_locked_until <= NOW() THEN 1
                 ELSE admin_failed_login_attempts + 1
               END,
               admin_locked_until = CASE
                 WHEN (CASE WHEN admin_locked_until IS NOT NULL AND admin_locked_until <= NOW() THEN 1 ELSE admin_failed_login_attempts + 1 END) >= $1
                 THEN $2
                 ELSE NULL
               END,
               updated_at = NOW()
           WHERE id = $3
           RETURNING admin_failed_login_attempts`,
          [env.ADMIN_LOGIN_MAX_ATTEMPTS, lockWindow, admin.id]
        );
        const nextFailed = Number(failUpdate.rows[0]?.admin_failed_login_attempts ?? 1);
        const shouldLock = nextFailed >= env.ADMIN_LOGIN_MAX_ATTEMPTS;

        if (shouldLock) {
          return {
            ok: false as const,
            error: new AppError(
              'Administrator account is temporarily locked due to failed login attempts. Try again later.',
              429,
              'ADMIN_ACCOUNT_LOCKED'
            ),
          };
        }

        return {
          ok: false as const,
          error: new AppError('Invalid administrator credentials.', 401, 'INVALID_CREDENTIALS'),
        };
      }

      await client.query(
        `UPDATE users
         SET last_login_at = NOW(),
             admin_failed_login_attempts = 0,
             admin_locked_until = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [admin.id]
      );

      const tokens = await createSessionTokens(
        client,
        { id: admin.id, phoneNumber: admin.phone_number, role: admin.role },
        meta
      );

      return {
        ok: true as const,
        data: {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          sessionId: tokens.sessionId,
          admin: {
            id: admin.id,
            email: admin.email,
            phoneNumber: admin.phone_number,
            role: admin.role,
          },
        },
      };
    }, { role: 'system_auth' });

    if (!outcome.ok) {
      throw outcome.error;
    }
    return outcome.data;
  });
}

export async function getDriverAccount(userId: string) {
  return withTransaction(async (client) => {
    const userRes = await client.query<{
      id: string;
      phone_number: string;
      email: string | null;
      role: UserRole;
      is_guest: boolean;
      is_phone_verified: boolean;
      created_at: Date;
    }>(
      `SELECT id, phone_number, email, role, is_guest, is_phone_verified, created_at
       FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [userId]
    );

    const user = userRes.rows[0];
    if (!user) {
      throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
    }

    const profileRes = await client.query<{
      full_name: string;
      city: string;
      vehicle_type: string;
      vehicle_number: string | null;
      preferred_language: string;
      profile_completed: boolean;
    }>(
      `SELECT full_name, city, vehicle_type, vehicle_number, preferred_language, profile_completed
       FROM driver_profiles WHERE user_id = $1 LIMIT 1`,
      [userId]
    );

    const platformsRes = await client.query<{
      slug: string;
      name: string;
      is_enabled: boolean;
      connection_status: string;
      notification_format_verified: boolean;
    }>(
      `SELECT sp.slug, sp.name, COALESCE(upp.is_enabled, FALSE) AS is_enabled,
              COALESCE(upp.connection_status, 'not_connected') AS connection_status,
              sp.notification_format_verified
       FROM supported_platforms sp
       LEFT JOIN user_platform_preferences upp
         ON upp.platform_id = sp.id AND upp.user_id = $1
       WHERE sp.is_active = TRUE
       ORDER BY sp.display_order ASC`,
      [userId]
    );

    const subscription = await getSubscriptionSummary(client, userId);

    return {
      id: user.id,
      phoneNumber: user.phone_number,
      email: user.email,
      role: user.role,
      isGuest: Boolean(user.is_guest),
      isPhoneVerified: user.is_phone_verified,
      createdAt: new Date(user.created_at).toISOString(),
      profileCompleted: Boolean(user.is_guest) || Boolean(profileRes.rows[0]?.profile_completed),
      profile: profileRes.rows[0]
        ? {
          fullName: profileRes.rows[0].full_name,
          city: profileRes.rows[0].city,
          vehicleType: profileRes.rows[0].vehicle_type,
          vehicleNumber: profileRes.rows[0].vehicle_number,
          preferredLanguage: profileRes.rows[0].preferred_language,
        }
        : null,
      preferredPlatforms: platformsRes.rows.map((p) => ({
        slug: p.slug,
        name: p.name,
        isEnabled: Boolean(p.is_enabled),
        connectionStatus: p.connection_status,
        notificationFormatVerified: Boolean(p.notification_format_verified),
      })),
      subscription,
    };
  });
}

export async function upsertDriverProfile(userId: string, input: DriverProfileInput) {
  await withTransaction(async (client) => {
    if (input.email) {
      await client.query(
        'UPDATE users SET email = $1, updated_at = NOW() WHERE id = $2',
        [input.email.toLowerCase(), userId]
      );
    }

    const existing = await client.query<{ id: string; profile_completed: boolean }>(
      'SELECT id, profile_completed FROM driver_profiles WHERE user_id = $1 LIMIT 1',
      [userId]
    );
    const wasProfileCompleted = Boolean(existing.rows[0]?.profile_completed);

    if (existing.rows.length === 0) {
      await client.query(
        `INSERT INTO driver_profiles (user_id, full_name, city, vehicle_type, vehicle_number, preferred_language, profile_completed)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [
          userId,
          input.fullName,
          input.city,
          input.vehicleType,
          input.vehicleNumber || null,
          input.preferredLanguage ?? 'en',
        ]
      );
    } else {
      await client.query(
        `UPDATE driver_profiles
         SET full_name = $1,
             city = $2,
             vehicle_type = $3,
             vehicle_number = $4,
             preferred_language = COALESCE($5, preferred_language),
             profile_completed = TRUE,
             updated_at = NOW()
         WHERE user_id = $6`,
        [
          input.fullName,
          input.city,
          input.vehicleType,
          input.vehicleNumber || null,
          input.preferredLanguage ?? null,
          userId,
        ]
      );
    }

    if (input.preferredPlatformSlugs) {
      const requestedSlugs = Array.from(new Set(input.preferredPlatformSlugs)).sort();
      const currentPrefsRes = await client.query<{ slug: string }>(
        `SELECT sp.slug
         FROM user_platform_preferences upp
         JOIN supported_platforms sp ON sp.id = upp.platform_id
         WHERE upp.user_id = $1 AND upp.is_enabled = TRUE`,
        [userId]
      );
      const currentSlugs = currentPrefsRes.rows.map((r) => r.slug).sort();
      const platformsChanged =
        requestedSlugs.length !== currentSlugs.length ||
        requestedSlugs.some((slug, idx) => slug !== currentSlugs[idx]);

      // Allow initial platform selection during first-time profile setup; require active subscription only if platforms actually change thereafter
      if (wasProfileCompleted && platformsChanged) {
        const currentSub = await getSubscriptionSummary(client, userId);
        if (!currentSub.hasAccess) {
          throw new AppError(
            'An active trial or paid subscription is required to modify monitored platforms.',
            403,
            'SUBSCRIPTION_REQUIRED'
          );
        }
      }
      if (!wasProfileCompleted || platformsChanged) {
        const platforms = await client.query<{ id: string; slug: string }>(
          'SELECT id, slug FROM supported_platforms WHERE is_active = TRUE'
        );
        for (const p of platforms.rows) {
          const enabled = requestedSlugs.includes(p.slug);
          const pref = await client.query<{ id: string; notification_permission_granted: boolean }>(
            'SELECT id, notification_permission_granted FROM user_platform_preferences WHERE user_id = $1 AND platform_id = $2 LIMIT 1',
            [userId, p.id]
          );
          const nextStatus = !enabled
            ? 'disabled'
            : pref.rows[0]?.notification_permission_granted
              ? 'notification_ready'
              : 'not_connected';

          if (pref.rows.length === 0) {
            await client.query(
              `INSERT INTO user_platform_preferences (user_id, platform_id, is_enabled, connection_status)
               VALUES ($1, $2, $3, $4)`,
              [userId, p.id, enabled, nextStatus]
            );
          } else {
            await client.query(
              `UPDATE user_platform_preferences
               SET is_enabled = $1, connection_status = $2, updated_at = NOW()
               WHERE id = $3`,
              [enabled, nextStatus, pref.rows[0].id]
            );
          }
        }
      }
    }
  });

  // Read committed state outside the write transaction
  return getDriverAccount(userId);
}

export async function updateFcmToken(userId: string, fcmToken: string) {
  await query(
    'UPDATE users SET fcm_token = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL',
    [fcmToken, userId]
  );
  return { updated: true };
}

export async function deleteDriverAccount(userId: string) {
  return withTransaction(async (client) => {
    // Soft-delete & scrub PII while retaining restricted financial/trial audit links
    const deletedPlaceholderPhone = `deleted_${userId.replace(/-/g, '').slice(0, 16)}`;
    const scrubbedPhoneHash = hashPhoneNumber(`deleted:${userId}`);
    const res = await client.query<{ id: string }>(
      `UPDATE users
       SET phone_number = $1,
           phone_hash = $2,
           email = NULL,
           fcm_token = NULL,
           pin_hash = NULL,
           pin_failed_attempts = 0,
           pin_locked_until = NULL,
           guest_device_hash = NULL,
           is_active = FALSE,
           deleted_at = NOW(),
           updated_at = NOW()
       WHERE id = $3 AND role = 'driver' AND deleted_at IS NULL
       RETURNING id`,
      [deletedPlaceholderPhone, scrubbedPhoneHash, userId]
    );

    if (res.rows.length === 0) {
      throw new AppError('Driver account not found or cannot be deleted via this endpoint.', 404, 'USER_NOT_FOUND');
    }

    await client.query(
      `UPDATE driver_profiles
       SET full_name = 'Deleted Driver', vehicle_number = NULL, updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );

    await client.query(
      `UPDATE ride_preferences
       SET assistant_active = FALSE, floating_overlay_enabled = FALSE, updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );

    await client.query(
      `UPDATE ride_notifications
       SET pickup_info = NULL, drop_info = NULL, raw_title = NULL
       WHERE user_id = $1`,
      [userId]
    );

    await client.query(
      `UPDATE ride_activity
       SET pickup_info = NULL, drop_info = NULL
       WHERE user_id = $1`,
      [userId]
    );

    await client.query(
      `DELETE FROM notification_delivery_logs WHERE user_id = $1`,
      [userId]
    );

    await client.query(
      `UPDATE driver_vehicles
       SET status = 'inactive', is_primary = FALSE, updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );

    await client.query(
      `UPDATE user_subscriptions
       SET status = 'cancelled',
           auto_renew = FALSE,
           cancelled_at = COALESCE(cancelled_at, NOW()),
           revoked_reason = COALESCE(revoked_reason, 'Account deleted by driver'),
           updated_at = NOW()
       WHERE user_id = $1 AND status IN ('trial', 'active')`,
      [userId]
    );

    await client.query(
      `UPDATE user_sessions
       SET revoked_at = NOW(), updated_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    );

    logger.info('Soft-deleted driver account and revoked all sessions', { userId });
    return { deleted: true };
  }, { userId, role: 'system_auth' });
}


export async function listActiveSessions(userId: string, currentSessionId: string) {
  const res = await query<{
    id: string;
    device_label: string | null;
    user_agent: string | null;
    ip_address: string | null;
    expires_at: Date;
    created_at: Date;
  }>(
    `SELECT id, device_label, user_agent, ip_address, expires_at, created_at
     FROM user_sessions
     WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
     ORDER BY created_at DESC`,
    [userId],
    { userId, role: 'system_auth' }
  );

  return res.rows.map((r) => ({
    id: r.id,
    deviceLabel: r.device_label ?? 'Web / Device Session',
    userAgent: r.user_agent,
    ipAddress: r.ip_address,
    isCurrent: r.id === currentSessionId,
    expiresAt: new Date(r.expires_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function changeAdminPassword(
  userId: string,
  currentSessionId: string,
  currentPassword: string,
  newPassword: string
) {
  return withTransaction(async (client) => {
    const res = await client.query<{ password_hash: string | null; role: UserRole }>(
      `SELECT password_hash, role FROM users
       WHERE id = $1 AND role IN ('admin', 'super_admin') AND deleted_at IS NULL
       LIMIT 1`,
      [userId]
    );
    const admin = res.rows[0];
    if (!admin || !admin.password_hash) {
      throw new AppError('Administrator account not found.', 404, 'USER_NOT_FOUND');
    }

    const ok = await verifyPassword(currentPassword, admin.password_hash);
    if (!ok) {
      throw new AppError('Current password is incorrect.', 400, 'INVALID_CURRENT_PASSWORD');
    }

    const newHash = await hashPassword(newPassword);
    await client.query(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [newHash, userId]
    );

    // Revoke all other sessions on password change
    await client.query(
      `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
       WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [userId, currentSessionId]
    );

    return { passwordUpdated: true, passwordChanged: true, otherSessionsRevoked: true };
  }, { userId, role: 'system_auth' });
}
