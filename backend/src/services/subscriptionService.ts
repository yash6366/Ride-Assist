import crypto from 'crypto';
import { query, QueryExecutor, withTransaction } from '../config/database';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

/** Must stay <= Android MAX_ALLOWED_REMAINING_SECONDS (366 days). */
export const MAX_LEASE_REMAINING_SECONDS = 365 * 24 * 3600;

export type SubscriptionStatus =
  | 'trial'
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'refunded'
  | 'pending_payment';

export interface SignedEntitlementLease {
  version: 2;
  algorithm: 'ES256';
  leaseId: string;
  userId: string;
  subscriptionId: string | null;
  planCode: string;
  status: SubscriptionStatus;
  hasAccess: boolean;
  issuedAtMs: number;
  serverNowMs: number;
  expiresAtMs: number;
  remainingSeconds: number;
  maxOfflineGraceSeconds: number;
  signature: string;
}

export interface AuthoritativeSubscription {
  subscriptionId: string | null;
  planCode: string;
  planName: string;
  billingCycle: 'trial' | 'monthly' | 'yearly';
  status: SubscriptionStatus;
  hasAccess: boolean;
  isTrial: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  remainingSeconds: number;
  autoRenew: boolean;
  cancelledAt: string | null;
  revokedReason: string | null;
  verifiedByBackendAt: string;
  entitlement: SignedEntitlementLease;
}

let cachedAsymmetricKeys: { privateKey: crypto.KeyObject; publicKey: crypto.KeyObject; publicKeySpkiBase64: string } | null = null;

function decodePemOrBase64(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('-----BEGIN')) {
    return trimmed.replace(/\\n/g, '\n');
  }
  return Buffer.from(trimmed, 'base64').toString('utf8');
}

function getEntitlementKeyPair(): {
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicKeySpkiBase64: string;
} {
  if (cachedAsymmetricKeys) {
    return cachedAsymmetricKeys;
  }

  if (env.ENTITLEMENT_SIGNING_PRIVATE_KEY) {
    const privatePem = decodePemOrBase64(env.ENTITLEMENT_SIGNING_PRIVATE_KEY);
    const privateKey = crypto.createPrivateKey(privatePem);
    const publicKey = env.ENTITLEMENT_SIGNING_PUBLIC_KEY
      ? crypto.createPublicKey(decodePemOrBase64(env.ENTITLEMENT_SIGNING_PUBLIC_KEY))
      : crypto.createPublicKey(privateKey);
    const publicKeySpkiBase64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    cachedAsymmetricKeys = { privateKey, publicKey, publicKeySpkiBase64 };
    return cachedAsymmetricKeys;
  }

  if (env.NODE_ENV === 'production' || env.NODE_ENV === 'staging') {
    throw new AppError(
      'ENTITLEMENT_SIGNING_PRIVATE_KEY is required in staging/production.',
      500,
      'ENTITLEMENT_KEY_MISSING'
    );
  }

  // Ephemeral runtime ECDSA P-256 keypair strictly for local dev/test (zero private keys embedded in source)
  const generated = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKeySpkiBase64 = generated.publicKey
    .export({ type: 'spki', format: 'der' })
    .toString('base64');
  cachedAsymmetricKeys = {
    privateKey: generated.privateKey,
    publicKey: generated.publicKey,
    publicKeySpkiBase64,
  };
  return cachedAsymmetricKeys;
}

export function getEntitlementPublicKeySpkiBase64(): string {
  return getEntitlementKeyPair().publicKeySpkiBase64;
}

export function canonicalLeasePayload(lease: Omit<SignedEntitlementLease, 'signature'>): string {
  return [
    `v${lease.version}`,
    lease.leaseId,
    lease.userId,
    lease.subscriptionId ?? 'none',
    lease.planCode,
    lease.status,
    lease.hasAccess ? '1' : '0',
    lease.issuedAtMs,
    lease.serverNowMs,
    lease.expiresAtMs,
    lease.remainingSeconds,
    lease.maxOfflineGraceSeconds,
  ].join('|');
}

export function signEntitlementLease(
  payload: Omit<SignedEntitlementLease, 'signature'>,
  privateKeyOverride?: crypto.KeyObject
): SignedEntitlementLease {
  const signingKey = privateKeyOverride ?? getEntitlementKeyPair().privateKey;
  const canonical = canonicalLeasePayload(payload);
  // Standard ASN.1 DER Base64 ECDSA-SHA256 signature — natively verifiable on Android API 24–36 via SHA256withECDSA
  const signature = crypto.sign('sha256', Buffer.from(canonical, 'utf8'), signingKey).toString('base64');
  return { ...payload, signature };
}

