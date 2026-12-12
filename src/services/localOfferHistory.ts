import AsyncStorage from '@react-native-async-storage/async-storage';
import { RideOpportunityEvent } from '../types';

/**
 * On-phone list of the newest 50 detected offers, readable without network.
 * Stored per user on this device only; never uploaded (the server keeps its own history).
 * These are DETECTED offers, not accepted or completed rides.
 */

const KEY_PREFIX = 'rideassist.localOffers.v1:';
export const LOCAL_OFFER_LIMIT = 50;

export interface LocalOfferEntry {
  key: string;
  platformName: string;
  fareInr: number;
  receivedAt: string;
  matchDecision?: string;
  decisionReason?: string;
  rideCategory?: string;
  pickupInfo?: string;
  dropInfo?: string;
  pickupDistanceKm?: number;
  tripDistanceKm?: number;
  farePerKmInr?: number;
  estimatedEarningsPerHourInr?: number;
}

const keyFor = (userId: string) => `${KEY_PREFIX}${userId}`;

let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

async function load(userId: string): Promise<LocalOfferEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as LocalOfferEntry[]) : [];
  } catch {
    return [];
  }
}

export function toLocalOfferEntry(event: RideOpportunityEvent): LocalOfferEntry | null {
  if (typeof event.detectedFareInr !== 'number' || !Number.isFinite(event.detectedFareInr)) return null;
  const key = event.dedupeKey ?? `${event.platformSlug ?? event.platformName}:${event.detectedFareInr}:${event.receivedAt}`;
  return {
    key,
    platformName: event.platformName,
    fareInr: event.detectedFareInr,
    receivedAt: event.receivedAt,
    matchDecision: event.matchDecision,
    decisionReason: event.decisionReason,
    rideCategory: event.rideCategory,
    pickupInfo: event.pickupInfo ?? undefined,
    dropInfo: event.dropInfo ?? undefined,
    pickupDistanceKm: event.pickupDistanceKm,
    tripDistanceKm: event.estimatedDistanceKm ?? undefined,
    farePerKmInr: event.farePerKmInr ?? undefined,
    estimatedEarningsPerHourInr: event.estimatedEarningsPerHourInr,
  };
}

/** Adds an offer (newest first), ignoring repeats of the same offer, keeping the newest 50. */
export function recordLocalOffer(userId: string, event: RideOpportunityEvent): Promise<LocalOfferEntry[]> {
  return serial(async () => {
    const entry = toLocalOfferEntry(event);
    const items = await load(userId);
    if (!entry || items.some((i) => i.key === entry.key)) return items;
    const next = [entry, ...items].slice(0, LOCAL_OFFER_LIMIT);
    await AsyncStorage.setItem(keyFor(userId), JSON.stringify(next));
    return next;
  });
}

export function getLocalOfferHistory(userId: string): Promise<LocalOfferEntry[]> {
  return serial(() => load(userId));
}

export function clearLocalOfferHistory(userId: string): Promise<void> {
  return serial(() => AsyncStorage.removeItem(keyFor(userId)));
}
