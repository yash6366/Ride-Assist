import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import {
  ConfirmModal,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from '../components/UiKit';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { AdminPaymentDetail } from '../types/admin';
import { formatDateTimeIst, formatInr } from '../utils/format';

export const PaymentDetailPage: React.FC = () => {
  const { transactionId } = useParams<{ transactionId: string }>();
  const { isSuperAdmin } = useAuth();
  const { showToast } = useToast();

  const [payment, setPayment] = useState<AdminPaymentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('Customer requested refund');
  const [submitting, setSubmitting] = useState(false);

  const loadPayment = useCallback(async () => {
    if (!transactionId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await adminApi.getPaymentDetail(transactionId);
      setPayment(detail);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load payment details.'));
    } finally {
      setLoading(false);
    }
  }, [transactionId]);

  useEffect(() => {
    void loadPayment();
  }, [loadPayment]);

  const canRefund =
    isSuperAdmin &&
    payment &&
    payment.status === 'captured' &&
    payment.refundedAmountPaise < payment.amountPaise;

  const handleRefund = async () => {
    if (!payment || refundReason.trim().length < 3) {
      showToast('Please provide a valid refund reason (at least 3 characters).', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await adminApi.refundPayment(payment.id, { reason: refundReason.trim() });
      showToast('Refund processed via backend Razorpay API and subscription updated.', 'success');
      setRefundOpen(false);
      await loadPayment();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Refund failed.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="mb-4">
        <Link
          to="/payments"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Payment History
        </Link>
      </div>

      {loading && <LoadingSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadPayment()} />}

      {!loading && !error && payment && (
        <div className="space-y-6">
          <PageHeader
            title={`Payment ${payment.paymentId ?? payment.orderId}`}
            subtitle={`Transaction record for ${payment.driverName} (${payment.phoneNumber})`}
            actions={
              canRefund ? (
                <button
                  type="button"
                  onClick={() => setRefundOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
                >
                  <RotateCcw className="h-4 w-4" />
                  Initiate Full Refund
                </button>
              ) : undefined
            }
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="mb-4 text-base font-bold text-navy-900 dark:text-white">
                Transaction Details
              </h2>
              <dl className="space-y-3 text-sm">
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-navy-800">
                  <dt className="text-slate-500">Razorpay Order ID</dt>
                  <dd className="font-mono text-xs font-semibold text-navy-900 dark:text-white">
                    {payment.orderId}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-navy-800">
                  <dt className="text-slate-500">Razorpay Payment ID</dt>
                  <dd className="font-mono text-xs font-semibold text-navy-900 dark:text-white">
                    {payment.paymentId ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-navy-800">
                  <dt className="text-slate-500">Driver</dt>
                  <dd className="font-medium text-navy-900 dark:text-white">
                    <Link to={`/drivers/${payment.userId}`} className="text-blue-600 hover:underline">
                      {payment.driverName}
                    </Link>{' '}
                    ({payment.city})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-navy-800">
                  <dt className="text-slate-500">Plan</dt>
                  <dd className="font-medium">{payment.planName}</dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-navy-800">
                  <dt className="text-slate-500">Amount</dt>
                  <dd className="font-bold text-navy-900 dark:text-white">
                    {formatInr(payment.amountInr)} ({payment.currency})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-navy-800">
                  <dt className="text-slate-500">Payment Status</dt>
                  <dd>
                    <StatusBadge status={payment.status} />
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Paid / Created (IST)</dt>
                  <dd className="text-xs text-slate-600 dark:text-slate-300">
                    {formatDateTimeIst(payment.paidAt ?? payment.createdAt)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-navy-800 dark:bg-navy-900">
              <h2 className="mb-4 text-base font-bold text-navy-900 dark:text-white">
                Verification, Webhook & Refund Audit
              </h2>
              <div className="space-y-4 text-sm">
                <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3.5 dark:bg-navy-950">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Server-Side Signature & API Verification
                  </span>
                  {payment.verifiedServerSide ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" />
                      Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-amber-600">
                      <XCircle className="h-4 w-4" />
                      Not Verified
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3.5 dark:bg-navy-950">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Razorpay Webhook Processing
                  </span>
                  {payment.webhookVerified ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" />
                      Webhook Confirmed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500">
                      Pending / Direct Verify
                    </span>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 p-4 dark:border-navy-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase text-slate-500">Refund Status</span>
                    <StatusBadge status={payment.refundStatus} />
                  </div>
                  <p className="mt-2 text-sm font-semibold text-navy-900 dark:text-white">
                    Refunded Amount: {formatInr(payment.refundedAmountInr)}
                  </p>
                  {payment.refundId && (
                    <p className="mt-1 font-mono text-xs text-slate-500">
                      Refund ID: {payment.refundId}
                    </p>
                  )}
                  {payment.failureReason && (
                    <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">
                      Failure Reason: {payment.failureReason}
                    </p>
                  )}
                </div>

                {!isSuperAdmin && (
                  <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Refund initiation is restricted to <strong>super_admin</strong> accounts and
                      enforced on the backend.
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <ConfirmModal
            open={refundOpen}
            title="Confirm Server-Side Razorpay Refund"
            description={`This will trigger a full refund of ${formatInr(payment.amountInr)} via the Razorpay server API and immediately revoke the linked subscription.`}
            confirmLabel="Process Refund"
            variant="danger"
            isSubmitting={submitting}
            onCancel={() => setRefundOpen(false)}
            onConfirm={() => void handleRefund()}
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Refund Reason (Required)
              </label>
              <input
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                maxLength={300}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              />
            </div>
          </ConfirmModal>
        </div>
      )}
    </div>
  );
};
