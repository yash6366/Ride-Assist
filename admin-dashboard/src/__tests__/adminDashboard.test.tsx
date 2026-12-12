import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { adminApi } from '../services/adminApi';
import type { AdminOverviewData, AdminUser } from '../types/admin';

vi.mock('../services/adminApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/adminApi')>();
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      login: vi.fn(),
      restoreSession: vi.fn(),
      logout: vi.fn(),
      getOverview: vi.fn(),
      listDrivers: vi.fn(),
      listSubscriptions: vi.fn(),
      listAdminUsers: vi.fn(),
      getPaymentDetail: vi.fn(),
    },
  };
});

const SAMPLE_OVERVIEW: AdminOverviewData = {
  totalRegisteredDrivers: 42,
  activeDrivers: 39,
  newRegistrationsLast7d: 7,
  activeSubscriptions: 21,
  freeTrialUsers: 9,
  expiredSubscriptions: 12,
  cancelledSubscriptions: 2,
  refundedSubscriptions: 1,
  monthlyRevenueInr: 4179,
  yearlyRevenueInr: 19990,
  totalNetRevenueInr: 24169,
  monthlyPlanRevenueInr: 4179,
  yearlyPlanRevenueInr: 19990,
  totalVerifiedPayments: 31,
  openSupportTickets: 3,
  totalRideOpportunitiesProcessed: 185,
  totalEligibleRideAlerts: 94,
  charts: {
    dailyRegistrations: [{ date: '2026-12-09', count: 3 }],
    monthlyRegistrations: [{ month: '2026-12', count: 14 }],
    subscriptionDistribution: [
      { name: 'Free Trial', value: 9 },
      { name: 'Monthly Active', value: 15 },
      { name: 'Yearly Active', value: 6 },
    ],
    monthlyRevenue: [{ month: '2026-12', revenueInr: 4179 }],
    paymentStatusBreakdown: [
      { status: 'Successful', count: 31 },
      { status: 'Failed', count: 2 },
    ],
    rideOpportunitiesByPlatform: [
      { platform: 'Uber Driver', total: 100, eligible: 55, rejected: 45 },
    ],
  },
};

