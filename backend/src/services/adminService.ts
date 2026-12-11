import { query, withTransaction } from '../config/database';
import {
  DEFAULT_CLASSIFICATION_THRESHOLDS,
  DEFAULT_SCORING_WEIGHTS,
  OPPORTUNITY_ALGORITHM_VERSION,
} from '../utils/opportunityEngine';
import { hashPassword, hashPhoneNumber, normalizeIndianPhone } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { istDateEndUtc, istDateStartUtc, toIstDateString } from '../utils/istTime';
import { getPlatformCapabilityRegistry } from '../integrations/authorizedPlatformBoundary';

function buildLastNDaysIst(days: number): string[] {
  const result: string[] = [];
  const now = Date.now();
  for (let i = days - 1; i >= 0; i -= 1) {
    result.push(toIstDateString(new Date(now - i * 24 * 3600 * 1000)));
  }
  return result;
}

function buildLastNMonthsIst(months: number): string[] {
  const nowIst = toIstDateString(new Date()); // YYYY-MM-DD
  const [yStr, mStr] = nowIst.split('-');
  const year = Number(yStr);
  const month = Number(mStr); // 1-12
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    const yy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    keys.push(`${yy}-${mm}`);
  }
  return keys;
}

export async function getAdminOverview() {
  const driversRes = await query<{ id: string; is_active: boolean; created_at: Date }>(
    `SELECT id, is_active, created_at FROM users WHERE role = 'driver' AND deleted_at IS NULL`
  );

  const nowMs = Date.now();
  const sevenDaysAgo = nowMs - 7 * 24 * 3600 * 1000;
  const thirtyDaysAgo = nowMs - 30 * 24 * 3600 * 1000;
  const yearAgo = nowMs - 365 * 24 * 3600 * 1000;

  let activeDrivers = 0;
  let newRegistrationsLast7d = 0;

  const dailyRegKeys = buildLastNDaysIst(14);
  const dailyRegMap = new Map<string, number>(dailyRegKeys.map((k) => [k, 0]));

  const monthlyKeys = buildLastNMonthsIst(6);
  const monthlyRegMap = new Map<string, number>(monthlyKeys.map((k) => [k, 0]));

  for (const d of driversRes.rows) {
    if (d.is_active) activeDrivers += 1;
    const createdMs = new Date(d.created_at).getTime();
    if (createdMs >= sevenDaysAgo) newRegistrationsLast7d += 1;

    const istDate = toIstDateString(new Date(d.created_at));
    if (dailyRegMap.has(istDate)) {
      dailyRegMap.set(istDate, (dailyRegMap.get(istDate) ?? 0) + 1);
    }
    const monthKey = istDate.slice(0, 7);
    if (monthlyRegMap.has(monthKey)) {
      monthlyRegMap.set(monthKey, (monthlyRegMap.get(monthKey) ?? 0) + 1);
    }
  }

  const subsRes = await query<{ status: string; plan_code: string; expires_at: Date }>(
    'SELECT status, plan_code, expires_at FROM user_subscriptions'
  );

  let activeSubscriptions = 0;
  let freeTrialUsers = 0;
  let expiredSubscriptions = 0;
  let cancelledSubscriptions = 0;
  let refundedSubscriptions = 0;

  let activeMonthlyCount = 0;
  let activeYearlyCount = 0;

  for (const s of subsRes.rows) {
    const expired = new Date(s.expires_at).getTime() <= nowMs;
    if (s.status === 'active' && !expired) {
      activeSubscriptions += 1;
      if (s.plan_code === 'monthly_199') activeMonthlyCount += 1;
      if (s.plan_code === 'yearly_1999') activeYearlyCount += 1;
    } else if (s.status === 'trial' && !expired) {
      freeTrialUsers += 1;
    } else if (s.status === 'cancelled') {
      cancelledSubscriptions += 1;
    } else if (s.status === 'refunded') {
      refundedSubscriptions += 1;
    } else {
      expiredSubscriptions += 1;
    }
  }

  const allPaymentsRes = await query<{
    amount_paise: number;
    refunded_amount_paise: number;
    status: string;
    verified_server_side: boolean;
    plan_code: string;
    created_at: Date;
  }>(
    `SELECT pt.amount_paise, pt.refunded_amount_paise, pt.status, pt.verified_server_side,
            sp.code AS plan_code, pt.created_at
     FROM payment_transactions pt
     JOIN subscription_plans sp ON sp.id = pt.plan_id`
  );

  let monthlyRevenueInr = 0;
  let yearlyRevenueInr = 0;
  let totalNetRevenueInr = 0;
  let monthlyPlanRevenueInr = 0;
  let yearlyPlanRevenueInr = 0;
  let totalVerifiedPayments = 0;

  const monthlyRevMap = new Map<string, number>(monthlyKeys.map((k) => [k, 0]));
  const paymentBreakdownCounts = {
    captured: 0,
    failed: 0,
    pending: 0,
    refunded: 0,
  };

  for (const p of allPaymentsRes.rows) {
    if (p.status === 'captured') paymentBreakdownCounts.captured += 1;
    else if (p.status === 'failed') paymentBreakdownCounts.failed += 1;
    else if (p.status === 'refunded' || p.status === 'partially_refunded') {
      paymentBreakdownCounts.refunded += 1;
    } else {
      paymentBreakdownCounts.pending += 1;
    }

    if (p.verified_server_side && (p.status === 'captured' || p.status === 'partially_refunded')) {
      totalVerifiedPayments += 1;
    }

    if (p.status === 'captured' || p.status === 'partially_refunded') {
      const netInr = (Number(p.amount_paise) - Number(p.refunded_amount_paise)) / 100;
      const ts = new Date(p.created_at).getTime();
      totalNetRevenueInr += netInr;
      if (ts >= thirtyDaysAgo) monthlyRevenueInr += netInr;
      if (ts >= yearAgo) yearlyRevenueInr += netInr;
      if (p.plan_code === 'monthly_199') monthlyPlanRevenueInr += netInr;
      if (p.plan_code === 'yearly_1999') yearlyPlanRevenueInr += netInr;

      const monthKey = toIstDateString(new Date(p.created_at)).slice(0, 7);
      if (monthlyRevMap.has(monthKey)) {
        monthlyRevMap.set(monthKey, Math.round(((monthlyRevMap.get(monthKey) ?? 0) + netInr) * 100) / 100);
      }
    }
  }

  const ticketsRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM support_tickets WHERE status IN ('open', 'in_progress')`
  );

  const ridesRes = await query<{ platform_name: string; is_eligible: boolean }>(
    'SELECT platform_name, is_eligible FROM ride_notifications'
  );

  const platformCounts = new Map<string, { platform: string; total: number; eligible: number; rejected: number }>();
  for (const r of ridesRes.rows) {
    const key = r.platform_name || 'Unknown';
    const cur = platformCounts.get(key) ?? { platform: key, total: 0, eligible: 0, rejected: 0 };
    cur.total += 1;
    if (r.is_eligible) cur.eligible += 1;
    else cur.rejected += 1;
    platformCounts.set(key, cur);
  }

  return {
    totalRegisteredDrivers: driversRes.rows.length,
    activeDrivers,
    newRegistrationsLast7d,
    activeSubscriptions,
    freeTrialUsers,
    expiredSubscriptions,
    cancelledSubscriptions,
    refundedSubscriptions,
    monthlyRevenueInr: Math.round(monthlyRevenueInr * 100) / 100,
    yearlyRevenueInr: Math.round(yearlyRevenueInr * 100) / 100,
    totalNetRevenueInr: Math.round(totalNetRevenueInr * 100) / 100,
    monthlyPlanRevenueInr: Math.round(monthlyPlanRevenueInr * 100) / 100,
    yearlyPlanRevenueInr: Math.round(yearlyPlanRevenueInr * 100) / 100,
    totalVerifiedPayments,
    openSupportTickets: Number(ticketsRes.rows[0]?.count ?? 0),
    totalRideOpportunitiesProcessed: ridesRes.rows.length,
    totalEligibleRideAlerts: ridesRes.rows.filter((r) => r.is_eligible).length,
    charts: {
      dailyRegistrations: dailyRegKeys.map((date) => ({
        date,
        count: dailyRegMap.get(date) ?? 0,
      })),
      monthlyRegistrations: monthlyKeys.map((month) => ({
        month,
        count: monthlyRegMap.get(month) ?? 0,
      })),
      subscriptionDistribution: [
        { name: 'Free Trial', value: freeTrialUsers },
        { name: 'Monthly Active', value: activeMonthlyCount },
        { name: 'Yearly Active', value: activeYearlyCount },
        { name: 'Expired', value: expiredSubscriptions },
        { name: 'Cancelled', value: cancelledSubscriptions },
        { name: 'Refunded', value: refundedSubscriptions },
      ],
      monthlyRevenue: monthlyKeys.map((month) => ({
        month,
        revenueInr: monthlyRevMap.get(month) ?? 0,
      })),
      paymentStatusBreakdown: [
        { status: 'Successful', count: paymentBreakdownCounts.captured },
        { status: 'Failed', count: paymentBreakdownCounts.failed },
        { status: 'Pending', count: paymentBreakdownCounts.pending },
        { status: 'Refunded', count: paymentBreakdownCounts.refunded },
      ],
      rideOpportunitiesByPlatform: Array.from(platformCounts.values()).sort((a, b) => b.total - a.total),
    },
  };
}

export async function listDriversForAdmin(options: {
  search?: string;
  city?: string;
  vehicleType?: string;
  subscriptionStatus?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);

  const res = await query<{
    id: string;
    phone_number: string;
    email: string | null;
    is_active: boolean;
    is_phone_verified: boolean;
    last_login_at: Date | null;
    created_at: Date;
    full_name: string | null;
    city: string | null;
    vehicle_type: string | null;
    minimum_fare_inr: number | null;
    assistant_active: boolean | null;
  }>(
    `SELECT u.id, u.phone_number, u.email, u.is_active, u.is_phone_verified, u.last_login_at, u.created_at,
            dp.full_name, dp.city, dp.vehicle_type,
            rp.minimum_fare_inr, rp.assistant_active
     FROM users u
     LEFT JOIN driver_profiles dp ON dp.user_id = u.id
     LEFT JOIN ride_preferences rp ON rp.user_id = u.id
     WHERE u.role = 'driver' AND u.deleted_at IS NULL
     ORDER BY u.created_at DESC`
  );

  const subsRes = await query<{
    user_id: string;
    plan_code: string;
    status: string;
    expires_at: Date;
  }>(
    `SELECT user_id, plan_code, status, expires_at
     FROM user_subscriptions
     ORDER BY created_at DESC`
  );

  const latestSub = new Map<string, { planCode: string; status: string; expiresAt: string }>();
  for (const s of subsRes.rows) {
    if (!latestSub.has(s.user_id)) {
      const expired = new Date(s.expires_at).getTime() <= Date.now();
      latestSub.set(s.user_id, {
        planCode: s.plan_code,
        status: (s.status === 'trial' || s.status === 'active') && expired ? 'expired' : s.status,
        expiresAt: new Date(s.expires_at).toISOString(),
      });
    }
  }

  const prefsRes = await query<{ user_id: string; platform_name: string; is_enabled: boolean }>(
    `SELECT upp.user_id, sp.name AS platform_name, upp.is_enabled
     FROM user_platform_preferences upp
     JOIN supported_platforms sp ON sp.id = upp.platform_id
     WHERE upp.is_enabled = TRUE`
  );

  const preferredPlatformsMap = new Map<string, string[]>();
  for (const p of prefsRes.rows) {
    const list = preferredPlatformsMap.get(p.user_id) ?? [];
    list.push(p.platform_name);
    preferredPlatformsMap.set(p.user_id, list);
  }

  const allCities = new Set<string>();
  let items = res.rows.map((r) => {
    const cityVal = r.city ?? '-';
    if (r.city) allCities.add(r.city);
    return {
      id: r.id,
      phoneNumber: r.phone_number,
      email: r.email,
      isActive: r.is_active,
      isPhoneVerified: r.is_phone_verified,
      fullName: r.full_name ?? 'Profile Incomplete',
      city: cityVal,
      vehicleType: r.vehicle_type ?? '-',
      minimumFareInr: r.minimum_fare_inr ?? 200,
      assistantActive: Boolean(r.assistant_active),
      preferredPlatforms: preferredPlatformsMap.get(r.id) ?? [],
      subscription: latestSub.get(r.id) ?? { planCode: 'none', status: 'expired', expiresAt: '' },
      lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  });

  if (options.search && options.search.trim()) {
    const q = options.search.trim().toLowerCase();
    items = items.filter(
      (i) =>
        i.fullName.toLowerCase().includes(q) ||
        i.phoneNumber.toLowerCase().includes(q) ||
        i.city.toLowerCase().includes(q)
    );
  }

  if (options.city && options.city !== 'all') {
    const c = options.city.trim().toLowerCase();
    items = items.filter((i) => i.city.toLowerCase() === c);
  }

  if (options.vehicleType && options.vehicleType !== 'all') {
    const v = options.vehicleType.trim().toLowerCase();
    items = items.filter((i) => i.vehicleType.toLowerCase() === v);
  }

  if (options.subscriptionStatus && options.subscriptionStatus !== 'all') {
    items = items.filter((i) => i.subscription.status === options.subscriptionStatus);
  }

  const total = items.length;
  const offset = (page - 1) * limit;
  const paged = items.slice(offset, offset + limit);

  return {
    items: paged,
    availableCities: Array.from(allCities).sort(),
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + paged.length < total,
    },
  };
}

export async function getDriverDetailForAdmin(userId: string) {
  const userRes = await query<{
    id: string;
    phone_number: string;
    email: string | null;
    is_active: boolean;
    is_phone_verified: boolean;
    last_login_at: Date | null;
    created_at: Date;
    full_name: string | null;
    city: string | null;
    vehicle_type: string | null;
    vehicle_number: string | null;
    preferred_language: string | null;
    profile_completed: boolean | null;
    minimum_fare_inr: number | null;
    assistant_active: boolean | null;
    floating_overlay_enabled: boolean | null;
  }>(
    `SELECT u.id, u.phone_number, u.email, u.is_active, u.is_phone_verified, u.last_login_at, u.created_at,
            dp.full_name, dp.city, dp.vehicle_type, dp.vehicle_number, dp.preferred_language, dp.profile_completed,
            rp.minimum_fare_inr, rp.assistant_active, rp.floating_overlay_enabled
     FROM users u
     LEFT JOIN driver_profiles dp ON dp.user_id = u.id
     LEFT JOIN ride_preferences rp ON rp.user_id = u.id
     WHERE u.id = $1 AND u.role = 'driver' AND u.deleted_at IS NULL
     LIMIT 1`,
    [userId]
  );

  const driver = userRes.rows[0];
  if (!driver) {
    throw new AppError('Driver account not found.', 404, 'USER_NOT_FOUND');
  }

  const platformsRes = await query<{
    platform_name: string;
    slug: string;
    is_enabled: boolean;
    notification_permission_granted: boolean;
    connection_status: string;
  }>(
    `SELECT sp.name AS platform_name, sp.slug, upp.is_enabled,
            upp.notification_permission_granted, upp.connection_status
     FROM user_platform_preferences upp
     JOIN supported_platforms sp ON sp.id = upp.platform_id
     WHERE upp.user_id = $1
     ORDER BY sp.display_order ASC`,
    [userId]
  );

  const subsRes = await query<{
    id: string;
    plan_code: string;
    plan_name: string;
    price_inr: number;
    status: string;
    starts_at: Date;
    expires_at: Date;
    auto_renew: boolean;
    created_at: Date;
  }>(
    `SELECT us.id, us.plan_code, sp.name AS plan_name, sp.price_inr, us.status,
            us.starts_at, us.expires_at, us.auto_renew, us.created_at
     FROM user_subscriptions us
     JOIN subscription_plans sp ON sp.id = us.plan_id
     WHERE us.user_id = $1
     ORDER BY us.created_at DESC
     LIMIT 10`,
    [userId]
  );

  const activityRes = await query<{
    id: string;
    platform_name: string;
    fare_inr: string;
    applied_min_fare_inr: number | null;
    is_eligible: boolean | null;
    status: string;
    earnings_verified: boolean;
    pickup_info: string | null;
    drop_info: string | null;
    created_at: Date;
  }>(
    `SELECT ra.id, ra.platform_name, ra.fare_inr::text AS fare_inr,
            rn.applied_min_fare_inr, rn.is_eligible,
            ra.status, ra.earnings_verified, ra.pickup_info, ra.drop_info, ra.created_at
     FROM ride_activity ra
     LEFT JOIN ride_notifications rn ON rn.id = ra.notification_id
     WHERE ra.user_id = $1
     ORDER BY ra.created_at DESC
     LIMIT 25`,
    [userId]
  );

  const paymentsRes = await query<{
    id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    status: string;
    refund_status: string;
    created_at: Date;
  }>(
    `SELECT id, razorpay_order_id, razorpay_payment_id, amount_paise, status, refund_status, created_at
     FROM payment_transactions
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 15`,
    [userId]
  );

  return {
    profile: {
      id: driver.id,
      phoneNumber: driver.phone_number,
      email: driver.email,
      isActive: driver.is_active,
      isPhoneVerified: driver.is_phone_verified,
      fullName: driver.full_name ?? 'Profile Incomplete',
      city: driver.city ?? '-',
      vehicleType: driver.vehicle_type ?? '-',
      vehicleNumber: driver.vehicle_number ?? '-',
      preferredLanguage: driver.preferred_language ?? 'en',
      profileCompleted: Boolean(driver.profile_completed),
      minimumFareInr: driver.minimum_fare_inr ?? 200,
      assistantActive: Boolean(driver.assistant_active),
      floatingOverlayEnabled: Boolean(driver.floating_overlay_enabled),
      lastLoginAt: driver.last_login_at ? new Date(driver.last_login_at).toISOString() : null,
      createdAt: new Date(driver.created_at).toISOString(),
    },
    platforms: platformsRes.rows.map((p) => ({
      name: p.platform_name,
      slug: p.slug,
      isEnabled: p.is_enabled,
      notificationPermissionGranted: p.notification_permission_granted,
      connectionStatus: p.connection_status,
    })),
    subscriptions: subsRes.rows.map((s) => {
      const expired = new Date(s.expires_at).getTime() <= Date.now();
      return {
        id: s.id,
        planCode: s.plan_code,
        planName: s.plan_name,
        priceInr: Number(s.price_inr),
        status: (s.status === 'trial' || s.status === 'active') && expired ? 'expired' : s.status,
        startsAt: new Date(s.starts_at).toISOString(),
        expiresAt: new Date(s.expires_at).toISOString(),
        autoRenew: s.auto_renew,
        createdAt: new Date(s.created_at).toISOString(),
      };
    }),
    recentRideActivity: activityRes.rows.map((a) => ({
      id: a.id,
      platformName: a.platform_name,
      fareInr: Number(a.fare_inr),
      minimumFareInr: a.applied_min_fare_inr,
      isEligible: a.is_eligible ?? a.status !== 'filtered_below_min',
      status: a.status,
      earningsVerified: a.earnings_verified,
      pickupInfo: a.pickup_info,
      dropInfo: a.drop_info,
      createdAt: new Date(a.created_at).toISOString(),
    })),
    payments: paymentsRes.rows.map((p) => ({
      id: p.id,
      orderId: p.razorpay_order_id,
      paymentId: p.razorpay_payment_id,
      amountInr: Number(p.amount_paise) / 100,
      status: p.status,
      refundStatus: p.refund_status,
      createdAt: new Date(p.created_at).toISOString(),
    })),
  };
}

export async function setDriverActiveStatus(userId: string, isActive: boolean) {
  return withTransaction(async (client) => {
    const res = await client.query<{ id: string; is_active: boolean }>(
      `UPDATE users SET is_active = $1, updated_at = NOW()
       WHERE id = $2 AND role = 'driver' AND deleted_at IS NULL
       RETURNING id, is_active`,
      [isActive, userId]
    );

    if (res.rows.length === 0) {
      throw new AppError('Driver account not found.', 404, 'USER_NOT_FOUND');
    }

    // Atomically revoke all active sessions and stop assistant when suspending a driver
    if (!isActive) {
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId]
      );
      await client.query(
        `UPDATE ride_preferences
         SET assistant_active = FALSE, floating_overlay_enabled = FALSE, updated_at = NOW()
         WHERE user_id = $1`,
        [userId]
      );
    }

    return {
      id: res.rows[0].id,
      isActive: res.rows[0].is_active,
      sessionsRevoked: !isActive,
    };
  }, { role: 'system_auth' });
}

export async function listSubscriptionsForAdmin(options: {
  status?: string;
  planCode?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);

  const res = await query<{
    id: string;
    user_id: string;
    phone_number: string;
    full_name: string | null;
    plan_code: string;
    plan_name: string;
    price_inr: number;
    status: string;
    auto_renew: boolean;
    starts_at: Date;
    expires_at: Date;
    revoked_reason: string | null;
    created_at: Date;
  }>(
    `SELECT us.id, us.user_id, u.phone_number, dp.full_name, us.plan_code,
            sp.name AS plan_name, sp.price_inr, us.status, us.auto_renew, us.starts_at, us.expires_at,
            us.revoked_reason, us.created_at
     FROM user_subscriptions us
     JOIN users u ON u.id = us.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = us.user_id
     JOIN subscription_plans sp ON sp.id = us.plan_id
     ORDER BY us.created_at DESC`
  );

  const paymentsRes = await query<{ subscription_id: string | null; status: string }>(
    `SELECT subscription_id, status FROM payment_transactions WHERE subscription_id IS NOT NULL ORDER BY created_at DESC`
  );
  const subPaymentStatus = new Map<string, string>();
  for (const p of paymentsRes.rows) {
    if (p.subscription_id && !subPaymentStatus.has(p.subscription_id)) {
      subPaymentStatus.set(p.subscription_id, p.status);
    }
  }

  let items = res.rows.map((r) => {
    const expired = new Date(r.expires_at).getTime() <= Date.now();
    const effectiveStatus =
      (r.status === 'trial' || r.status === 'active') && expired ? 'expired' : r.status;
    return {
      id: r.id,
      userId: r.user_id,
      phoneNumber: r.phone_number,
      driverName: r.full_name ?? 'Profile Incomplete',
      planCode: r.plan_code,
      planName: r.plan_name,
      priceInr: Number(r.price_inr),
      status: effectiveStatus,
      isTrial: r.plan_code === 'free_trial_24h',
      autoRenew: Boolean(r.auto_renew),
      paymentStatus:
        r.plan_code === 'free_trial_24h' ? 'not_applicable' : (subPaymentStatus.get(r.id) ?? 'unpaid'),
      startsAt: new Date(r.starts_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
      revokedReason: r.revoked_reason,
      createdAt: new Date(r.created_at).toISOString(),
    };
  });

  if (options.status && options.status !== 'all') {
    items = items.filter((i) => i.status === options.status);
  }

  if (options.planCode && options.planCode !== 'all') {
    items = items.filter((i) => i.planCode === options.planCode);
  }

  const total = items.length;
  const offset = (page - 1) * limit;
  const paged = items.slice(offset, offset + limit);

  return {
    items: paged,
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + paged.length < total,
    },
  };
}

export async function updateSubscriptionByAdmin(
  subscriptionId: string,
  input: { status: 'active' | 'expired' | 'cancelled' | 'refunded'; extendDays?: number; reason?: string }
) {
  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string; user_id: string; expires_at: Date }>(
      'SELECT id, user_id, expires_at FROM user_subscriptions WHERE id = $1 LIMIT 1',
      [subscriptionId]
    );
    const sub = existing.rows[0];
    if (!sub) {
      throw new AppError('Subscription not found.', 404, 'SUBSCRIPTION_NOT_FOUND');
    }

    let nextExpiry = new Date(sub.expires_at);
    if (input.extendDays && input.extendDays > 0) {
      const base = Math.max(Date.now(), nextExpiry.getTime());
      nextExpiry = new Date(base + input.extendDays * 24 * 3600 * 1000);
    }

    if (input.status === 'active') {
      await client.query(
        `UPDATE user_subscriptions SET status = 'expired', updated_at = NOW()
         WHERE user_id = $1 AND status = 'active' AND id <> $2`,
        [sub.user_id, subscriptionId]
      );
    }

    await client.query(
      `UPDATE user_subscriptions
       SET status = $1,
           expires_at = $2,
           revoked_reason = COALESCE($3, revoked_reason),
           updated_at = NOW()
       WHERE id = $4`,
      [input.status, nextExpiry, input.reason ?? null, subscriptionId]
    );

    if (input.status !== 'active') {
      await client.query(
        `UPDATE ride_preferences
         SET assistant_active = FALSE, floating_overlay_enabled = FALSE, updated_at = NOW()
         WHERE user_id = $1`,
        [sub.user_id]
      );
    }

    return {
      id: subscriptionId,
      status: input.status,
      expiresAt: nextExpiry.toISOString(),
    };
  }, { role: 'system_auth' });
}

export async function listPaymentsForAdmin(options: {
  status?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);
  const offset = (page - 1) * limit;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (options.status && options.status !== 'all') {
    if (options.status === 'pending') {
      conditions.push(`pt.status IN ('created', 'authorized')`);
    } else if (options.status === 'refunded') {
      conditions.push(`pt.status IN ('refunded', 'partially_refunded')`);
    } else {
      params.push(options.status);
      conditions.push(`pt.status = $${params.length}`);
    }
  }

  if (options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate)) {
    params.push(istDateStartUtc(options.fromDate));
    conditions.push(`pt.created_at >= $${params.length}`);
  }

  if (options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate)) {
    params.push(istDateEndUtc(options.toDate));
    conditions.push(`pt.created_at <= $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM payment_transactions pt ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const pageParams = [...params, limit, offset];
  const res = await query<{
    id: string;
    user_id: string;
    phone_number: string;
    full_name: string | null;
    plan_name: string;
    plan_code: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    refunded_amount_paise: number;
    currency: string;
    status: string;
    refund_status: string;
    verified_server_side: boolean;
    webhook_verified: boolean;
    paid_at: Date | null;
    created_at: Date;
  }>(
    `SELECT pt.id, pt.user_id, u.phone_number, dp.full_name, sp.name AS plan_name, sp.code AS plan_code,
            pt.razorpay_order_id, pt.razorpay_payment_id, pt.amount_paise, pt.refunded_amount_paise,
            pt.currency, pt.status, pt.refund_status, pt.verified_server_side, pt.webhook_verified,
            pt.paid_at, pt.created_at
     FROM payment_transactions pt
     JOIN users u ON u.id = pt.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = pt.user_id
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     ${where}
     ORDER BY pt.created_at DESC
     LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
    pageParams
  );

  return {
    items: res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      phoneNumber: r.phone_number,
      driverName: r.full_name ?? 'Profile Incomplete',
      planName: r.plan_name,
      planCode: r.plan_code,
      orderId: r.razorpay_order_id,
      paymentId: r.razorpay_payment_id,
      amountPaise: Number(r.amount_paise),
      amountInr: Number(r.amount_paise) / 100,
      refundedAmountPaise: Number(r.refunded_amount_paise),
      refundedAmountInr: Number(r.refunded_amount_paise) / 100,
      currency: r.currency,
      status: r.status,
      refundStatus: r.refund_status,
      verifiedServerSide: r.verified_server_side,
      webhookVerified: r.webhook_verified,
      paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + res.rows.length < total,
    },
  };
}

export async function getPaymentDetailForAdmin(transactionId: string) {
  const res = await query<{
    id: string;
    user_id: string;
    subscription_id: string | null;
    phone_number: string;
    full_name: string | null;
    city: string | null;
    plan_name: string;
    plan_code: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    refunded_amount_paise: number;
    currency: string;
    status: string;
    refund_status: string;
    refund_id: string | null;
    failure_reason: string | null;
    verified_server_side: boolean;
    webhook_verified: boolean;
    paid_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT pt.id, pt.user_id, pt.subscription_id, u.phone_number, dp.full_name, dp.city,
            sp.name AS plan_name, sp.code AS plan_code,
            pt.razorpay_order_id, pt.razorpay_payment_id, pt.amount_paise, pt.refunded_amount_paise,
            pt.currency, pt.status, pt.refund_status, pt.refund_id, pt.failure_reason,
            pt.verified_server_side, pt.webhook_verified, pt.paid_at, pt.created_at, pt.updated_at
     FROM payment_transactions pt
     JOIN users u ON u.id = pt.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = pt.user_id
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     WHERE pt.id = $1
     LIMIT 1`,
    [transactionId]
  );

  const r = res.rows[0];
  if (!r) {
    throw new AppError('Payment transaction not found.', 404, 'PAYMENT_NOT_FOUND');
  }

  return {
    id: r.id,
    userId: r.user_id,
    subscriptionId: r.subscription_id,
    phoneNumber: r.phone_number,
    driverName: r.full_name ?? 'Profile Incomplete',
    city: r.city ?? '-',
    planName: r.plan_name,
    planCode: r.plan_code,
    orderId: r.razorpay_order_id,
    paymentId: r.razorpay_payment_id,
    amountPaise: Number(r.amount_paise),
    amountInr: Number(r.amount_paise) / 100,
    refundedAmountPaise: Number(r.refunded_amount_paise),
    refundedAmountInr: Number(r.refunded_amount_paise) / 100,
    currency: r.currency,
    status: r.status,
    refundStatus: r.refund_status,
    refundId: r.refund_id,
    failureReason: r.failure_reason,
    verifiedServerSide: r.verified_server_side,
    webhookVerified: r.webhook_verified,
    paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function listRideActivityForAdmin(options: {
  platform?: string;
  city?: string;
  fromDate?: string;
  toDate?: string;
  eligibility?: string;
  driverId?: string;
  search?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);

  const res = await query<{
    id: string;
    user_id: string;
    phone_number: string;
    full_name: string | null;
    city: string | null;
    platform_name: string;
    fare_inr: string;
    applied_min_fare_inr: number | null;
    is_eligible: boolean | null;
    source_type: string | null;
    status: string;
    earnings_verified: boolean;
    pickup_info: string | null;
    drop_info: string | null;
    notification_timestamp: Date | null;
    created_at: Date;
  }>(
    `SELECT ra.id, ra.user_id, u.phone_number, dp.full_name, dp.city,
            ra.platform_name, ra.fare_inr::text AS fare_inr,
            rn.applied_min_fare_inr, rn.is_eligible, rn.source_type,
            ra.status, ra.earnings_verified, ra.pickup_info, ra.drop_info,
            rn.notification_timestamp, ra.created_at
     FROM ride_activity ra
     JOIN users u ON u.id = ra.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = ra.user_id
     LEFT JOIN ride_notifications rn ON rn.id = ra.notification_id
     ORDER BY ra.created_at DESC
     LIMIT 1000`
  );

  let items = res.rows.map((r) => {
    const eligible = r.is_eligible !== null ? Boolean(r.is_eligible) : r.status !== 'filtered_below_min';
    return {
      id: r.id,
      userId: r.user_id,
      phoneNumber: r.phone_number,
      driverName: r.full_name ?? 'Profile Incomplete',
      city: r.city ?? '-',
      platformName: r.platform_name,
      detectedFareInr: Number(r.fare_inr),
      minimumFareInr: r.applied_min_fare_inr,
      isEligible: eligible,
      sourceType: r.source_type ?? 'notification_listener',
      status: r.status,
      earningsVerified: Boolean(r.earnings_verified),
      pickupInfo: r.pickup_info,
      dropInfo: r.drop_info,
      notificationTimestamp: r.notification_timestamp
        ? new Date(r.notification_timestamp).toISOString()
        : new Date(r.created_at).toISOString(),
      createdAt: new Date(r.created_at).toISOString(),
    };
  });

  if (options.platform && options.platform !== 'all') {
    const p = options.platform.trim().toLowerCase();
    items = items.filter((i) => i.platformName.toLowerCase().includes(p));
  }

  if (options.city && options.city !== 'all') {
    const c = options.city.trim().toLowerCase();
    items = items.filter((i) => i.city.toLowerCase() === c);
  }

  if (options.driverId && options.driverId.trim()) {
    items = items.filter((i) => i.userId === options.driverId?.trim());
  }

  if (options.search && options.search.trim()) {
    const q = options.search.trim().toLowerCase();
    items = items.filter(
      (i) =>
        i.driverName.toLowerCase().includes(q) ||
        i.phoneNumber.toLowerCase().includes(q) ||
        i.platformName.toLowerCase().includes(q)
    );
  }

  if (options.eligibility === 'eligible') {
    items = items.filter((i) => i.isEligible);
  } else if (options.eligibility === 'rejected') {
    items = items.filter((i) => !i.isEligible);
  }

  if (options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate)) {
    const fromMs = istDateStartUtc(options.fromDate).getTime();
    items = items.filter((i) => new Date(i.createdAt).getTime() >= fromMs);
  }

  if (options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate)) {
    const toMs = istDateEndUtc(options.toDate).getTime();
    items = items.filter((i) => new Date(i.createdAt).getTime() <= toMs);
  }

  const total = items.length;
  const offset = (page - 1) * limit;
  const paged = items.slice(offset, offset + limit);

  return {
    items: paged,
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + paged.length < total,
    },
  };
}