/**
 * Verifies an asymmetric ECDSA P-256 server-signed entitlement lease using monotonic elapsed time
 * and account identity binding, defeating local tampering, clock rollback, and cross-account replay.
 */
export function verifySignedEntitlementLease(
  lease: SignedEntitlementLease,
  monotonicElapsedMs: number,
  expectedUserId?: string,
  publicKeyOverride?: crypto.KeyObject | string
): { valid: boolean; reason: string; effectiveRemainingSeconds: number } {
  if (
    !lease ||
    lease.version !== 2 ||
    lease.algorithm !== 'ES256' ||
    !lease.leaseId ||
    !lease.userId ||
    !lease.signature
  ) {
    return { valid: false, reason: 'MALFORMED_LEASE', effectiveRemainingSeconds: 0 };
  }

  if (expectedUserId && lease.userId !== expectedUserId) {
    return { valid: false, reason: 'ACCOUNT_MISMATCH', effectiveRemainingSeconds: 0 };
  }

  let verifyKey: crypto.KeyObject;
  if (!publicKeyOverride) {
    verifyKey = getEntitlementKeyPair().publicKey;
  } else if (typeof publicKeyOverride === 'string') {
    verifyKey = crypto.createPublicKey({
      key: Buffer.from(publicKeyOverride, 'base64'),
      format: 'der',
      type: 'spki',
    });
  } else {
    verifyKey = publicKeyOverride;
  }

  const { signature, ...unsigned } = lease;
  const canonical = canonicalLeasePayload(unsigned);
  let sigOk = false;
  try {
    sigOk = crypto.verify(
      'sha256',
      Buffer.from(canonical, 'utf8'),
      verifyKey,
      Buffer.from(signature, 'base64')
    );
  } catch {
    sigOk = false;
  }
  if (!sigOk) {
    return { valid: false, reason: 'INVALID_LEASE_SIGNATURE', effectiveRemainingSeconds: 0 };
  }

  if (!lease.hasAccess || (lease.status !== 'trial' && lease.status !== 'active')) {
    return { valid: false, reason: 'NO_ACTIVE_ENTITLEMENT', effectiveRemainingSeconds: 0 };
  }

  if (lease.expiresAtMs <= lease.serverNowMs || lease.remainingSeconds <= 0) {
    return { valid: false, reason: 'LEASE_EXPIRED', effectiveRemainingSeconds: 0 };
  }

  // Negative or non-finite monotonic elapsed time indicates tampering or reboot anomaly
  if (!Number.isFinite(monotonicElapsedMs) || monotonicElapsedMs < 0) {
    return { valid: false, reason: 'CLOCK_ANOMALY_DETECTED', effectiveRemainingSeconds: 0 };
  }

  const elapsedSeconds = Math.floor(monotonicElapsedMs / 1000);
  if (elapsedSeconds > lease.maxOfflineGraceSeconds) {
    return { valid: false, reason: 'OFFLINE_GRACE_EXCEEDED', effectiveRemainingSeconds: 0 };
  }

  const remaining = Math.max(0, lease.remainingSeconds - elapsedSeconds);
  if (remaining <= 0) {
    return { valid: false, reason: 'LEASE_EXPIRED', effectiveRemainingSeconds: 0 };
  }

  return { valid: true, reason: 'OK', effectiveRemainingSeconds: remaining };
}

export async function listSubscriptionPlans() {
  const res = await query<{
    id: string;
    code: string;
    name: string;
    description: string;
    billing_cycle: 'trial' | 'monthly' | 'yearly';
    price_inr: number;
    price_paise: number;
    duration_hours: number;
    features: string[];
  }>(
    `SELECT id, code, name, description, billing_cycle, price_inr, price_paise, duration_hours, features
     FROM subscription_plans
     WHERE is_active = TRUE
     ORDER BY price_inr ASC`
  );

  return res.rows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description,
    billingCycle: p.billing_cycle,
    priceInr: Number(p.price_inr),
    pricePaise: Number(p.price_paise),
    durationHours: Number(p.duration_hours),
    features: Array.isArray(p.features) ? p.features : [],
  }));
}

