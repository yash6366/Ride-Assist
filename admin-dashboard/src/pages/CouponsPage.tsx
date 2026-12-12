import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Eye, Ban, FlaskConical, MessageCircle, X } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  PaginationBar,
  StatusBadge,
} from '../components/UiKit';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { AdminCouponDetail, AdminCouponItem, GeneratedTestCoupon, PaginationMeta } from '../types/admin';
import { formatDateTimeIst, formatInr } from '../utils/format';

export const CouponsPage: React.FC = () => {
  const { isSuperAdmin } = useAuth();
  const { showToast } = useToast();

  const [items, setItems] = useState<AdminCouponItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    hasMore: false,
  });

  const [status, setStatus] = useState('all');
  const [planCode, setPlanCode] = useState('all');
  const [paymentIdInput, setPaymentIdInput] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const loadSeqRef = useRef(0);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<AdminCouponDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AdminCouponItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [testOpen, setTestOpen] = useState(false);
  const [testPlan, setTestPlan] = useState<'monthly_199' | 'yearly_1999'>('monthly_199');
  const [testHours, setTestHours] = useState(24);
  const [testNote, setTestNote] = useState('');
  const [testGenerating, setTestGenerating] = useState(false);
  const [testResult, setTestResult] = useState<GeneratedTestCoupon | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [copyingId, setCopyingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPaymentId(paymentIdInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [paymentIdInput]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (revokeTarget && !revoking) {
        setRevokeTarget(null);
        setRevokeReason('');
      } else if (testOpen && !testGenerating) {
        setTestOpen(false);
        setTestResult(null);
      } else if (detail && !detailLoading) {
        setDetail(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detail, detailLoading, revokeTarget, revoking, testGenerating, testOpen]);

  const loadCoupons = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listCoupons({
        status: status !== 'all' ? status : undefined,
        planCode: planCode !== 'all' ? planCode : undefined,
        paymentId: paymentId.trim() || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        page,
        limit: 20,
      });
      if (seq !== loadSeqRef.current) return;
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(extractApiErrorMessage(err, 'Failed to load subscription coupons.'));
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [fromDate, page, paymentId, planCode, status, toDate]);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const handleCopyCoupon = async (coupon: AdminCouponItem) => {
    if (!isSuperAdmin || !coupon.canReveal) {
      showToast('Only Super Admins can copy unmasked coupon codes.', 'error');
      return;
    }
    setCopyingId(coupon.id);
    try {
      const res = await adminApi.revealCouponCode(coupon.id);
      if (!navigator.clipboard?.writeText) {
        showToast('Clipboard access unavailable in this browser.', 'error');
        return;
      }
      await navigator.clipboard.writeText(res.couponCode);
      showToast('Coupon copied successfully.', 'success');
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Unable to copy coupon code.'), 'error');
    } finally {
      setCopyingId(null);
    }
  };

  const handleViewDetail = async (couponId: string) => {
    setDetailLoading(true);
    try {
      const res = await adminApi.getCouponDetail(couponId);
      setDetail(res);
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Unable to load coupon details.'), 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleResendWhatsapp = async () => {
    if (!detail) return;
    setResending(true);
    try {
      const result = await adminApi.resendCouponWhatsapp(detail.id);
      if (result.status === 'sent') {
        showToast('Activation code sent to the buyer on WhatsApp.', 'success');
      } else {
        showToast(`WhatsApp not sent: ${result.error ?? result.status}`, 'error');
      }
      setDetail(await adminApi.getCouponDetail(detail.id));
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Unable to resend the code on WhatsApp.'), 'error');
    } finally {
      setResending(false);
    }
  };

  const closeTestModal = () => {
    setTestOpen(false);
    setTestResult(null);
    setTestNote('');
  };

  const handleGenerateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestGenerating(true);
    try {
      const result = await adminApi.generateTestCoupon({
        planCode: testPlan,
        validityHours: testHours,
        note: testNote.trim() || undefined,
      });
      setTestResult(result);
      showToast('Test coupon generated.', 'success');
      await loadCoupons();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Unable to generate a test coupon.'), 'error');
    } finally {
      setTestGenerating(false);
    }
  };

  const handleRevokeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    if (revokeReason.trim().length < 3) {
      showToast('Please enter a revocation reason (at least 3 characters).', 'error');
      return;
    }
    setRevoking(true);
    try {
      await adminApi.revokeCoupon(revokeTarget.id, revokeReason.trim());
      showToast('Coupon revoked successfully.', 'success');
      setRevokeTarget(null);
      setRevokeReason('');
      if (detail?.id === revokeTarget.id) {
        setDetail(null);
      }
      await loadCoupons();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to revoke coupon.'), 'error');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Subscription Coupons"
        subtitle="Track 6-digit coupons issued from verified website Razorpay purchases, redemption status, and audit history."
        actions={
          isSuperAdmin ? (
            <button
              type="button"
              onClick={() => setTestOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-600"
            >
              <FlaskConical className="h-4 w-4" />
              Generate Test Coupon
            </button>
          ) : undefined
        }
      />

      {/* Filters */}
      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-navy-900 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Status
          </label>
          <select
            aria-label="Filter by coupon status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-navy-950 dark:text-slate-100"
          >
            <option value="all">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="REDEEMED">Redeemed</option>
            <option value="EXPIRED">Expired</option>
            <option value="REVOKED">Revoked</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Plan
          </label>
          <select
            aria-label="Filter by subscription plan"
            value={planCode}
            onChange={(e) => {
              setPlanCode(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-navy-950 dark:text-slate-100"
          >
            <option value="all">All Plans</option>
            <option value="monthly_199">Monthly (₹199)</option>
            <option value="yearly_1999">Yearly (₹1,999)</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Payment / Order ID
          </label>
          <input
            type="text"
            placeholder="pay_... or order_..."
            value={paymentIdInput}
            onChange={(e) => {
              setPaymentIdInput(e.target.value);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-navy-950 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            From Date
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-navy-950 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            To Date
          </label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-navy-950 dark:text-slate-100"
          />
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadCoupons} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No Subscription Coupons Found"
          description="No coupons match the selected filters."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-navy-900">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50 dark:bg-navy-950/60">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Coupon Code
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Buyer
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Plan & Amount
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Razorpay IDs
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Generated / Expires
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Redeemed By
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Status
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((coupon) => (
                  <tr
                    key={coupon.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-navy-800/40"
                  >
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-slate-900 dark:bg-navy-800 dark:text-white">
                          {coupon.couponCode}
                        </span>
                        {coupon.canReveal && (
                          <button
                            type="button"
                            onClick={() => void handleCopyCoupon(coupon)}
                            disabled={copyingId === coupon.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy Coupon
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {coupon.isTestCoupon ? (
                        <>
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            <FlaskConical className="h-3 w-3" /> Test coupon
                          </span>
                          {coupon.issueNote && <div className="mt-1 text-slate-500">{coupon.issueNote}</div>}
                        </>
                      ) : (
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {coupon.customerName ?? 'Unknown buyer'}
                      </div>
                      )}
                      {coupon.customerEmail && (
                        <a href={`mailto:${coupon.customerEmail}`} className="block text-blue-600 hover:underline dark:text-blue-400">
                          {coupon.customerEmail}
                        </a>
                      )}
                      {coupon.customerPhone && (
                        <a href={`tel:${coupon.customerPhone}`} className="block text-slate-500 hover:underline">
                          {coupon.customerPhone}
                        </a>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {coupon.planName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {coupon.isTestCoupon ? 'Free (test)' : formatInr(coupon.amountInr)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {coupon.isTestCoupon ? (
                        <div className="text-slate-500">No payment (admin test)</div>
                      ) : (
                        <>
                          <div className="font-mono">Order: {coupon.razorpayOrderId}</div>
                          <div className="font-mono text-slate-500">Pay: {coupon.razorpayPaymentId}</div>
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      <div>Gen: {formatDateTimeIst(coupon.createdAt)}</div>
                      <div className="text-slate-500">Exp: {formatDateTimeIst(coupon.expiresAt)}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {coupon.redeemedAt ? (
                        <>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {coupon.redeemedByName ?? 'Driver'}
                          </div>
                          <div>{coupon.redeemedByPhone ?? coupon.redeemedByUserId}</div>
                          <div className="text-slate-500">{formatDateTimeIst(coupon.redeemedAt)}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">Not redeemed</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <StatusBadge status={coupon.status.toLowerCase()} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleViewDetail(coupon.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-navy-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </button>
                        {isSuperAdmin && coupon.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(coupon)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Revoke
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <PaginationBar pagination={pagination} onPageChange={setPage} />
        </div>
      )}

      {/* Detail Modal */}
      {(detail || detailLoading) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Subscription Coupon Details"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-navy-900">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Subscription Coupon Details
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDetail(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailLoading ? (
              <LoadingSkeleton rows={4} />
            ) : detail ? (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 dark:bg-navy-950">
                  <div>
                    <p className="text-xs text-slate-500">Coupon Code</p>
                    <p className="font-mono text-lg font-bold text-slate-900 dark:text-white">
                      {detail.couponCode}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Status</p>
                    <StatusBadge status={detail.status.toLowerCase()} />
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-slate-500">
                      {detail.isTestCoupon ? 'Issued by admin (test coupon, no payment)' : 'Buyer (website checkout)'}
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {detail.isTestCoupon ? detail.issueNote || 'Test coupon' : detail.customerName ?? 'Unknown buyer'}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      {detail.customerEmail ? (
                        <a href={`mailto:${detail.customerEmail}`} className="text-blue-600 hover:underline dark:text-blue-400">
                          {detail.customerEmail}
                        </a>
                      ) : (
                        'No email'
                      )}
                      {' • '}
                      {detail.customerPhone ? (
                        <a href={`tel:${detail.customerPhone}`} className="hover:underline">
                          {detail.customerPhone}
                        </a>
                      ) : (
                        'No phone'
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Plan</p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {detail.planName} ({detail.isTestCoupon ? 'free test' : formatInr(detail.amountInr)})
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Razorpay Order / Payment</p>
                    <p className="font-mono text-xs text-slate-700 dark:text-slate-300">
                      {detail.razorpayOrderId}
                    </p>
                    <p className="font-mono text-xs text-slate-500">{detail.razorpayPaymentId}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Generated</p>
                    <p className="text-slate-800 dark:text-slate-200">
                      {formatDateTimeIst(detail.createdAt)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Expires</p>
                    <p className="text-slate-800 dark:text-slate-200">
                      {formatDateTimeIst(detail.expiresAt)}
                    </p>
                  </div>
                  {detail.redeemedAt && (
                    <div className="col-span-2">
                      <p className="text-xs text-slate-500">Redeemed By</p>
                      <p className="font-medium text-slate-900 dark:text-white">
                        {detail.redeemedByName ?? 'Driver'} ({detail.redeemedByPhone ?? detail.redeemedByUserId}) at{' '}
                        {formatDateTimeIst(detail.redeemedAt)}
                      </p>
                    </div>
                  )}
                  {detail.revocationReason && (
                    <div className="col-span-2">
                      <p className="text-xs text-red-500">Revocation Reason</p>
                      <p className="text-red-700 dark:text-red-300">{detail.revocationReason}</p>
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      WhatsApp Delivery
                    </h3>
                    {isSuperAdmin && detail.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => void handleResendWhatsapp()}
                        disabled={resending}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        {resending ? 'Sending…' : 'Resend to buyer'}
                      </button>
                    )}
                  </div>
                  {detail.whatsappDeliveries.length === 0 ? (
                    <p className="text-xs text-slate-400">No WhatsApp messages recorded for this coupon.</p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.whatsappDeliveries.map((d) => (
                        <li
                          key={d.id}
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {d.recipientType === 'buyer' ? 'Buyer' : 'Admin copy'} • {d.recipient}
                            </span>
                            <span
                              className={
                                d.status === 'sent'
                                  ? 'font-semibold text-emerald-600'
                                  : d.status === 'failed'
                                    ? 'font-semibold text-red-600'
                                    : 'font-semibold text-amber-600'
                              }
                            >
                              {d.status.toUpperCase()}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2 text-slate-500">
                            <span>
                              {d.provider}
                              {d.triggeredBy === 'admin_resend' ? ' • resent by admin' : ''}
                            </span>
                            <span>{formatDateTimeIst(d.createdAt)}</span>
                          </div>
                          {d.errorMessage && (
                            <p className="mt-1 text-red-600 dark:text-red-400">{d.errorMessage}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Audit History
                  </h3>
                  {detail.auditHistory.length === 0 ? (
                    <p className="text-xs text-slate-400">No audit entries recorded yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.auditHistory.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                        >
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {entry.action}
                          </span>
                          <span className="text-slate-500">{formatDateTimeIst(entry.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Generate Test Coupon Modal (Razorpay test phase) */}
      {testOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Generate Test Coupon"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-navy-900">
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Generate Test Coupon</h2>
              <button type="button" aria-label="Close" onClick={closeTestModal} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Creates a 6-digit code without a Razorpay payment, so you can test activation in the RideAssist app.
              It is marked as a test coupon everywhere and recorded in the audit log.
            </p>

            {testResult ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-900 dark:bg-amber-950/40">
                  <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    {testResult.planName} • test coupon
                  </p>
                  <p data-testid="generated-test-code" className="mt-2 font-mono text-4xl font-bold tracking-[0.3em] text-slate-900 dark:text-white">
                    {testResult.couponCode}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">Valid until {formatDateTimeIst(testResult.expiresAt)}</p>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  In the app: Subscription → Activate with Coupon (or Redeem Coupon on Home), enter this code and tap
                  VERIFY &amp; ACTIVATE.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(testResult.couponCode);
                        showToast('Test coupon copied.', 'success');
                      } catch {
                        showToast('Clipboard blocked. Please copy the code manually.', 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                  >
                    <Copy className="h-4 w-4" /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => setTestResult(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                  >
                    Generate another
                  </button>
                  <button type="button" onClick={closeTestModal} className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white dark:bg-blue-600">
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleGenerateTest} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="test-plan" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Plan</label>
                  <select
                    id="test-plan"
                    value={testPlan}
                    onChange={(e) => setTestPlan(e.target.value as 'monthly_199' | 'yearly_1999')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-navy-950 dark:text-white"
                  >
                    <option value="monthly_199">Monthly Pro (30 days)</option>
                    <option value="yearly_1999">Yearly Pro (365 days)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="test-hours" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Code valid for</label>
                  <select
                    id="test-hours"
                    value={testHours}
                    onChange={(e) => setTestHours(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-navy-950 dark:text-white"
                  >
                    <option value={1}>1 hour</option>
                    <option value={24}>24 hours</option>
                    <option value={72}>3 days</option>
                    <option value={168}>7 days</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="test-note" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Note (optional)</label>
                  <input
                    id="test-note"
                    maxLength={200}
                    value={testNote}
                    onChange={(e) => setTestNote(e.target.value)}
                    placeholder="e.g. QA on Redmi Note 12"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-navy-950 dark:text-white"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={closeTestModal} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={testGenerating}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
                  >
                    <FlaskConical className="h-4 w-4" />
                    {testGenerating ? 'Generating...' : 'Generate Code'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Revoke Modal */}
      {revokeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Revoke Unused Coupon"
        >
          <form
            onSubmit={handleRevokeSubmit}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-navy-900"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Revoke Unused Coupon
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Revoking coupon <span className="font-mono font-bold">{revokeTarget.couponCode}</span>{' '}
              permanently prevents it from being redeemed.
            </p>
            <textarea
              required
              minLength={3}
              rows={3}
              placeholder="Enter revocation reason..."
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              className="mt-4 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-navy-950 dark:text-slate-100"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRevokeTarget(null);
                  setRevokeReason('');
                }}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={revoking}
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {revoking ? 'Revoking...' : 'Confirm Revoke'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
