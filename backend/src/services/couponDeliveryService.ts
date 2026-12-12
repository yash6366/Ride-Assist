import { query } from '../config/database';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { decryptCouponCode } from '../utils/crypto';
import { logger } from '../utils/logger';
import {
  isWhatsappDeliveryLive,
  maskPhone,
  normalizeWhatsappNumber,
  sendWhatsappMessage,
  WhatsappSendResult,
} from './whatsappService';

/**
 * Sends a website coupon code over WhatsApp to the buyer, and a copy to every
 * number in ADMIN_WHATSAPP_NUMBERS. Every attempt is recorded in coupon_notifications.
 *
 * Delivery never blocks or fails a payment: callers queue it after the coupon is committed.
 */

type TriggeredBy = 'system' | 'admin_resend';

interface CouponForDelivery {
  id: string;
  coupon_code_encrypted: string;
  coupon_status: string;
  expires_at: Date;
  razorpay_order_id: string;
  amount_paise: number;
  plan_name: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
}

export interface CouponDeliveryRecord {
  id: string;
  recipientType: 'buyer' | 'admin';
  recipient: string;
  status: 'sent' | 'failed' | 'skipped';
  provider: string;
  providerMessageId: string | null;
  errorMessage: string | null;
  triggeredBy: TriggeredBy;
  createdAt: string;
}

/** Coupons currently being delivered in this process: stops verify + webhook racing into a double send. */
const inFlight = new Set<string>();

function formatIst(date: Date): string {
  return `${date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })} IST`;
}

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN')}`;
}

async function loadCoupon(couponId: string): Promise<CouponForDelivery | null> {
  const res = await query<CouponForDelivery>(
    `SELECT sc.id, sc.coupon_code_encrypted, sc.coupon_status, sc.expires_at, sc.razorpay_order_id,
            pt.amount_paise, sp.name AS plan_name,
            pt.customer_name, pt.customer_email, pt.customer_phone
     FROM subscription_coupons sc
     LEFT JOIN payment_transactions pt ON pt.id = sc.payment_transaction_id
     JOIN subscription_plans sp ON sp.id = sc.subscription_plan_id
     WHERE sc.id = $1
     LIMIT 1`,
    [couponId],
    { role: 'system_auth' }
  );
  return res.rows[0] ?? null;
}

async function recordAttempt(
  couponId: string,
  recipientType: 'buyer' | 'admin',
  recipient: string,
  result: WhatsappSendResult,
  triggeredBy: TriggeredBy
): Promise<void> {
  await query(
    `INSERT INTO coupon_notifications
       (coupon_id, channel, recipient_type, recipient, status, provider, provider_message_id, error_message, triggered_by)
     VALUES ($1, 'whatsapp', $2, $3, $4, $5, $6, $7, $8)`,
    [
      couponId,
      recipientType,
      recipient.slice(0, 32),
      result.status,
      result.provider,
      result.messageId ?? null,
      result.error?.slice(0, 1000) ?? null,
      triggeredBy,
    ],
    { role: 'system_auth' }
  );
}

async function hasPriorAttempt(couponId: string, recipientType: 'buyer' | 'admin', recipient: string) {
  const res = await query<{ id: string }>(
    `SELECT id FROM coupon_notifications
     WHERE coupon_id = $1 AND recipient_type = $2 AND recipient = $3 AND triggered_by = 'system'
     LIMIT 1`,
    [couponId, recipientType, recipient],
    { role: 'system_auth' }
  );
  return res.rows.length > 0;
}

function buyerMessage(c: CouponForDelivery, code: string, to: string) {
  const name = c.customer_name?.trim() || 'there';
  const validUntil = formatIst(new Date(c.expires_at));
  const text = [
    `Hi ${name}, thank you for purchasing RideAssist ${c.plan_name} (${formatRupees(Number(c.amount_paise))}).`,
    '',
    `Your activation code: *${code}*`,
    `Valid until: ${validUntil}`,
    '',
    'Open the RideAssist app → Subscription → Redeem Coupon and enter this code. It can be used once.',
    `Order: ${c.razorpay_order_id}`,
  ].join('\n');
  return {
    to,
    text,
    // Template body expected: "Hi {{1}}, your RideAssist activation code is {{2}} for the {{3}} plan. Valid until {{4}}. …"
    template: env.WHATSAPP_META_BUYER_TEMPLATE
      ? { name: env.WHATSAPP_META_BUYER_TEMPLATE, params: [name, code, c.plan_name, validUntil] }
      : undefined,
  };
}

