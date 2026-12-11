import Razorpay from 'razorpay';
import { env } from './env';
import { AppError } from '../utils/errors';

export interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
  receipt?: string;
  status: string;
}

export interface RazorpayPaymentEntity {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  amount_refunded?: number;
  error_description?: string | null;
}

export interface RazorpayRefundResponse {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: string;
}

export interface RazorpayGateway {
  createOrder(params: {
    amount: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }): Promise<RazorpayOrderResponse>;
  fetchPayment(paymentId: string): Promise<RazorpayPaymentEntity>;
  capturePayment(paymentId: string, amountPaise: number, currency: 'INR'): Promise<RazorpayPaymentEntity>;
  createRefund(paymentId: string, amountPaise?: number, notes?: Record<string, string>): Promise<RazorpayRefundResponse>;
}

let sdkInstance: Razorpay | null = null;
let overrideGateway: RazorpayGateway | null = null;

export function isRazorpayConfigured(): boolean {
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
}

export function getRazorpayKeyId(): string {
  if (!env.RAZORPAY_KEY_ID) {
    throw new AppError(
      'Razorpay credentials are not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env.',
      503,
      'RAZORPAY_NOT_CONFIGURED'
    );
  }
  return env.RAZORPAY_KEY_ID;
}

export function getRazorpayKeySecret(): string {
  if (!env.RAZORPAY_KEY_SECRET) {
    throw new AppError(
      'Razorpay key secret is not configured in environment variables.',
      503,
      'RAZORPAY_NOT_CONFIGURED'
    );
  }
  return env.RAZORPAY_KEY_SECRET;
}

export function getRazorpayWebhookSecret(): string {
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    throw new AppError(
      'Razorpay webhook secret is not configured in environment variables.',
      503,
      'RAZORPAY_WEBHOOK_NOT_CONFIGURED'
    );
  }
  return env.RAZORPAY_WEBHOOK_SECRET;
}

function getOfficialSdk(): Razorpay {
  if (!isRazorpayConfigured()) {
    throw new AppError(
      'Razorpay API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.',
      503,
      'RAZORPAY_NOT_CONFIGURED'
    );
  }
  if (!sdkInstance) {
    sdkInstance = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  }
  return sdkInstance;
}

/**
 * The Razorpay SDK rejects with plain objects ({ statusCode, error: { code, description } }),
 * not Error instances, which otherwise surface as "[object Object]" / HTTP 500.
 */
async function callRazorpay<T>(action: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof Error) throw err;
    const e = err as { statusCode?: number; error?: { code?: string; description?: string } };
    const description = e?.error?.description || 'Unknown Razorpay error';
    const status = e?.statusCode === 400 ? 400 : 502;
    throw new AppError(`Razorpay could not ${action}: ${description}`, status, 'RAZORPAY_ERROR', {
      razorpayStatus: e?.statusCode,
      razorpayCode: e?.error?.code,
    });
  }
}

const officialGateway: RazorpayGateway = {
  async createOrder(params) {
    const client = getOfficialSdk();
    const order = await callRazorpay('create order', () => client.orders.create({
      amount: params.amount,
      currency: params.currency,
      receipt: params.receipt,
      notes: params.notes,
    }));
    return {
      id: String(order.id),
      amount: Number(order.amount),
      currency: String(order.currency),
      receipt: order.receipt ? String(order.receipt) : undefined,
      status: String(order.status),
    };
  },

  async fetchPayment(paymentId) {
    const client = getOfficialSdk();
    const payment = await callRazorpay('fetch payment', () => client.payments.fetch(paymentId));
    return {
      id: String(payment.id),
      order_id: String(payment.order_id ?? ''),
      amount: Number(payment.amount),
      currency: String(payment.currency ?? 'INR'),
      status: payment.status as RazorpayPaymentEntity['status'],
      amount_refunded: payment.amount_refunded !== undefined ? Number(payment.amount_refunded) : 0,
      error_description: payment.error_description ? String(payment.error_description) : null,
    };
  },

  async capturePayment(paymentId, amountPaise, currency) {
    const client = getOfficialSdk();
    const captured = await callRazorpay('capture payment', () => client.payments.capture(paymentId, amountPaise, currency));
    return {
      id: String(captured.id),
      order_id: String(captured.order_id ?? ''),
      amount: Number(captured.amount),
      currency: String(captured.currency ?? currency),
      status: captured.status as RazorpayPaymentEntity['status'],
      amount_refunded: captured.amount_refunded !== undefined ? Number(captured.amount_refunded) : 0,
    };
  },

  async createRefund(paymentId, amountPaise, notes) {
    const client = getOfficialSdk();
    const refund = await callRazorpay('refund payment', () => client.payments.refund(paymentId, {
      ...(amountPaise !== undefined ? { amount: amountPaise } : {}),
      ...(notes ? { notes } : {}),
    }));
    return {
      id: String(refund.id),
      payment_id: String(refund.payment_id ?? paymentId),
      amount: Number(refund.amount ?? amountPaise ?? 0),
      currency: String(refund.currency ?? 'INR'),
      status: String(refund.status ?? 'processed'),
    };
  },
};

export function getRazorpayGateway(): RazorpayGateway {
  return overrideGateway ?? officialGateway;
}

/**
 * Test-only hook to inject a deterministic Razorpay gateway stub during automated unit/integration tests.
 */
export function setRazorpayGatewayForTesting(gateway: RazorpayGateway | null): void {
  if (env.NODE_ENV !== 'test') {
    throw new Error('Razorpay gateway override is permitted strictly in NODE_ENV=test.');
  }
  overrideGateway = gateway;
}
