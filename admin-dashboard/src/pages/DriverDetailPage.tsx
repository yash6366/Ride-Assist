import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, UserCheck, UserX } from 'lucide-react';
import {
  ConfirmModal,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from '../components/UiKit';
import { useToast } from '../context/ToastContext';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { DriverDetailData } from '../types/admin';
import { formatDateTimeIst, formatInr, formatVehicleLabel } from '../utils/format';

export const DriverDetailPage: React.FC = () => {
  const { userId } = useParams<{ userId: string }>();
  const { showToast } = useToast();
  const [data, setData] = useState<DriverDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await adminApi.getDriverDetail(userId);
      setData(detail);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load driver details.'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleToggleStatus = async () => {
    if (!data) return;
    setSubmitting(true);
    try {
      const nextActive = !data.profile.isActive;
      await adminApi.toggleDriverStatus(data.profile.id, nextActive);
      showToast(
        nextActive ? 'Driver account reactivated.' : 'Driver account suspended and sessions revoked.',
        'success'
      );
      setConfirmOpen(false);
      await loadDetail();
    } catch (err) {
      showToast(extractApiErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="mb-4">
        <Link
          to="/drivers"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Drivers
        </Link>
      </div>

      {loading && <LoadingSkeleton cards={4} rows={5} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadDetail()} />}

      {!loading && !error && data && (
        <div className="space-y-6">
          <PageHeader
            title={data.profile.fullName}
            subtitle={`${data.profile.phoneNumber} • ${data.profile.city} • ${formatVehicleLabel(data.profile.vehicleType)}`}
            actions={
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white ${
                  data.profile.isActive
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {data.profile.isActive ? (
                  <>
                    <UserX className="h-4 w-4" />
                    Suspend Driver
                  </>
                ) : (
                  <>
                    <UserCheck className="h-4 w-4" />
                    Reactivate Driver
                  </>
                )}
              </button>
            }
          />

          {/* Profile & Assistant Configuration */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="mb-4 text-base font-bold text-navy-900 dark:text-white">
                Driver Profile & Companion Settings
              </h2>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Account Status</dt>
                  <dd className="mt-1">
                    <StatusBadge
                      status={data.profile.isActive ? 'active' : 'suspended'}
                      label={data.profile.isActive ? 'Active' : 'Suspended'}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Minimum Fare</dt>
                  <dd className="mt-1 font-semibold text-navy-900 dark:text-white">
                    {formatInr(data.profile.minimumFareInr)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Assistant Status</dt>
                  <dd className="mt-1 font-medium text-slate-800 dark:text-slate-200">
                    {data.profile.assistantActive ? 'Active' : 'Off'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Vehicle Number</dt>
                  <dd className="mt-1 font-medium text-slate-800 dark:text-slate-200">
                    {data.profile.vehicleNumber}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Registered At</dt>
                  <dd className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                    {formatDateTimeIst(data.profile.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Last Login</dt>
                  <dd className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                    {formatDateTimeIst(data.profile.lastLoginAt)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="mb-4 text-base font-bold text-navy-900 dark:text-white">
                Preferred Ride Platforms
              </h2>
              {data.platforms.length === 0 ? (
                <EmptyState
                  title="No platform preferences"
                  description="Driver has not enabled any ride-hailing platform companions yet."
                />
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-navy-800">
                  {data.platforms.map((p) => (
                    <li key={p.slug} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <p className="font-semibold text-navy-900 dark:text-white">{p.name}</p>
                        <p className="text-xs text-slate-500">
                          Notification Permission: {p.notificationPermissionGranted ? 'Granted' : 'Not granted'}
                        </p>
                      </div>
                      <StatusBadge
                        status={p.isEnabled ? 'active' : 'inactive'}
                        label={p.isEnabled ? p.connectionStatus.replace(/_/g, ' ') : 'Disabled'}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Subscription History */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
            <h2 className="mb-4 text-base font-bold text-navy-900 dark:text-white">
              Subscription Records ({data.subscriptions.length})
            </h2>
            {data.subscriptions.length === 0 ? (
              <p className="text-sm text-slate-500">No subscription records found for this driver.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-navy-800">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Plan</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Start</th>
                      <th className="py-2 pr-4">Expiry</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                    {data.subscriptions.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-4 font-medium">{s.planName}</td>
                        <td className="py-2.5 pr-4">
                          <StatusBadge status={s.status} />
                        </td>
                        <td className="py-2.5 pr-4 text-xs">{formatDateTimeIst(s.startsAt)}</td>
                        <td className="py-2.5 pr-4 text-xs">{formatDateTimeIst(s.expiresAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Ride Activity */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900">
            <h2 className="mb-1 text-base font-bold text-navy-900 dark:text-white">
              Recent Ride Opportunities ({data.recentRideActivity.length})
            </h2>
            <p className="mb-4 text-xs text-slate-500">
              Only detected opportunities stored in the database. Earnings are unverified unless explicitly marked completed.
            </p>
            {data.recentRideActivity.length === 0 ? (
              <p className="text-sm text-slate-500">No ride activity recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-navy-800">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Platform</th>
                      <th className="py-2 pr-4">Detected Fare</th>
                      <th className="py-2 pr-4">Min Fare</th>
                      <th className="py-2 pr-4">Eligibility</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                    {data.recentRideActivity.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-4 font-medium">{r.platformName}</td>
                        <td className="py-2.5 pr-4 font-semibold">{formatInr(r.fareInr)}</td>
                        <td className="py-2.5 pr-4 text-xs">
                          {r.minimumFareInr !== null ? formatInr(r.minimumFareInr) : '—'}
                        </td>
                        <td className="py-2.5 pr-4">
                          <StatusBadge
                            status={r.isEligible ? 'eligible' : 'rejected'}
                            label={r.isEligible ? 'Eligible' : 'Rejected'}
                          />
                        </td>
                        <td className="py-2.5 pr-4">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="py-2.5 pr-4 text-xs">{formatDateTimeIst(r.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <ConfirmModal
            open={confirmOpen}
            title={data.profile.isActive ? 'Suspend Driver Account' : 'Reactivate Driver Account'}
            description={
              data.profile.isActive
                ? 'Suspending this driver will immediately revoke all active JWT sessions and disable the companion assistant.'
                : 'Reactivating this driver will allow them to sign in again.'
            }
            confirmLabel={data.profile.isActive ? 'Suspend' : 'Reactivate'}
            variant={data.profile.isActive ? 'danger' : 'primary'}
            isSubmitting={submitting}
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() => void handleToggleStatus()}
          />
        </div>
      )}
    </div>
  );
};
