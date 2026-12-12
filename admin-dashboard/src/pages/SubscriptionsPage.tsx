import React, { useCallback, useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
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
import type { AdminSubscriptionItem, PaginationMeta } from '../types/admin';
import { formatDateTimeIst, formatInr } from '../utils/format';

export const SubscriptionsPage: React.FC = () => {
  const { showToast } = useToast();
  const [items, setItems] = useState<AdminSubscriptionItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    hasMore: false,
  });

  const [planCode, setPlanCode] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<AdminSubscriptionItem | null>(null);
  const [nextStatus, setNextStatus] = useState<'active' | 'expired' | 'cancelled' | 'refunded'>('active');
  const [extendDays, setExtendDays] = useState(0);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadSubscriptions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listSubscriptions({
        status: status !== 'all' ? status : undefined,
        planCode: planCode !== 'all' ? planCode : undefined,
        page,
        limit: 20,
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load subscriptions.'));
    } finally {
      setLoading(false);
    }
  }, [page, planCode, status]);

  useEffect(() => {
    void loadSubscriptions();
  }, [loadSubscriptions]);

  const openManageModal = (sub: AdminSubscriptionItem) => {
    setEditing(sub);
    setNextStatus(
      sub.status === 'cancelled' || sub.status === 'refunded' || sub.status === 'expired'
        ? sub.status
        : 'active'
    );
    setExtendDays(0);
    setReason('');
  };

  const handleSaveSubscription = async () => {
    if (!editing) return;
    if (editing.status === 'trial' && nextStatus === 'active') {
      showToast('Trial subscriptions cannot be promoted to active without payment; select Expired, Cancelled, or Refunded.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await adminApi.updateSubscription(editing.id, {
        status: nextStatus,
        extendDays: extendDays > 0 ? extendDays : undefined,
        reason: reason.trim() || undefined,
      });
      showToast('Subscription updated on server and synchronized.', 'success');
      setEditing(null);
      await loadSubscriptions();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to update subscription.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Subscription Management"
        subtitle="Server-authoritative 24h free trials, ₹199 monthly plans, and ₹1,999 yearly subscriptions."
      />

      {/* Filter Bar */}
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-navy-800 dark:bg-navy-900">
        <select
          aria-label="Filter by subscription plan"
          value={planCode}
          onChange={(e) => {
            setPlanCode(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
        >
          <option value="all">All Plans</option>
          <option value="free_trial_24h">Free Trial (24h)</option>
          <option value="monthly_199">Monthly (₹199)</option>
          <option value="yearly_1999">Yearly (₹1,999)</option>
        </select>

        <select
          aria-label="Filter by subscription status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
        >
          <option value="all">All Statuses</option>
          <option value="trial">Free Trial Active</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
          <option value="cancelled">Cancelled</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      {loading && <LoadingSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadSubscriptions()} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          title="No subscriptions match the selected filters"
          description="Try selecting a different plan or status filter."
        />
      )}

      {!loading && !error && items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-navy-800 dark:bg-navy-900">
            <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-navy-800">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:bg-navy-950 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3.5">Driver</th>
                  <th className="px-4 py-3.5">Plan & Price</th>
                  <th className="px-4 py-3.5">Trial / Status</th>
                  <th className="px-4 py-3.5">Start Date</th>
                  <th className="px-4 py-3.5">Expiry Date</th>
                  <th className="px-4 py-3.5">Payment / Renewal</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                {items.map((sub) => (
                  <tr key={sub.id} className="hover:bg-slate-50/70 dark:hover:bg-navy-800/40">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-navy-900 dark:text-white">{sub.driverName}</p>
                      <p className="text-xs text-slate-500">{sub.phoneNumber}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-800 dark:text-slate-200">{sub.planName}</p>
                      <p className="text-xs text-slate-500">
                        {sub.isTrial ? 'Free 24h Trial' : formatInr(sub.priceInr)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={sub.status} />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {formatDateTimeIst(sub.startsAt)}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {formatDateTimeIst(sub.expiresAt)}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <StatusBadge
                        status={sub.paymentStatus === 'captured' ? 'captured' : sub.paymentStatus}
                        label={sub.paymentStatus.replace(/_/g, ' ')}
                      />
                      <p className="mt-1 text-slate-500">
                        Auto-renew: {sub.autoRenew ? 'On' : 'Manual only'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => openManageModal(sub)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-slate-100 dark:border-navy-700 dark:text-slate-200 dark:hover:bg-navy-800"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Manage
                      </button>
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
        open={Boolean(editing)}
        title="Update Subscription on Server"
        description={`Adjust subscription status for ${editing?.driverName ?? ''} (${editing?.planName ?? ''}). Setting non-active status immediately stops the driver's assistant.`}
        confirmLabel="Save Server Update"
        isSubmitting={submitting}
        onCancel={() => setEditing(null)}
        onConfirm={() => void handleSaveSubscription()}
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Target Status
            </label>
            <select
              value={nextStatus}
              onChange={(e) =>
                setNextStatus(e.target.value as 'active' | 'expired' | 'cancelled' | 'refunded')
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
            >
              {editing?.status === 'trial' ? (
                <option value="active" disabled>
                  Active (requires paid plan)
                </option>
              ) : (
                <option value="active">Active</option>
              )}
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Extend Validity (Days, 0 = unchanged)
            </label>
            <input
              type="number"
              min={0}
              max={365}
              value={extendDays}
              onChange={(e) => setExtendDays(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Audit Reason (Optional)
            </label>
            <input
              type="text"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Customer support resolution"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
            />
          </div>
        </div>
      </ConfirmModal>
    </div>
  );
};
