import { commitThenThrow, isUsingInMemoryDb, query, QueryExecutor, withTransaction } from '../config/database';
import {
  decryptCouponCode,
  encryptCouponCode,
  generateSixDigitCouponCode,
  hashCouponCode,
  maskCouponCode,
} from '../utils/crypto';
import { AppError } from '../utils/errors';
import { withDistributedLock } from '../utils/distributedLock';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { listCouponDeliveries } from './couponDeliveryService';
import {
  activatePaidSubscriptionInTx,
  getAuthoritativeSubscription,
} from './subscriptionService';

export type CouponStatus = 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'REVOKED';

// Per-coupon / per-user distributed mutex
async function withCouponLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return withDistributedLock(`coupon:${key}`, fn);
}

export interface IssueCouponInput {
  transactionId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  planId: string;
  codeGenerator?: () => string;
}

export interface IssuedCouponResult {
  couponId: string;
  couponCode: string;
  expiresAt: string;
  alreadyIssued: boolean;
}

/**
 * Generates and persists a unique 6-digit numeric coupon inside an existing payment verification
 * transaction. Strictly idempotent per payment_transaction_id / razorpay_order_id.
 */
export async function issueCouponForVerifiedPaymentInTx(
  client: QueryExecutor,
  input: IssueCouponInput
): Promise<IssuedCouponResult> {
  const existing = await client.query<{
    id: string;
    coupon_code_encrypted: string;
    expires_at: Date;
  }>(
    `SELECT id, coupon_code_encrypted, expires_at
     FROM subscription_coupons
     WHERE payment_transaction_id = $1 OR razorpay_order_id = $2
     LIMIT 1`,
    [input.transactionId, input.razorpayOrderId]
  );

  if (existing.rows[0]) {
    return {
      couponId: existing.rows[0].id,
      couponCode: decryptCouponCode(existing.rows[0].coupon_code_encrypted),
      expiresAt: new Date(existing.rows[0].expires_at).toISOString(),
      alreadyIssued: true,
    };
  }

  const nowRes = await client.query<{ server_now: Date }>('SELECT NOW() AS server_now');
  const createdAt = new Date(nowRes.rows[0].server_now);
  // 24-hour redemption window from successful coupon issuance
  const expiresAt = new Date(createdAt.getTime() + 24 * 3600 * 1000);

  const generateCode = input.codeGenerator ?? generateSixDigitCouponCode;
  const maxAttempts = 15;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const plainCode = generateCode();
    if (!/^\d{6}$/.test(plainCode)) {
      throw new AppError('Generated coupon code failed 6-digit validation.', 500, 'COUPON_GENERATION_ERROR');
    }

    const codeHash = hashCouponCode(plainCode);
    const codeEncrypted = encryptCouponCode(plainCode);

    // Ensure hash does not already exist before inserting (avoids aborting outer transaction on collision)
    const collisionCheck = await client.query<{ id: string }>(
      `SELECT id FROM subscription_coupons WHERE coupon_code_hash = $1 LIMIT 1`,
      [codeHash]
    );
    if (collisionCheck.rows.length > 0) {
      logger.warn('Coupon code hash collision detected, retrying generation', { attempt });
      continue;
    }

    const inserted = await client.query<{ id: string; expires_at: Date }>(
      `INSERT INTO subscription_coupons (
         coupon_code_hash,
         coupon_code_encrypted,
         payment_transaction_id,
         razorpay_order_id,
         razorpay_payment_id,
         subscription_plan_id,
         coupon_status,
         created_at,
         expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7, $8)
       RETURNING id, expires_at`,
      [
        codeHash,
        codeEncrypted,
        input.transactionId,
        input.razorpayOrderId,
        input.razorpayPaymentId,
        input.planId,
        createdAt,
        expiresAt,
      ]
    );

    logger.info('Issued subscription coupon for verified payment', {
      couponId: inserted.rows[0].id,
      transactionId: input.transactionId,
      orderId: input.razorpayOrderId,
      expiresAt: expiresAt.toISOString(),
    });

    return {
      couponId: inserted.rows[0].id,
      couponCode: plainCode,
      expiresAt: new Date(inserted.rows[0].expires_at).toISOString(),
      alreadyIssued: false,
    };
  }

  throw new AppError(
    'Unable to generate a unique coupon code after multiple attempts.',
    500,
    'COUPON_COLLISION_EXHAUSTED'
  );
}