export async function listPlatformsForAdmin() {
  const res = await query<{
    id: string;
    slug: string;
    name: string;
    android_package_name: string;
    integration_mode: string;
    notification_format_verified: boolean;
    integration_disclosure: string;
    brand_color: string;
    is_active: boolean;
    display_order: number;
    updated_at: Date;
  }>(
    `SELECT id, slug, name, android_package_name, integration_mode,
            notification_format_verified, integration_disclosure, brand_color, is_active, display_order, updated_at
     FROM supported_platforms
     ORDER BY display_order ASC, name ASC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    androidPackageName: r.android_package_name,
    integrationMode: r.integration_mode,
    notificationFormatVerified: Boolean(r.notification_format_verified),
    integrationDisclosure: r.integration_disclosure,
    brandColor: r.brand_color,
    isActive: r.is_active,
    displayOrder: r.display_order,
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

export async function updatePlatformByAdmin(
  platformId: string,
  input: {
    name?: string;
    androidPackageName?: string;
    integrationDisclosure?: string;
    notificationFormatVerified?: boolean;
    isActive?: boolean;
  }
) {
  const existing = await query<{
    id: string;
    name: string;
    android_package_name: string;
    integration_disclosure: string;
    notification_format_verified: boolean;
    is_active: boolean;
  }>(
    `SELECT id, name, android_package_name, integration_disclosure,
            notification_format_verified, is_active
     FROM supported_platforms WHERE id = $1 LIMIT 1`,
    [platformId]
  );

  const cur = existing.rows[0];
  if (!cur) {
    throw new AppError('Platform not found.', 404, 'PLATFORM_NOT_FOUND');
  }

  await query(
    `UPDATE supported_platforms
     SET name = $1,
         android_package_name = $2,
         integration_disclosure = $3,
         notification_format_verified = $4,
         is_active = $5,
         updated_at = NOW()
     WHERE id = $6`,
    [
      input.name ?? cur.name,
      input.androidPackageName ?? cur.android_package_name,
      input.integrationDisclosure ?? cur.integration_disclosure,
      input.notificationFormatVerified ?? cur.notification_format_verified,
      input.isActive ?? cur.is_active,
      platformId,
    ]
  );

  return listPlatformsForAdmin();
}

export async function listAdminUsers() {
  const res = await query<{
    id: string;
    email: string | null;
    phone_number: string;
    role: 'admin' | 'super_admin';
    is_active: boolean;
    last_login_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, email, phone_number, role, is_active, last_login_at, created_at
     FROM users
     WHERE role IN ('admin', 'super_admin') AND deleted_at IS NULL
     ORDER BY created_at DESC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    email: r.email,
    phoneNumber: r.phone_number,
    role: r.role,
    isActive: r.is_active,
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function createAdminUser(input: {
  email: string;
  phoneNumber: string;
  password: string;
  role: 'admin' | 'super_admin';
}) {
  const email = input.email.trim().toLowerCase();
  const phoneNumber = normalizeIndianPhone(input.phoneNumber);
  const passwordHash = await hashPassword(input.password);

  return withTransaction(async (client) => {
    const existingEmail = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1`,
      [email]
    );
    if (existingEmail.rows.length > 0) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const existingPhone = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE phone_number = $1 AND deleted_at IS NULL LIMIT 1`,
      [phoneNumber]
    );
    if (existingPhone.rows.length > 0) {
      throw new AppError('An account with this phone number already exists.', 409, 'PHONE_EXISTS');
    }

    const inserted = await client.query<{
      id: string;
      email: string;
      phone_number: string;
      role: 'admin' | 'super_admin';
      is_active: boolean;
      created_at: Date;
    }>(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE, TRUE)
       RETURNING id, email, phone_number, role, is_active, created_at`,
      [phoneNumber, hashPhoneNumber(phoneNumber), email, passwordHash, input.role]
    );

    const row = inserted.rows[0];
    return {
      id: row.id,
      email: row.email,
      phoneNumber: row.phone_number,
      role: row.role,
      isActive: row.is_active,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }, { role: 'system_auth' });
}