export async function getAuthoritativeSubscription(
  userId: string
): Promise<AuthoritativeSubscription> {
  return withTransaction(async (client) => {
    // Use PostgreSQL server clock for authoritative evaluation (immune to device clock manipulation)
    const clockRes = await client.query<{ server_now: Date }>('SELECT NOW() AS server_now');
    const serverNow = new Date(clockRes.rows[0].server_now);
    const serverNowMs = serverNow.getTime();

    const subRes = await client.query<{
      id: string;
      plan_code: string;
      plan_name: string;
      billing_cycle: 'trial' | 'monthly' | 'yearly';
      status: SubscriptionStatus;
      starts_at: Date;
      expires_at: Date;
      cancelled_at: Date | null;
      auto_renew: boolean;
      revoked_reason: string | null;
    }>(
      `SELECT us.id, us.plan_code, sp.name AS plan_name, sp.billing_cycle,
              us.status, us.starts_at, us.expires_at, us.cancelled_at, us.auto_renew, us.revoked_reason
       FROM user_subscriptions us
       JOIN subscription_plans sp ON sp.id = us.plan_id
       WHERE us.user_id = $1
       ORDER BY
         CASE WHEN us.status = 'active' THEN 0 WHEN us.status = 'trial' THEN 1 ELSE 2 END,
         us.created_at DESC
       LIMIT 1`,
      [userId]
    );

    const sub = subRes.rows[0];
    if (!sub) {
      const lease = signEntitlementLease({
        version: 2,
        algorithm: 'ES256',
        leaseId: crypto.randomUUID(),
        userId,
        subscriptionId: null,
        planCode: 'none',
        status: 'expired',
        hasAccess: false,
        issuedAtMs: serverNowMs,
        serverNowMs,
        expiresAtMs: 0,
        remainingSeconds: 0,
        maxOfflineGraceSeconds: 0,
      });

      return {
        subscriptionId: null,
        planCode: 'none',
        planName: 'No Active Plan',
        billingCycle: 'trial',
        status: 'expired',
        hasAccess: false,
        isTrial: false,
        startsAt: null,
        expiresAt: null,
        remainingSeconds: 0,
        autoRenew: false,
        cancelledAt: null,
        revokedReason: null,
        verifiedByBackendAt: serverNow.toISOString(),
        entitlement: lease,
      };
    }

    const expiresAtMs = new Date(sub.expires_at).getTime();
    let effectiveStatus: SubscriptionStatus = sub.status;
    let remainingSeconds = Math.max(0, Math.floor((expiresAtMs - serverNowMs) / 1000));

    // Check if the subscription's linked payment was refunded
    const refundedTx = await client.query<{ id: string }>(
      `SELECT id FROM payment_transactions
       WHERE subscription_id = $1 AND status = 'refunded'
       LIMIT 1`,
      [sub.id]
    );
    if (refundedTx.rows.length > 0 && effectiveStatus !== 'refunded') {
      effectiveStatus = 'refunded';
      remainingSeconds = 0;
      await client.query(
        `UPDATE user_subscriptions
         SET status = 'refunded', auto_renew = FALSE, revoked_reason = COALESCE(revoked_reason, 'Linked payment refunded'), updated_at = NOW()
         WHERE id = $1`,
        [sub.id]
      );
    } else if ((effectiveStatus === 'trial' || effectiveStatus === 'active') && remainingSeconds <= 0) {
      effectiveStatus = 'expired';
      remainingSeconds = 0;
      await client.query(
        `UPDATE user_subscriptions SET status = 'expired', updated_at = NOW() WHERE id = $1`,
        [sub.id]
      );
    }

    const hasAccess =
      (effectiveStatus === 'trial' || effectiveStatus === 'active') && remainingSeconds > 0;

    if (!hasAccess) {
      remainingSeconds = 0;
    }

    // The Android verifier rejects leases with remainingSeconds > 366 days (RideAssistConfigStore
    // MAX_ALLOWED_REMAINING_SECONDS). Long subscriptions (yearly + admin extension) would lock paying users
    // out, so cap the lease; it is re-issued on every refresh, so no paid time is lost.
    const leaseRemainingSeconds = Math.min(remainingSeconds, MAX_LEASE_REMAINING_SECONDS);

    const maxOfflineGraceSeconds = hasAccess
      ? Math.min(leaseRemainingSeconds, env.ENTITLEMENT_OFFLINE_GRACE_SECONDS)
      : 0;

    const lease = signEntitlementLease({
      version: 2,
      algorithm: 'ES256',
      leaseId: crypto.randomUUID(),
      userId,
      subscriptionId: sub.id,
      planCode: sub.plan_code,
      status: effectiveStatus,
      hasAccess,
      issuedAtMs: serverNowMs,
      serverNowMs,
      expiresAtMs: hasAccess ? expiresAtMs : 0,
      remainingSeconds: leaseRemainingSeconds,
      maxOfflineGraceSeconds,
    });

    return {
      subscriptionId: sub.id,
      planCode: sub.plan_code,
      planName: sub.plan_name,
      billingCycle: sub.billing_cycle,
      status: effectiveStatus,
      hasAccess,
      isTrial: effectiveStatus === 'trial',
      startsAt: new Date(sub.starts_at).toISOString(),
      expiresAt: new Date(sub.expires_at).toISOString(),
      remainingSeconds,
      autoRenew: Boolean(sub.auto_renew),
      cancelledAt: sub.cancelled_at ? new Date(sub.cancelled_at).toISOString() : null,
      revokedReason: sub.revoked_reason,
      verifiedByBackendAt: serverNow.toISOString(),
      entitlement: lease,
    };
  }, { userId, role: 'system_auth' });
}

