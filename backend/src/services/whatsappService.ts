import { env } from '../config/env';
import { logger } from '../utils/logger';

/**
 * Minimal WhatsApp sender used for coupon delivery.
 *
 * Providers (WHATSAPP_PROVIDER):
 *  - meta:     WhatsApp Cloud API. Business-initiated messages need an approved template;
 *              free-form text is only delivered inside a 24-hour customer-service window.
 *  - twilio:   Twilio WhatsApp API (sandbox, or an approved WhatsApp sender).
 *  - log:      development only, prints the message to the server log and sends nothing.
 *  - disabled: sends nothing.
 */

export type WhatsappProvider = 'disabled' | 'log' | 'meta' | 'twilio';

export interface WhatsappMessage {
  /** Recipient in E.164 format, e.g. +919876543210 */
  to: string;
  /** Plain-text body (used by twilio/log, and by meta when no template is given) */
  text: string;
  /** Meta template to use instead of free text; params fill {{1}}, {{2}}, … in the template body */
  template?: { name: string; params: string[] };
}

export interface WhatsappSendResult {
  status: 'sent' | 'failed' | 'skipped';
  provider: WhatsappProvider;
  messageId?: string;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Normalises an Indian or international phone number to E.164.
 * Bare 10-digit Indian mobiles (6-9xxxxxxxxx) get the +91 prefix.
 */
export function normalizeWhatsappNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (trimmed.startsWith('+') && /^\d{8,15}$/.test(digits)) return `+${digits}`;
  return null;
}

/** +919876543210 -> +91•••••43210, for logs */
export function maskPhone(e164: string): string {
  return e164.length > 8 ? `${e164.slice(0, 3)}•••••${e164.slice(-5)}` : '•••';
}

export function getWhatsappProvider(): WhatsappProvider {
  return env.WHATSAPP_PROVIDER;
}

export function isWhatsappDeliveryLive(): boolean {
  return env.WHATSAPP_PROVIDER === 'meta' || env.WHATSAPP_PROVIDER === 'twilio';
}

async function postWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sendViaMeta(message: WhatsappMessage): Promise<WhatsappSendResult> {
  if (!env.WHATSAPP_META_ACCESS_TOKEN || !env.WHATSAPP_META_PHONE_NUMBER_ID) {
    return { status: 'failed', provider: 'meta', error: 'WhatsApp Cloud API credentials are not configured.' };
  }
  const url = `https://graph.facebook.com/${env.WHATSAPP_META_API_VERSION}/${env.WHATSAPP_META_PHONE_NUMBER_ID}/messages`;
  const to = message.to.replace(/^\+/, '');
  const body = message.template
    ? {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: message.template.name,
          language: { code: env.WHATSAPP_META_TEMPLATE_LANG },
          components: [
            {
              type: 'body',
              parameters: message.template.params.map((text) => ({ type: 'text', text })),
            },
          ],
        },
      }
    : { messaging_product: 'whatsapp', to, type: 'text', text: { body: message.text, preview_url: false } };

  const res = await postWithTimeout(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WHATSAPP_META_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string; code?: number };
  };
  if (!res.ok || !json.messages?.[0]?.id) {
    return {
      status: 'failed',
      provider: 'meta',
      error: `WhatsApp Cloud API ${res.status}: ${json.error?.message ?? 'no message id returned'}`,
    };
  }
  return { status: 'sent', provider: 'meta', messageId: json.messages[0].id };
}

async function sendViaTwilio(message: WhatsappMessage): Promise<WhatsappSendResult> {
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_WHATSAPP_FROM) {
    return { status: 'failed', provider: 'twilio', error: 'Twilio WhatsApp credentials are not configured.' };
  }
  const from = env.TWILIO_WHATSAPP_FROM.startsWith('whatsapp:')
    ? env.TWILIO_WHATSAPP_FROM
    : `whatsapp:${env.TWILIO_WHATSAPP_FROM}`;
  const form = new URLSearchParams({ From: from, To: `whatsapp:${message.to}`, Body: message.text });
  const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
  const res = await postWithTimeout(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`,
    {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    }
  );
  const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; status?: string };
  if (!res.ok || !json.sid) {
    return { status: 'failed', provider: 'twilio', error: `Twilio ${res.status}: ${json.message ?? 'no message sid returned'}` };
  }
  return { status: 'sent', provider: 'twilio', messageId: json.sid };
}

export async function sendWhatsappMessage(message: WhatsappMessage): Promise<WhatsappSendResult> {
  const provider = getWhatsappProvider();
  if (provider === 'disabled') {
    return { status: 'skipped', provider, error: 'WhatsApp delivery is disabled (WHATSAPP_PROVIDER=disabled).' };
  }
  if (provider === 'log') {
    logger.info('WhatsApp message (log mode, not sent)', { to: maskPhone(message.to), text: message.text });
    return { status: 'skipped', provider, error: 'Log mode: message printed to the server log, not sent.' };
  }
  try {
    return provider === 'meta' ? await sendViaMeta(message) : await sendViaTwilio(message);
  } catch (err) {
    const reason =
      err instanceof Error && err.name === 'AbortError'
        ? `Timed out after ${REQUEST_TIMEOUT_MS / 1000}s`
        : err instanceof Error
          ? err.message
          : String(err);
    return { status: 'failed', provider, error: reason };
  }
}
