import { networkKeyForIp } from '../utils/crypto';
import type { RequestHandler } from 'express';
import rateLimit, { Store } from 'express-rate-limit';
import Redis from 'ioredis';
import { RedisReply, RedisStore } from 'rate-limit-redis';
import { env } from '../config/env';
import { logger } from '../utils/logger';

const isTest = env.NODE_ENV === 'test';
const isStrictEnv = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';

export type RateLimitStoreMode = 'redis' | 'external_store' | 'memory';

export interface RateLimitOverrides {
  globalMax?: number;
  globalWindowMs?: number;
  authMax?: number;
  authWindowMs?: number;
  paymentMax?: number;
  paymentWindowMs?: number;
  couponMax?: number;
  couponWindowMs?: number;
  supportMax?: number;
  supportWindowMs?: number;
}

let customDistributedStoreFactory: ((prefix: string) => Store) | null = null;
let redisClient: Redis | null = null;
let redisReady = false;
let activeOverrides: RateLimitOverrides = {};

/**
 * Strips any userinfo/password from Redis URLs or error strings before logging.
 */
export function sanitizeRedisLogText(text: string): string {
  return text.replace(/(rediss?:\/\/)([^@\s/]+)@/gi, '$1[REDACTED]@');
}

function buildRedisStoreFactory(client: Redis): (prefix: string) => Store {
  return (prefix: string) =>
    new RedisStore({
      prefix,
      sendCommand: (...args: string[]) =>
        client.call(args[0], ...args.slice(1)) as Promise<RedisReply>,
    });
}

function normalizeIpKey(rawIp: string | undefined): string {
  return networkKeyForIp(rawIp);
}

/** IPv4 address or IPv6 /64: rotating addresses inside one subscriber's /64 must not reset the limit. */
const ipKey = (req: { ip?: string }) => `ip:${normalizeIpKey(req.ip)}`;

function resolveStore(prefix: string): Store | undefined {
  if (customDistributedStoreFactory) {
    return customDistributedStoreFactory(prefix);
  }
  if (redisClient) {
    return buildRedisStoreFactory(redisClient)(prefix);
  }
  return undefined;
}

function wrapWithStoreErrorHandler(limiter: RequestHandler, name: string): RequestHandler {
  return (req, res, next) => {
    limiter(req, res, (err?: unknown) => {
      if (!err) {
        next();
        return;
      }
      const msg = sanitizeRedisLogText(err instanceof Error ? err.message : String(err));
      logger.error('Rate-limit store error encountered', { limiter: name, error: msg });
      res.status(503).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_STORE_UNAVAILABLE',
          message: 'Rate-limiting service is temporarily unavailable. Please retry shortly.',
        },
      });
    });
  };
}