export async function activatePaidSubscriptionInTx(
  client: QueryExecutor,
  userId: string,
  planId: string
): Promise<{ subscriptionId: string; planCode: string; planName: string; startsAt: string; expiresAt: string }> {
  const planRes = await client.query<{
    id: string;
    code: string;
    name: string;
    duration_hours: number;
  }>(
    'SELECT id, code, name, duration_hours FROM subscription_plans WHERE id = $1 AND is_active = TRUE LIMIT 1',
    [planId]
  );
  const plan = planRes.rows[0];
  if (!plan) {
    throw new AppError('Subscription plan not found.', 404, 'PLAN_NOT_FOUND');
  }

  // Unused PAID time (status 'active', not free trials) carries over so renewing early never loses days.
  const carryRes = await client.query<{ expires_at: Date }>(
    `SELECT expires_at FROM user_subscriptions
     WHERE user_id = $1 AND status = 'active' AND expires_at > NOW()
     ORDER BY expires_at DESC LIMIT 1`,
    [userId]
  );

  // Supersede any previous active or trial subscription cleanly so single-active constraint holds
  await client.query(
    `UPDATE user_subscriptions
     SET status = 'expired', updated_at = NOW()
     WHERE user_id = $1 AND status IN ('trial', 'active')`,
    [userId]
  );

  const nowRes = await client.query<{ server_now: Date }>('SELECT NOW() AS server_now');
  const startsAt = new Date(nowRes.rows[0].server_now);
  const carriedOverMs = carryRes.rows[0]
    ? Math.max(0, new Date(carryRes.rows[0].expires_at).getTime() - startsAt.getTime())
    : 0;
  const expiresAt = new Date(
    startsAt.getTime() + Number(plan.duration_hours) * 3600 * 1000 + carriedOverMs
  );

  const inserted = await client.query<{ id: string }>(
    `INSERT INTO user_subscriptions
      (user_id, plan_id, plan_code, status, starts_at, expires_at, auto_renew, renewal_consent_granted)
     VALUES ($1, $2, $3, 'active', $4, $5, FALSE, FALSE)
     RETURNING id`,
    [userId, plan.id, plan.code, startsAt, expiresAt]
  );

  return {
    subscriptionId: inserted.rows[0].id,
    planCode: plan.code,
    planName: plan.name,
    startsAt: startsAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

export async function revokeSubscriptionForRefundInTx(
  client: QueryExecutor,
  userId: string,
  subscriptionId: string | null,
  reason: string
): Promise<void> {
  if (subscriptionId) {
    await client.query(
      `UPDATE user_subscriptions
       SET status = 'refunded', auto_renew = FALSE, revoked_reason = $1, updated_at = NOW()
       WHERE id = $2 AND user_id = $3`,
      [reason, subscriptionId, userId]
    );
  } else {
    await client.query(
      `UPDATE user_subscriptions
       SET status = 'refunded', auto_renew = FALSE, revoked_reason = $1, updated_at = NOW()
       WHERE user_id = $2 AND status = 'active'`,
      [reason, userId]
    );
  }

  await client.query(
    `UPDATE ride_preferences
     SET assistant_active = FALSE, floating_overlay_enabled = FALSE, updated_at = NOW()
     WHERE user_id = $1`,
    [userId]
  );
}

export async function cancelUserSubscription(userId: string, reason?: string) {
  const current = await getAuthoritativeSubscription(userId);
  if (!current.subscriptionId) {
    throw new AppError('No subscription found to cancel.', 404, 'SUBSCRIPTION_NOT_FOUND');
  }
  if (!current.hasAccess) {
    throw new AppError(
      'Subscription is already expired, cancelled, or refunded.',
      400,
      'INVALID_SUBSCRIPTION_STATE'
    );
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE user_subscriptions
       SET status = 'cancelled',
           auto_renew = FALSE,
           cancelled_at = NOW(),
           revoked_reason = $1,
           updated_at = NOW()
       WHERE user_id = $2 AND status IN ('trial', 'active')`,
      [reason?.trim() || 'Cancelled by driver', userId]
    );

    await client.query(
      `UPDATE ride_preferences
       SET assistant_active = FALSE, floating_overlay_enabled = FALSE, updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );
  }, { userId, role: 'system_auth' });

  return getAuthoritativeSubscription(userId);
}

