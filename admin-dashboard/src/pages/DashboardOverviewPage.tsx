import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BadgeCheck,
  Clock,
  CreditCard,
  IndianRupee,
  RefreshCw,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatCard,
} from '../components/UiKit';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { AdminOverviewData } from '../types/admin';
import { formatInr } from '../utils/format';

const PIE_COLORS = ['#2563eb', '#10b981', '#0ea5e9', '#f59e0b', '#ef4444', '#6366f1'];

export const DashboardOverviewPage: React.FC = () => {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await adminApi.getOverview();
      setData(overview);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load dashboard overview metrics.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  return (
    <div>
      <PageHeader
        title="Operations Overview"
        subtitle="Real-time metrics aggregated from PostgreSQL (IST timezone, zero synthetic figures)."
        actions={
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-200 dark:hover:bg-navy-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {loading && <LoadingSkeleton cards={8} rows={4} />}

      {!loading && error && <ErrorState message={error} onRetry={() => void loadOverview()} />}

      {!loading && !error && data && (
        <div className="space-y-6">
          {/* Summary KPI Grid — 9 Required Cards */}
          <section aria-label="Key Performance Indicators" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              label="Total Registered Drivers"
              value={data.totalRegisteredDrivers.toLocaleString('en-IN')}
              helper={`${data.openSupportTickets} open support tickets`}
              icon={<Users className="h-5 w-5" />}
              accent="blue"
            />
            <StatCard
              label="Active Drivers"
              value={data.activeDrivers.toLocaleString('en-IN')}
              helper="Accounts currently enabled"
              icon={<UserCheck className="h-5 w-5" />}
              accent="emerald"
            />
            <StatCard
              label="New Registrations (7d)"
              value={data.newRegistrationsLast7d.toLocaleString('en-IN')}
              helper="Joined in the last 7 days"
              icon={<UserPlus className="h-5 w-5" />}
              accent="indigo"
            />
            <StatCard
              label="Active Subscriptions"
              value={data.activeSubscriptions.toLocaleString('en-IN')}
              helper="Paid monthly & yearly active"
              icon={<BadgeCheck className="h-5 w-5" />}
              accent="emerald"
            />
            <StatCard
              label="Free Trial Users"
              value={data.freeTrialUsers.toLocaleString('en-IN')}
              helper="Active 24-hour free trials"
              icon={<Clock className="h-5 w-5" />}
              accent="blue"
            />
            <StatCard
              label="Expired Subscriptions"
              value={data.expiredSubscriptions.toLocaleString('en-IN')}
              helper={`${data.cancelledSubscriptions} cancelled • ${data.refundedSubscriptions} refunded`}
              icon={<XCircle className="h-5 w-5" />}
              accent="amber"
            />
            <StatCard
              label="Monthly Revenue (30d)"
              value={formatInr(data.monthlyRevenueInr)}
              helper={`Monthly plan lifetime: ${formatInr(data.monthlyPlanRevenueInr)}`}
              icon={<IndianRupee className="h-5 w-5" />}
              accent="emerald"
            />
            <StatCard
              label="Yearly Revenue (365d)"
              value={formatInr(data.yearlyRevenueInr)}
              helper={`Yearly plan lifetime: ${formatInr(data.yearlyPlanRevenueInr)}`}
              icon={<IndianRupee className="h-5 w-5" />}
              accent="indigo"
            />
            <StatCard
              label="Total Verified Payments"
              value={data.totalVerifiedPayments.toLocaleString('en-IN')}
              helper={`Net verified total: ${formatInr(data.totalNetRevenueInr)}`}
              icon={<CreditCard className="h-5 w-5" />}
              accent="slate"
            />
          </section>

          {/* Charts Grid — All 6 Required Recharts Visualizations */}
          <section aria-label="Analytics Charts" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 1. Daily Registrations */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="text-base font-bold text-navy-900 dark:text-white">
                Daily Driver Registrations (Last 14 Days)
              </h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Daily count of newly verified driver accounts (IST)
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.charts.dailyRegistrations}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="count"
                      name="Registrations"
                      stroke="#2563eb"
                      fill="#2563eb"
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 2. Monthly Registrations */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="text-base font-bold text-navy-900 dark:text-white">
                Monthly Registrations (Last 6 Months)
              </h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Monthly onboarding volume across all cities
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.monthlyRegistrations}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Drivers" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 3. Monthly Revenue */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="text-base font-bold text-navy-900 dark:text-white">
                Monthly Verified Revenue (INR)
              </h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Captured Razorpay payments net of refunds
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.monthlyRevenue}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `₹${v}`} />
                    <Tooltip formatter={(value: number) => formatInr(value)} />
                    <Bar dataKey="revenueInr" name="Net Revenue" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 4. Subscription Distribution */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="text-base font-bold text-navy-900 dark:text-white">
                Subscription Distribution
              </h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Current state of all driver subscription records
              </p>
              {data.charts.subscriptionDistribution.every((item) => item.value === 0) ? (
                <EmptyState
                  title="No subscriptions recorded yet"
                  description="Subscription distribution will populate automatically once drivers register or purchase plans."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.charts.subscriptionDistribution.filter((x) => x.value > 0)}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={88}
                        paddingAngle={3}
                      >
                        {data.charts.subscriptionDistribution
                          .filter((x) => x.value > 0)
                          .map((entry, idx) => (
                            <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* 5. Payment Success / Failure Breakdown */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="text-base font-bold text-navy-900 dark:text-white">
                Payment Status Breakdown
              </h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Razorpay transaction outcomes across orders
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.paymentStatusBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                    <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Transactions" radius={[6, 6, 0, 0]}>
                      {data.charts.paymentStatusBreakdown.map((entry) => {
                        const color =
                          entry.status === 'Successful'
                            ? '#10b981'
                            : entry.status === 'Failed'
                              ? '#ef4444'
                              : entry.status === 'Refunded'
                                ? '#f59e0b'
                                : '#3b82f6';
                        return <Cell key={entry.status} fill={color} />;
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 6. Ride Opportunities by Platform */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-navy-900 dark:text-white">
                    Ride Opportunities by Platform
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {data.totalRideOpportunitiesProcessed} total opportunities •{' '}
                    {data.totalEligibleRideAlerts} eligible alerts
                  </p>
                </div>
                <Activity className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              </div>
              {data.charts.rideOpportunitiesByPlatform.length === 0 ? (
                <EmptyState
                  title="No ride opportunities logged yet"
                  description="Detected notification opportunities by platform will appear here once drivers use RideAssist."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.rideOpportunitiesByPlatform}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                      <XAxis dataKey="platform" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="eligible" name="Eligible" stackId="a" fill="#10b981" />
                      <Bar dataKey="rejected" name="Filtered Below Min" stackId="a" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