function buildLimiters(overrides: RateLimitOverrides = activeOverrides): {
  global: RequestHandler;
  auth: RequestHandler;
  authAccount: RequestHandler;
  payment: RequestHandler;
  coupon: RequestHandler;
  support: RequestHandler;
} {
  const globalLimiter = rateLimit({
    windowMs: overrides.globalWindowMs ?? 15 * 60 * 1000,
    max: overrides.globalMax ?? (isTest ? 10000 : 300),
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    store: resolveStore('rl:global:'),
    keyGenerator: ipKey,
    skip: (req) =>
      req.path === '/api/v1/webhooks/razorpay' ||
      req.path === '/health' ||
      req.path === '/health/live' ||
      req.path === '/health/ready',
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again shortly.',
      },
    },
  });

  const authLimiter = rateLimit({
    windowMs: overrides.authWindowMs ?? 10 * 60 * 1000,
    max: overrides.authMax ?? (isTest ? 1000 : 20),
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    store: resolveStore('rl:auth:'),
    keyGenerator: ipKey,
    message: {
      success: false,
      error: {
        code: 'AUTH_RATE_LIMITED',
        message: 'Too many authentication attempts. Please wait before trying again.',
      },
    },
  });

  const authAccountLimiter = rateLimit({
    windowMs: overrides.authWindowMs ?? 10 * 60 * 1000,
    max: overrides.authMax ?? (isTest ? 1000 : 12),
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    store: resolveStore('rl:authacct:'),
    keyGenerator: (req) => {
      const body = (req.body ?? {}) as { phoneNumber?: unknown; email?: unknown; deviceId?: unknown };
      if (typeof body.phoneNumber === 'string') {
        const digits = body.phoneNumber.replace(/\D/g, '').slice(-10);
        if (digits.length >= 6) {
          return `phone:${digits}`;
        }
      }
      if (typeof body.email === 'string' && body.email.trim()) {
        return `email:${body.email.trim().toLowerCase()}`;
      }
      if (typeof body.deviceId === 'string' && body.deviceId.trim().length >= 8) {
        return `device:${body.deviceId.trim()}`;
      }
      if (req.user?.id) {
        return `user:${req.user.id}`;
      }
      return `ip:${normalizeIpKey(req.ip)}`;
    },
    message: {
      success: false,
      error: {
        code: 'AUTH_RATE_LIMITED',
        message: 'Too many authentication attempts for this account. Please wait before trying again.',
      },
    },
  });

  const paymentLimiter = rateLimit({
    windowMs: overrides.paymentWindowMs ?? 15 * 60 * 1000,
    max: overrides.paymentMax ?? (isTest ? 1000 : 30),
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    store: resolveStore('rl:payment:'),
    keyGenerator: ipKey,
    message: {
      success: false,
      error: {
        code: 'PAYMENT_RATE_LIMITED',
        message: 'Too many payment requests. Please wait before trying again.',
      },
    },
  });

  const couponLimiter = rateLimit({
    windowMs: overrides.couponWindowMs ?? 15 * 60 * 1000,
    max: overrides.couponMax ?? (isTest ? 1000 : 10),
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    store: resolveStore('rl:coupon:'),
    // Redemption requires auth: limit per account (plus the per-account lockout in couponService).
    keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : ipKey(req)),
    message: {
      success: false,
      error: {
        code: 'COUPON_RATE_LIMITED',
        message: 'Too many coupon redemption attempts. Please wait before trying again.',
      },
    },
  });

  const supportLimiter = rateLimit({
    windowMs: overrides.supportWindowMs ?? 15 * 60 * 1000,
    max: overrides.supportMax ?? (isTest ? 1000 : 5),
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    store: resolveStore('rl:support:'),
    keyGenerator: ipKey,
    message: {
      success: false,
      error: {
        code: 'SUPPORT_RATE_LIMITED',
        message: 'Too many support requests. Please wait a few minutes before trying again.',
      },
    },
  });

  return {
    global: wrapWithStoreErrorHandler(globalLimiter, 'global'),
    auth: wrapWithStoreErrorHandler(authLimiter, 'auth'),
    authAccount: wrapWithStoreErrorHandler(authAccountLimiter, 'authAccount'),
    payment: wrapWithStoreErrorHandler(paymentLimiter, 'payment'),
    coupon: wrapWithStoreErrorHandler(couponLimiter, 'coupon'),
    support: wrapWithStoreErrorHandler(supportLimiter, 'support'),
  };
}

let activeLimiters = buildLimiters();

function rebuildActiveLimiters(): void {
  activeLimiters = buildLimiters(activeOverrides);
}

/**
 * Registers a custom express-rate-limit Store factory (used for testing or custom stores)
 * and immediately rewires all active rate-limiter delegates.
 */
export function registerDistributedRateLimitStore(
  factory: ((prefix: string) => Store) | null,
  overrides?: RateLimitOverrides
): void {
  customDistributedStoreFactory = factory;
  activeOverrides = overrides ?? {};
  rebuildActiveLimiters();
}

/**
 * Initializes the shared Redis rate-limit store (ioredis + rate-limit-redis atomic Lua store).
 *
 * - In staging/production: FAILS FAST if REDIS_URL is missing or Redis cannot be reached
 *   (never silently falls back to single-process MemoryStore).
 * - In development/test: uses Redis when REDIS_URL (or redisUrlOverride) is provided;
 *   explicitly uses single-process MemoryStore when unset.
 */
