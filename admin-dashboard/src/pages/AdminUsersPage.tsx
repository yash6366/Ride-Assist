import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShieldPlus, UserCheck, UserX } from 'lucide-react';
import {
  ConfirmModal,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from '../components/UiKit';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { AdminAccountRecord } from '../types/admin';
import { formatDateTimeIst } from '../utils/format';

const createAdminSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian phone number.'),
  password: z.string().min(10, 'Password must be at least 10 characters.'),
  role: z.enum(['admin', 'super_admin']),
});

type CreateAdminFormValues = z.infer<typeof createAdminSchema>;

export const AdminUsersPage: React.FC = () => {
  const { admin: currentAdmin } = useAuth();
  const { showToast } = useToast();

  const [accounts, setAccounts] = useState<AdminAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingToggle, setPendingToggle] = useState<AdminAccountRecord | null>(null);
  const [toggling, setToggling] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateAdminFormValues>({
    resolver: zodResolver(createAdminSchema),
    defaultValues: { email: '', phoneNumber: '', password: '', role: 'admin' },
  });

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await adminApi.listAdminUsers();
      setAccounts(list);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load admin accounts.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  const onCreateAdmin = async (values: CreateAdminFormValues) => {
    try {
      await adminApi.createAdminUser(values);
      showToast(`Created ${values.role} account for ${values.email}.`, 'success');
      reset();
      setCreateOpen(false);
      await loadAdmins();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to create admin account.'), 'error');
    }
  };

  const confirmToggle = async () => {
    if (!pendingToggle) return;
    setToggling(true);
    try {
      const nextActive = !pendingToggle.isActive;
      await adminApi.toggleAdminUserStatus(pendingToggle.id, nextActive);
      showToast(
        nextActive
          ? 'Admin account reactivated.'
          : 'Admin account suspended and active sessions revoked.',
        'success'
      );
      setPendingToggle(null);
      await loadAdmins();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to update admin status.'), 'error');
    } finally {
      setToggling(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Admin Users & RBAC"
        subtitle="Super-admin restricted management of operations admins and super admins."
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <ShieldPlus className="h-4 w-4" />
            Add Admin User
          </button>
        }
      />

      {createOpen && (
        <div className="mb-6 rounded-2xl border border-blue-200 bg-white p-6 shadow-card dark:border-navy-700 dark:bg-navy-900">
          <h2 className="mb-4 text-base font-bold text-navy-900 dark:text-white">
            Create Authorized Admin Account
          </h2>
          <form onSubmit={handleSubmit(onCreateAdmin)} className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Email Address
              </label>
              <input
                type="email"
                {...register('email')}
                placeholder="ops@rideassist.in"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              />
              {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Phone Number (India)
              </label>
              <input
                type="tel"
                {...register('phoneNumber')}
                placeholder="9876543210"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              />
              {errors.phoneNumber && (
                <p className="mt-1 text-xs text-rose-600">{errors.phoneNumber.message}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Temporary Password (min 10 chars)
              </label>
              <input
                type="password"
                {...register('password')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              />
              {errors.password && (
                <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Role
              </label>
              <select
                {...register('role')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
              >
                <option value="admin">Admin (Operations & Support)</option>
                <option value="super_admin">Super Admin (Full Access + Refunds + RBAC)</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 md:col-span-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-navy-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50 dark:bg-blue-600"
              >
                {isSubmitting ? 'Creating...' : 'Create Admin Account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {loading && <LoadingSkeleton rows={5} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadAdmins()} />}
      {!loading && !error && accounts.length === 0 && (
        <EmptyState title="No admin accounts" description="No admin users found." />
      )}

      {!loading && !error && accounts.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-navy-800 dark:bg-navy-900">
          <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-navy-800">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:bg-navy-950 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3.5">Email / Phone</th>
                <th className="px-4 py-3.5">Role</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Last Login (IST)</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
              {accounts.map((acc) => {
                const isSelf = acc.id === currentAdmin?.id;
                return (
                  <tr key={acc.id}>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-navy-900 dark:text-white">
                        {acc.email ?? 'No email'}{' '}
                        {isSelf && (
                          <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                            YOU
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">{acc.phoneNumber}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={acc.role} />
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge
                        status={acc.isActive ? 'active' : 'suspended'}
                        label={acc.isActive ? 'Active' : 'Suspended'}
                      />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      {formatDateTimeIst(acc.lastLoginAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() => setPendingToggle(acc)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                          acc.isActive
                            ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {acc.isActive ? (
                          <>
                            <UserX className="h-3.5 w-3.5" />
                            Suspend
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" />
                            Activate
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingToggle)}
        title={pendingToggle?.isActive ? 'Suspend Admin Account' : 'Reactivate Admin Account'}
        description={
          pendingToggle?.isActive
            ? `Suspending ${pendingToggle.email} immediately revokes all their active sessions.`
            : `Reactivating ${pendingToggle?.email} restores console access.`
        }
        confirmLabel={pendingToggle?.isActive ? 'Suspend Admin' : 'Reactivate Admin'}
        variant={pendingToggle?.isActive ? 'danger' : 'primary'}
        isSubmitting={toggling}
        onCancel={() => setPendingToggle(null)}
        onConfirm={() => void confirmToggle()}
      />
    </div>
  );
};
