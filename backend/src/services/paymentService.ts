import crypto from 'crypto';
import { isUsingInMemoryDb, query, QueryExecutor, withTransaction } from '../config/database';
import {
  getRazorpayGateway,
  getRazorpayKeyId,
  getRazorpayKeySecret,
  getRazorpayWebhookSecret,
} from '../config/razorpay';
import { decryptCouponCode, hmacSha256, sha256Hex, timingSafeEqualHex } from '../utils/crypto';
import { withDistributedLock } from '../utils/distributedLock';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import { issueCouponForVerifiedPaymentInTx } from './couponService';
import {
  getBuyerWhatsappStatus,
  queueCouponDelivery,
  queueCouponDeliveryForOrder,
} from './couponDeliveryService';
import {
  activatePaidSubscriptionInTx,
  getAuthoritativeSubscription,
  revokeSubscriptionForRefundInTx,
} from './subscriptionService';

type PaymentAuditEventType =
  | 'order_created'
  | 'signature_failed'
  | 'payment_captured'
  | 'payment_failed'
  | 'webhook_captured'
  | 'webhook_failed'
  | 'refund_initiated'
  | 'refund_processed'
  | 'refund_failed'
  | 'dispute_created';

interface PaymentAuditEntry {
  transactionId?: string | null;
  userId?: string | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  eventType: PaymentAuditEventType;
  actorType: 'driver' | 'webhook' | 'admin' | 'system';
  actorId?: string | null;
  previousStatus?: string | null;
  newStatus?: string | null;
  amountPaise?: number | null;
  details?: Record<string, unknown>;
}

async function recordPaymentAudit(entry: PaymentAuditEntry, executor?: QueryExecutor): Promise<void> {
  const sql = `INSERT INTO payment_audit_logs
      (transaction_id, user_id, razorpay_order_id, razorpay_payment_id, event_type, actor_type, actor_id, previous_status, new_status, amount_paise, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`;
  const params = [
    entry.transactionId ?? null,
    entry.userId ?? null,
    entry.razorpayOrderId ?? null,
    entry.razorpayPaymentId ?? null,
    entry.eventType,
    entry.actorType,
    entry.actorId ?? null,
    entry.previousStatus ?? null,
    entry.newStatus ?? null,
    entry.amountPaise ?? null,
    JSON.stringify(entry.details ?? {}),
  ];
  if (executor) {
    await executor.query(sql, params);
  } else {
    await query(sql, params, { userId: entry.userId ?? undefined, role: 'system_auth' });
  }
}

// Per-order / per-transaction distributed mutex (Redis SET NX PX + local fallback)
async function withPaymentLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return withDistributedLock(`payment:${key}`, fn);
}

export function computeRazorpayOrderSignature(
  orderId: string,
  paymentId: string,
  secret = getRazorpayKeySecret()
): string {
  return hmacSha256(`${orderId}|${paymentId}`, secret);
}

export function verifyRazorpayOrderSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret = getRazorpayKeySecret()
): boolean {
  const expected = computeRazorpayOrderSignature(orderId, paymentId, secret);
  return timingSafeEqualHex(expected, signature);
}

export function computeRazorpayWebhookSignature(
  rawBody: Buffer | string,
  secret = getRazorpayWebhookSecret()
): string {
  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  return hmacSha256(payload, secret);
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer | string,
  signature: string,
  secret = getRazorpayWebhookSecret()
): boolean {
  const expected = computeRazorpayWebhookSignature(rawBody, secret);
  return timingSafeEqualHex(expected, signature);
}

export async function createPaymentOrder(
  userId: string,
  input: {
    planCode: 'monthly_199' | 'yearly_1999';
    explicitConsent: boolean;
    idempotencyKey?: string;
  }
) {
  if (!input.explicitConsent) {
    throw new AppError(
      'Explicit payment consent is required before initiating Razorpay checkout.',
      400,
      'CONSENT_REQUIRED'
    );
  }
  if (input.idempotencyKey) {
    return withPaymentLock(`app_idem:${userId}:${input.idempotencyKey}`, () =>
      executeCreatePaymentOrder(userId, input)
    );
  }
  return executeCreatePaymentOrder(userId, input);
}

