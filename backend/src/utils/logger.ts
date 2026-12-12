const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'otp',
  'devotp',
  'otp_hash',
  'authorization',
  'token',
  'accesstoken',
  'refreshtoken',
  'refresh_token_hash',
  'secret',
  'jwt_access_secret',
  'jwt_refresh_secret',
  'otp_hmac_secret',
  'razorpay_signature',
  'razorpay_key_secret',
  'razorpay_webhook_secret',
  'signature',
  'phone',
  'phonenumber',
  'phone_number',
  'email',
  'ipaddress',
  'ip_address',
  'cookie',
  'apikey',
  'api_key',
  'authkey',
  'x-api-key',
  'redis_url',
  'database_url',
  'entitlement_signing_private_key',
  'pin',
  'pin_hash',
  'currentpin',
  'newpin',
  'deviceid',
  'device_id',
  'guest_device_hash',
  'phone_hash',
  'couponcode',
  'coupon_code',
  'coupon_hmac_secret',
  'coupon_encryption_key',
  'fcm_token',
  'fcmtoken',
  'customer_phone',
  'customer_email',
  'contact_email',
  'twilio_auth_token',
  'msg91_auth_key',
  'whatsapp_meta_access_token',
  'supabase_service_role_key',
]);

export function redactSensitiveMeta(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.map(redactSensitiveMeta);

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      out[key] = redactSensitiveMeta(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    console.log(
      JSON.stringify({
        level: 'info',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redactSensitiveMeta(meta) } : {}),
      })
    );
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    console.warn(
      JSON.stringify({
        level: 'warn',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redactSensitiveMeta(meta) } : {}),
      })
    );
  },
  error(message: string, meta?: Record<string, unknown>): void {
    console.error(
      JSON.stringify({
        level: 'error',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redactSensitiveMeta(meta) } : {}),
      })
    );
  },
};
