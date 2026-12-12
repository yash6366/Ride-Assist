import crypto from 'crypto';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174,http://localhost:3000'),

  DATABASE_URL: z.string().optional().default(''),
  DB_SSL: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  DB_SSL_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  DB_ENFORCE_RLS: z
    .string()
    .optional(),
  DB_RLS_ROLE: z.string().default('rideassist_app'),
  USE_IN_MEMORY_DB: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  JWT_ACCESS_SECRET: z.string().optional().default(''),
  JWT_REFRESH_SECRET: z.string().optional().default(''),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),
  OTP_HMAC_SECRET: z.string().optional().default(''),
  ENTITLEMENT_SIGNING_SECRET: z.string().optional().default(''),
  ENTITLEMENT_SIGNING_PRIVATE_KEY: z.string().optional().default(''),
  ENTITLEMENT_SIGNING_PUBLIC_KEY: z.string().optional().default(''),
  ENTITLEMENT_OFFLINE_GRACE_SECONDS: z.coerce.number().int().min(60).max(7200).default(1800),
  // Free trials granted per network (IPv4 address / IPv6 /64) per 24 h. 0 disables the cap. CGNAT shares IPv4
  // addresses, so over the cap the account is still created, just without a free trial.
  TRIAL_GRANTS_PER_NETWORK_PER_DAY: z.coerce.number().int().min(0).max(1000).default(5),
  COUPON_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(50).default(5),
  COUPON_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  COUPON_HMAC_SECRET: z.string().optional().default(''),
  COUPON_ENCRYPTION_KEY: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),
  ADMIN_LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(15).default(5),
  ADMIN_LOGIN_LOCKOUT_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),

  // WhatsApp delivery of website coupon codes (buyer + admin copy)
  //   log      = development: print the message to the server log, send nothing
  //   meta     = WhatsApp Cloud API (graph.facebook.com) with approved message templates
  //   twilio   = Twilio WhatsApp API (sandbox or approved sender)
  //   disabled = do not send
  WHATSAPP_PROVIDER: z.enum(['disabled', 'log', 'meta', 'twilio']).default('log'),
  ADMIN_WHATSAPP_NUMBERS: z.string().optional().default(''),
  // Lets a super admin generate a coupon without a payment (Razorpay test phase).
  // Defaults to on in development/test and off in staging/production.
  ADMIN_TEST_COUPONS_ENABLED: z.enum(['true', 'false']).optional(),
  WHATSAPP_META_ACCESS_TOKEN: z.string().optional().default(''),
  WHATSAPP_META_PHONE_NUMBER_ID: z.string().optional().default(''),
  WHATSAPP_META_API_VERSION: z.string().default('v21.0'),
  WHATSAPP_META_BUYER_TEMPLATE: z.string().optional().default(''),
  WHATSAPP_META_ADMIN_TEMPLATE: z.string().optional().default(''),
  WHATSAPP_META_TEMPLATE_LANG: z.string().default('en'),
  TWILIO_WHATSAPP_FROM: z.string().optional().default(''),

  // Public Android release metadata served to the website's Download page
  APP_RELEASE_VERSION: z.string().optional().default(''),
  APP_RELEASE_DOWNLOAD_URL: z.string().optional().default(''),
  APP_RELEASE_FILE_SIZE: z.string().optional().default(''),
  APP_RELEASE_DATE: z.string().optional().default(''),
  APP_RELEASE_MIN_ANDROID: z.string().optional().default(''),
  APP_RELEASE_CHECKSUM: z.string().optional().default(''),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),

  OTP_MODE: z.enum(['dev', 'supabase', 'sms_webhook', 'msg91', 'twilio']).default('dev'),
  OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(10).default(5),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).max(300).default(30),
  OTP_LOCKOUT_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),

  MSG91_AUTH_KEY: z.string().optional().default(''),
  MSG91_TEMPLATE_ID: z.string().optional().default(''),
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  TWILIO_AUTH_TOKEN: z.string().optional().default(''),
  TWILIO_FROM_NUMBER: z.string().optional().default(''),
  SMS_WEBHOOK_URL: z.string().optional().default(''),
  SMS_WEBHOOK_API_KEY: z.string().optional().default(''),

  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),

  INITIAL_ADMIN_EMAIL: z.string().optional().default(''),
  INITIAL_ADMIN_PHONE: z.string().optional().default(''),
  INITIAL_ADMIN_PASSWORD: z.string().optional().default(''),
});

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'staging' | 'production';
  PORT: number;
  CORS_ALLOWED_ORIGINS: string[];
  DATABASE_URL: string;
  DB_SSL: boolean;
  DB_SSL_REJECT_UNAUTHORIZED: boolean;
  DB_ENFORCE_RLS: boolean;
  DB_RLS_ROLE: string;
  USE_IN_MEMORY_DB: boolean;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_ACCESS_TTL: string;
  JWT_REFRESH_TTL: string;
  OTP_HMAC_SECRET: string;
  ENTITLEMENT_SIGNING_SECRET: string;
  ENTITLEMENT_SIGNING_PRIVATE_KEY: string;
  ENTITLEMENT_SIGNING_PUBLIC_KEY: string;
  ENTITLEMENT_OFFLINE_GRACE_SECONDS: number;
  TRIAL_GRANTS_PER_NETWORK_PER_DAY: number;
  COUPON_MAX_FAILED_ATTEMPTS: number;
  COUPON_LOCKOUT_MINUTES: number;
  COUPON_HMAC_SECRET: string;
  COUPON_ENCRYPTION_KEY: string;
  REDIS_URL: string;
  ADMIN_LOGIN_MAX_ATTEMPTS: number;
  ADMIN_LOGIN_LOCKOUT_SECONDS: number;
  WHATSAPP_PROVIDER: 'disabled' | 'log' | 'meta' | 'twilio';
  ADMIN_WHATSAPP_NUMBERS: string[];
  ADMIN_TEST_COUPONS_ENABLED: boolean;
  WHATSAPP_META_ACCESS_TOKEN: string;
  WHATSAPP_META_PHONE_NUMBER_ID: string;
  WHATSAPP_META_API_VERSION: string;
  WHATSAPP_META_BUYER_TEMPLATE: string;
  WHATSAPP_META_ADMIN_TEMPLATE: string;
  WHATSAPP_META_TEMPLATE_LANG: string;
  TWILIO_WHATSAPP_FROM: string;
  APP_RELEASE_VERSION: string;
  APP_RELEASE_DOWNLOAD_URL: string;
  APP_RELEASE_FILE_SIZE: string;
  APP_RELEASE_DATE: string;
  APP_RELEASE_MIN_ANDROID: string;
  APP_RELEASE_CHECKSUM: string;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
  OTP_MODE: 'dev' | 'supabase' | 'sms_webhook' | 'msg91' | 'twilio';
  OTP_TTL_SECONDS: number;
  OTP_MAX_ATTEMPTS: number;
  OTP_RESEND_COOLDOWN_SECONDS: number;
  OTP_LOCKOUT_SECONDS: number;
  MSG91_AUTH_KEY: string;
  MSG91_TEMPLATE_ID: string;
  TWILIO_ACCOUNT_SID: string;
  TWILIO_AUTH_TOKEN: string;
  TWILIO_FROM_NUMBER: string;
  SMS_WEBHOOK_URL: string;
  SMS_WEBHOOK_API_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  INITIAL_ADMIN_EMAIL: string;
  INITIAL_ADMIN_PHONE: string;
  INITIAL_ADMIN_PASSWORD: string;
}

