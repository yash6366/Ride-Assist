import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogOut, Monitor, Moon, ShieldCheck, Sun } from 'lucide-react';
import { LoadingSkeleton, PageHeader, StatusBadge } from '../components/UiKit';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { adminApi, API_BASE_URL, extractApiErrorMessage } from '../services/adminApi';
import type { ActiveSessionRecord } from '../types/admin';
import { formatDateTimeIst } from '../utils/format';

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(8, 'Enter your current password.'),
    newPassword: z.string().min(10, 'New password must be at least 10 characters.'),
    confirmPassword: z.string().min(10, 'Confirm your new password.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New passwords do not match.',
    path: ['confirmPassword'],
  });

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export const SettingsPage: React.FC = () => {
  const { admin, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [sessions, setSessions] = useState<ActiveSessionRecord[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
  });

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const list = await adminApi.listSessions();
      setSessions(list);
    } catch {
      setSessions([]);
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const onChangePassword = async (values: ChangePasswordValues) => {
    try {
      await adminApi.changePassword(values.currentPassword, values.newPassword);
      showToast('Password changed successfully. All other sessions were revoked.', 'success');
      reset();
      await loadSessions();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to change password.'), 'error');
    }
  };

  const handleLogout = async () => {
    await logout();
    showToast('Logged out securely.', 'info');
    navigate('/login', { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Profile & Settings"
        subtitle="Manage your admin profile, password security, active sessions, and interface preferences."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Profile Card */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-navy-800 dark:bg-navy-900">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-navy-900 dark:text-white">Admin Profile</h2>
            <StatusBadge status={admin?.role ?? 'admin'} />
          </div>
          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Email</dt>
              <dd className="font-semibold text-navy-900 dark:text-white">{admin?.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Phone</dt>
              <dd className="font-medium text-slate-700 dark:text-slate-200">
                {admin?.phoneNumber ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Session Architecture</dt>
              <dd className="mt-1 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-4 w-4" />
                In-memory JWT access token + HttpOnly SameSite refresh cookie
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-slate-100 pt-4 dark:border-navy-800">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Theme Preference
            </h3>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  theme === 'light'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-300 text-slate-600 dark:border-navy-700 dark:text-slate-300'
                }`}
              >
                <Sun className="h-4 w-4" />
                Light Mode
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  theme === 'dark'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-300 text-slate-600 dark:border-navy-700 dark:text-slate-300'
                }`}
              >
                <Moon className="h-4 w-4" />
                Dark Mode
              </button>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 dark:border-navy-800">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
            >
              <LogOut className="h-4 w-4" />
              Sign Out Current Session
            </button>
          </div>
        </div>

        {/* Change Password */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-navy-800 dark:bg-navy-900">
          <div className="mb-4 flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-bold text-navy-900 dark:text-white">Change Password</h2>
          </div>
          <form onSubmit={handleSubmit(onChangePassword)} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Current Password
              </label>
              <input
                type="password"
                autoComplete="current-password"
                {...register('currentPassword')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              />
              {errors.currentPassword && (
                <p className="mt-1 text-xs text-rose-600">{errors.currentPassword.message}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                New Password
              </label>
              <input
                type="password"
                autoComplete="new-password"
                {...register('newPassword')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              />
              {errors.newPassword && (
                <p className="mt-1 text-xs text-rose-600">{errors.newPassword.message}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Confirm New Password
              </label>
              <input
                type="password"
                autoComplete="new-password"
                {...register('confirmPassword')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              />
              {errors.confirmPassword && (
                <p className="mt-1 text-xs text-rose-600">{errors.confirmPassword.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {isSubmitting ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>

      {/* Active Sessions */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-navy-800 dark:bg-navy-900">
        <div className="mb-4 flex items-center gap-2">
          <Monitor className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          <h2 className="text-base font-bold text-navy-900 dark:text-white">
            Active Admin Sessions ({sessions.length})
          </h2>
        </div>

        {loadingSessions ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="divide-y divide-slate-100 text-sm dark:divide-navy-800">
            {sessions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-semibold text-navy-900 dark:text-white">
                    {s.deviceLabel || 'Web Admin Console'}{' '}
                    {s.isCurrent && (
                      <span className="ml-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                        CURRENT
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    IP: {s.ipAddress ?? '—'} • Created: {formatDateTimeIst(s.createdAt)}
                  </p>
                </div>
                <p className="text-xs text-slate-500">Expires: {formatDateTimeIst(s.expiresAt)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Application Information */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 text-xs text-slate-600 shadow-card dark:border-navy-800 dark:bg-navy-900 dark:text-slate-400">
        <p className="font-semibold text-navy-900 dark:text-white">RideAssist Admin Console v1.0.0</p>
        <p className="mt-1">
          API Endpoint: <code className="font-mono">{API_BASE_URL}</code> •
          React 18 + Vite + TypeScript Strict • All RBAC, billing, and RLS controls are enforced
          server-side.
        </p>
      </div>
    </div>
  );
};