async function executeCreatePaymentOrder(
  userId: string,
  input: {
    planCode: 'monthly_199' | 'yearly_1999';
    explicitConsent: boolean;
    idempotencyKey?: string;
  }
) {

  // Idempotency check: reuse existing pending order for the same user + idempotencyKey
  if (input.idempotencyKey) {
    const existing = await query<{
      id: string;
      razorpay_order_id: string;
      amount_paise: number;
      currency: string;
      status: string;
      plan_code: string;
      plan_name: string;
    }>(
      `SELECT pt.id, pt.razorpay_order_id, pt.amount_paise, pt.currency, pt.status,
              sp.code AS plan_code, sp.name AS plan_name
       FROM payment_transactions pt
       JOIN subscription_plans sp ON sp.id = pt.plan_id
       WHERE pt.user_id = $1 AND pt.idempotency_key = $2
       LIMIT 1`,
      [userId, input.idempotencyKey],
      { userId, role: 'system_auth' }
    );

    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (row.plan_code !== input.planCode) {
        throw new AppError(
          'Idempotency key was already used for a different subscription plan.',
          409,
          'IDEMPOTENCY_KEY_CONFLICT'
        );
      }
      if (row.status !== 'created' && row.status !== 'authorized') {
        throw new AppError(
          `Idempotency key belongs to a finalized payment order (status: ${row.status}).`,
          409,
          'IDEMPOTENCY_ORDER_FINALIZED'
        );
      }
      return {
        transactionId: row.id,
        razorpayKeyId: getRazorpayKeyId(),
        orderId: row.razorpay_order_id,
        amountPaise: Number(row.amount_paise),
        amountInr: Number(row.amount_paise) / 100,
        currency: row.currency,
        planCode: row.plan_code,
        planName: row.plan_name,
        idempotentReplay: true,
      };
    }
  } else {
    // Duplicate pending-order protection: reuse a fresh pending order (< 10 min) for the same user + plan
    const pendingCutoff = new Date(Date.now() - 10 * 60 * 1000);
    const existingPending = await query<{
      id: string;
      razorpay_order_id: string;
      amount_paise: number;
      currency: string;
      plan_code: string;
      plan_name: string;
    }>(
      `SELECT pt.id, pt.razorpay_order_id, pt.amount_paise, pt.currency,
              sp.code AS plan_code, sp.name AS plan_name
       FROM payment_transactions pt
       JOIN subscription_plans sp ON sp.id = pt.plan_id
       WHERE pt.user_id = $1
         AND sp.code = $2
         AND pt.status = 'created'
         AND pt.created_at >= $3
       ORDER BY pt.created_at DESC
       LIMIT 1`,
      [userId, input.planCode, pendingCutoff],
      { userId, role: 'system_auth' }
    );
    if (existingPending.rows[0]) {
      const row = existingPending.rows[0];
      return {
        transactionId: row.id,
        razorpayKeyId: getRazorpayKeyId(),
        orderId: row.razorpay_order_id,
        amountPaise: Number(row.amount_paise),
        amountInr: Number(row.amount_paise) / 100,
        currency: row.currency,
        planCode: row.plan_code,
        planName: row.plan_name,
        idempotentReplay: true,
      };
    }
  }

  const planRes = await query<{
    id: string;
    code: string;
    name: string;
    price_inr: number;
    price_paise: number;
  }>(
    `SELECT id, code, name, price_inr, price_paise
     FROM subscription_plans
     WHERE code = $1 AND is_active = TRUE
     LIMIT 1`,
    [input.planCode]
  );

  const plan = planRes.rows[0];
  if (!plan || Number(plan.price_paise) <= 0) {
    throw new AppError('Invalid or unavailable paid subscription plan.', 404, 'PLAN_NOT_FOUND');
  }

  const keyId = getRazorpayKeyId();
  const receipt = `ra_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const gateway = getRazorpayGateway();

  const razorpayOrder = await gateway.createOrder({
    amount: Number(plan.price_paise),
    currency: 'INR',
    receipt,
    notes: {
      user_id: userId,
      plan_code: plan.code,
    },
  });

  if (Number(razorpayOrder.amount) !== Number(plan.price_paise) || razorpayOrder.currency !== 'INR') {
    throw new AppError('Razorpay returned an unexpected order amount or currency.', 502, 'ORDER_MISMATCH');
  }

  const txRes = await query<{ id: string }>(
    `INSERT INTO payment_transactions
      (user_id, plan_id, razorpay_order_id, amount_paise, currency, status, idempotency_key, metadata)
     VALUES ($1, $2, $3, $4, 'INR', 'created', $5, $6::jsonb)
     RETURNING id`,
    [
      userId,
      plan.id,
      razorpayOrder.id,
      Number(plan.price_paise),
      input.idempotencyKey ?? null,
      JSON.stringify({ receipt, planCode: plan.code }),
    ],
    { userId, role: 'system_auth' }
  );

  await recordPaymentAudit({
    transactionId: txRes.rows[0].id,
    userId,
    razorpayOrderId: razorpayOrder.id,
    eventType: 'order_created',
    actorType: 'driver',
    actorId: userId,
    previousStatus: null,
    newStatus: 'created',
    amountPaise: Number(plan.price_paise),
    details: { planCode: plan.code, receipt },
  });

  logger.info('Created Razorpay order', {
    transactionId: txRes.rows[0].id,
    orderId: razorpayOrder.id,
    planCode: plan.code,
    amountPaise: Number(plan.price_paise),
  });

  return {
    transactionId: txRes.rows[0].id,
    razorpayKeyId: keyId,
    orderId: razorpayOrder.id,
    amountPaise: Number(plan.price_paise),
    amountInr: Number(plan.price_inr),
    currency: 'INR',
    planCode: plan.code,
    planName: plan.name,
    idempotentReplay: false,
  };
}

export async function verifyAndCapturePayment(
  userId: string,
  payload: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
) {
  // 1. Verify HMAC-SHA256 signature with timing-safe comparison BEFORE touching subscription state
  const signatureValid = verifyRazorpayOrderSignature(
    payload.razorpayOrderId,
    payload.razorpayPaymentId,
    payload.razorpaySignature
  );

  if (!signatureValid) {
    const failedTx = await query<{ id: string }>(
      `UPDATE payment_transactions
       SET status = CASE WHEN status IN ('created', 'authorized') THEN 'failed' ELSE status END,
           failure_reason = CASE WHEN status IN ('created', 'authorized') THEN 'Invalid Razorpay payment signature' ELSE failure_reason END,
           updated_at = NOW()
       WHERE razorpay_order_id = $1 AND user_id = $2
       RETURNING id`,
      [payload.razorpayOrderId, userId],
      { userId, role: 'system_auth' }
    );
    await recordPaymentAudit({
      transactionId: failedTx.rows[0]?.id ?? null,
      userId,
      razorpayOrderId: payload.razorpayOrderId,
      razorpayPaymentId: payload.razorpayPaymentId,
      eventType: 'signature_failed',
      actorType: 'driver',
      actorId: userId,
      newStatus: 'failed',
      details: { reason: 'Invalid Razorpay payment signature' },
    });
    throw new AppError('Payment signature verification failed.', 400, 'INVALID_SIGNATURE');
  }

  // 2. Serialize order verification, Razorpay fetch/capture, and DB activation under distributed order lock
  return withPaymentLock(`order:${payload.razorpayOrderId}`, () =>
    executeVerifyAndCapturePayment(userId, payload)
  );
}

async function executeVerifyAndCapturePayment(
  userId: string,
  payload: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
) {
  const txLookup = await query<{
    id: string;
    user_id: string;
    plan_id: string;
    amount_paise: number;
    currency: string;
    status: string;
    razorpay_payment_id: string | null;
    subscription_id: string | null;
  }>(
    `SELECT id, user_id, plan_id, amount_paise, currency, status, razorpay_payment_id, subscription_id
     FROM payment_transactions
     WHERE razorpay_order_id = $1 AND user_id = $2
     LIMIT 1`,
    [payload.razorpayOrderId, userId],
    { userId, role: 'system_auth' }
  );

  const tx = txLookup.rows[0];
  if (!tx) {
    throw new AppError('Payment order not found for this account.', 404, 'ORDER_NOT_FOUND');
  }

  if (tx.status === 'refunded' || tx.status === 'partially_refunded') {
    throw new AppError(
      'This payment has already been refunded and cannot be replayed.',
      409,
      'PAYMENT_ALREADY_REFUNDED'
    );
  }

  if (tx.status === 'captured') {
    if (tx.razorpay_payment_id && tx.razorpay_payment_id !== payload.razorpayPaymentId) {
      throw new AppError('Order was already captured with a different payment ID.', 409, 'ORDER_ALREADY_CAPTURED');
    }
    const sub = await getAuthoritativeSubscription(userId);
    return {
      verified: true,
      alreadyProcessed: true,
      transactionId: tx.id,
      subscriptionId: tx.subscription_id,
      razorpayOrderId: payload.razorpayOrderId,
      razorpayPaymentId: payload.razorpayPaymentId,
      amountInr: Number(tx.amount_paise) / 100,
      subscription: sub,
    };
  }

  // Ensure this Razorpay payment ID has not already been bound to another order
  const duplicatePay = await query<{ id: string }>(
    `SELECT id FROM payment_transactions WHERE razorpay_payment_id = $1 AND id <> $2 LIMIT 1`,
    [payload.razorpayPaymentId, tx.id],
    { userId, role: 'system_auth' }
  );
  if (duplicatePay.rows.length > 0) {
    throw new AppError('This payment ID has already been processed.', 409, 'DUPLICATE_PAYMENT_ID');
  }

  // 3. Server-to-server payment fetch from official Razorpay API (never trust client-side payment status)
  const gateway = getRazorpayGateway();
  let fetched = await gateway.fetchPayment(payload.razorpayPaymentId);

  if (fetched.order_id !== payload.razorpayOrderId) {
    throw new AppError(
      'Fetched Razorpay payment does not match the expected order ID.',
      400,
      'ORDER_MISMATCH'
    );
  }

  if (Number(fetched.amount) !== Number(tx.amount_paise)) {
    throw new AppError(
      'Fetched Razorpay payment amount does not match the subscription plan price.',
      400,
      'AMOUNT_MISMATCH'
    );
  }

  if (fetched.currency !== tx.currency) {
    throw new AppError(
      'Fetched Razorpay payment currency does not match INR.',
      400,
      'CURRENCY_MISMATCH'
    );
  }

  if (fetched.status === 'authorized') {
    fetched = await gateway.capturePayment(payload.razorpayPaymentId, Number(tx.amount_paise), 'INR');
  }

  if (fetched.status !== 'captured') {
    await query(
      `UPDATE payment_transactions
       SET status = 'failed', failure_reason = $1, updated_at = NOW()
       WHERE id = $2 AND status IN ('created', 'authorized')`,
      [`Payment status is '${fetched.status}' instead of 'captured'`, tx.id],
      { userId, role: 'system_auth' }
    );
    throw new AppError(
      `Payment is not captured (current status: ${fetched.status}).`,
      400,
      'PAYMENT_NOT_CAPTURED'
    );
  }

  // 4. Atomically capture transaction and activate paid subscription (already inside order lock)
  const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';
  const activated = await withTransaction(async (client) => {
      const freshRes = await client.query<{ status: string; subscription_id: string | null }>(
        `SELECT status, subscription_id FROM payment_transactions WHERE id = $1 LIMIT 1${forUpdateClause}`,
        [tx.id]
      );
      const fresh = freshRes.rows[0];
      if (fresh.status === 'refunded' || fresh.status === 'partially_refunded') {
        throw new AppError('Payment was refunded before activation.', 409, 'PAYMENT_ALREADY_REFUNDED');
      }
      if (fresh.status === 'captured' && fresh.subscription_id) {
        return { subscriptionId: fresh.subscription_id, alreadyProcessed: true };
      }

      const subActivation = await activatePaidSubscriptionInTx(client, userId, tx.plan_id);

      const updated = await client.query<{ id: string }>(
        `UPDATE payment_transactions
         SET razorpay_payment_id = $1,
             razorpay_signature = $2,
             status = 'captured',
             verified_server_side = TRUE,
             subscription_id = $3,
             paid_at = NOW(),
             updated_at = NOW()
         WHERE id = $4 AND status IN ('created', 'authorized', 'failed')
         RETURNING id`,
        [payload.razorpayPaymentId, payload.razorpaySignature, subActivation.subscriptionId, tx.id]
      );
      if (updated.rows.length === 0) {
        throw new AppError('Payment state changed concurrently; retry verification.', 409, 'CONCURRENT_PAYMENT_UPDATE');
      }

      await client.query(
        `INSERT INTO notification_logs (user_id, channel, title, body, delivery_status, metadata)
         VALUES ($1, 'subscription_reminder', 'Subscription Activated', $2, 'sent', $3::jsonb)`,
        [
          userId,
          `${subActivation.planName} is now active until ${subActivation.expiresAt}.`,
          JSON.stringify({ subscriptionId: subActivation.subscriptionId, orderId: payload.razorpayOrderId }),
        ]
      );

      await recordPaymentAudit(
        {
          transactionId: tx.id,
          userId,
          razorpayOrderId: payload.razorpayOrderId,
          razorpayPaymentId: payload.razorpayPaymentId,
          eventType: 'payment_captured',
          actorType: 'driver',
          actorId: userId,
          previousStatus: fresh.status,
          newStatus: 'captured',
          amountPaise: Number(tx.amount_paise),
          details: { subscriptionId: subActivation.subscriptionId, planName: subActivation.planName },
        },
        client
      );

      return { subscriptionId: subActivation.subscriptionId, alreadyProcessed: false };
    }, { userId, role: 'system_auth' });

  const authoritativeSub = await getAuthoritativeSubscription(userId);

  logger.info('Payment verified server-to-server and subscription activated', {
    transactionId: tx.id,
    subscriptionId: activated.subscriptionId,
    amountPaise: Number(tx.amount_paise),
  });

  return {
    verified: true,
    alreadyProcessed: activated.alreadyProcessed,
    transactionId: tx.id,
    subscriptionId: activated.subscriptionId,
    razorpayOrderId: payload.razorpayOrderId,
    razorpayPaymentId: payload.razorpayPaymentId,
    amountInr: Number(tx.amount_paise) / 100,
    subscription: authoritativeSub,
  };
}

export async function recordPaymentFailure(userId: string, orderId: string, reason: string) {
  const res = await query<{ id: string; status: string }>(
    `UPDATE payment_transactions
     SET status = 'failed', failure_reason = $1, updated_at = NOW()
     WHERE razorpay_order_id = $2 AND user_id = $3 AND status IN ('created', 'authorized')
     RETURNING id, status`,
    [reason.slice(0, 500), orderId, userId],
    { userId, role: 'system_auth' }
  );
  if (res.rows.length === 0) {
    throw new AppError('Pending payment order not found or already finalized.', 404, 'ORDER_NOT_FOUND');
  }
  await recordPaymentAudit({
    transactionId: res.rows[0].id,
    userId,
    razorpayOrderId: orderId,
    eventType: 'payment_failed',
    actorType: 'driver',
    actorId: userId,
    newStatus: 'failed',
    details: { reason: reason.slice(0, 500) },
  });
  return { transactionId: res.rows[0].id, status: res.rows[0].status };
}

export async function initiateAdminRefund(
  transactionId: string,
  amountPaise: number | undefined,
  reason: string,
  actorAdminId?: string,
  idempotencyKey?: string
) {
  return withPaymentLock(`refund:${transactionId}`, async () => {
    const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';

    // Reserve refundable balance atomically BEFORE calling external Razorpay API
    const reservation = await withTransaction(async (client) => {
      const txRes = await client.query<{
        id: string;
        user_id: string;
        subscription_id: string | null;
        razorpay_payment_id: string | null;
        amount_paise: number;
        refunded_amount_paise: number;
        status: string;
      }>(
        `SELECT id, user_id, subscription_id, razorpay_payment_id, amount_paise, refunded_amount_paise, status
         FROM payment_transactions WHERE id = $1 LIMIT 1${forUpdateClause}`,
        [transactionId]
      );

      const tx = txRes.rows[0];
      if (!tx) {
        throw new AppError('Payment transaction not found.', 404, 'TRANSACTION_NOT_FOUND');
      }
      if (!tx.razorpay_payment_id || (tx.status !== 'captured' && tx.status !== 'partially_refunded')) {
        throw new AppError('Only captured payments can be refunded.', 400, 'INVALID_REFUND_STATE');
      }

      if (idempotencyKey) {
        const replayRes = await client.query<{
          id: string;
          razorpay_refund_id: string | null;
          amount_paise: number;
          status: string;
        }>(
          `SELECT id, razorpay_refund_id, amount_paise, status
           FROM payment_refunds
           WHERE transaction_id = $1 AND idempotency_key = $2
           LIMIT 1`,
          [tx.id, idempotencyKey]
        );
        if (replayRes.rows[0] && replayRes.rows[0].status === 'processed') {
          const totalRefunded = Number(tx.refunded_amount_paise);
          const isFullRefund = totalRefunded >= Number(tx.amount_paise);
          return {
            replay: true as const,
            result: {
              transactionId: tx.id,
              refundId: replayRes.rows[0].razorpay_refund_id ?? replayRes.rows[0].id,
              refundedAmountPaise: totalRefunded,
              status: isFullRefund ? 'refunded' : 'partially_refunded',
              subscriptionRevoked: isFullRefund,
            },
          };
        }
      }

      // Compute exact reserved + processed total from payment_refunds ledger (fallback to tx.refunded_amount_paise)
      const ledgerRes = await client.query<{ total: string | null }>(
        `SELECT COALESCE(SUM(amount_paise), 0)::text AS total
         FROM payment_refunds
         WHERE transaction_id = $1 AND status IN ('pending', 'processed')`,
        [tx.id]
      );
      const ledgerSum = Number(ledgerRes.rows[0]?.total ?? 0);
      const alreadyCommitted = Math.max(Number(tx.refunded_amount_paise), ledgerSum);
      const remainingRefundable = Number(tx.amount_paise) - alreadyCommitted;

      if (remainingRefundable <= 0) {
        throw new AppError('No remaining refundable balance for this transaction.', 409, 'REFUND_BALANCE_EXHAUSTED');
      }

      const refundAmount = amountPaise ?? remainingRefundable;
      if (refundAmount <= 0 || refundAmount > remainingRefundable) {
        throw new AppError(
          `Refund amount must be between 1 and ${remainingRefundable} paise.`,
          400,
          'INVALID_REFUND_AMOUNT'
        );
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO payment_refunds
          (transaction_id, user_id, idempotency_key, amount_paise, status, reason, initiated_by_admin_id)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6)
         RETURNING id`,
        [tx.id, tx.user_id, idempotencyKey ?? null, refundAmount, reason, actorAdminId ?? null]
      );

      await recordPaymentAudit(
        {
          transactionId: tx.id,
          userId: tx.user_id,
          razorpayPaymentId: tx.razorpay_payment_id,
          eventType: 'refund_initiated',
          actorType: actorAdminId ? 'admin' : 'system',
          actorId: actorAdminId ?? null,
          previousStatus: tx.status,
          newStatus: tx.status,
          amountPaise: refundAmount,
          details: { refundRowId: inserted.rows[0].id, reason },
        },
        client
      );

      return {
        replay: false as const,
        refundRowId: inserted.rows[0].id,
        refundAmount,
        tx,
      };
    }, { role: 'system_auth' });

    if (reservation.replay) {
      return reservation.result;
    }

    const { refundRowId, refundAmount, tx } = reservation;
    const gateway = getRazorpayGateway();

    let refund;
    try {
      refund = await gateway.createRefund(tx.razorpay_payment_id!, refundAmount, {
        reason,
        transaction_id: tx.id,
        refund_ledger_id: refundRowId,
      });
    } catch (err) {
      await query(
        `UPDATE payment_refunds SET status = 'failed', updated_at = NOW() WHERE id = $1`,
        [refundRowId],
        { role: 'system_auth' }
      );
      await recordPaymentAudit({
        transactionId: tx.id,
        userId: tx.user_id,
        razorpayPaymentId: tx.razorpay_payment_id,
        eventType: 'refund_failed',
        actorType: actorAdminId ? 'admin' : 'system',
        actorId: actorAdminId ?? null,
        amountPaise: refundAmount,
        details: { refundRowId, reason, error: err instanceof Error ? err.message : 'Gateway error' },
      });
      throw err;
    }

    const finalized = await withTransaction(async (client) => {
      const freshTxRes = await client.query<{
        user_id: string | null;
        subscription_id: string | null;
        refunded_amount_paise: number;
        status: string;
      }>(
        `SELECT user_id, subscription_id, refunded_amount_paise, status
         FROM payment_transactions WHERE id = $1 LIMIT 1${forUpdateClause}`,
        [tx.id]
      );
      const freshTx = freshTxRes.rows[0] ?? tx;

      await client.query(
        `UPDATE payment_refunds
         SET razorpay_refund_id = $1, status = 'processed', updated_at = NOW()
         WHERE id = $2`,
        [refund.id, refundRowId]
      );

      const processedSumRes = await client.query<{ total: string | null }>(
        `SELECT COALESCE(SUM(amount_paise), 0)::text AS total
         FROM payment_refunds
         WHERE transaction_id = $1 AND status = 'processed'`,
        [tx.id]
      );
      const totalRefunded = Math.min(
        Number(tx.amount_paise),
        Math.max(Number(freshTx.refunded_amount_paise) + refundAmount, Number(processedSumRes.rows[0]?.total ?? 0))
      );
      const isFullRefund = totalRefunded >= Number(tx.amount_paise);

      await client.query(
        `UPDATE payment_transactions
         SET refunded_amount_paise = $1,
             status = $2,
             refund_status = 'processed',
             refund_id = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [totalRefunded, isFullRefund ? 'refunded' : 'partially_refunded', refund.id, tx.id]
      );

      if (isFullRefund) {
        if (freshTx.user_id) {
          await revokeSubscriptionForRefundInTx(client, freshTx.user_id, freshTx.subscription_id, reason);
        }
        await client.query(
          `UPDATE subscription_coupons
           SET coupon_status = 'REVOKED',
               revoked_at = NOW(),
               revoked_by = $1,
               revocation_reason = $2
           WHERE payment_transaction_id = $3 AND coupon_status IN ('ACTIVE', 'REDEEMED')`,
          [actorAdminId ?? null, reason, tx.id]
        );
      }

      await recordPaymentAudit(
        {
          transactionId: tx.id,
          userId: freshTx.user_id,
          razorpayPaymentId: tx.razorpay_payment_id,
          eventType: 'refund_processed',
          actorType: actorAdminId ? 'admin' : 'system',
          actorId: actorAdminId ?? null,
          previousStatus: freshTx.status,
          newStatus: isFullRefund ? 'refunded' : 'partially_refunded',
          amountPaise: refundAmount,
          details: { refundId: refund.id, totalRefundedPaise: totalRefunded, isFullRefund, reason },
        },
        client
      );

      if (actorAdminId) {
        await client.query(
          `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details)
           VALUES ($1, 'payment.refund_initiated', 'payment_transaction', $2, $3::jsonb)`,
          [
            actorAdminId,
            tx.id,
            JSON.stringify({
              refundId: refund.id,
              refundAmountPaise: refundAmount,
              totalRefundedPaise: totalRefunded,
              isFullRefund,
              reason,
            }),
          ]
        );
      }

      return { totalRefunded, isFullRefund };
    }, { userId: tx.user_id, role: 'system_auth' });

    return {
      transactionId: tx.id,
      refundId: refund.id,
      refundedAmountPaise: finalized.totalRefunded,
      status: finalized.isFullRefund ? 'refunded' : 'partially_refunded',
      subscriptionRevoked: finalized.isFullRefund,
    };
  });
}

export async function handleRazorpayWebhook(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  eventIdHeader: string | undefined
) {
  if (!signatureHeader) {
    throw new AppError('Missing x-razorpay-signature header.', 400, 'MISSING_SIGNATURE');
  }

  const valid = verifyRazorpayWebhookSignature(rawBody, signatureHeader);
  if (!valid) {
    throw new AppError('Invalid Razorpay webhook signature.', 400, 'INVALID_WEBHOOK_SIGNATURE');
  }

  const payloadText = rawBody.toString('utf8');
  const payloadHash = sha256Hex(payloadText);

  let parsed: {
    event: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          currency?: string;
          error_description?: string;
        };
      };
      refund?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          status?: string;
        };
      };
      dispute?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          reason_code?: string;
          status?: string;
        };
      };
    };
  };

  try {
    parsed = JSON.parse(payloadText) as typeof parsed;
  } catch {
    throw new AppError('Malformed Razorpay webhook JSON payload.', 400, 'INVALID_JSON');
  }

  const eventType = parsed.event;
  const eventId = (eventIdHeader && eventIdHeader.trim()) || `hash_${payloadHash}`;
  const lockKey = parsed.payload?.payment?.entity?.order_id
    ? `order:${parsed.payload.payment.entity.order_id}`
    : `webhook:${eventId}`;
  const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';

  const outcome = await withPaymentLock(lockKey, async () => {
    try {
      return await withTransaction(async (client) => {
        // Atomic idempotency insert on razorpay_webhook_events(event_id)
        const existingEvent = await client.query<{ id: string }>(
          'SELECT id FROM razorpay_webhook_events WHERE event_id = $1 LIMIT 1',
          [eventId]
        );
        if (existingEvent.rows.length > 0) {
          logger.info('Duplicate Razorpay webhook ignored', { eventId, eventType });
          return { received: true, duplicate: true, eventId, eventType };
        }

        await client.query(
          `INSERT INTO razorpay_webhook_events (event_id, event_type, payload_hash)
           VALUES ($1, $2, $3)`,
          [eventId, eventType, payloadHash]
        );

        const paymentEntity = parsed.payload?.payment?.entity;
        const refundEntity = parsed.payload?.refund?.entity;

        if (eventType === 'payment.captured' && paymentEntity?.order_id && paymentEntity?.id) {
          const txRes = await client.query<{
            id: string;
            user_id: string;
            plan_id: string;
            amount_paise: number;
            currency: string;
            status: string;
            subscription_id: string | null;
          }>(
            `SELECT id, user_id, plan_id, amount_paise, currency, status, subscription_id
             FROM payment_transactions WHERE razorpay_order_id = $1 LIMIT 1${forUpdateClause}`,
            [paymentEntity.order_id]
          );
          const tx = txRes.rows[0];
          if (tx) {
            // Validate amount & currency on webhook
            if (
              paymentEntity.amount !== undefined &&
              Number(paymentEntity.amount) !== Number(tx.amount_paise)
            ) {
              throw new AppError('Webhook payment amount mismatch.', 400, 'WEBHOOK_AMOUNT_MISMATCH');
            }
            if (paymentEntity.currency && paymentEntity.currency !== tx.currency) {
              throw new AppError('Webhook payment currency mismatch.', 400, 'WEBHOOK_CURRENCY_MISMATCH');
            }

            // Never regress a refunded order back to captured
            if (tx.status === 'refunded' || tx.status === 'partially_refunded') {
              await client.query(
                'UPDATE payment_transactions SET webhook_verified = TRUE, updated_at = NOW() WHERE id = $1',
                [tx.id]
              );
            } else if (!tx.user_id) {
              // Website purchase: issue a 6-digit coupon instead of activating a user subscription directly
              if (tx.status !== 'captured') {
                await client.query(
                  `UPDATE payment_transactions
                   SET razorpay_payment_id = $1,
                       status = 'captured',
                       webhook_verified = TRUE,
                       paid_at = COALESCE(paid_at, NOW()),
                       updated_at = NOW()
                   WHERE id = $2 AND status IN ('created', 'authorized', 'failed')`,
                  [paymentEntity.id, tx.id]
                );
                await issueCouponForVerifiedPaymentInTx(client, {
                  transactionId: tx.id,
                  razorpayOrderId: paymentEntity.order_id,
                  razorpayPaymentId: paymentEntity.id,
                  planId: tx.plan_id,
                });
                await recordPaymentAudit(
                  {
                    transactionId: tx.id,
                    userId: null,
                    razorpayOrderId: paymentEntity.order_id,
                    razorpayPaymentId: paymentEntity.id,
                    eventType: 'webhook_captured',
                    actorType: 'webhook',
                    previousStatus: tx.status,
                    newStatus: 'captured',
                    amountPaise: Number(tx.amount_paise),
                    details: { eventId, source: 'website' },
                  },
                  client
                );
              } else {
                await client.query(
                  'UPDATE payment_transactions SET webhook_verified = TRUE, updated_at = NOW() WHERE id = $1',
                  [tx.id]
                );
                await issueCouponForVerifiedPaymentInTx(client, {
                  transactionId: tx.id,
                  razorpayOrderId: paymentEntity.order_id,
                  razorpayPaymentId: paymentEntity.id,
                  planId: tx.plan_id,
                });
              }
            } else if (tx.status !== 'captured') {
              const activated = await activatePaidSubscriptionInTx(client, tx.user_id, tx.plan_id);
              await client.query(
                `UPDATE payment_transactions
                 SET razorpay_payment_id = $1,
                     status = 'captured',
                     webhook_verified = TRUE,
                     subscription_id = $2,
                     paid_at = COALESCE(paid_at, NOW()),
                     updated_at = NOW()
                 WHERE id = $3 AND status IN ('created', 'authorized', 'failed')`,
                [paymentEntity.id, activated.subscriptionId, tx.id]
              );
              await recordPaymentAudit(
                {
                  transactionId: tx.id,
                  userId: tx.user_id,
                  razorpayOrderId: paymentEntity.order_id,
                  razorpayPaymentId: paymentEntity.id,
                  eventType: 'webhook_captured',
                  actorType: 'webhook',
                  previousStatus: tx.status,
                  newStatus: 'captured',
                  amountPaise: Number(tx.amount_paise),
                  details: { eventId, subscriptionId: activated.subscriptionId },
                },
                client
              );
            } else {
              await client.query(
                'UPDATE payment_transactions SET webhook_verified = TRUE, updated_at = NOW() WHERE id = $1',
                [tx.id]
              );
            }
          }
        } else if (eventType === 'payment.failed' && paymentEntity?.order_id) {
          const failedWh = await client.query<{ id: string; user_id: string }>(
            `UPDATE payment_transactions
             SET status = 'failed',
                 webhook_verified = TRUE,
                 failure_reason = COALESCE($1, 'Payment failed via Razorpay webhook'),
                 updated_at = NOW()
             WHERE razorpay_order_id = $2 AND status IN ('created', 'authorized')
             RETURNING id, user_id`,
            [paymentEntity.error_description ?? null, paymentEntity.order_id]
          );
          if (failedWh.rows[0]) {
            await recordPaymentAudit(
              {
                transactionId: failedWh.rows[0].id,
                userId: failedWh.rows[0].user_id,
                razorpayOrderId: paymentEntity.order_id,
                razorpayPaymentId: paymentEntity.id ?? null,
                eventType: 'webhook_failed',
                actorType: 'webhook',
                newStatus: 'failed',
                details: { eventId, reason: paymentEntity.error_description ?? 'Payment failed via webhook' },
              },
              client
            );
          }
        } else if (eventType === 'payment.dispute.created' && parsed.payload?.dispute?.entity?.payment_id) {
          const dispute = parsed.payload.dispute.entity;
          const txRes = await client.query<{ id: string; user_id: string; status: string }>(
            `SELECT id, user_id, status FROM payment_transactions WHERE razorpay_payment_id = $1 LIMIT 1`,
            [dispute.payment_id]
          );
          await recordPaymentAudit(
            {
              transactionId: txRes.rows[0]?.id ?? null,
              userId: txRes.rows[0]?.user_id ?? null,
              razorpayPaymentId: dispute.payment_id,
              eventType: 'dispute_created',
              actorType: 'webhook',
              previousStatus: txRes.rows[0]?.status ?? null,
              newStatus: txRes.rows[0]?.status ?? null,
              amountPaise: dispute.amount !== undefined ? Number(dispute.amount) : null,
              details: {
                eventId,
                disputeId: dispute.id ?? null,
                reasonCode: dispute.reason_code ?? null,
                disputeStatus: dispute.status ?? null,
              },
            },
            client
          );
        } else if (
          (eventType === 'refund.created' || eventType === 'refund.processed' || eventType === 'refund.failed') &&
          refundEntity?.payment_id
        ) {
          const txRes = await client.query<{
            id: string;
            user_id: string;
            subscription_id: string | null;
            amount_paise: number;
            refunded_amount_paise: number;
          }>(
            `SELECT id, user_id, subscription_id, amount_paise, refunded_amount_paise
             FROM payment_transactions WHERE razorpay_payment_id = $1 LIMIT 1${forUpdateClause}`,
            [refundEntity.payment_id]
          );
          const tx = txRes.rows[0];
          if (tx) {
            const refundAmt =
              refundEntity.amount !== undefined ? Number(refundEntity.amount) : Number(tx.amount_paise);
            const refundId = refundEntity.id ?? `wh_ref_${eventId}`;
            const refundLedgerStatus =
              eventType === 'refund.processed'
                ? 'processed'
                : eventType === 'refund.failed'
                  ? 'failed'
                  : 'pending';

            // Upsert per-refund ledger row so multiple partial refunds accumulate accurately
            const existingRefund = await client.query<{ id: string }>(
              'SELECT id FROM payment_refunds WHERE razorpay_refund_id = $1 LIMIT 1',
              [refundId]
            );
            if (existingRefund.rows.length > 0) {
              await client.query(
                `UPDATE payment_refunds
                 SET amount_paise = $1, status = $2, updated_at = NOW()
                 WHERE id = $3`,
                [Math.max(1, refundAmt), refundLedgerStatus, existingRefund.rows[0].id]
              );
            } else {
              await client.query(
                `INSERT INTO payment_refunds (transaction_id, user_id, razorpay_refund_id, amount_paise, status, reason)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [tx.id, tx.user_id, refundId, Math.max(1, refundAmt), refundLedgerStatus, `Razorpay webhook: ${eventType}`]
              );
            }

            // Recompute cumulative refunded total across all distinct processed refunds
            const sumRes = await client.query<{ total: string | null }>(
              `SELECT COALESCE(SUM(amount_paise), 0)::text AS total
               FROM payment_refunds
               WHERE transaction_id = $1 AND status = 'processed'`,
              [tx.id]
            );
            const cumulativeProcessed = Number(sumRes.rows[0]?.total ?? 0);
            const nextRefunded = Math.min(Number(tx.amount_paise), cumulativeProcessed);
            const isProcessed = eventType === 'refund.processed';
            const isFullRefund = nextRefunded >= Number(tx.amount_paise);
            const nextStatus = isProcessed
              ? isFullRefund
                ? 'refunded'
                : 'partially_refunded'
              : null;

            await client.query(
              `UPDATE payment_transactions
               SET refunded_amount_paise = $1,
                   status = COALESCE($2, status),
                   refund_status = $3,
                   refund_id = COALESCE($4, refund_id),
                   webhook_verified = TRUE,
                   updated_at = NOW()
               WHERE id = $5`,
              [
                nextRefunded,
                nextStatus,
                refundLedgerStatus,
                refundEntity.id ?? null,
                tx.id,
              ]
            );

            // Revoke active subscription or unused coupon when cumulative processed refunds reach full payment amount
            if (isProcessed && isFullRefund) {
              if (tx.user_id) {
                await revokeSubscriptionForRefundInTx(
                  client,
                  tx.user_id,
                  tx.subscription_id,
                  `Full refund processed (${refundEntity.id ?? 'webhook'})`
                );
              }
              await client.query(
                `UPDATE subscription_coupons
                 SET coupon_status = 'REVOKED',
                     revoked_at = NOW(),
                     revocation_reason = $1
                 WHERE payment_transaction_id = $2 AND coupon_status IN ('ACTIVE', 'REDEEMED')`,
                [`Full refund processed (${refundEntity.id ?? 'webhook'})`, tx.id]
              );
            }

            await recordPaymentAudit(
              {
                transactionId: tx.id,
                userId: tx.user_id,
                razorpayPaymentId: refundEntity.payment_id,
                eventType:
                  eventType === 'refund.processed'
                    ? 'refund_processed'
                    : eventType === 'refund.failed'
                      ? 'refund_failed'
                      : 'refund_initiated',
                actorType: 'webhook',
                newStatus: nextStatus ?? 'captured',
                amountPaise: Math.max(0, refundAmt),
                details: { eventId, refundId, cumulativeRefundedPaise: nextRefunded, isFullRefund },
              },
              client
            );
          }
        }

        logger.info('Processed Razorpay webhook event', { eventId, eventType });
        return { received: true, duplicate: false, eventId, eventType };
      }, { role: 'system_auth' });
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        logger.info('Concurrent duplicate Razorpay webhook ignored cleanly', { eventId, eventType });
        return { received: true, duplicate: true, eventId, eventType };
      }
      throw err;
    }
  });

  // Website purchase captured by webhook: send the coupon over WhatsApp once the transaction has committed
  const capturedOrderId = parsed.payload?.payment?.entity?.order_id;
  if (eventType === 'payment.captured' && capturedOrderId && !outcome.duplicate) {
    queueCouponDeliveryForOrder(capturedOrderId);
  }
  return outcome;
}