export async function recordAdminAuditLog(params: {
  actorAdminId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  await query(
    `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      params.actorAdminId,
      params.action,
      params.targetType,
      params.targetId ?? null,
      JSON.stringify(params.details ?? {}),
      params.ipAddress?.slice(0, 64) ?? null,
    ],
    { userId: params.actorAdminId, role: 'system_auth' }
  );
}

export async function listAdminAuditLogs(limit = 100) {
  const safeLimit = Math.min(Math.max(1, Number.isFinite(limit) ? limit : 100), 500);
  const res = await query<{
    id: string;
    actor_admin_id: string | null;
    actor_email: string | null;
    action: string;
    target_type: string;
    target_id: string | null;
    details: Record<string, unknown>;
    ip_address: string | null;
    created_at: Date;
  }>(
    `SELECT l.id, l.actor_admin_id, u.email AS actor_email, l.action, l.target_type,
            l.target_id, l.details, l.ip_address, l.created_at
     FROM admin_audit_logs l
     LEFT JOIN users u ON u.id = l.actor_admin_id
     ORDER BY l.created_at DESC
     LIMIT $1`,
    [safeLimit],
    { role: 'system_auth' }
  );

  return res.rows.map((r) => ({
    id: r.id,
    actorAdminId: r.actor_admin_id,
    actorEmail: r.actor_email,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    details: r.details ?? {},
    ipAddress: r.ip_address,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function setAdminUserStatus(
  targetAdminId: string,
  actorAdminId: string,
  isActive: boolean
) {
  if (targetAdminId === actorAdminId && !isActive) {
    throw new AppError('You cannot suspend your own super_admin account.', 400, 'SELF_SUSPEND_FORBIDDEN');
  }

  return withTransaction(async (client) => {
    const res = await client.query<{ id: string; is_active: boolean; role: string }>(
      `UPDATE users
       SET is_active = $1, updated_at = NOW()
       WHERE id = $2 AND role IN ('admin', 'super_admin') AND deleted_at IS NULL
       RETURNING id, is_active, role`,
      [isActive, targetAdminId]
    );

    if (res.rows.length === 0) {
      throw new AppError('Admin account not found.', 404, 'ADMIN_NOT_FOUND');
    }

    if (!isActive) {
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [targetAdminId]
      );
    }

    return {
      id: res.rows[0].id,
      role: res.rows[0].role,
      isActive: res.rows[0].is_active,
      sessionsRevoked: !isActive,
    };
  }, { role: 'system_auth' });
}

/**
 * Aggregated privacy-safe Phase 3 smart detection & parser health diagnostics for Admin Dashboard.
 * Strictly excludes driver phone numbers, private location histories, payment credentials, and raw notification text.
 */
export async function getSmartDetectionDiagnosticsForAdmin() {
  const res = await query<{
    platform_slug: string;
    platform_name: string;
    parsing_status: string;
    classification: string;
    processing_status: string;
    opportunity_score: number;
    extraction_confidence: string;
  }>(
    `SELECT platform_slug, platform_name, parsing_status, classification,
            processing_status, opportunity_score, extraction_confidence
     FROM ride_opportunities
     ORDER BY detected_at DESC
     LIMIT 5000`
  );

  const rows = res.rows;
  const classificationCounts: Record<string, number> = {
    STRONG_MATCH: 0,
    GOOD_MATCH: 0,
    LOW_MATCH: 0,
    REJECTED: 0,
    NEEDS_REVIEW: 0,
    INCOMPLETE_DATA: 0,
    DUPLICATE: 0,
  };
  const parserHealthCounts: Record<string, number> = {};
  const platformStats = new Map<
    string,
    { platformSlug: string; platformName: string; total: number; eligible: number; incomplete: number; scoreSum: number; confSum: number }
  >();

  for (const r of rows) {
    classificationCounts[r.classification] = (classificationCounts[r.classification] ?? 0) + 1;
    parserHealthCounts[r.parsing_status] = (parserHealthCounts[r.parsing_status] ?? 0) + 1;
    const entry = platformStats.get(r.platform_slug) ?? {
      platformSlug: r.platform_slug,
      platformName: r.platform_name,
      total: 0,
      eligible: 0,
      incomplete: 0,
      scoreSum: 0,
      confSum: 0,
    };
    entry.total += 1;
    if (['STRONG_MATCH', 'GOOD_MATCH', 'LOW_MATCH'].includes(r.classification)) entry.eligible += 1;
    if (r.classification === 'INCOMPLETE_DATA' || r.parsing_status === 'incomplete_notification') entry.incomplete += 1;
    entry.scoreSum += Number(r.opportunity_score);
    entry.confSum += Number(r.extraction_confidence);
    platformStats.set(r.platform_slug, entry);
  }

  const capabilities = getPlatformCapabilityRegistry();
  const healthMetricsRes = await query<{
    platform_slug: string;
    platform_name: string;
    integration_mode: string;
    supports_notification_detection: boolean;
    supports_official_api: boolean;
    integration_status: string;
    parser_version: string;
    parser_status: string;
    supported_fields: string[];
    successful_parse_count: number;
    failed_parse_count: number;
    unsupported_format_count: number;
    last_observed_at: Date | null;
    last_diagnostic_at: Date;
  }>(
    `SELECT platform_slug, platform_name, integration_mode, supports_notification_detection,
            supports_official_api, integration_status, parser_version, parser_status,
            supported_fields, successful_parse_count, failed_parse_count, unsupported_format_count,
            last_observed_at, last_diagnostic_at
     FROM platform_health_metrics
     ORDER BY platform_slug ASC`
  );

  const deliveryRes = await query<{
    delivery_status: string;
    processing_latency_ms: number | null;
  }>(
    `SELECT delivery_status, processing_latency_ms
     FROM notification_delivery_logs
     ORDER BY created_at DESC
     LIMIT 2000`
  );

  const deliveryCounts: Record<string, number> = {};
  let latencySum = 0;
  let latencySamples = 0;
  for (const d of deliveryRes.rows) {
    deliveryCounts[d.delivery_status] = (deliveryCounts[d.delivery_status] ?? 0) + 1;
    if (d.processing_latency_ms !== null && d.processing_latency_ms !== undefined) {
      latencySum += Number(d.processing_latency_ms);
      latencySamples += 1;
    }
  }

  return {
    algorithmVersion: OPPORTUNITY_ALGORITHM_VERSION,
    defaultWeights: DEFAULT_SCORING_WEIGHTS,
    classificationThresholds: DEFAULT_CLASSIFICATION_THRESHOLDS,
    totalEvaluatedOpportunities: rows.length,
    averageScore:
      rows.length > 0 ? Math.round(rows.reduce((s, r) => s + Number(r.opportunity_score), 0) / rows.length) : 0,
    incompleteOrErrorCount:
      (classificationCounts.INCOMPLETE_DATA ?? 0) +
      (parserHealthCounts.invalid_fare ?? 0) +
      (parserHealthCounts.unsupported_format ?? 0),
    classificationCounts,
    parserHealthCounts,
    platformMetrics: Array.from(platformStats.values()).map((p) => ({
      platformSlug: p.platformSlug,
      platformName: p.platformName,
      total: p.total,
      eligible: p.eligible,
      incomplete: p.incomplete,
      averageScore: Math.round(p.scoreSum / p.total),
      averageConfidence: Math.round((p.confSum / p.total) * 100) / 100,
    })),
    platformCapabilities: capabilities,
    platformHealthMetrics: healthMetricsRes.rows.map((h) => ({
      platformSlug: h.platform_slug,
      platformName: h.platform_name,
      integrationMode: h.integration_mode,
      supportsNotificationDetection: Boolean(h.supports_notification_detection),
      supportsOfficialApi: Boolean(h.supports_official_api),
      integrationStatus: h.integration_status,
      parserVersion: h.parser_version,
      parserStatus: h.parser_status,
      supportedFields: Array.isArray(h.supported_fields) ? h.supported_fields : [],
      successfulParseCount: Number(h.successful_parse_count),
      failedParseCount: Number(h.failed_parse_count),
      unsupportedFormatCount: Number(h.unsupported_format_count),
      lastObservedAt: h.last_observed_at ? new Date(h.last_observed_at).toISOString() : null,
      lastDiagnosticAt: new Date(h.last_diagnostic_at).toISOString(),
    })),
    alertDeliverySummary: {
      totalLogs: deliveryRes.rows.length,
      byStatus: deliveryCounts,
      averageProcessingLatencyMs: latencySamples > 0 ? Math.round(latencySum / latencySamples) : null,
    },
    apiHealth: {
      status: 'operational',
      authorizedAutoAcceptanceAvailable: false,
      version: 'phase4-v1.0.0',
    },
    privacyNotice:
      'Aggregated diagnostics only. No driver phone numbers, private location histories, unverified accepted-ride counts, or raw notification texts are exposed.',
  };
}