/**
 * Atomically validates and redeems a 6-digit coupon for an authenticated driver,
 * activating the linked subscription plan starting at redemption time.
 */
export async function redeemCouponForUser(userId: string, rawCouponCode: string) {
  const couponCode = rawCouponCode.trim();
  if (!/^\d{6}$/.test(couponCode)) {
    throw new AppError(
      'Coupon code must be exactly 6 numeric digits.',
      400,
      'INVALID_COUPON_FORMAT'
    );
  }

  const codeHash = hashCouponCode(couponCode);
  const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';

  const redemption = await withCouponLock(`user:${userId}`, () =>
    withCouponLock(`coupon:${codeHash}`, () =>
      withTransaction(async (client) => {
      const clockRes = await client.query<{ server_now: Date }>('SELECT NOW() AS server_now');
      const serverNow = new Date(clockRes.rows[0].server_now);
      const serverNowMs = serverNow.getTime();

      // Per-account brute-force lockout: 6-digit codes are guessable, and IP-based limits alone are bypassable.
      const lockRes = await client.query<{ coupon_failed_attempts: number; coupon_locked_until: Date | null }>(
        `SELECT coupon_failed_attempts, coupon_locked_until FROM users WHERE id = $1 LIMIT 1${forUpdateClause}`,
        [userId]
      );
      const lockedUntil = lockRes.rows[0]?.coupon_locked_until;
      if (lockedUntil && new Date(lockedUntil).getTime() > serverNowMs) {
        throw new AppError(
          'Too many incorrect activation codes. Please try again later or contact support.',
          429,
          'COUPON_ATTEMPTS_LOCKED',
          { retryAfterSeconds: Math.ceil((new Date(lockedUntil).getTime() - serverNowMs) / 1000) }
        );
      }

      const couponRes = await client.query<{
        id: string;
        payment_transaction_id: string;
        subscription_plan_id: string;
        coupon_status: CouponStatus;
        expires_at: Date;
        plan_code: string;
        plan_name: string;
        billing_cycle: 'trial' | 'monthly' | 'yearly';
      }>(
        `SELECT sc.id, sc.payment_transaction_id, sc.subscription_plan_id, sc.coupon_status,
                sc.expires_at, sp.code AS plan_code, sp.name AS plan_name, sp.billing_cycle
         FROM subscription_coupons sc
         JOIN subscription_plans sp ON sp.id = sc.subscription_plan_id
         WHERE sc.coupon_code_hash = $1
         LIMIT 1${forUpdateClause}`,
        [codeHash]
      );

      const coupon = couponRes.rows[0];
      if (!coupon) {
        const lockUntil = new Date(serverNowMs + env.COUPON_LOCKOUT_MINUTES * 60 * 1000);
        await client.query(
          `UPDATE users
           SET coupon_failed_attempts = CASE
                 WHEN coupon_locked_until IS NOT NULL AND coupon_locked_until <= $3 THEN 1
                 ELSE coupon_failed_attempts + 1
               END,
               coupon_locked_until = CASE
                 WHEN (CASE WHEN coupon_locked_until IS NOT NULL AND coupon_locked_until <= $3 THEN 1
                            ELSE coupon_failed_attempts + 1 END) >= $1 THEN $2
                 ELSE NULL
               END
           WHERE id = $4`,
          [env.COUPON_MAX_FAILED_ATTEMPTS, lockUntil, serverNow, userId]
        );
        // commitThenThrow: the failed-attempt counter must persist (a plain throw rolls it back).
        throw commitThenThrow(new AppError('Invalid or expired coupon code.', 400, 'INVALID_COUPON'));
      }

      if (coupon.coupon_status === 'REVOKED') {
        throw new AppError(
          'This coupon has been revoked and cannot be redeemed.',
          400,
          'COUPON_REVOKED'
        );
      }

      if (coupon.coupon_status === 'REDEEMED') {
        throw new AppError(
          'This coupon has already been redeemed.',
          409,
          'COUPON_ALREADY_REDEEMED'
        );
      }

      if (
        coupon.coupon_status === 'EXPIRED' ||
        new Date(coupon.expires_at).getTime() <= serverNowMs
      ) {
        throw new AppError('This coupon has expired.', 400, 'COUPON_EXPIRED');
      }

      if (coupon.coupon_status !== 'ACTIVE') {
        throw new AppError('Coupon is not eligible for redemption.', 400, 'INVALID_COUPON');
      }

      // Check if the driver already has an active non-expired paid subscription
      const activeSubRes = await client.query<{ id: string; expires_at: Date }>(
        `SELECT id, expires_at
         FROM user_subscriptions
         WHERE user_id = $1 AND status = 'active' AND expires_at > $2
         LIMIT 1`,
        [userId, serverNow]
      );
      if (activeSubRes.rows.length > 0) {
        throw new AppError(
          'You already have an active paid subscription.',
          409,
          'ACTIVE_SUBSCRIPTION_EXISTS'
        );
      }

      // Activate the exact purchased subscription plan starting at redemption time
      const activated = await activatePaidSubscriptionInTx(
        client,
        userId,
        coupon.subscription_plan_id
      );

      const updatedCoupon = await client.query<{ id: string }>(
        `UPDATE subscription_coupons
         SET coupon_status = 'REDEEMED',
             user_id = $1,
             redeemed_by = $1,
             redeemed_at = $2,
             subscription_id = $3
         WHERE id = $4 AND coupon_status = 'ACTIVE'
         RETURNING id`,
        [userId, serverNow, activated.subscriptionId, coupon.id]
      );

      if (updatedCoupon.rows.length === 0) {
        throw new AppError(
          'This coupon has already been redeemed.',
          409,
          'COUPON_ALREADY_REDEEMED'
        );
      }

      // Link the website payment transaction to the redeeming user & subscription for history
      await client.query(
        `UPDATE payment_transactions
         SET user_id = COALESCE(user_id, $1),
             subscription_id = $2,
             updated_at = NOW()
         WHERE id = $3`,
        [userId, activated.subscriptionId, coupon.payment_transaction_id]
      );

      await client.query(
        `INSERT INTO notification_logs (user_id, channel, title, body, delivery_status, metadata)
         VALUES ($1, 'subscription_reminder', 'Subscription Activated', $2, 'sent', $3::jsonb)`,
        [
          userId,
          `${activated.planName} is now active until ${activated.expiresAt}.`,
          JSON.stringify({
            subscriptionId: activated.subscriptionId,
            couponId: coupon.id,
          }),
        ]
      );

      await client.query(
        `UPDATE users SET coupon_failed_attempts = 0, coupon_locked_until = NULL WHERE id = $1`,
        [userId]
      );

      return {
        couponId: coupon.id,
        billingCycle: coupon.billing_cycle,
        ...activated,
      };
    }, { userId, role: 'system_auth' })
    )
  );

  const authoritativeSubscription = await getAuthoritativeSubscription(userId);

  logger.info('Coupon redeemed and subscription activated', {
    couponId: redemption.couponId,
    userId,
    subscriptionId: redemption.subscriptionId,
    planCode: redemption.planCode,
  });

  return {
    success: true,
    message: 'Subscription activated successfully',
    subscription: {
      plan: redemption.billingCycle === 'yearly' ? 'Yearly' : 'Monthly',
      planCode: redemption.planCode,
      planName: redemption.planName,
      status: 'ACTIVE' as const,
      startDate: redemption.startsAt,
      expiryDate: redemption.expiresAt,
    },
    authoritativeSubscription,
  };
}