export async function getDriverPaymentHistory(userId: string, page = 1, limit = 20) {
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const offset = (safePage - 1) * safeLimit;

  const countRes = await query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM payment_transactions WHERE user_id = $1',
    [userId]
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const res = await query<{
    id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    refunded_amount_paise: number;
    currency: string;
    status: string;
    refund_status: string;
    refund_id: string | null;
    failure_reason: string | null;
    verified_server_side: boolean;
    webhook_verified: boolean;
    paid_at: Date | null;
    created_at: Date;
    plan_name: string;
    plan_code: string;
  }>(
    `SELECT pt.id, pt.razorpay_order_id, pt.razorpay_payment_id, pt.amount_paise, pt.refunded_amount_paise,
            pt.currency, pt.status, pt.refund_status, pt.refund_id, pt.failure_reason,
            pt.verified_server_side, pt.webhook_verified, pt.paid_at, pt.created_at,
            sp.name AS plan_name, sp.code AS plan_code
     FROM payment_transactions pt
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     WHERE pt.user_id = $1
     ORDER BY pt.created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, safeLimit, offset]
  );

  return {
    items: res.rows.map((r) => ({
      id: r.id,
      orderId: r.razorpay_order_id,
      paymentId: r.razorpay_payment_id,
      amountPaise: Number(r.amount_paise),
      amountInr: Number(r.amount_paise) / 100,
      refundedAmountPaise: Number(r.refunded_amount_paise),
      refundedAmountInr: Number(r.refunded_amount_paise) / 100,
      currency: r.currency,
      status: r.status,
      refundStatus: r.refund_status,
      refundId: r.refund_id,
      failureReason: r.failure_reason,
      verifiedServerSide: r.verified_server_side,
      webhookVerified: r.webhook_verified,
      planName: r.plan_name,
      planCode: r.plan_code,
      paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      hasMore: offset + res.rows.length < total,
    },
  };
}

export async function getPaymentOrderStatus(userId: string, orderId: string) {
  if (!orderId) {
    throw new AppError('Order ID is required.', 400, 'INVALID_ORDER_ID');
  }
  const res = await query<{
    id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    refunded_amount_paise: number;
    currency: string;
    status: string;
    refund_status: string;
    failure_reason: string | null;
    verified_server_side: boolean;
    webhook_verified: boolean;
    paid_at: Date | null;
    created_at: Date;
    plan_code: string;
    plan_name: string;
  }>(
    `SELECT pt.id, pt.razorpay_order_id, pt.razorpay_payment_id, pt.amount_paise, pt.refunded_amount_paise,
            pt.currency, pt.status, pt.refund_status, pt.failure_reason,
            pt.verified_server_side, pt.webhook_verified, pt.paid_at, pt.created_at,
            sp.code AS plan_code, sp.name AS plan_name
     FROM payment_transactions pt
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     WHERE pt.razorpay_order_id = $1 AND pt.user_id = $2
     LIMIT 1`,
    [orderId, userId]
  );

  const row = res.rows[0];
  if (!row) {
    throw new AppError('Payment order not found for this account.', 404, 'ORDER_NOT_FOUND');
  }

  return {
    id: row.id,
    orderId: row.razorpay_order_id,
    paymentId: row.razorpay_payment_id,
    amountPaise: Number(row.amount_paise),
    amountInr: Number(row.amount_paise) / 100,
    refundedAmountPaise: Number(row.refunded_amount_paise),
    currency: row.currency,
    status: row.status,
    refundStatus: row.refund_status,
    failureReason: row.failure_reason,
    verifiedServerSide: row.verified_server_side,
    webhookVerified: row.webhook_verified,
    planCode: row.plan_code,
    planName: row.plan_name,
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function createWebsitePaymentOrder(input: {
  planCode: 'monthly_199' | 'yearly_1999';
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  idempotencyKey?: string;
}) {
  if (input.idempotencyKey) {
    return withPaymentLock(`website_idem:${input.idempotencyKey}`, () =>
      executeCreateWebsitePaymentOrder(input)
    );
  }
  return executeCreateWebsitePaymentOrder(input);
}

/** Random per-order secret for the buyer's browser; only its SHA-256 is stored. */
function newOrderAccessToken(): { token: string; hash: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: sha256Hex(token) };
}

function orderAccessTokenMatches(storedHash: string | null, presented: string | undefined | null): boolean {
  if (!storedHash || !presented || presented.length < 20 || presented.length > 200) return false;
  return timingSafeEqualHex(sha256Hex(presented), storedHash);
}

async function executeCreateWebsitePaymentOrder(input: {
  planCode: 'monthly_199' | 'yearly_1999';
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  idempotencyKey?: string;
}) {
  if (input.idempotencyKey) {
    const existing = await query<{
      id: string;
      razorpay_order_id: string;
      amount_paise: number;
      currency: string;
      status: string;
      plan_code: string;
      plan_name: string;
    }>(
      `SELECT pt.id, pt.razorpay_order_id, pt.amount_paise, pt.currency, pt.status,
              sp.code AS plan_code, sp.name AS plan_name
       FROM payment_transactions pt
       JOIN subscription_plans sp ON sp.id = pt.plan_id
       WHERE pt.source = 'website' AND pt.idempotency_key = $1
       LIMIT 1`,
      [input.idempotencyKey],
      { role: 'system_auth' }
    );

    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (row.plan_code !== input.planCode) {
        throw new AppError(
          'Idempotency key was already used for a different subscription plan.',
          409,
          'IDEMPOTENCY_KEY_CONFLICT'
        );
      }
      if (row.status !== 'created' && row.status !== 'authorized') {
        throw new AppError(
          `Idempotency key belongs to a finalized payment order (status: ${row.status}).`,
          409,
          'IDEMPOTENCY_ORDER_FINALIZED'
        );
      }
      // Only the hash of the original token is stored, so a retry from the same checkout gets a fresh token.
      const replayToken = newOrderAccessToken();
      await query(
        `UPDATE payment_transactions SET order_access_token_hash = $1, updated_at = NOW() WHERE id = $2`,
        [replayToken.hash, row.id],
        { role: 'system_auth' }
      );
      return {
        transactionId: row.id,
        orderAccessToken: replayToken.token,
        razorpayKeyId: getRazorpayKeyId(),
        orderId: row.razorpay_order_id,
        amountPaise: Number(row.amount_paise),
        amountInr: Number(row.amount_paise) / 100,
        currency: row.currency,
        planCode: row.plan_code,
        planName: row.plan_name,
        idempotentReplay: true,
      };
    }
  }

  const planRes = await query<{
    id: string;
    code: string;
    name: string;
    price_inr: number;
    price_paise: number;
  }>(
    `SELECT id, code, name, price_inr, price_paise
     FROM subscription_plans
     WHERE code = $1 AND is_active = TRUE
     LIMIT 1`,
    [input.planCode]
  );

  const plan = planRes.rows[0];
  if (!plan || Number(plan.price_paise) <= 0) {
    throw new AppError('Invalid or unavailable paid subscription plan.', 404, 'PLAN_NOT_FOUND');
  }

  const keyId = getRazorpayKeyId();
  const receipt = `ra_web_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const gateway = getRazorpayGateway();

  const razorpayOrder = await gateway.createOrder({
    amount: Number(plan.price_paise),
    currency: 'INR',
    receipt,
    notes: {
      source: 'website',
      plan_code: plan.code,
    },
  });

  if (Number(razorpayOrder.amount) !== Number(plan.price_paise) || razorpayOrder.currency !== 'INR') {
    throw new AppError('Razorpay returned an unexpected order amount or currency.', 502, 'ORDER_MISMATCH');
  }

  const accessToken = newOrderAccessToken();
  const txRes = await query<{ id: string }>(
    `INSERT INTO payment_transactions
      (user_id, plan_id, razorpay_order_id, amount_paise, currency, status, idempotency_key, source, customer_name, customer_email, customer_phone, metadata, order_access_token_hash)
     VALUES (NULL, $1, $2, $3, 'INR', 'created', $4, 'website', $5, $6, $7, $8::jsonb, $9)
     RETURNING id`,
    [
      plan.id,
      razorpayOrder.id,
      Number(plan.price_paise),
      input.idempotencyKey ?? null,
      input.customerName?.trim() || null,
      input.customerEmail?.trim() || null,
      input.customerPhone?.trim() || null,
      JSON.stringify({ receipt, planCode: plan.code, source: 'website' }),
      accessToken.hash,
    ],
    { role: 'system_auth' }
  );

  await recordPaymentAudit({
    transactionId: txRes.rows[0].id,
    userId: null,
    razorpayOrderId: razorpayOrder.id,
    eventType: 'order_created',
    actorType: 'system',
    previousStatus: null,
    newStatus: 'created',
    amountPaise: Number(plan.price_paise),
    details: { planCode: plan.code, receipt, source: 'website' },
  });

  return {
    transactionId: txRes.rows[0].id,
    // Required to read the activation code from the public status endpoint and to report a failure.
    orderAccessToken: accessToken.token,
    razorpayKeyId: keyId,
    orderId: razorpayOrder.id,
    amountPaise: Number(plan.price_paise),
    amountInr: Number(plan.price_inr),
    currency: 'INR',
    planCode: plan.code,
    planName: plan.name,
    idempotentReplay: false,
  };
}

export async function verifyWebsitePaymentAndIssueCoupon(payload: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  const signatureValid = verifyRazorpayOrderSignature(
    payload.razorpayOrderId,
    payload.razorpayPaymentId,
    payload.razorpaySignature
  );

  if (!signatureValid) {
    const failedTx = await query<{ id: string }>(
      `UPDATE payment_transactions
       SET status = CASE WHEN status IN ('created', 'authorized') THEN 'failed' ELSE status END,
           failure_reason = CASE WHEN status IN ('created', 'authorized') THEN 'Invalid Razorpay payment signature' ELSE failure_reason END,
           updated_at = NOW()
       WHERE razorpay_order_id = $1 AND source = 'website'
       RETURNING id`,
      [payload.razorpayOrderId],
      { role: 'system_auth' }
    );
    await recordPaymentAudit({
      transactionId: failedTx.rows[0]?.id ?? null,
      userId: null,
      razorpayOrderId: payload.razorpayOrderId,
      razorpayPaymentId: payload.razorpayPaymentId,
      eventType: 'signature_failed',
      actorType: 'system',
      newStatus: 'failed',
      details: { reason: 'Invalid Razorpay payment signature', source: 'website' },
    });
    throw new AppError('Payment signature verification failed.', 400, 'INVALID_SIGNATURE');
  }

  return withPaymentLock(`order:${payload.razorpayOrderId}`, () =>
    executeVerifyWebsitePaymentAndIssueCoupon(payload)
  );
}

async function executeVerifyWebsitePaymentAndIssueCoupon(payload: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  const txLookup = await query<{
    id: string;
    plan_id: string;
    plan_code: string;
    plan_name: string;
    amount_paise: number;
    currency: string;
    status: string;
    razorpay_payment_id: string | null;
  }>(
    `SELECT pt.id, pt.plan_id, sp.code AS plan_code, sp.name AS plan_name,
            pt.amount_paise, pt.currency, pt.status, pt.razorpay_payment_id
     FROM payment_transactions pt
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     WHERE pt.razorpay_order_id = $1 AND pt.source = 'website'
     LIMIT 1`,
    [payload.razorpayOrderId],
    { role: 'system_auth' }
  );

  const tx = txLookup.rows[0];
  if (!tx) {
    throw new AppError('Website payment order not found.', 404, 'ORDER_NOT_FOUND');
  }

  if (tx.status === 'refunded' || tx.status === 'partially_refunded') {
    throw new AppError(
      'This payment has already been refunded and cannot generate a coupon.',
      409,
      'PAYMENT_ALREADY_REFUNDED'
    );
  }

  if (tx.status === 'captured') {
    if (tx.razorpay_payment_id && tx.razorpay_payment_id !== payload.razorpayPaymentId) {
      throw new AppError('Order was already captured with a different payment ID.', 409, 'ORDER_ALREADY_CAPTURED');
    }
    const existingCoupon = await withTransaction(
      (client) =>
        issueCouponForVerifiedPaymentInTx(client, {
          transactionId: tx.id,
          razorpayOrderId: payload.razorpayOrderId,
          razorpayPaymentId: payload.razorpayPaymentId,
          planId: tx.plan_id,
        }),
      { role: 'system_auth' }
    );
    queueCouponDelivery(existingCoupon.couponId);
    return {
      verified: true,
      alreadyProcessed: true,
      transactionId: tx.id,
      razorpayOrderId: payload.razorpayOrderId,
      razorpayPaymentId: payload.razorpayPaymentId,
      amountInr: Number(tx.amount_paise) / 100,
      planCode: tx.plan_code,
      planName: tx.plan_name,
      couponCode: existingCoupon.couponCode,
      couponExpiresAt: existingCoupon.expiresAt,
    };
  }

  const duplicatePay = await query<{ id: string }>(
    `SELECT id FROM payment_transactions WHERE razorpay_payment_id = $1 AND id <> $2 LIMIT 1`,
    [payload.razorpayPaymentId, tx.id],
    { role: 'system_auth' }
  );
  if (duplicatePay.rows.length > 0) {
    throw new AppError('This payment ID has already been processed.', 409, 'DUPLICATE_PAYMENT_ID');
  }

  const gateway = getRazorpayGateway();
  let fetched = await gateway.fetchPayment(payload.razorpayPaymentId);

  if (fetched.order_id !== payload.razorpayOrderId) {
    throw new AppError('Fetched Razorpay payment does not match the expected order ID.', 400, 'ORDER_MISMATCH');
  }
  if (Number(fetched.amount) !== Number(tx.amount_paise)) {
    throw new AppError('Fetched Razorpay payment amount does not match the subscription plan price.', 400, 'AMOUNT_MISMATCH');
  }
  if (fetched.currency !== tx.currency) {
    throw new AppError('Fetched Razorpay payment currency does not match INR.', 400, 'CURRENCY_MISMATCH');
  }
  if (fetched.status === 'authorized') {
    fetched = await gateway.capturePayment(payload.razorpayPaymentId, Number(tx.amount_paise), 'INR');
  }
  if (fetched.status !== 'captured') {
    await query(
      `UPDATE payment_transactions
       SET status = 'failed', failure_reason = $1, updated_at = NOW()
       WHERE id = $2 AND status IN ('created', 'authorized')`,
      [`Payment status is '${fetched.status}' instead of 'captured'`, tx.id],
      { role: 'system_auth' }
    );
    throw new AppError(`Payment is not captured (current status: ${fetched.status}).`, 400, 'PAYMENT_NOT_CAPTURED');
  }

  const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';
  const result = await withTransaction(async (client) => {
      const freshRes = await client.query<{ status: string }>(
        `SELECT status FROM payment_transactions WHERE id = $1 LIMIT 1${forUpdateClause}`,
        [tx.id]
      );
      const fresh = freshRes.rows[0];
      if (fresh.status === 'refunded' || fresh.status === 'partially_refunded') {
        throw new AppError('Payment was refunded before coupon issuance.', 409, 'PAYMENT_ALREADY_REFUNDED');
      }

      if (fresh.status !== 'captured') {
        const updated = await client.query<{ id: string }>(
          `UPDATE payment_transactions
           SET razorpay_payment_id = $1,
               razorpay_signature = $2,
               status = 'captured',
               verified_server_side = TRUE,
               paid_at = NOW(),
               updated_at = NOW()
           WHERE id = $3 AND status IN ('created', 'authorized', 'failed')
           RETURNING id`,
          [payload.razorpayPaymentId, payload.razorpaySignature, tx.id]
        );
        if (updated.rows.length === 0) {
          throw new AppError('Payment state changed concurrently; retry verification.', 409, 'CONCURRENT_PAYMENT_UPDATE');
        }

        await recordPaymentAudit(
          {
            transactionId: tx.id,
            userId: null,
            razorpayOrderId: payload.razorpayOrderId,
            razorpayPaymentId: payload.razorpayPaymentId,
            eventType: 'payment_captured',
            actorType: 'system',
            previousStatus: fresh.status,
            newStatus: 'captured',
            amountPaise: Number(tx.amount_paise),
            details: { planCode: tx.plan_code, source: 'website' },
          },
          client
        );
      }

      const issued = await issueCouponForVerifiedPaymentInTx(client, {
        transactionId: tx.id,
        razorpayOrderId: payload.razorpayOrderId,
        razorpayPaymentId: payload.razorpayPaymentId,
        planId: tx.plan_id,
      });

      return issued;
    }, { role: 'system_auth' });

  // Send the code to the buyer (and a copy to admins) over WhatsApp without delaying this response
  queueCouponDelivery(result.couponId);

  return {
    verified: true,
    alreadyProcessed: result.alreadyIssued,
    transactionId: tx.id,
    razorpayOrderId: payload.razorpayOrderId,
    razorpayPaymentId: payload.razorpayPaymentId,
    amountInr: Number(tx.amount_paise) / 100,
    planCode: tx.plan_code,
    planName: tx.plan_name,
    couponCode: result.couponCode,
    couponExpiresAt: result.expiresAt,
  };
}

export async function recordWebsitePaymentFailure(orderId: string, reason: string, accessToken?: string | null) {
  const owner = await query<{ order_access_token_hash: string | null }>(
    `SELECT order_access_token_hash FROM payment_transactions WHERE razorpay_order_id = $1 AND source = 'website' LIMIT 1`,
    [orderId],
    { role: 'system_auth' }
  );
  // Orders created before migration 028 have no token; newer orders can only be failed by the buyer's browser.
  const storedHash = owner.rows[0]?.order_access_token_hash ?? null;
  if (storedHash && !orderAccessTokenMatches(storedHash, accessToken)) {
    throw new AppError('Pending website payment order not found or already finalized.', 404, 'ORDER_NOT_FOUND');
  }
  const res = await query<{ id: string; status: string }>(
    `UPDATE payment_transactions
     SET status = 'failed', failure_reason = $1, updated_at = NOW()
     WHERE razorpay_order_id = $2 AND source = 'website' AND status IN ('created', 'authorized')
     RETURNING id, status`,
    [reason.slice(0, 500), orderId],
    { role: 'system_auth' }
  );
  if (res.rows.length === 0) {
    throw new AppError('Pending website payment order not found or already finalized.', 404, 'ORDER_NOT_FOUND');
  }
  await recordPaymentAudit({
    transactionId: res.rows[0].id,
    userId: null,
    razorpayOrderId: orderId,
    eventType: 'payment_failed',
    actorType: 'system',
    newStatus: 'failed',
    details: { reason: reason.slice(0, 500), source: 'website' },
  });
  return { transactionId: res.rows[0].id, status: res.rows[0].status };
}

export async function getWebsitePaymentOrderStatus(orderId: string, accessToken?: string | null) {
  if (!orderId) {
    throw new AppError('Order ID is required.', 400, 'INVALID_ORDER_ID');
  }
  const res = await query<{
    id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    currency: string;
    status: string;
    verified_server_side: boolean;
    webhook_verified: boolean;
    paid_at: Date | null;
    created_at: Date;
    plan_code: string;
    plan_name: string;
    coupon_id: string | null;
    coupon_code_encrypted: string | null;
    coupon_status: string | null;
    coupon_expires_at: Date | null;
    order_access_token_hash: string | null;
  }>(
    `SELECT pt.order_access_token_hash, pt.id, pt.razorpay_order_id, pt.razorpay_payment_id, pt.amount_paise,
            pt.currency, pt.status, pt.verified_server_side, pt.webhook_verified,
            pt.paid_at, pt.created_at, sp.code AS plan_code, sp.name AS plan_name,
            sc.id AS coupon_id, sc.coupon_code_encrypted, sc.coupon_status, sc.expires_at AS coupon_expires_at
     FROM payment_transactions pt
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     LEFT JOIN subscription_coupons sc ON sc.payment_transaction_id = pt.id
     WHERE pt.razorpay_order_id = $1 AND pt.source = 'website'
     LIMIT 1`,
    [orderId],
    { role: 'system_auth' }
  );

  const row = res.rows[0];
  if (!row) {
    throw new AppError('Website payment order not found.', 404, 'ORDER_NOT_FOUND');
  }

  // The order ID appears in URLs, browser history and receipts, so it is not a secret on its own: the code is
  // released only to the browser holding the per-order access token from create-order.
  const tokenValid = orderAccessTokenMatches(row.order_access_token_hash, accessToken);
  const canReturnCoupon =
    tokenValid &&
    row.status === 'captured' &&
    (row.verified_server_side || row.webhook_verified) &&
    row.coupon_code_encrypted &&
    row.coupon_status === 'ACTIVE';

  return {
    id: row.id,
    orderId: row.razorpay_order_id,
    paymentId: row.razorpay_payment_id,
    amountPaise: Number(row.amount_paise),
    amountInr: Number(row.amount_paise) / 100,
    currency: row.currency,
    status: row.status,
    verified: row.verified_server_side || row.webhook_verified,
    planCode: row.plan_code,
    planName: row.plan_name,
    couponCode: canReturnCoupon ? decryptCouponCode(row.coupon_code_encrypted!) : null,
    couponWithheld: !tokenValid && Boolean(row.coupon_code_encrypted),
    couponExpiresAt: row.coupon_expires_at ? new Date(row.coupon_expires_at).toISOString() : null,
    // Whether the activation code was also sent to the buyer's WhatsApp
    whatsappDelivery: canReturnCoupon ? await getBuyerWhatsappStatus(row.coupon_id) : null,
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}
