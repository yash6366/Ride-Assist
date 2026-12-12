import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Search, UserCheck, UserX } from 'lucide-react';
import {
  ConfirmModal,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  PaginationBar,
  StatusBadge,
} from '../components/UiKit';
import { useToast } from '../context/ToastContext';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { DriverListItem, PaginationMeta } from '../types/admin';
import { formatDateIst, formatDateTimeIst, formatInr, formatPlanLabel, formatVehicleLabel } from '../utils/format';

export const DriversPage: React.FC = () => {
  const { showToast } = useToast();
  const [drivers, setDrivers] = useState<DriverListItem[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    hasMore: false,
  });

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('all');
  const [vehicleType, setVehicleType] = useState('all');
  const [subscriptionStatus, setSubscriptionStatus] = useState('all');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingToggle, setPendingToggle] = useState<DriverListItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadDrivers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listDrivers({
        search: search || undefined,
        city: city !== 'all' ? city : undefined,
        vehicleType: vehicleType !== 'all' ? vehicleType : undefined,
        subscriptionStatus: subscriptionStatus !== 'all' ? subscriptionStatus : undefined,
        page,
        limit: 20,
      });
      setDrivers(res.items);
      setCities(res.availableCities);
      setPagination(res.pagination);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load drivers list.'));
    } finally {
      setLoading(false);
    }
  }, [city, page, search, subscriptionStatus, vehicleType]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    void loadDrivers();
  }, [loadDrivers]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const confirmToggleStatus = async () => {
    if (!pendingToggle) return;
    setSubmitting(true);
    try {
      const nextActive = !pendingToggle.isActive;
      await adminApi.toggleDriverStatus(pendingToggle.id, nextActive);
      showToast(
        nextActive
          ? `${pendingToggle.fullName} has been reactivated.`
          : `${pendingToggle.fullName} has been suspended and active sessions revoked.`,
        'success'
      );
      setPendingToggle(null);
      await loadDrivers();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to update driver status.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Driver Management"
        subtitle="Inspect registered driver profiles, platform preferences, subscription status, and account access."
      />

      {/* Filter Bar */}
      <div className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-navy-800 dark:bg-navy-900">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <form onSubmit={handleSearchSubmit} className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search driver name, phone, city..."
              aria-label="Search drivers"
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-600 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
            />
          </form>

          <select
            aria-label="Filter by city"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white md:col-span-2"
          >
            <option value="all">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by vehicle type"
            value={vehicleType}
            onChange={(e) => {
              setVehicleType(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white md:col-span-3"
          >
            <option value="all">All Vehicle Types</option>
            <option value="auto">Auto Rickshaw</option>
            <option value="bike">Bike / Moto</option>
            <option value="cab_mini">Cab Mini</option>
            <option value="cab_sedan">Cab Sedan</option>
            <option value="cab_suv">Cab SUV</option>
            <option value="ev">Electric Vehicle</option>
            <option value="other">Other</option>
          </select>

          <select
            aria-label="Filter by subscription status"
            value={subscriptionStatus}
            onChange={(e) => {
              setSubscriptionStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white md:col-span-3"
          >
            <option value="all">All Subscription Statuses</option>
            <option value="active">Active</option>
            <option value="trial">Free Trial</option>
            <option value="expired">Expired</option>
            <option value="cancelled">Cancelled</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>
      </div>

      {loading && <LoadingSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadDrivers()} />}
      {!loading && !error && drivers.length === 0 && (
        <EmptyState
          title="No matching drivers found"
          description="Try clearing search keywords or adjusting the city, vehicle, or subscription filters."
        />
      )}

      {!loading && !error && drivers.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-navy-800 dark:bg-navy-900">
            <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-navy-800">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:bg-navy-950 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3.5">Driver</th>
                  <th className="px-4 py-3.5">City / Vehicle</th>
                  <th className="px-4 py-3.5">Platforms & Min Fare</th>
                  <th className="px-4 py-3.5">Subscription</th>
                  <th className="px-4 py-3.5">Account</th>
                  <th className="px-4 py-3.5">Registered / Last Login</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                {drivers.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-navy-800/40">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-navy-900 dark:text-white">{d.fullName}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{d.phoneNumber}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-slate-800 dark:text-slate-200">{d.city}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatVehicleLabel(d.vehicleType)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-xs font-semibold text-navy-900 dark:text-white">
                        Min Fare: {formatInr(d.minimumFareInr)}
                      </p>
                      <p className="mt-0.5 max-w-[200px] truncate text-xs text-slate-500 dark:text-slate-400">
                        {d.preferredPlatforms.length > 0
                          ? d.preferredPlatforms.join(', ')
                          : 'None selected'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={d.subscription.status} />
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {formatPlanLabel(d.subscription.planCode)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge
                        status={d.isActive ? 'active' : 'suspended'}
                        label={d.isActive ? 'Active' : 'Suspended'}
                      />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      <p>Joined: {formatDateIst(d.createdAt)}</p>
                      <p className="text-slate-400">Login: {formatDateTimeIst(d.lastLoginAt)}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/drivers/${d.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-navy-900 hover:bg-slate-100 dark:border-navy-700 dark:text-slate-200 dark:hover:bg-navy-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </Link>
                        <button
                          type="button"
                          onClick={() => setPendingToggle(d)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                            d.isActive
                              ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {d.isActive ? (
                            <>
                              <UserX className="h-3.5 w-3.5" />
                              Suspend
                            </>
                          ) : (
                            <>
                              <UserCheck className="h-3.5 w-3.5" />
                              Reactivate
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar pagination={pagination} onPageChange={setPage} />
        </>
      )}

      <ConfirmModal
        open={Boolean(pendingToggle)}
        title={pendingToggle?.isActive ? 'Suspend Driver Account' : 'Reactivate Driver Account'}
        description={
          pendingToggle?.isActive
            ? `Suspending ${pendingToggle.fullName} (${pendingToggle.phoneNumber}) will immediately revoke all active JWT sessions and turn off the RideAssist assistant.`
            : `Reactivating ${pendingToggle?.fullName} will restore their ability to sign in via OTP.`
        }
        confirmLabel={pendingToggle?.isActive ? 'Suspend Driver' : 'Reactivate Driver'}
        variant={pendingToggle?.isActive ? 'danger' : 'primary'}
        isSubmitting={submitting}
        onCancel={() => setPendingToggle(null)}
        onConfirm={() => void confirmToggleStatus()}
      />
    </div>
  );
};