export interface AdminCouponListFilters {
  page?: number;
  limit?: number;
  status?: CouponStatus;
  planCode?: 'monthly_199' | 'yearly_1999';
  paymentId?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
}

function computeEffectiveCouponStatus(status: CouponStatus, expiresAt: Date): CouponStatus {
  if (status === 'ACTIVE' && new Date(expiresAt).getTime() <= Date.now()) {
    return 'EXPIRED';
  }
  return status;
}

export async function listAdminCoupons(
  filters: AdminCouponListFilters,
  actorRole: 'admin' | 'super_admin'
) {
  const safePage = Number.isFinite(filters.page) ? Math.max(1, Math.trunc(filters.page!)) : 1;
  const safeLimit = Number.isFinite(filters.limit)
    ? Math.min(Math.max(1, Math.trunc(filters.limit!)), 100)
    : 25;
  const offset = (safePage - 1) * safeLimit;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.status) {
    if (filters.status === 'EXPIRED') {
      conditions.push(`(sc.coupon_status = 'EXPIRED' OR (sc.coupon_status = 'ACTIVE' AND sc.expires_at <= NOW()))`);
    } else if (filters.status === 'ACTIVE') {
      conditions.push(`(sc.coupon_status = 'ACTIVE' AND sc.expires_at > NOW())`);
    } else {
      params.push(filters.status);
      conditions.push(`sc.coupon_status = $${params.length}`);
    }
  }

  if (filters.planCode) {
    params.push(filters.planCode);
    conditions.push(`sp.code = $${params.length}`);
  }

  if (filters.paymentId && filters.paymentId.trim()) {
    params.push(`%${filters.paymentId.trim()}%`);
    conditions.push(`(sc.razorpay_payment_id ILIKE $${params.length} OR sc.razorpay_order_id ILIKE $${params.length})`);
  }

  if (filters.fromDate) {
    params.push(new Date(filters.fromDate));
    conditions.push(`sc.created_at >= $${params.length}`);
  }

  if (filters.toDate) {
    params.push(new Date(filters.toDate));
    conditions.push(`sc.created_at <= $${params.length}`);
  }

  if (filters.search && filters.search.trim()) {
    params.push(`%${filters.search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(sc.razorpay_order_id ILIKE $${idx} OR sc.razorpay_payment_id ILIKE $${idx} OR COALESCE(u.phone_number, '') ILIKE $${idx} OR COALESCE(dp.full_name, '') ILIKE $${idx})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM subscription_coupons sc
     JOIN subscription_plans sp ON sp.id = sc.subscription_plan_id
     LEFT JOIN users u ON u.id = sc.redeemed_by
     LEFT JOIN driver_profiles dp ON dp.user_id = u.id
     ${whereClause}`,
    params
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const listParams = [...params, safeLimit, offset];
  const res = await query<{
    id: string;
    coupon_code_encrypted: string;
    payment_transaction_id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    amount_paise: number;
    plan_code: string;
    plan_name: string;
    billing_cycle: string;
    coupon_status: CouponStatus;
    created_at: Date;
    expires_at: Date;
    redeemed_at: Date | null;
    redeemed_by: string | null;
    revoked_at: Date | null;
    revocation_reason: string | null;
    customer_name: string | null;
    customer_email: string | null;
    customer_phone: string | null;
    driver_name: string | null;
    driver_phone: string | null;
    issue_source: 'payment' | 'admin_test';
    issue_note: string | null;
  }>(
    `SELECT sc.id, sc.coupon_code_encrypted, sc.payment_transaction_id,
            sc.razorpay_order_id, sc.razorpay_payment_id, COALESCE(pt.amount_paise, 0) AS amount_paise,
            sc.issue_source, sc.issue_note,
            sp.code AS plan_code, sp.name AS plan_name, sp.billing_cycle,
            sc.coupon_status, sc.created_at, sc.expires_at,
            sc.redeemed_at, sc.redeemed_by, sc.revoked_at, sc.revocation_reason,
            pt.customer_name, pt.customer_email, pt.customer_phone,
            dp.full_name AS driver_name, u.phone_number AS driver_phone
     FROM subscription_coupons sc
     LEFT JOIN payment_transactions pt ON pt.id = sc.payment_transaction_id
     JOIN subscription_plans sp ON sp.id = sc.subscription_plan_id
     LEFT JOIN users u ON u.id = sc.redeemed_by
     LEFT JOIN driver_profiles dp ON dp.user_id = u.id
     ${whereClause}
     ORDER BY sc.created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  const isSuperAdmin = actorRole === 'super_admin';

  return {
    items: res.rows.map((r) => {
      const plainCode = decryptCouponCode(r.coupon_code_encrypted);
      const effectiveStatus = computeEffectiveCouponStatus(r.coupon_status, r.expires_at);
      return {
        id: r.id,
        couponCode: isSuperAdmin ? plainCode : maskCouponCode(plainCode),
        maskedCode: maskCouponCode(plainCode),
        canReveal: isSuperAdmin,
        paymentTransactionId: r.payment_transaction_id,
        razorpayOrderId: r.razorpay_order_id,
        razorpayPaymentId: r.razorpay_payment_id,
        amountPaise: Number(r.amount_paise),
        amountInr: Number(r.amount_paise) / 100,
        planCode: r.plan_code,
        planName: r.plan_name,
        billingCycle: r.billing_cycle,
        status: effectiveStatus,
        createdAt: new Date(r.created_at).toISOString(),
        expiresAt: new Date(r.expires_at).toISOString(),
        redeemedAt: r.redeemed_at ? new Date(r.redeemed_at).toISOString() : null,
        // Buyer = who paid on the website; redeemer = driver account that used the code
        customerName: r.customer_name,
        customerEmail: r.customer_email,
        customerPhone: r.customer_phone,
        redeemedByUserId: r.redeemed_by,
        redeemedByName: r.redeemed_by ? r.driver_name ?? null : null,
        redeemedByPhone: r.redeemed_by ? r.driver_phone ?? null : null,
        revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
        revocationReason: r.revocation_reason,
        isTestCoupon: r.issue_source === 'admin_test',
        issueNote: r.issue_note,
      };
    }),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      hasMore: offset + res.rows.length < total,
    },
  };
}

export async function getAdminCouponDetail(
  couponId: string,
  actorAdminId: string,
  actorRole: 'admin' | 'super_admin'
) {
  const res = await query<{
    id: string;
    coupon_code_encrypted: string;
    payment_transaction_id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    amount_paise: number;
    payment_status: string;
    paid_at: Date | null;
    plan_code: string;
    plan_name: string;
    billing_cycle: string;
    duration_hours: number;
    coupon_status: CouponStatus;
    created_at: Date;
    expires_at: Date;
    redeemed_at: Date | null;
    redeemed_by: string | null;
    subscription_id: string | null;
    revoked_at: Date | null;
    revoked_by: string | null;
    revocation_reason: string | null;
    customer_name: string | null;
    customer_email: string | null;
    customer_phone: string | null;
    driver_name: string | null;
    driver_phone: string | null;
    issue_source: 'payment' | 'admin_test';
    issue_note: string | null;
  }>(
    `SELECT sc.id, sc.coupon_code_encrypted, sc.payment_transaction_id,
            sc.razorpay_order_id, sc.razorpay_payment_id, COALESCE(pt.amount_paise, 0) AS amount_paise,
            sc.issue_source, sc.issue_note,
            pt.status AS payment_status, pt.paid_at,
            sp.code AS plan_code, sp.name AS plan_name, sp.billing_cycle, sp.duration_hours,
            sc.coupon_status, sc.created_at, sc.expires_at,
            sc.redeemed_at, sc.redeemed_by, sc.subscription_id,
            sc.revoked_at, sc.revoked_by, sc.revocation_reason,
            pt.customer_name, pt.customer_email, pt.customer_phone,
            dp.full_name AS driver_name, u.phone_number AS driver_phone
     FROM subscription_coupons sc
     LEFT JOIN payment_transactions pt ON pt.id = sc.payment_transaction_id
     JOIN subscription_plans sp ON sp.id = sc.subscription_plan_id
     LEFT JOIN users u ON u.id = sc.redeemed_by
     LEFT JOIN driver_profiles dp ON dp.user_id = u.id
     WHERE sc.id = $1
     LIMIT 1`,
    [couponId]
  );

  const row = res.rows[0];
  if (!row) {
    throw new AppError('Subscription coupon not found.', 404, 'COUPON_NOT_FOUND');
  }

  const auditRes = await query<{
    id: string;
    action: string;
    actor_admin_id: string | null;
    details: Record<string, unknown>;
    created_at: Date;
  }>(
    `SELECT id, action, actor_admin_id, details, created_at
     FROM admin_audit_logs
     WHERE target_type = 'subscription_coupon' AND target_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [couponId]
  );

  const plainCode = decryptCouponCode(row.coupon_code_encrypted);
  const isSuperAdmin = actorRole === 'super_admin';

  if (isSuperAdmin) {
    await query(
      `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details)
       VALUES ($1, 'coupon.viewed', 'subscription_coupon', $2, $3::jsonb)`,
      [actorAdminId, couponId, JSON.stringify({ orderId: row.razorpay_order_id })],
      { userId: actorAdminId, role: 'system_auth' }
    );
  }

  return {
    id: row.id,
    couponCode: isSuperAdmin ? plainCode : maskCouponCode(plainCode),
    maskedCode: maskCouponCode(plainCode),
    canReveal: isSuperAdmin,
    status: computeEffectiveCouponStatus(row.coupon_status, row.expires_at),
    planCode: row.plan_code,
    planName: row.plan_name,
    billingCycle: row.billing_cycle,
    durationHours: Number(row.duration_hours),
    paymentTransactionId: row.payment_transaction_id,
    razorpayOrderId: row.razorpay_order_id,
    razorpayPaymentId: row.razorpay_payment_id,
    amountPaise: Number(row.amount_paise),
    amountInr: Number(row.amount_paise) / 100,
    paymentStatus: row.payment_status,
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    redeemedAt: row.redeemed_at ? new Date(row.redeemed_at).toISOString() : null,
    redeemedByUserId: row.redeemed_by,
    redeemedByName: row.redeemed_by ? row.driver_name ?? null : null,
    redeemedByPhone: row.redeemed_by ? row.driver_phone ?? null : null,
    subscriptionId: row.subscription_id,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    revokedBy: row.revoked_by,
    revocationReason: row.revocation_reason,
    isTestCoupon: row.issue_source === 'admin_test',
    issueNote: row.issue_note,
    whatsappDeliveries: await listCouponDeliveries(row.id),
    auditHistory: auditRes.rows.map((a) => ({
      id: a.id,
      action: a.action,
      actorAdminId: a.actor_admin_id,
      details: a.details,
      createdAt: new Date(a.created_at).toISOString(),
    })),
  };
}

export async function revealAdminCouponCode(
  couponId: string,
  actorAdminId: string,
  ipAddress?: string
) {
  const res = await query<{
    id: string;
    coupon_code_encrypted: string;
    razorpay_order_id: string;
    coupon_status: CouponStatus;
  }>(
    `SELECT id, coupon_code_encrypted, razorpay_order_id, coupon_status
     FROM subscription_coupons
     WHERE id = $1
     LIMIT 1`,
    [couponId]
  );

  const row = res.rows[0];
  if (!row) {
    throw new AppError('Subscription coupon not found.', 404, 'COUPON_NOT_FOUND');
  }

  const couponCode = decryptCouponCode(row.coupon_code_encrypted);

  await query(
    `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details, ip_address)
     VALUES ($1, 'coupon.copied', 'subscription_coupon', $2, $3::jsonb, $4)`,
    [
      actorAdminId,
      couponId,
      JSON.stringify({ orderId: row.razorpay_order_id, status: row.coupon_status }),
      ipAddress ?? null,
    ],
    { userId: actorAdminId, role: 'system_auth' }
  );

  return {
    couponId: row.id,
    couponCode,
  };
}

export async function revokeAdminCoupon(
  couponId: string,
  actorAdminId: string,
  reason: string,
  ipAddress?: string
) {
  return withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      coupon_status: CouponStatus;
      expires_at: Date;
      razorpay_order_id: string;
    }>(
      `SELECT id, coupon_status, expires_at, razorpay_order_id
       FROM subscription_coupons
       WHERE id = $1
       LIMIT 1`,
      [couponId]
    );

    const row = res.rows[0];
    if (!row) {
      throw new AppError('Subscription coupon not found.', 404, 'COUPON_NOT_FOUND');
    }

    if (row.coupon_status === 'REDEEMED') {
      throw new AppError(
        'A redeemed coupon cannot be revoked or modified.',
        409,
        'COUPON_ALREADY_REDEEMED'
      );
    }

    if (row.coupon_status === 'REVOKED') {
      throw new AppError('Coupon is already revoked.', 409, 'COUPON_ALREADY_REVOKED');
    }

    await client.query(
      `UPDATE subscription_coupons
       SET coupon_status = 'REVOKED',
           revoked_at = NOW(),
           revoked_by = $1,
           revocation_reason = $2
       WHERE id = $3`,
      [actorAdminId, reason.trim(), couponId]
    );

    await client.query(
      `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details, ip_address)
       VALUES ($1, 'coupon.revoked', 'subscription_coupon', $2, $3::jsonb, $4)`,
      [
        actorAdminId,
        couponId,
        JSON.stringify({ orderId: row.razorpay_order_id, reason: reason.trim() }),
        ipAddress ?? null,
      ]
    );

    return {
      couponId,
      status: 'REVOKED' as const,
      revocationReason: reason.trim(),
    };
  }, { userId: actorAdminId, role: 'system_auth' });
}

