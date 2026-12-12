import crypto from 'crypto';
import { getActiveRedisClient } from '../middleware/rateLimit';
import { AppError } from './errors';
import { logger } from './logger';

const localLocks = new Map<string, Promise<void>>();

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withLocalLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = localLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  localLocks.set(
    key,
    prev.then(() => next)
  );
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (localLocks.get(key) === next) {
      localLocks.delete(key);
    }
  }
}

/**
 * Acquires a distributed Redis lock (SET NX PX) when Redis is active, with safe Lua-script
 * owner-checked release and bounded retry timeout. Falls back to an in-process Promise queue
 * in local development/test without Redis.
 *
 * Note: Database transactions + constraints remain the final integrity boundary.
 */
export async function withDistributedLock<T>(
  key: string,
  fn: () => Promise<T>,
  options: { ttlMs?: number; acquireTimeoutMs?: number } = {}
): Promise<T> {
  const redis = getActiveRedisClient();
  if (!redis) {
    return withLocalLock(key, fn);
  }

  const ttlMs = options.ttlMs ?? 15000;
  const acquireTimeoutMs = options.acquireTimeoutMs ?? 6000;
  const lockKey = `rideassist:lock:${key}`;
  const token = crypto.randomUUID();
  const deadline = Date.now() + acquireTimeoutMs;
  let acquired = false;
  let attempt = 0;

  while (Date.now() < deadline) {
    try {
      const res = await redis.set(lockKey, token, 'PX', ttlMs, 'NX');
      if (res === 'OK') {
        acquired = true;
        break;
      }
    } catch (err) {
      logger.warn('Redis lock acquisition error; falling back to local lock', {
        key,
        error: err instanceof Error ? err.message : String(err),
      });
      return withLocalLock(key, fn);
    }

    attempt += 1;
    const backoffMs = Math.min(250, 25 * attempt + crypto.randomInt(0, 25));
    await sleep(backoffMs);
  }

  if (!acquired) {
    throw new AppError(
      'Operation is currently in progress. Please retry shortly.',
      409,
      'CONCURRENT_OPERATION_BUSY'
    );
  }

  try {
    return await fn();
  } finally {
    try {
      await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
    } catch (err) {
      logger.warn('Failed to release Redis distributed lock (will auto-expire via TTL)', {
        key,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