function adminMessage(c: CouponForDelivery, code: string, to: string, buyerPhone: string | null) {
  const amount = formatRupees(Number(c.amount_paise));
  const buyer = c.customer_name?.trim() || 'Unknown buyer';
  const phone = buyerPhone ?? c.customer_phone ?? 'not given';
  const text = [
    `New RideAssist sale: ${c.plan_name} (${amount})`,
    `Buyer: ${buyer}`,
    `Phone: ${phone}`,
    `Email: ${c.customer_email ?? 'not given'}`,
    `Code: ${code} (valid until ${formatIst(new Date(c.expires_at))})`,
    `Order: ${c.razorpay_order_id}`,
  ].join('\n');
  return {
    to,
    text,
    // Template body expected: "New RideAssist sale: {{1}} ({{2}}). Buyer {{3}}, {{4}}. Code {{5}}. Order {{6}}."
    template: env.WHATSAPP_META_ADMIN_TEMPLATE
      ? {
          name: env.WHATSAPP_META_ADMIN_TEMPLATE,
          params: [c.plan_name, amount, buyer, phone, code, c.razorpay_order_id],
        }
      : undefined,
  };
}

/**
 * Delivers the coupon to the buyer (and, for system triggers, copies admins).
 * System triggers skip any recipient already attempted, so verify + webhook never double-send.
 */
export async function deliverCouponCode(
  couponId: string,
  options: { triggeredBy?: TriggeredBy; includeAdmins?: boolean } = {}
): Promise<{ buyer: WhatsappSendResult | null; admins: WhatsappSendResult[] }> {
  const triggeredBy = options.triggeredBy ?? 'system';
  const includeAdmins = options.includeAdmins ?? triggeredBy === 'system';
  const coupon = await loadCoupon(couponId);
  if (!coupon) throw new AppError('Coupon not found.', 404, 'COUPON_NOT_FOUND');

  const code = decryptCouponCode(coupon.coupon_code_encrypted);
  const buyerPhone = normalizeWhatsappNumber(coupon.customer_phone);
  let buyerResult: WhatsappSendResult | null = null;

  if (!buyerPhone) {
    const recipientKey = (coupon.customer_phone ?? 'none').slice(0, 32);
    buyerResult = { status: 'failed', provider: env.WHATSAPP_PROVIDER, error: 'Buyer has no valid WhatsApp number.' };
    if (triggeredBy !== 'system' || !(await hasPriorAttempt(couponId, 'buyer', recipientKey))) {
      await recordAttempt(couponId, 'buyer', recipientKey, buyerResult, triggeredBy);
    }
  } else if (triggeredBy !== 'system' || !(await hasPriorAttempt(couponId, 'buyer', buyerPhone))) {
    buyerResult = await sendWhatsappMessage(buyerMessage(coupon, code, buyerPhone));
    await recordAttempt(couponId, 'buyer', buyerPhone, buyerResult, triggeredBy);
    logger.info('Coupon WhatsApp delivery to buyer', {
      couponId,
      to: maskPhone(buyerPhone),
      status: buyerResult.status,
      provider: buyerResult.provider,
      error: buyerResult.error,
    });
  }

  const admins: WhatsappSendResult[] = [];
  if (includeAdmins) {
    for (const raw of env.ADMIN_WHATSAPP_NUMBERS) {
      const adminPhone = normalizeWhatsappNumber(raw);
      if (!adminPhone) {
        logger.warn('Skipping invalid ADMIN_WHATSAPP_NUMBERS entry', { entry: raw.slice(0, 4) + '…' });
        continue;
      }
      if (triggeredBy === 'system' && (await hasPriorAttempt(couponId, 'admin', adminPhone))) continue;
      const result = await sendWhatsappMessage(adminMessage(coupon, code, adminPhone, buyerPhone));
      await recordAttempt(couponId, 'admin', adminPhone, result, triggeredBy);
      admins.push(result);
      logger.info('Coupon WhatsApp copy to admin', {
        couponId,
        to: maskPhone(adminPhone),
        status: result.status,
        error: result.error,
      });
    }
  }

  return { buyer: buyerResult, admins };
}