/**
 * Razorpay test phase: a super admin issues a coupon with no payment so the in-app redemption
 * flow can be tested. Marked issue_source = 'admin_test'; disabled by default in staging/production.
 */
export async function issueAdminTestCoupon(input: {
  adminId: string;
  planCode: 'monthly_199' | 'yearly_1999';
  validityHours?: number;
  note?: string;
}) {
  if (!env.ADMIN_TEST_COUPONS_ENABLED) {
    throw new AppError(
      'Test coupons are disabled on this server. Set ADMIN_TEST_COUPONS_ENABLED=true to allow them.',
      403,
      'TEST_COUPONS_DISABLED'
    );
  }
  const validityHours = Math.min(Math.max(Math.round(input.validityHours ?? 24), 1), 168);
  const note = input.note?.trim() || null;

  return withTransaction(async (client) => {
    const planRes = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM subscription_plans WHERE code = $1 AND is_active = TRUE LIMIT 1`,
      [input.planCode]
    );
    const plan = planRes.rows[0];
    if (!plan) {
      throw new AppError('Subscription plan not found or inactive.', 404, 'PLAN_NOT_FOUND');
    }

    const nowRes = await client.query<{ server_now: Date }>('SELECT NOW() AS server_now');
    const createdAt = new Date(nowRes.rows[0].server_now);
    const expiresAt = new Date(createdAt.getTime() + validityHours * 3600 * 1000);

    for (let attempt = 1; attempt <= 15; attempt++) {
      const plainCode = generateSixDigitCouponCode();
      const codeHash = hashCouponCode(plainCode);
      const clash = await client.query<{ id: string }>(
        `SELECT id FROM subscription_coupons WHERE coupon_code_hash = $1 LIMIT 1`,
        [codeHash]
      );
      if (clash.rows.length > 0) continue;

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO subscription_coupons (
           coupon_code_hash, coupon_code_encrypted, subscription_plan_id, coupon_status,
           created_at, expires_at, issue_source, issued_by, issue_note
         )
         VALUES ($1, $2, $3, 'ACTIVE', $4, $5, 'admin_test', $6, $7)
         RETURNING id`,
        [codeHash, encryptCouponCode(plainCode), plan.id, createdAt, expiresAt, input.adminId, note]
      );
      const couponId = inserted.rows[0].id;

      await client.query(
        `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details)
         VALUES ($1, 'coupon.test_generated', 'subscription_coupon', $2, $3::jsonb)`,
        [input.adminId, couponId, JSON.stringify({ planCode: input.planCode, validityHours, note })]
      );

      logger.info('Admin generated test coupon', { couponId, adminId: input.adminId, planCode: input.planCode });

      return {
        couponId,
        couponCode: plainCode,
        planCode: input.planCode,
        planName: plan.name,
        expiresAt: expiresAt.toISOString(),
        isTestCoupon: true,
      };
    }
    throw new AppError('Unable to generate a unique coupon code.', 500, 'COUPON_COLLISION_EXHAUSTED');
  }, { userId: input.adminId, role: 'system_auth' });
}
