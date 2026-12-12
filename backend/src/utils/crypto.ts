import crypto from 'crypto';
import { promisify } from 'util';
import { env } from '../config/env';
import { AppError } from './errors';

const scryptAsync = promisify(crypto.scrypt);

export function normalizeIndianPhone(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s\-()]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  throw new AppError(
    'Please enter a valid 10-digit Indian mobile number (starting with 6–9).',
    400,
    'INVALID_PHONE'
  );
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hmacSha256(data: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}

export function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashOtp(phoneNumber: string, purpose: 'login' | 'register', otpCode: string): string {
  return hmacSha256(`${phoneNumber}:${purpose}:${otpCode}`, env.OTP_HMAC_SECRET);
}

export function hashPhoneNumber(phoneNumber: string): string {
  return hmacSha256(`phone:${phoneNumber}`, env.OTP_HMAC_SECRET);
}

/** Rate-limit / quota key for a client IP: IPv4 as-is, IPv6 collapsed to its /64 (one subscriber's prefix). */
export function networkKeyForIp(rawIp: string | undefined): string {
  const ip = (rawIp ?? '127.0.0.1').trim();
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  if (ip.includes(':')) {
    const parts = ip.split(':').filter(Boolean);
    return `${parts.slice(0, 4).join(':')}::/64`;
  }
  return ip;
}

export function hashNetworkKey(rawIp: string | undefined): string {
  return hmacSha256(`net:${networkKeyForIp(rawIp)}`, env.OTP_HMAC_SECRET);
}

export function hashDeviceId(deviceId: string): string {
  return hmacSha256(`device:${deviceId.trim().toLowerCase()}`, env.OTP_HMAC_SECRET);
}

export function hashRefreshToken(token: string): string {
  return hmacSha256(`refresh:${token}`, env.JWT_REFRESH_SECRET);
}

export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(plainPassword, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexKey] = parts;
  const derived = (await scryptAsync(plainPassword, salt, 64)) as Buffer;
  const expected = Buffer.from(hexKey, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Generates a cryptographically random 6-digit numeric coupon code (000000-999999),
 * preserving leading zeros.
 */
export function generateSixDigitCouponCode(): string {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

export function hashCouponCode(couponCode: string): string {
  return hmacSha256(`coupon:${couponCode}`, env.COUPON_HMAC_SECRET);
}

function getCouponAesKey(): Buffer {
  return crypto.createHash('sha256').update(env.COUPON_ENCRYPTION_KEY, 'utf8').digest();
}

export function encryptCouponCode(couponCode: string): string {
  const key = getCouponAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(couponCode, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptCouponCode(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new AppError('Invalid encrypted coupon payload.', 500, 'COUPON_DECRYPT_ERROR');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = getCouponAesKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskCouponCode(couponCode: string): string {
  if (couponCode.length !== 6) return '••••••';
  return `••••${couponCode.slice(-2)}`;
}
