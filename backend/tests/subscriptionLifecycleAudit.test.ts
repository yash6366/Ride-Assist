import { beforeAll, describe, expect, it } from 'vitest';
import { query, resetTestDatabase, withTransaction } from '../src/config/database';
import {
  MAX_LEASE_REMAINING_SECONDS,
  activatePaidSubscriptionInTx,
  getAuthoritativeSubscription,
} from '../src/services/subscriptionService';
import { hashPhoneNumber, normalizeIndianPhone } from '../src/utils/crypto';

/** Final-audit regressions for the subscription lifecycle. */
describe('subscription lifecycle (final audit)', () => {
  let userId = '';
  let monthlyPlanId = '';
  let yearlyPlanId = '';

  beforeAll(async () => {
    await resetTestDatabase();
    const phone = normalizeIndianPhone('+919000012345');
    const u = await query<{ id: string }>(
      `INSERT INTO users (phone_number, phone_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, 'driver', TRUE, TRUE) RETURNING id`,
      [phone, hashPhoneNumber(phone)]
    );
    userId = u.rows[0].id;
    const plans = await query<{ id: string; code: string }>(
      `SELECT id, code FROM subscription_plans WHERE code IN ('monthly_199', 'yearly_1999')`
    );
    monthlyPlanId = plans.rows.find((p) => p.code === 'monthly_199')!.id;
    yearlyPlanId = plans.rows.find((p) => p.code === 'yearly_1999')!.id;
  });

  it('renewing early carries over unused paid time instead of discarding it', async () => {
    const first = await withTransaction((c) => activatePaidSubscriptionInTx(c, userId, monthlyPlanId));
    const second = await withTransaction((c) => activatePaidSubscriptionInTx(c, userId, monthlyPlanId));
    const firstMs = new Date(first.expiresAt).getTime() - new Date(first.startsAt).getTime();
    const secondMs = new Date(second.expiresAt).getTime() - new Date(second.startsAt).getTime();
    // Second purchase must include (almost all of) the first month on top of its own month.
    expect(secondMs).toBeGreaterThan(firstMs * 1.95);
  });

  it('caps the signed lease remainingSeconds to what the Android verifier accepts, without hiding real time', async () => {
    await withTransaction((c) => activatePaidSubscriptionInTx(c, userId, yearlyPlanId));
    await withTransaction((c) => activatePaidSubscriptionInTx(c, userId, yearlyPlanId)); // > 1 year total
    const sub = await getAuthoritativeSubscription(userId);
    expect(sub.hasAccess).toBe(true);
    expect(sub.remainingSeconds).toBeGreaterThan(MAX_LEASE_REMAINING_SECONDS);
    expect(sub.entitlement.remainingSeconds).toBeLessThanOrEqual(MAX_LEASE_REMAINING_SECONDS);
    expect(MAX_LEASE_REMAINING_SECONDS).toBeLessThanOrEqual(366 * 24 * 3600);
  });
});