export async function initializeRateLimitStore(options?: {
  redisUrl?: string;
  requireRedis?: boolean;
  overrides?: RateLimitOverrides;
}): Promise<{ mode: RateLimitStoreMode; redisConnected: boolean }> {
  const targetUrl = (options?.redisUrl ?? env.REDIS_URL ?? '').trim();
  const mustUseRedis = options?.requireRedis ?? isStrictEnv;

  if (options?.overrides) {
    activeOverrides = options.overrides;
  }

  if (!targetUrl) {
    if (mustUseRedis) {
      throw new Error(
        'Distributed rate limiting requires REDIS_URL in staging/production; refusing silent fallback to MemoryStore.'
      );
    }
    logger.info('Rate limiter initialized in explicit development single-process MemoryStore mode', {
      env: env.NODE_ENV,
    });
    rebuildActiveLimiters();
    return { mode: 'memory', redisConnected: false };
  }

  await closeRateLimitStore();

  const client = new Redis(targetUrl, {
    lazyConnect: true,
    enableReadyCheck: true,
    connectTimeout: 5000,
    maxRetriesPerRequest: 2,
    retryStrategy: (times) => Math.min(times * 500, 10000),
  });

  client.on('ready', () => {
    redisReady = true;
    logger.info('Redis rate-limit store connected and ready');
  });

  client.on('close', () => {
    redisReady = false;
    logger.warn('Redis rate-limit store connection closed');
  });

  client.on('error', (err) => {
    redisReady = false;
    logger.error('Redis rate-limit client error', {
      error: sanitizeRedisLogText(err instanceof Error ? err.message : String(err)),
    });
  });

  try {
    await client.connect();
    const pong = await client.ping();
    if (pong !== 'PONG') {
      throw new Error(`Unexpected Redis PING reply: ${String(pong)}`);
    }
    redisClient = client;
    redisReady = true;
    customDistributedStoreFactory = null;
    rebuildActiveLimiters();
    return { mode: 'redis', redisConnected: true };
  } catch (err) {
    try {
      client.disconnect();
    } catch {
      // ignore disconnect error
    }
    redisClient = null;
    redisReady = false;
    const sanitized = sanitizeRedisLogText(err instanceof Error ? err.message : String(err));
    throw new Error(`Failed to connect to Redis rate-limit store: ${sanitized}`);
  }
}

export async function closeRateLimitStore(): Promise<void> {
  if (redisClient) {
    const client = redisClient;
    redisClient = null;
    redisReady = false;
    try {
      await client.quit();
    } catch {
      try {
        client.disconnect();
      } catch {
        // ignore
      }
    }
  }
  activeOverrides = {};
  rebuildActiveLimiters();
}

export function getActiveRedisClient(): Redis | null {
  return redisReady && redisClient ? redisClient : null;
}

export function getRateLimitStoreMode(): {
  mode: RateLimitStoreMode;
  redisConfigured: boolean;
  redisConnected: boolean;
} {
  const mode: RateLimitStoreMode = customDistributedStoreFactory
    ? 'external_store'
    : redisClient
      ? 'redis'
      : 'memory';
  return {
    mode,
    redisConfigured: Boolean(env.REDIS_URL || redisClient),
    redisConnected: redisReady,
  };
}

export async function checkRedisHealth(): Promise<{ ok: boolean; mode: RateLimitStoreMode; error?: string }> {
  const state = getRateLimitStoreMode();
  if (!state.redisConfigured) {
    if (isStrictEnv) {
      return { ok: false, mode: state.mode, error: 'Redis is required in staging/production' };
    }
    return { ok: true, mode: state.mode };
  }
  if (!redisClient) {
    return { ok: false, mode: state.mode, error: 'Redis client is not initialized' };
  }
  try {
    const pong = await redisClient.ping();
    return pong === 'PONG'
      ? { ok: true, mode: 'redis' }
      : { ok: false, mode: 'redis', error: `Unexpected PING reply` };
  } catch (err) {
    return {
      ok: false,
      mode: 'redis',
      error: sanitizeRedisLogText(err instanceof Error ? err.message : String(err)),
    };
  }
}

/**
 * Dynamic Express middleware delegates so routes bound at module load immediately pick up
 * Redis or custom distributed stores initialized during startup.
 */
export const globalRateLimiter: RequestHandler = (req, res, next) => activeLimiters.global(req, res, next);
export const authRateLimiter: RequestHandler = (req, res, next) => activeLimiters.auth(req, res, next);
export const authAccountRateLimiter: RequestHandler = (req, res, next) =>
  activeLimiters.authAccount(req, res, next);
export const paymentRateLimiter: RequestHandler = (req, res, next) => activeLimiters.payment(req, res, next);
export const couponRedemptionRateLimiter: RequestHandler = (req, res, next) => activeLimiters.coupon(req, res, next);
/** Public website contact form: low limit per IP to curb spam. */
export const supportRequestRateLimiter: RequestHandler = (req, res, next) => activeLimiters.support(req, res, next);