export async function getDriverSubscriptionHistory(userId: string) {
  const subsRes = await query<{
    id: string;
    plan_code: string;
    plan_name: string;
    billing_cycle: 'trial' | 'monthly' | 'yearly';
    price_inr: number;
    status: string;
    starts_at: Date;
    expires_at: Date;
    cancelled_at: Date | null;
    revoked_reason: string | null;
    created_at: Date;
  }>(
    `SELECT us.id, us.plan_code, sp.name AS plan_name, sp.billing_cycle, sp.price_inr,
            us.status, us.starts_at, us.expires_at, us.cancelled_at, us.revoked_reason, us.created_at
     FROM user_subscriptions us
     JOIN subscription_plans sp ON sp.id = us.plan_id
     WHERE us.user_id = $1
     ORDER BY us.created_at DESC
     LIMIT 50`,
    [userId]
  );

  const txRes = await query<{
    subscription_id: string | null;
    amount_paise: number;
    status: string;
    refund_status: string;
    razorpay_payment_id: string | null;
  }>(
    `SELECT subscription_id, amount_paise, status, refund_status, razorpay_payment_id
     FROM payment_transactions
     WHERE user_id = $1 AND subscription_id IS NOT NULL
     ORDER BY created_at DESC`,
    [userId]
  );

  const txBySub = new Map<
    string,
    { amountPaidInr: number; paymentStatus: string; refundStatus: string; paymentId: string | null }
  >();
  for (const t of txRes.rows) {
    if (t.subscription_id && !txBySub.has(t.subscription_id)) {
      txBySub.set(t.subscription_id, {
        amountPaidInr: Number(t.amount_paise) / 100,
        paymentStatus: t.status,
        refundStatus: t.refund_status,
        paymentId: t.razorpay_payment_id,
      });
    }
  }

  const nowMs = Date.now();
  return subsRes.rows.map((s) => {
    const expired = new Date(s.expires_at).getTime() <= nowMs;
    const effectiveStatus =
      (s.status === 'trial' || s.status === 'active') && expired ? 'expired' : s.status;
    const linkedTx = txBySub.get(s.id);
    const isTrial = s.plan_code === 'free_trial_24h';

    return {
      id: s.id,
      planCode: s.plan_code,
      planName: s.plan_name,
      billingCycle: s.billing_cycle,
      startsAt: new Date(s.starts_at).toISOString(),
      expiresAt: new Date(s.expires_at).toISOString(),
      amountPaidInr: isTrial ? 0 : (linkedTx?.amountPaidInr ?? Number(s.price_inr)),
      paymentStatus: isTrial ? 'free_trial' : (linkedTx?.paymentStatus ?? 'unpaid'),
      refundStatus: linkedTx?.refundStatus ?? 'none',
      paymentId: linkedTx?.paymentId ?? null,
      subscriptionStatus: effectiveStatus,
      cancelledAt: s.cancelled_at ? new Date(s.cancelled_at).toISOString() : null,
      revokedReason: s.revoked_reason,
      createdAt: new Date(s.created_at).toISOString(),
    };
  });
}
