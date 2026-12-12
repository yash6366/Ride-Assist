import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Info, ShieldAlert } from 'lucide-react';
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
import type { AdminPlatformItem } from '../types/admin';
import { formatDateTimeIst } from '../utils/format';

export const PlatformsPage: React.FC = () => {
  const { showToast } = useToast();
  const [platforms, setPlatforms] = useState<AdminPlatformItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<{
    platform: AdminPlatformItem;
    patch: { isActive?: boolean; notificationFormatVerified?: boolean };
    title: string;
    description: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadPlatforms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await adminApi.listPlatforms();
      setPlatforms(list);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load supported platforms.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlatforms();
  }, [loadPlatforms]);

  const handleConfirmUpdate = async () => {
    if (!pendingAction) return;
    setSubmitting(true);
    try {
      const updated = await adminApi.updatePlatform(
        pendingAction.platform.id,
        pendingAction.patch
      );
      setPlatforms(updated);
      showToast(`Updated configuration for ${pendingAction.platform.name}.`, 'success');
      setPendingAction(null);
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to update platform.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Platform Management"
        subtitle="Manage supported ride-hailing companion platforms, Android package identifiers, and notification-format verification status."
      />

      <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          <strong>Compliance Notice:</strong> RideAssist operates strictly as an independent
          notification-listener companion. None of these platforms have an unauthorized API
          integration or auto-accept automation. Only mark a platform&apos;s notification format as
          verified after confirming live Android device payload parsing.
        </span>
      </div>

      {loading && <LoadingSkeleton cards={5} rows={0} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadPlatforms()} />}
      {!loading && !error && platforms.length === 0 && (
        <EmptyState
          title="No platforms configured"
          description="Run database seed migration 003 to populate supported companion platforms."
        />
      )}

      {!loading && !error && platforms.length > 0 && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {platforms.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-navy-800 dark:bg-navy-900"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-bold text-white"
                      style={{ backgroundColor: p.brandColor || '#1d4ed8' }}
                    >
                      {p.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-navy-900 dark:text-white">{p.name}</h2>
                      <p className="font-mono text-xs text-slate-500">{p.androidPackageName}</p>
                    </div>
                  </div>
                  <StatusBadge
                    status={p.isActive ? 'active' : 'inactive'}
                    label={p.isActive ? 'Active' : 'Inactive'}
                  />
                </div>

                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-navy-950">
                    <span className="text-slate-500">Integration Mode</span>
                    <span className="font-semibold text-navy-900 dark:text-white">
                      {p.integrationMode.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-navy-950">
                    <span className="text-slate-500">Auto-Accept</span>
                    <span
                      className={`font-semibold ${p.autoAcceptSupport === 'AUTHORIZED' ? 'text-emerald-600' : 'text-amber-600'}`}
                    >
                      {p.autoAcceptSupport === 'AUTHORIZED' ? 'Authorized integration' : 'Unsupported for auto-accept'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-navy-950">
                    <span className="text-slate-500">Notification Format</span>
                    {p.notificationFormatVerified ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Verified on Device
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Unverified Format
                      </span>
                    )}
                  </div>

                  <p className="pt-1 leading-relaxed text-slate-600 dark:text-slate-400">
                    {p.integrationDisclosure}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Last updated: {formatDateTimeIst(p.updatedAt)}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-navy-800">
                <button
                  type="button"
                  onClick={() =>
                    setPendingAction({
                      platform: p,
                      patch: { isActive: !p.isActive },
                      title: p.isActive ? `Disable ${p.name}` : `Enable ${p.name}`,
                      description: p.isActive
                        ? `Disabling ${p.name} will hide it from active companion selection.`
                        : `Enabling ${p.name} will allow drivers to monitor its notifications.`,
                    })
                  }
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 dark:border-navy-700 dark:text-slate-200 dark:hover:bg-navy-800"
                >
                  {p.isActive ? 'Deactivate' : 'Activate'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setPendingAction({
                      platform: p,
                      patch: { notificationFormatVerified: !p.notificationFormatVerified },
                      title: p.notificationFormatVerified
                        ? `Mark ${p.name} Unverified`
                        : `Mark ${p.name} Format Verified`,
                      description: p.notificationFormatVerified
                        ? `Reverting verification status indicates ${p.name}'s Android notification format needs re-validation.`
                        : `Only confirm if live Android notification payloads for ${p.androidPackageName} have been tested and verified.`,
                    })
                  }
                  className="flex-1 rounded-xl bg-navy-900 px-3 py-2 text-xs font-semibold text-white hover:bg-navy-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  {p.notificationFormatVerified ? 'Revoke Verify' : 'Mark Verified'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ''}
        description={pendingAction?.description ?? ''}
        confirmLabel="Confirm Update"
        isSubmitting={submitting}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void handleConfirmUpdate()}
      />
    </div>
  );
};
