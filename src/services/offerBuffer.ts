import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from './api';

/**
 * Offline buffer for detected ride offers.
 *
 * When the phone has no network, an offer detected by the native listener used to be dropped
 * (`.catch(() => undefined)`), so it never reached ride history or analytics. Offers that fail with a
 * network/server error are kept here (per user, on this device only) and sent later through the existing
 * `/rides/notifications/batch` endpoint, flagged `deliveredLate` so the server records them for history
 * and never re-alerts. Buffered offers contain no raw notification text.
 */

const KEY_PREFIX = 'rideassist.offerBuffer.v1:';
export const MAX_BUFFERED_OFFERS = 200;
export const MAX_BUFFER_AGE_MS = 24 * 60 * 60 * 1000;
export const BATCH_SIZE = 25;

export interface BufferedOffer<P> {
  payload: P;
  queuedAt: number;
}

export type BatchSender<P> = (items: Array<P & { deliveredLate: true }>) => Promise<unknown>;

/** Network failures, server errors and rate limiting are worth retrying; validation errors are not. */
export function isRetryableIngestError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 0 || err.status === 401 || err.status === 408 || err.status === 429 || err.status >= 500;
  }
  return true; // unknown failure (e.g. fetch threw before ApiError mapping) — keep the offer
}

/** Whole-batch rejections that will never succeed on retry (malformed items). */
function isPoisonBatchError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 400 || err.status === 413 || err.status === 422);
}

const keyFor = (userId: string) => `${KEY_PREFIX}${userId}`;

async function load<P>(userId: string): Promise<BufferedOffer<P>[]> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as BufferedOffer<P>[]) : [];
  } catch {
    return [];
  }
}

async function save<P>(userId: string, items: BufferedOffer<P>[]): Promise<void> {
  if (items.length === 0) {
    await AsyncStorage.removeItem(keyFor(userId));
  } else {
    await AsyncStorage.setItem(keyFor(userId), JSON.stringify(items));
  }
}

const fresh = <P>(items: BufferedOffer<P>[], now: number) =>
  items.filter((i) => typeof i.queuedAt === 'number' && now - i.queuedAt <= MAX_BUFFER_AGE_MS && i.queuedAt <= now + 60_000);

/** Serialises buffer writes and flushes so concurrent events cannot lose or double-send offers. */
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

export function bufferOffer<P>(userId: string, payload: P, now = Date.now()): Promise<number> {
  return serial(async () => {
    const items = fresh(await load<P>(userId), now);
    items.push({ payload, queuedAt: now });
    const capped = items.slice(-MAX_BUFFERED_OFFERS); // keep the newest
    await save(userId, capped);
    return capped.length;
  });
}

export function countBufferedOffers(userId: string, now = Date.now()): Promise<number> {
  return serial(async () => fresh(await load(userId), now).length);
}

export interface FlushResult {
  sent: number;
  dropped: number;
  remaining: number;
}

/** Sends buffered offers in batches of 25 until empty or a retryable error stops it. */
export function flushBufferedOffers<P>(userId: string, send: BatchSender<P>, now = Date.now()): Promise<FlushResult> {
  return serial(async () => {
    const all = await load<P>(userId);
    let items = fresh(all, now);
    let dropped = all.length - items.length;
    let sent = 0;
    while (items.length > 0) {
      const batch = items.slice(0, BATCH_SIZE);
      try {
        await send(batch.map((b) => ({ ...b.payload, deliveredLate: true as const })));
        sent += batch.length;
        items = items.slice(batch.length);
      } catch (err) {
        if (isPoisonBatchError(err)) {
          dropped += batch.length;
          items = items.slice(batch.length);
          continue;
        }
        break; // offline / server down / auth — keep everything that is left
      }
    }
    await save(userId, items);
    return { sent, dropped, remaining: items.length };
  });
}
