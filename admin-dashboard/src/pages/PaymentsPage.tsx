import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  PaginationBar,
  StatusBadge,
} from '../components/UiKit';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { AdminPaymentItem, PaginationMeta } from '../types/admin';
import { formatDateTimeIst, formatInr } from '../utils/format';

export const PaymentsPage: React.FC = () => {
  const [items, setItems] = useState<AdminPaymentItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    hasMore: false,
  });

  const [status, setStatus] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listPayments({
        status: status !== 'all' ? status : undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        page,
        limit: 20,
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load payment transactions.'));
    } finally {
      setLoading(false);
    }
  }, [fromDate, page, status, toDate]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  return (
    <div>
      <PageHeader
        title="Payment History"
        subtitle="Read-only Razorpay order & payment audit log. Refunds require super_admin authorization."
      />

      {/* Filter Bar */}
      <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-navy-800 dark:bg-navy-900">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">Payment Status</label>
          <select
            aria-label="Filter by payment status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
          >
            <option value="all">All Statuses</option>
            <option value="captured">Successful (Captured)</option>
            <option value="failed">Failed</option>
            <option value="pending">Pending / Authorized</option>
            <option value="refunded">Refunded / Partial</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">From Date (IST)</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">To Date (IST)</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
          />
        </div>

        {(fromDate || toDate || status !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setStatus('all');
              setFromDate('');
              setToDate('');
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-navy-700 dark:text-slate-300"
          >
            Reset Filters
          </button>
        )}
      </div>

      {loading && <LoadingSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadPayments()} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          title="No payment transactions found"
          description="Razorpay payment orders and verified transactions will appear here automatically."
        />
      )}

      {!loading && !error && items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-navy-800 dark:bg-navy-900">
            <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-navy-800">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:bg-navy-950 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3.5">Payment / Order ID</th>
                  <th className="px-4 py-3.5">Driver</th>
                  <th className="px-4 py-3.5">Plan</th>
                  <th className="px-4 py-3.5">Amount</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Refund</th>
                  <th className="px-4 py-3.5">Date (IST)</th>
                  <th className="px-4 py-3.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                {items.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-navy-800/40">
                    <td className="px-4 py-3.5 font-mono text-xs">
                      <p className="font-semibold text-navy-900 dark:text-white">
                        {p.paymentId ?? 'Pending Payment ID'}
                      </p>
                      <p className="text-slate-500">{p.orderId}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-navy-900 dark:text-white">{p.driverName}</p>
                      <p className="text-xs text-slate-500">{p.phoneNumber}</p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 dark:text-slate-200">{p.planName}</td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-navy-900 dark:text-white">
                        {formatInr(p.amountInr)}
                      </p>
                      <p className="text-xs text-slate-500">{p.currency}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <StatusBadge status={p.refundStatus} />
                      {p.refundedAmountInr > 0 && (
                        <p className="mt-1 font-medium text-amber-700 dark:text-amber-300">
                          {formatInr(p.refundedAmountInr)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {formatDateTimeIst(p.paidAt ?? p.createdAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Link
                        to={`/payments/${p.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-navy-900 hover:bg-slate-100 dark:border-navy-700 dark:text-slate-200 dark:hover:bg-navy-800"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Inspect
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar pagination={pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  );
};