const PLACEHOLDER_MARKERS = ['replace', 'changeme', 'example', 'placeholder', 'dev-only'];
const PRIVILEGED_DB_ROLES = new Set([
  'postgres',
  'supabase_admin',
  'rds_superuser',
  'supabase_auth_admin',
  'supabase_storage_admin',
  'service_role',
]);

function looksLikePlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_MARKERS.some((m) => lower.includes(m));
}

function decodePemOrBase64(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('-----BEGIN ')) {
    return trimmed.replace(/\\n/g, '\n');
  }
  return Buffer.from(trimmed, 'base64').toString('utf8');
}

function validateEcdsaP256KeyPair(privateKeyRaw: string, publicKeyRaw: string): void {
  let privateKey: crypto.KeyObject;
  try {
    privateKey = crypto.createPrivateKey(decodePemOrBase64(privateKeyRaw));
  } catch {
    throw new Error('ENTITLEMENT_SIGNING_PRIVATE_KEY is not a valid PEM or base64-encoded PKCS8 private key.');
  }

  if (privateKey.asymmetricKeyType !== 'ec' || privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('ENTITLEMENT_SIGNING_PRIVATE_KEY must be an ECDSA P-256 (prime256v1) private key.');
  }

  if (publicKeyRaw.trim().length > 0) {
    let providedPublicKey: crypto.KeyObject;
    try {
      providedPublicKey = crypto.createPublicKey(decodePemOrBase64(publicKeyRaw));
    } catch {
      throw new Error('ENTITLEMENT_SIGNING_PUBLIC_KEY is not a valid PEM or base64-encoded SPKI public key.');
    }

    if (
      providedPublicKey.asymmetricKeyType !== 'ec' ||
      providedPublicKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
    ) {
      throw new Error('ENTITLEMENT_SIGNING_PUBLIC_KEY must be an ECDSA P-256 (prime256v1) public key.');
    }

    const derivedSpki = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
    const providedSpki = providedPublicKey.export({ type: 'spki', format: 'der' });
    if (!derivedSpki.equals(providedSpki)) {
      throw new Error('ENTITLEMENT_SIGNING_PUBLIC_KEY does not match ENTITLEMENT_SIGNING_PRIVATE_KEY.');
    }
  }
}