/** Fire-and-forget delivery after the coupon transaction has committed. Never throws. */
export function queueCouponDelivery(couponId: string): void {
  if (inFlight.has(couponId)) return;
  inFlight.add(couponId);
  setImmediate(() => {
    deliverCouponCode(couponId)
      .catch((err) =>
        logger.error('Coupon WhatsApp delivery failed', {
          couponId,
          error: err instanceof Error ? err.message : String(err),
        })
      )
      .finally(() => inFlight.delete(couponId));
  });
}

/** Same as queueCouponDelivery, looked up by Razorpay order (used by the webhook path). */
export function queueCouponDeliveryForOrder(razorpayOrderId: string): void {
  query<{ id: string }>(
    `SELECT id FROM subscription_coupons WHERE razorpay_order_id = $1 LIMIT 1`,
    [razorpayOrderId],
    { role: 'system_auth' }
  )
    .then((res) => {
      if (res.rows[0]) queueCouponDelivery(res.rows[0].id);
    })
    .catch((err) =>
      logger.error('Coupon WhatsApp delivery lookup failed', {
        razorpayOrderId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
}

export async function listCouponDeliveries(couponId: string): Promise<CouponDeliveryRecord[]> {
  const res = await query<{
    id: string;
    recipient_type: 'buyer' | 'admin';
    recipient: string;
    status: 'sent' | 'failed' | 'skipped';
    provider: string;
    provider_message_id: string | null;
    error_message: string | null;
    triggered_by: TriggeredBy;
    created_at: Date;
  }>(
    `SELECT id, recipient_type, recipient, status, provider, provider_message_id, error_message, triggered_by, created_at
     FROM coupon_notifications
     WHERE coupon_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [couponId],
    { role: 'system_auth' }
  );
  return res.rows.map((r) => ({
    id: r.id,
    recipientType: r.recipient_type,
    recipient: r.recipient,
    status: r.status,
    provider: r.provider,
    providerMessageId: r.provider_message_id,
    errorMessage: r.error_message,
    triggeredBy: r.triggered_by,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/**
 * What the website success page shows about WhatsApp delivery of the buyer's code.
 * 'not_configured' when no live provider is set up (disabled or log mode).
 */
export async function getBuyerWhatsappStatus(
  couponId: string | null
): Promise<'sent' | 'failed' | 'pending' | 'not_configured'> {
  if (!isWhatsappDeliveryLive()) return 'not_configured';
  if (!couponId) return 'pending';
  const res = await query<{ status: string }>(
    `SELECT status FROM coupon_notifications
     WHERE coupon_id = $1 AND recipient_type = 'buyer'
     ORDER BY created_at DESC
     LIMIT 1`,
    [couponId],
    { role: 'system_auth' }
  );
  const status = res.rows[0]?.status;
  if (!status) return 'pending';
  return status === 'sent' ? 'sent' : 'failed';
}

/** Super-admin action: send the code to the buyer again (only while it is still usable). */
export async function resendCouponToBuyer(couponId: string): Promise<WhatsappSendResult> {
  const coupon = await loadCoupon(couponId);
  if (!coupon) throw new AppError('Coupon not found.', 404, 'COUPON_NOT_FOUND');
  if (coupon.coupon_status !== 'ACTIVE' || new Date(coupon.expires_at).getTime() <= Date.now()) {
    throw new AppError('Only active, unexpired coupons can be resent.', 409, 'COUPON_NOT_ACTIVE');
  }
  const { buyer } = await deliverCouponCode(couponId, { triggeredBy: 'admin_resend', includeAdmins: false });
  return buyer ?? { status: 'failed', provider: env.WHATSAPP_PROVIDER, error: 'Nothing was sent.' };
}