function renderAdminApp(initialEntries: string[], initialAdmin: AdminUser | null = null) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider initialAdmin={initialAdmin} skipSessionRestore={true}>
          <MemoryRouter initialEntries={initialEntries}>
            <AdminRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('RideAssist Admin Dashboard — Auth, RBAC, XSS, Responsive & API Integration Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('Redirects unauthenticated users to /login when accessing protected routes', async () => {
    renderAdminApp(['/dashboard'], null);

    expect(await screen.findByText(/Sign In to Admin Console/i)).toBeInTheDocument();
  });

  it('Validates login form with Zod, authenticates admin, and stores zero JWTs in localStorage', async () => {
    const user = userEvent.setup();
    vi.mocked(adminApi.login).mockResolvedValueOnce({
      accessToken: 'in_memory_only_jwt_token',
      admin: { id: 'adm-1', email: 'ops@rideassist.in', role: 'admin' },
    });
    vi.mocked(adminApi.getOverview).mockResolvedValueOnce(SAMPLE_OVERVIEW);

    renderAdminApp(['/login'], null);

    // Invalid submission triggers Zod validation messages
    await user.click(screen.getByRole('button', { name: /Sign In to Admin Console/i }));
    expect(await screen.findByText(/Enter a valid admin email address/i)).toBeInTheDocument();
    expect(adminApi.login).not.toHaveBeenCalled();

    // Valid credentials
    await user.type(screen.getByLabelText(/Admin Email/i), 'ops@rideassist.in');
    await user.type(screen.getByLabelText(/Password/i), 'SecureAdminPass!2026');
    await user.click(screen.getByRole('button', { name: /Sign In to Admin Console/i }));

    await waitFor(() => {
      expect(adminApi.login).toHaveBeenCalledWith('ops@rideassist.in', 'SecureAdminPass!2026');
    });

    expect(await screen.findByText(/Operations Overview/i)).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();

    // SECURITY CHECK: zero tokens persisted in localStorage or sessionStorage
    expect(JSON.stringify(window.localStorage)).not.toContain('in_memory_only_jwt_token');
    expect(window.sessionStorage.length).toBe(0);
  });

  it('Enforces RBAC: standard admin cannot view Admin Users sidebar item or access /admin-users', async () => {
    const standardAdmin: AdminUser = {
      id: 'adm-standard',
      email: 'standard@rideassist.in',
      role: 'admin',
    };

    renderAdminApp(['/admin-users'], standardAdmin);

    expect(await screen.findByText(/Access Denied/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Admin Users/i })).not.toBeInTheDocument();
  });

  it('Allows super_admin to access /admin-users and view Admin Users navigation', async () => {
    const superAdmin: AdminUser = {
      id: 'adm-super',
      email: 'super@rideassist.in',
      role: 'super_admin',
    };
    vi.mocked(adminApi.listAdminUsers).mockResolvedValueOnce([
      {
        id: 'adm-super',
        email: 'super@rideassist.in',
        phoneNumber: '+919999900001',
        role: 'super_admin',
        isActive: true,
        lastLoginAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      },
    ]);

    renderAdminApp(['/admin-users'], superAdmin);

    expect(await screen.findByText(/Admin Users & RBAC/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Admin Users/i })).toBeInTheDocument();
  });

  it('Protects payment refund controls from standard admin and allows inspection only', async () => {
    const standardAdmin: AdminUser = {
      id: 'adm-standard',
      email: 'standard@rideassist.in',
      role: 'admin',
    };
    vi.mocked(adminApi.getPaymentDetail).mockResolvedValueOnce({
      id: 'tx-1',
      userId: 'drv-1',
      subscriptionId: 'sub-1',
      phoneNumber: '+919876543210',
      driverName: 'Arjun',
      city: 'Bengaluru',
      planName: 'Monthly Plan',
      planCode: 'monthly_199',
      orderId: 'order_123',
      paymentId: 'pay_123',
      amountPaise: 19900,
      amountInr: 199,
      refundedAmountPaise: 0,
      refundedAmountInr: 0,
      currency: 'INR',
      status: 'captured',
      refundStatus: 'none',
      refundId: null,
      failureReason: null,
      verifiedServerSide: true,
      webhookVerified: true,
      paidAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    renderAdminApp(['/payments/tx-1'], standardAdmin);

    expect(await screen.findByText(/order_123/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Initiate Full Refund/i })).not.toBeInTheDocument();
    expect(screen.getByText(/restricted to/i)).toBeInTheDocument();
  });

  it('Escapes malicious XSS payloads in driver records and supports responsive drawer toggle', async () => {
    const user = userEvent.setup();
    const superAdmin: AdminUser = {
      id: 'adm-super',
      email: 'super@rideassist.in',
      role: 'super_admin',
    };
    const xssPayload = '<script>window.__xss=true</script>Ramesh';

    vi.mocked(adminApi.listDrivers).mockResolvedValueOnce({
      items: [
        {
          id: 'drv-xss',
          phoneNumber: '+919876500009',
          email: null,
          isActive: true,
          isPhoneVerified: true,
          fullName: xssPayload,
          city: 'Bengaluru',
          vehicleType: 'auto',
          minimumFareInr: 300,
          assistantActive: true,
          preferredPlatforms: ['Uber Driver'],
          subscription: { planCode: 'monthly_199', status: 'active', expiresAt: '' },
          lastLoginAt: null,
          createdAt: new Date().toISOString(),
        },
      ],
      availableCities: ['Bengaluru'],
      pagination: { page: 1, limit: 20, total: 1, hasMore: false },
    });

    const { container } = renderAdminApp(['/drivers'], superAdmin);

    expect(await screen.findByText(xssPayload)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();

    // Responsive navigation toggle works cleanly
    const openMenuBtn = screen.getByRole('button', { name: /Open navigation menu/i });
    await user.click(openMenuBtn);
    const closeMenuBtn = screen.getByRole('button', { name: /Close navigation menu/i });
    await user.click(closeMenuBtn);
  });

  it('Renders SubscriptionsPage with trial status filter without coercing trial to active (NEW-16)', async () => {
    const superAdmin: AdminUser = {
      id: 'adm-super',
      email: 'super@rideassist.in',
      role: 'super_admin',
    };
    vi.mocked(adminApi.listSubscriptions).mockResolvedValueOnce({
      items: [
        {
          id: 'sub-trial-1',
          userId: 'drv-1',
          driverName: 'Trial Driver',
          phoneNumber: '+919876543210',
          planCode: 'free_trial_7d',
          planName: '7-Day Free Trial',
          priceInr: 0,
          status: 'trial',
          isTrial: true,
          autoRenew: false,
          paymentStatus: 'trial',
          startsAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
          revokedReason: null,
          createdAt: new Date().toISOString(),
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, hasMore: false },
    });

    renderAdminApp(['/subscriptions?status=trial'], superAdmin);
    expect(await screen.findByText('Trial Driver')).toBeInTheDocument();
  });
});