export function parseEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = rawEnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Environment validation failed: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  }
  const d = parsed.data;
  const isStrictEnv = d.NODE_ENV === 'production' || d.NODE_ENV === 'staging';

  // Local dev/test defaults are allowed strictly outside staging/production
  const jwtAccessSecret =
    d.JWT_ACCESS_SECRET ||
    (!isStrictEnv ? 'dev-only-access-secret-rideassist-phase1-local-key-32bytes' : '');
  const jwtRefreshSecret =
    d.JWT_REFRESH_SECRET ||
    (!isStrictEnv ? 'dev-only-refresh-secret-rideassist-phase1-local-key-32bytes' : '');
  const otpHmacSecret =
    d.OTP_HMAC_SECRET ||
    (!isStrictEnv ? 'dev-only-otp-hmac-secret-rideassist-phase1-local-key-32bytes' : '');
  const entitlementSigningSecret =
    d.ENTITLEMENT_SIGNING_SECRET ||
    (!isStrictEnv ? 'dev-only-entitlement-signing-secret-rideassist-phase2-32bytes' : '');
  const couponHmacSecret =
    d.COUPON_HMAC_SECRET ||
    (!isStrictEnv ? 'dev-only-coupon-hmac-secret-rideassist-32bytes-local-key' : '');
  const couponEncryptionKey =
    d.COUPON_ENCRYPTION_KEY ||
    (!isStrictEnv ? 'dev-only-coupon-encryption-key-rideassist-32bytes-local' : '');
  const databaseUrl =
    d.DATABASE_URL ||
    (!isStrictEnv ? 'postgresql://postgres:postgres@localhost:5432/rideassist' : '');

  const corsOrigins = d.CORS_ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0 && o !== '*');

  const dbEnforceRls =
    d.DB_ENFORCE_RLS === undefined || d.DB_ENFORCE_RLS === ''
      ? isStrictEnv
      : d.DB_ENFORCE_RLS === 'true';

  if (!/^[a-z_][a-z0-9_]*$/i.test(d.DB_RLS_ROLE)) {
    throw new Error('DB_RLS_ROLE must be a valid PostgreSQL role identifier.');
  }

  if (isStrictEnv) {
    if (!databaseUrl || d.USE_IN_MEMORY_DB) {
      throw new Error('DATABASE_URL must be configured and USE_IN_MEMORY_DB must be false in staging/production.');
    }
    if (!/^postgres(ql)?:\/\//i.test(databaseUrl)) {
      throw new Error('DATABASE_URL must use the postgresql:// or postgres:// scheme in staging/production.');
    }
    if (PRIVILEGED_DB_ROLES.has(d.DB_RLS_ROLE.toLowerCase())) {
      throw new Error('DB_RLS_ROLE cannot be a privileged PostgreSQL/Supabase role in staging/production.');
    }
    if (jwtAccessSecret.length < 32 || looksLikePlaceholder(jwtAccessSecret)) {
      throw new Error('JWT_ACCESS_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (jwtRefreshSecret.length < 32 || looksLikePlaceholder(jwtRefreshSecret)) {
      throw new Error('JWT_REFRESH_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (jwtAccessSecret === jwtRefreshSecret) {
      throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.');
    }
    if (otpHmacSecret.length < 32 || looksLikePlaceholder(otpHmacSecret)) {
      throw new Error('OTP_HMAC_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (entitlementSigningSecret.length < 32 || looksLikePlaceholder(entitlementSigningSecret)) {
      throw new Error('ENTITLEMENT_SIGNING_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (
      entitlementSigningSecret === jwtAccessSecret ||
      entitlementSigningSecret === jwtRefreshSecret
    ) {
      throw new Error('ENTITLEMENT_SIGNING_SECRET must be distinct from JWT secrets.');
    }
    if (d.NODE_ENV === 'production') {
      if (!d.DB_SSL) {
        throw new Error('DB_SSL=true is required in production.');
      }
      if (!d.RAZORPAY_KEY_ID || !d.RAZORPAY_KEY_SECRET || !d.RAZORPAY_WEBHOOK_SECRET) {
        throw new Error('RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET are required in production.');
      }
      if (d.RAZORPAY_KEY_ID.startsWith('rzp_test_')) {
        throw new Error('Razorpay Test Mode keys (rzp_test_*) are forbidden in production.');
      }
    }
    if (d.OTP_MODE === 'dev') {
      throw new Error('OTP_MODE=dev is forbidden in staging/production.');
    }
    if (corsOrigins.length === 0) {
      throw new Error('CORS_ALLOWED_ORIGINS must specify at least one explicit origin in staging/production.');
    }
    if (d.NODE_ENV === 'production' && corsOrigins.some((o) => !o.startsWith('https://'))) {
      throw new Error('All CORS_ALLOWED_ORIGINS must use https:// in production.');
    }
    if (!dbEnforceRls) {
      throw new Error('DB_ENFORCE_RLS cannot be disabled in staging or production.');
    }
    if (!d.ENTITLEMENT_SIGNING_PRIVATE_KEY || looksLikePlaceholder(d.ENTITLEMENT_SIGNING_PRIVATE_KEY)) {
      throw new Error('ENTITLEMENT_SIGNING_PRIVATE_KEY (ECDSA P-256 PEM or base64 PKCS8) is required in staging/production.');
    }
    validateEcdsaP256KeyPair(d.ENTITLEMENT_SIGNING_PRIVATE_KEY, d.ENTITLEMENT_SIGNING_PUBLIC_KEY);
    if (!d.REDIS_URL || looksLikePlaceholder(d.REDIS_URL)) {
      throw new Error('REDIS_URL is required in staging/production for distributed rate limiting.');
    }
    if (!/^rediss?:\/\//i.test(d.REDIS_URL.trim())) {
      throw new Error('REDIS_URL must use the redis:// or rediss:// scheme in staging/production.');
    }
    if (couponHmacSecret.length < 32 || looksLikePlaceholder(couponHmacSecret)) {
      throw new Error('COUPON_HMAC_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (couponEncryptionKey.length < 32 || looksLikePlaceholder(couponEncryptionKey)) {
      throw new Error('COUPON_ENCRYPTION_KEY must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (couponHmacSecret === couponEncryptionKey) {
      throw new Error('COUPON_HMAC_SECRET and COUPON_ENCRYPTION_KEY must be distinct.');
    }
    if (d.WHATSAPP_PROVIDER === 'log') {
      throw new Error('WHATSAPP_PROVIDER=log only prints messages; use meta, twilio or disabled in staging/production.');
    }
    if (
      d.WHATSAPP_PROVIDER === 'meta' &&
      (!d.WHATSAPP_META_ACCESS_TOKEN || !d.WHATSAPP_META_PHONE_NUMBER_ID || !d.WHATSAPP_META_BUYER_TEMPLATE)
    ) {
      throw new Error(
        'WHATSAPP_PROVIDER=meta requires WHATSAPP_META_ACCESS_TOKEN, WHATSAPP_META_PHONE_NUMBER_ID and WHATSAPP_META_BUYER_TEMPLATE.'
      );
    }
    if (
      d.WHATSAPP_PROVIDER === 'twilio' &&
      (!d.TWILIO_ACCOUNT_SID || !d.TWILIO_AUTH_TOKEN || !d.TWILIO_WHATSAPP_FROM)
    ) {
      throw new Error('WHATSAPP_PROVIDER=twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_WHATSAPP_FROM.');
    }
  } else if (jwtAccessSecret === jwtRefreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.');
  }

  return {
    ...d,
    DB_ENFORCE_RLS: dbEnforceRls,
    CORS_ALLOWED_ORIGINS: corsOrigins,
    ADMIN_TEST_COUPONS_ENABLED: d.ADMIN_TEST_COUPONS_ENABLED
      ? d.ADMIN_TEST_COUPONS_ENABLED === 'true'
      : !isStrictEnv,
    ADMIN_WHATSAPP_NUMBERS: d.ADMIN_WHATSAPP_NUMBERS.split(',')
      .map((n) => n.trim())
      .filter((n) => n.length > 0),
    DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET: jwtAccessSecret,
    JWT_REFRESH_SECRET: jwtRefreshSecret,
    OTP_HMAC_SECRET: otpHmacSecret,
    ENTITLEMENT_SIGNING_SECRET: entitlementSigningSecret,
    COUPON_HMAC_SECRET: couponHmacSecret,
    COUPON_ENCRYPTION_KEY: couponEncryptionKey,
  };
}

export const env: AppEnv = parseEnv();
