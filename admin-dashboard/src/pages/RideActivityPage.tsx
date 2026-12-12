import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Info, Search } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  PaginationBar,
  StatusBadge,
} from '../components/UiKit';
import { adminApi, extractApiErrorMessage, SmartMatchSummary } from '../services/adminApi';
import type { AdminRideActivityItem, PaginationMeta } from '../types/admin';
import { formatDateTimeIst, formatInr } from '../utils/format';

export const RideActivityPage: React.FC = () => {
  const [items, setItems] = useState<AdminRideActivityItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    hasMore: false,
  });

  const [platform, setPlatform] = useState('all');
  const [cityInput, setCityInput] = useState('');
  const [city, setCity] = useState('');
  const loadSeqRef = useRef(0);
  const [eligibility, setEligibility] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [smartDiag, setSmartDiag] = useState<{
    smartMatch?: SmartMatchSummary;
    algorithmVersion: string;
    totalEvaluatedOpportunities: number;
    averageScore: number;
    incompleteOrErrorCount: number;
    classificationCounts: Record<string, number>;
    alertDeliverySummary?: {
      totalLogs: number;
      byStatus: Record<string, number>;
      averageProcessingLatencyMs: number | null;
    };
    platformHealthMetrics?: Array<{
      platformSlug: string;
      platformName: string;
      integrationMode: string;
      supportsOfficialApi: boolean;
      parserVersion: string;
      parserStatus: string;
      successfulParseCount: number;
      failedParseCount: number;
      unsupportedFormatCount: number;
    }>;
    apiHealth?: {
      status: string;
      authorizedAutoAcceptanceAvailable: boolean;
      version: string;
    };
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCity(cityInput);
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [cityInput, searchInput]);

  const loadActivity = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [res, diagRes] = await Promise.all([
        adminApi.listRideActivity({
          platform: platform !== 'all' ? platform : undefined,
          city: city.trim() || undefined,
          eligibility: eligibility !== 'all' ? eligibility : undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          search: search || undefined,
          page,
          limit: 25,
        }),
        adminApi.getSmartDiagnostics().catch(() => null),
      ]);
      if (seq !== loadSeqRef.current) return;
      setItems(res.items);
      setPagination(res.pagination);
      if (diagRes) setSmartDiag(diagRes);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(extractApiErrorMessage(err, 'Failed to load ride activity logs.'));
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [city, eligibility, fromDate, page, platform, search, toDate]);

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  return (
    <div>
      <PageHeader
        title="Ride Activity & Fare Filtering Logs"
        subtitle="Audit stored ride opportunity notifications, fare thresholds, and eligibility decisions."
      />

      {/* Transparent data integrity notice */}
      <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-navy-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
        <span>
          <strong>Data Integrity Disclosure:</strong> Records below represent stored ride
          notifications processed by the fare filter. An eligible opportunity does{' '}
          <strong>not</strong> represent a completed ride or actual driver earnings unless explicitly
          marked verified by the backend.
        </span>
      </div>

      {smartDiag ? (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-navy-800 dark:bg-navy-900">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Engine Version</p>
            <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">{smartDiag.algorithmVersion}</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-navy-800 dark:bg-navy-900">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Scored Total</p>
            <p className="mt-1 text-lg font-bold text-navy-900 dark:text-white">{smartDiag.totalEvaluatedOpportunities}</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-navy-800 dark:bg-navy-900">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Strong Matches</p>
            <p className="mt-1 text-lg font-bold text-emerald-600">{smartDiag.classificationCounts.STRONG_MATCH ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-navy-800 dark:bg-navy-900">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Avg Score</p>
            <p className="mt-1 text-lg font-bold text-blue-600">{smartDiag.averageScore}/100</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-navy-800 dark:bg-navy-900">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Parser Incomplete</p>
            <p className="mt-1 text-lg font-bold text-amber-600">{smartDiag.incompleteOrErrorCount}</p>
          </div>
          {smartDiag.alertDeliverySummary ? (
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-navy-800 dark:bg-navy-900">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Alert Latency (Avg)</p>
              <p className="mt-1 text-lg font-bold text-navy-900 dark:text-white">
                {smartDiag.alertDeliverySummary.averageProcessingLatencyMs !== null
                  ? `${smartDiag.alertDeliverySummary.averageProcessingLatencyMs} ms`
                  : 'N/A'}
              </p>
            </div>
          ) : null}
          {smartDiag.apiHealth ? (
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-navy-800 dark:bg-navy-900">
              <p className="text-[11px] font-semibold uppercase text-slate-500">API / Auto-Accept</p>
              <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
                {smartDiag.apiHealth.status.toUpperCase()} •{' '}
                {smartDiag.apiHealth.authorizedAutoAcceptanceAvailable ? 'Authorized' : 'Disabled'}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {smartDiag?.smartMatch ? (
        <div className="mb-5 rounded-xl border border-slate-200/80 bg-white p-4 dark:border-navy-800 dark:bg-navy-900">
          <h2 className="text-sm font-bold text-navy-900 dark:text-white">Smart Match</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Device decisions for {smartDiag.smartMatch.offersWithDecision} offers. Accuracy compares the decision with the
            outcome the driver recorded.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
            {Object.entries(smartDiag.smartMatch.decisionCounts).map(([k, v]) => (
              <div key={k} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-navy-950">
                <p className="text-[10px] font-semibold uppercase text-slate-500">{k.replace(/_/g, ' ')}</p>
                <p className="text-base font-bold text-navy-900 dark:text-white">{v}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-navy-950">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Matching accuracy</p>
              <p className="text-base font-bold text-navy-900 dark:text-white">
                {smartDiag.smartMatch.matchingAccuracy.agreementRate === null
                  ? 'No driver outcomes yet'
                  : `${Math.round(smartDiag.smartMatch.matchingAccuracy.agreementRate * 100)}% of ${smartDiag.smartMatch.matchingAccuracy.driverJudgedOffers}`}
              </p>
              <p className="text-slate-500">
                Matched but declined: {smartDiag.smartMatch.matchingAccuracy.matchedButDriverDeclined} • Not matched but
                accepted: {smartDiag.smartMatch.matchingAccuracy.notMatchedButDriverAccepted}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-navy-950">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Verified auto-acceptances</p>
              <p className="text-base font-bold text-navy-900 dark:text-white">
                {smartDiag.smartMatch.autoAccept.verifiedAcceptances} of {smartDiag.smartMatch.autoAccept.authorizedAttempts} authorized attempts
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-navy-950">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Unsupported for auto-accept</p>
              <p className="text-base font-bold text-amber-600">{smartDiag.smartMatch.autoAccept.unsupportedPlatformOffers} offers</p>
            </div>
          </div>
        </div>
      ) : null}

      {smartDiag?.platformHealthMetrics && smartDiag.platformHealthMetrics.length > 0 ? (
        <div className="mb-5 rounded-xl border border-slate-200/80 bg-white p-4 dark:border-navy-800 dark:bg-navy-900">
          <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
            Platform Capability &amp; Parser Health (Aggregated, Privacy-Safe)
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {smartDiag.platformHealthMetrics.map((ph) => (
              <div
                key={ph.platformSlug}
                className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-navy-800 dark:bg-navy-950"
              >
                <div className="flex items-center justify-between font-semibold text-navy-900 dark:text-white">
                  <span>{ph.platformName}</span>
                  <span className="text-[11px] text-slate-500">{ph.parserStatus}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Mode: {ph.integrationMode} • Official API: {ph.supportsOfficialApi ? 'Yes' : 'No'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Version: {ph.parserVersion} • OK {ph.successfulParseCount} / Fail {ph.failedParseCount} / Unsup {ph.unsupportedFormatCount}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Filters */}
      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-navy-800 dark:bg-navy-900 md:grid-cols-6">
        <form onSubmit={handleSearchSubmit} className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search driver name or phone..."
            aria-label="Search ride activity by driver"
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
          />
        </form>

        <select
          aria-label="Filter by platform"
          value={platform}
          onChange={(e) => {
            setPlatform(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
        >
          <option value="all">All Platforms</option>
          <option value="Uber">Uber</option>
          <option value="Rapido">Rapido</option>
          <option value="Namma Yatri">Namma Yatri</option>
          <option value="Ola">Ola</option>
          <option value="inDrive">inDrive</option>
          <option value="Porter">Porter</option>
        </select>

        <select
          aria-label="Filter by eligibility"
          value={eligibility}
          onChange={(e) => {
            setEligibility(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
        >
          <option value="all">Eligible & Rejected</option>
          <option value="eligible">Eligible Only</option>
          <option value="rejected">Rejected (Below Min)</option>
        </select>

        <input
          type="text"
          value={cityInput}
          onChange={(e) => {
            setCityInput(e.target.value);
          }}
          placeholder="City (e.g., Bengaluru)"
          aria-label="Filter by city"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
        />

        <div className="flex gap-2">
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="w-1/2 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs dark:border-navy-700 dark:bg-navy-950 dark:text-white"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="w-1/2 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs dark:border-navy-700 dark:bg-navy-950 dark:text-white"
          />
        </div>
      </div>

      {loading && <LoadingSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadActivity()} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          title="No ride activity records found"
          description="Only genuine notification-derived opportunities stored in PostgreSQL are displayed here."
        />
      )}

      {!loading && !error && items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-navy-800 dark:bg-navy-900">
            <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-navy-800">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:bg-navy-950 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3.5">Driver</th>
                  <th className="px-4 py-3.5">Platform</th>
                  <th className="px-4 py-3.5">Detected Fare</th>
                  <th className="px-4 py-3.5">Min Fare</th>
                  <th className="px-4 py-3.5">Eligibility</th>
                  <th className="px-4 py-3.5">Opportunity Status</th>
                  <th className="px-4 py-3.5">Notification Time (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-navy-800/40">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-navy-900 dark:text-white">{item.driverName}</p>
                      <p className="text-xs text-slate-500">
                        {item.phoneNumber} • {item.city}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-800 dark:text-slate-200">
                      {item.platformName}
                    </td>
                    <td className="px-4 py-3.5 font-bold text-navy-900 dark:text-white">
                      {formatInr(item.detectedFareInr)}
                    </td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                      {item.minimumFareInr !== null ? formatInr(item.minimumFareInr) : '—'}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge
                        status={item.isEligible ? 'eligible' : 'rejected'}
                        label={item.isEligible ? 'Eligible' : 'Rejected'}
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={item.status} />
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {item.earningsVerified ? 'Driver-confirmed' : 'Unverified opportunity'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {formatDateTimeIst(item.notificationTimestamp)}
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
