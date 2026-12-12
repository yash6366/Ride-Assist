import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { initializeRateLimitStore } from '../src/middleware/rateLimit';
import { summarizeSmartMatch } from '../src/services/adminService';
import { sanitizeAutoAcceptStatus } from '../src/services/rideService';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../src/utils/crypto';
import { estimateEarningsPerHourInr, evaluateSmartRideOpportunity } from '../src/utils/opportunityEngine';

/**
 * Smart Match persistence, preferences, auto-accept status integrity and admin reporting.
 * Offers are synthetic. No platform is authorized for automatic acceptance, so no test here represents a
 * real platform acceptance.
 */
const app = createApp();
const ADMIN_EMAIL = 'smart-admin@rideassist.test';
const ADMIN_PASSWORD = 'Smart#Admin2026!';

describe('Smart Match & authorized acceptance', () => {
  let adminToken = '';
  let driverToken = '';
  let otherDriverToken = '';

  beforeAll(async () => {
    await resetTestDatabase();
    await initializeRateLimitStore({ redisUrl: '' });
    const phone = normalizeIndianPhone('+919000088888');
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [phone, hashPhoneNumber(phone), ADMIN_EMAIL, await hashPassword(ADMIN_PASSWORD)]
    );
    const login = await request(app).post('/api/v1/auth/admin-login').send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    adminToken = login.body.data.accessToken;

    async function subscribedDriver(phoneNumber: string) {
      const reg = await request(app).post('/api/v1/auth/register').send({ phoneNumber, pin: '4321' });
      expect(reg.status).toBe(200);
      const token = reg.body.data.accessToken as string;
      const coupon = await request(app)
        .post('/api/v1/admin/coupons/test')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ planCode: 'monthly_199', validityHours: 24 });
      expect(coupon.status).toBe(201);
      const redeem = await request(app)
        .post('/api/v1/subscriptions/redeem-coupon')
        .set('Authorization', `Bearer ${token}`)
        .send({ couponCode: coupon.body.data.couponCode });
      expect(redeem.status).toBe(200);
      return token;
    }
    driverToken = await subscribedDriver('9876500101');
    otherDriverToken = await subscribedDriver('9876500102');
  });

  it('persists the new Smart Match preferences and validates them', async () => {
    const ok = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ minTripDistanceKm: 3, preferredRideCategories: ['auto', 'mini', 'auto'], autoAcceptEnabled: true, maxPickupDistanceKm: 5 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.minTripDistanceKm).toBe(3);
    expect(ok.body.data.preferredRideCategories).toEqual(['auto', 'mini']);
    expect(ok.body.data.autoAcceptEnabled).toBe(true);

    const bad = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ preferredRideCategories: ['helicopter'] });
    expect(bad.status).toBe(400);

    // Another driver's preferences are untouched (ownership by token, never by id in the body).
    const other = await request(app).get('/api/v1/rides/preferences').set('Authorization', `Bearer ${otherDriverToken}`);
    expect(other.body.data.autoAcceptEnabled).toBe(false);
    expect(other.body.data.preferredRideCategories).toEqual([]);
  });

  it('requires an active subscription to enable automation', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({ phoneNumber: '9876500103', pin: '4321' });
    // Registration grants a 24 h trial; expire it so this driver has no entitlement.
    await query(
      `UPDATE user_subscriptions SET status = 'expired'
        WHERE user_id = (SELECT id FROM users WHERE phone_hash = $1)`,
      [hashPhoneNumber(normalizeIndianPhone('+919876500103'))]
    );
    const res = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${reg.body.data.accessToken}`)
      .send({ autoAcceptEnabled: true });
    expect([402, 403]).toContain(res.status);
  });

  it('stores the Smart Match decision and details for a detected offer', async () => {
    const res = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        platformSlug: 'uber',
        platformName: 'Uber Driver',
        detectedFareInr: 240,
        estimatedDistanceKm: 12,
        dedupeKey: 'smart-match-1',
        matchDecision: 'MATCHED',
        decisionReason: 'All your conditions are met.',
        rideCategory: 'auto',
        pickupDistanceKm: 1.5,
        offerExpiresInSec: 12,
        autoAcceptStatus: 'UNSUPPORTED_FOR_AUTO_ACCEPT',
      });
    expect(res.status).toBe(201);
    const row = await query<{ match_decision: string; ride_category: string; pickup_distance_km: string; offer_expires_at: Date | null; auto_accept_status: string }>(
      'SELECT match_decision, ride_category, pickup_distance_km, offer_expires_at, auto_accept_status FROM ride_opportunities WHERE id = $1',
      [res.body.data.opportunityId]
    );
    expect(row.rows[0].match_decision).toBe('MATCHED');
    expect(row.rows[0].ride_category).toBe('auto');
    expect(Number(row.rows[0].pickup_distance_km)).toBe(1.5);
    expect(row.rows[0].offer_expires_at).not.toBeNull();
    expect(row.rows[0].auto_accept_status).toBe('UNSUPPORTED_FOR_AUTO_ACCEPT');
  });

  it('never records a client-claimed acceptance for a platform that is not authorized', async () => {
    const res = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        platformSlug: 'uber',
        platformName: 'Uber Driver',
        detectedFareInr: 300,
        dedupeKey: 'smart-match-forged',
        matchDecision: 'MATCHED',
        autoAcceptStatus: 'ACCEPTED_VERIFIED',
      });
    expect(res.status).toBe(201);
    const row = await query<{ auto_accept_status: string }>(
      'SELECT auto_accept_status FROM ride_opportunities WHERE id = $1',
      [res.body.data.opportunityId]
    );
    expect(row.rows[0].auto_accept_status).toBe('UNSUPPORTED_FOR_AUTO_ACCEPT');
  });

  it('rejects unknown decision and status values', async () => {
    const res = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ platformSlug: 'uber', detectedFareInr: 300, dedupeKey: 'smart-bad', matchDecision: 'AUTO_ACCEPTED' });
    expect(res.status).toBe(400);
  });

  it('sanitizes attempt statuses unless the platform is AUTHORIZED', () => {
    expect(sanitizeAutoAcceptStatus(undefined, null)).toBeNull();
    expect(sanitizeAutoAcceptStatus('DISABLED_BY_DRIVER', 'UNSUPPORTED_FOR_AUTO_ACCEPT')).toBe('DISABLED_BY_DRIVER');
    for (const s of ['ACCEPTED_VERIFIED', 'REJECTED_BY_PLATFORM', 'NOT_VERIFIED', 'TIMED_OUT', 'DUPLICATE_ATTEMPT']) {
      expect(sanitizeAutoAcceptStatus(s, 'UNSUPPORTED_FOR_AUTO_ACCEPT')).toBe('UNSUPPORTED_FOR_AUTO_ACCEPT');
      expect(sanitizeAutoAcceptStatus(s, null)).toBe('UNSUPPORTED_FOR_AUTO_ACCEPT');
      expect(sanitizeAutoAcceptStatus(s, 'AUTHORIZED')).toBe(s);
    }
  });

  it('marks every seeded platform UNSUPPORTED_FOR_AUTO_ACCEPT and reports it to admins', async () => {
    const platforms = await request(app).get('/api/v1/admin/platforms').set('Authorization', `Bearer ${adminToken}`);
    expect(platforms.status).toBe(200);
    const list = platforms.body.data as Array<{ slug: string; autoAcceptSupport: string }>;
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) expect(p.autoAcceptSupport).toBe('UNSUPPORTED_FOR_AUTO_ACCEPT');

    const diag = await request(app).get('/api/v1/admin/diagnostics').set('Authorization', `Bearer ${adminToken}`);
    expect(diag.status).toBe(200);
    expect(diag.body.data.smartMatch.decisionCounts.MATCHED).toBeGreaterThanOrEqual(2);
    expect(diag.body.data.smartMatch.autoAccept.verifiedAcceptances).toBe(0);

    const driverDenied = await request(app).get('/api/v1/admin/diagnostics').set('Authorization', `Bearer ${driverToken}`);
    expect([401, 403]).toContain(driverDenied.status);
  });

  it('server evaluator applies min trip, max pickup and preferred categories without guessing', () => {
    const prefs = {
      minimumFareInr: 100,
      fareComparisonMethod: 'gte' as const,
      locationFilterEnabled: false,
      minTripDistanceKm: 3,
      maxPickupDistanceKm: 5,
      preferredRideCategories: ['auto', 'mini'],
    };
    const base = { platformSlug: 'uber', platformName: 'Uber Driver', explicitFareInr: 240, estimatedDistanceKm: 8 };
    const ok = evaluateSmartRideOpportunity({ ...base, pickupDistanceKm: 1.5, rideCategory: 'auto' }, prefs);
    expect(ok.isEligible).toBe(true);

    const shortTrip = evaluateSmartRideOpportunity({ ...base, estimatedDistanceKm: 2, pickupDistanceKm: 1.5, rideCategory: 'auto' }, prefs);
    expect(shortTrip.isEligible).toBe(false);
    expect(shortTrip.classification).toBe('REJECTED');

    const farPickup = evaluateSmartRideOpportunity({ ...base, pickupDistanceKm: 6.2, rideCategory: 'auto' }, prefs);
    expect(farPickup.classification).toBe('REJECTED');
    expect(farPickup.explanation.reasons.join(' ')).toContain('Pickup is 6.2 km');

    const wrongType = evaluateSmartRideOpportunity({ ...base, pickupDistanceKm: 1.5, rideCategory: 'sedan' }, prefs);
    expect(wrongType.classification).toBe('REJECTED');

    const unknown = evaluateSmartRideOpportunity({ ...base }, prefs);
    expect(unknown.isEligible).toBe(false);
    expect(unknown.classification).toBe('INCOMPLETE_DATA');
    expect(unknown.explanation.reasons.join(' ')).toContain('Pickup distance unavailable');
    expect(unknown.explanation.reasons.join(' ')).toContain('Ride category not shown');

    // Rules off → previous behaviour unchanged.
    const noRules = evaluateSmartRideOpportunity({ ...base }, { minimumFareInr: 100, fareComparisonMethod: 'gte', locationFilterEnabled: false });
    expect(noRules.isEligible).toBe(true);
  });

  it('ingest uses the driver\'s saved Smart Match rules for eligibility', async () => {
    const res = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        platformSlug: 'uber',
        platformName: 'Uber Driver',
        detectedFareInr: 500,
        estimatedDistanceKm: 10,
        pickupDistanceKm: 1,
        rideCategory: 'sedan',
        dedupeKey: 'smart-match-wrong-category',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.isEligible).toBe(false);
    expect(res.body.data.classification).toBe('REJECTED');
  });

  it('estimates earnings per hour only when pickup and trip times are both known', () => {
    expect(estimateEarningsPerHourInr(24000, 10, 50)).toBe(240);
    expect(estimateEarningsPerHourInr(24000, null, 50)).toBeNull();
    expect(estimateEarningsPerHourInr(24000, 10, null)).toBeNull();
    expect(estimateEarningsPerHourInr(null, 10, 50)).toBeNull();

    const prefs = { minimumFareInr: 100, fareComparisonMethod: 'gte' as const, locationFilterEnabled: false, minEarningsPerHourInr: 400 };
    const base = { platformSlug: 'uber', platformName: 'Uber Driver', explicitFareInr: 240, estimatedDistanceKm: 8, estimatedDurationMin: 25 };
    const good = evaluateSmartRideOpportunity({ ...base, pickupEtaMin: 5 }, prefs);
    expect(good.estimatedEarningsPerHourInr).toBe(480);
    expect(good.isEligible).toBe(true);
    const slow = evaluateSmartRideOpportunity({ ...base, pickupEtaMin: 20 }, prefs); // 240 × 60 / 45 = 320
    expect(slow.classification).toBe('REJECTED');
    const unknown = evaluateSmartRideOpportunity({ ...base }, prefs);
    expect(unknown.estimatedEarningsPerHourInr).toBeNull();
    expect(unknown.classification).toBe('INCOMPLETE_DATA');
  });

  it('persists the hourly preference and the per-offer estimate', async () => {
    const pref = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${otherDriverToken}`)
      .send({ minEarningsPerHourInr: 300 });
    expect(pref.status).toBe(200);
    expect(pref.body.data.minEarningsPerHourInr).toBe(300);

    const res = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${otherDriverToken}`)
      .send({
        platformSlug: 'uber', platformName: 'Uber Driver', detectedFareInr: 400,
        estimatedDistanceKm: 8, estimatedDurationMin: 25, pickupEtaMin: 5, dedupeKey: 'hourly-1',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.isEligible).toBe(true);
    const row = await query<{ estimated_earnings_per_hour_inr: string; pickup_eta_min: number }>(
      'SELECT estimated_earnings_per_hour_inr, pickup_eta_min FROM ride_opportunities WHERE id = $1',
      [res.body.data.opportunityId]
    );
    expect(Number(row.rows[0].estimated_earnings_per_hour_inr)).toBe(800); // 400 × 60 / (5 + 25)
    expect(Number(row.rows[0].pickup_eta_min)).toBe(5);
  });

  it('accepts offline-buffered offers up to 24 h late via batch, records them and never re-alerts', async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000).toISOString();

    // Live endpoint keeps the 10-minute freshness rule.
    const live = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${otherDriverToken}`)
      .send({ platformSlug: 'uber', detectedFareInr: 500, notificationTimestamp: twoHoursAgo, dedupeKey: 'late-live' });
    expect(live.status).toBe(400);

    // A late flag on the single endpoint is ignored (not part of its contract).
    const sneaky = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${otherDriverToken}`)
      .send({ platformSlug: 'uber', detectedFareInr: 500, notificationTimestamp: twoHoursAgo, dedupeKey: 'late-sneaky', deliveredLate: true });
    expect(sneaky.status).toBe(400);

    const batch = await request(app)
      .post('/api/v1/rides/notifications/batch')
      .set('Authorization', `Bearer ${otherDriverToken}`)
      .send({
        notifications: [
          { platformSlug: 'uber', platformName: 'Uber Driver', detectedFareInr: 500, notificationTimestamp: twoHoursAgo, dedupeKey: 'late-ok', deliveredLate: true },
          { platformSlug: 'uber', platformName: 'Uber Driver', detectedFareInr: 500, notificationTimestamp: twoDaysAgo, dedupeKey: 'late-too-old', deliveredLate: true },
          { platformSlug: 'uber', platformName: 'Uber Driver', detectedFareInr: 500, notificationTimestamp: twoHoursAgo, dedupeKey: 'late-not-flagged' },
        ],
      });
    expect(batch.status).toBe(201);
    const [ok, tooOld, notFlagged] = batch.body.data.results;
    expect(ok.accepted).toBe(true);
    expect(ok.deliveredLate).toBe(true);
    expect(ok.shouldAlertDriver).toBe(false);
    expect(tooOld.accepted).toBe(false);
    expect(tooOld.reason).toBe('STALE_NOTIFICATION_TIMESTAMP');
    expect(notFlagged.accepted).toBe(false);
    expect(batch.body.data.rejectedCount).toBe(2);

    const stored = await query<{ n: string }>(
      "SELECT COUNT(*) AS n FROM ride_notifications WHERE dedupe_key = 'late-ok'"
    );
    expect(Number(stored.rows[0].n)).toBe(1);
  });

  it('computes matching accuracy only from driver-recorded outcomes', () => {
    const none = summarizeSmartMatch([{ match_decision: 'MATCHED', auto_accept_status: null, driver_status: 'ALERTED' }]);
    expect(none.matchingAccuracy.agreementRate).toBeNull();

    const s = summarizeSmartMatch([
      { match_decision: 'MATCHED', auto_accept_status: 'UNSUPPORTED_FOR_AUTO_ACCEPT', driver_status: 'ACCEPTED_CONFIRMED' },
      { match_decision: 'MATCHED', auto_accept_status: null, driver_status: 'DISMISSED' },
      { match_decision: 'NOT_MATCHED', auto_accept_status: null, driver_status: 'REJECTED_CONFIRMED' },
      { match_decision: 'NOT_MATCHED', auto_accept_status: null, driver_status: 'ACCEPTED_CONFIRMED' },
      { match_decision: 'INSUFFICIENT_DATA', auto_accept_status: null, driver_status: 'ACCEPTED_CONFIRMED' },
      { match_decision: null, auto_accept_status: null, driver_status: null },
    ]);
    expect(s.offersWithDecision).toBe(5);
    expect(s.matchingAccuracy.driverJudgedOffers).toBe(4);
    expect(s.matchingAccuracy.agreementRate).toBe(0.5);
    expect(s.matchingAccuracy.matchedButDriverDeclined).toBe(1);
    expect(s.matchingAccuracy.notMatchedButDriverAccepted).toBe(1);
    expect(s.autoAccept.verifiedAcceptances).toBe(0);
    expect(s.autoAccept.unsupportedPlatformOffers).toBe(1);
  });
});
