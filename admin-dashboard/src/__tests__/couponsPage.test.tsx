import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CouponsPage } from '../pages/CouponsPage';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { adminApi } from '../services/adminApi';

let mockIsSuperAdmin = true;

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    admin: {
      id: 'adm-1',
      email: 'super@rideassist.in',
      role: mockIsSuperAdmin ? 'super_admin' : 'admin',
    },
    isSuperAdmin: mockIsSuperAdmin,
  }),
}));

function renderCouponsPage() {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <MemoryRouter>
          <CouponsPage />
        </MemoryRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Admin Dashboard — Subscription Coupons Page', () => {
  beforeEach(() => {
    mockIsSuperAdmin = true;
    vi.restoreAllMocks();
  });

  it('Lists coupons, filters by status, copies coupon to clipboard, and revokes unused coupon', async () => {
    const listSpy = vi.spyOn(adminApi, 'listCoupons').mockResolvedValue({
      items: [
        {
          id: 'cpn-1',
          couponCode: '583921',
          maskedCode: '••••21',
          canReveal: true,
          paymentTransactionId: 'tx-1',
          razorpayOrderId: 'order_web_1',
          razorpayPaymentId: 'pay_web_1',
          amountPaise: 19900,
          amountInr: 199,
          planCode: 'monthly_199',
          planName: 'Monthly Pro',
          billingCycle: 'monthly',
          status: 'ACTIVE',
          createdAt: '2026-12-10T10:00:00.000Z',
          expiresAt: '2026-12-11T10:00:00.000Z',
          customerName: 'Asha Buyer',
          customerEmail: 'asha@example.com',
          customerPhone: '+919988776655',
          redeemedAt: null,
          redeemedByUserId: null,
          redeemedByName: null,
          redeemedByPhone: null,
          revokedAt: null,
          revocationReason: null,
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, hasMore: false },
    });

    const revealSpy = vi
      .spyOn(adminApi, 'revealCouponCode')
      .mockResolvedValue({ couponId: 'cpn-1', couponCode: '583921' });
    const revokeSpy = vi
      .spyOn(adminApi, 'revokeCoupon')
      .mockResolvedValue({ couponId: 'cpn-1', status: 'REVOKED', revocationReason: 'Fraud' });

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: writeTextMock } });

    renderCouponsPage();

    await waitFor(() => {
      expect(screen.getByText('583921')).toBeInTheDocument();
    });
    expect(screen.getByText('Monthly Pro')).toBeInTheDocument();
    // Buyer captured at website checkout is visible before redemption
    expect(screen.getByText('Asha Buyer')).toBeInTheDocument();
    expect(screen.getByText('asha@example.com')).toHaveAttribute('href', 'mailto:asha@example.com');
    expect(screen.getByText('+919988776655')).toBeInTheDocument();
    expect(screen.getByText('Not redeemed')).toBeInTheDocument();

    // Copy coupon
    fireEvent.click(screen.getByText('Copy Coupon'));
    await waitFor(() => {
      expect(revealSpy).toHaveBeenCalledWith('cpn-1');
      expect(writeTextMock).toHaveBeenCalledWith('583921');
      expect(screen.getByText('Coupon copied successfully.')).toBeInTheDocument();
    });

    // Filter by status
    fireEvent.change(screen.getByLabelText('Filter by coupon status'), {
      target: { value: 'REDEEMED' },
    });
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'REDEEMED' }));
    });

    // Revoke unused coupon
    fireEvent.click(screen.getByText('Revoke'));
    const reasonBox = screen.getByPlaceholderText('Enter revocation reason...');
    fireEvent.change(reasonBox, { target: { value: 'Duplicate payment' } });
    fireEvent.click(screen.getByText('Confirm Revoke'));

    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith('cpn-1', 'Duplicate payment');
    });
  });

  it('Hides Copy Coupon and Revoke actions for non-super-admin', async () => {
    mockIsSuperAdmin = false;
    vi.spyOn(adminApi, 'listCoupons').mockResolvedValue({
      items: [
        {
          id: 'cpn-2',
          couponCode: '••••47',
          maskedCode: '••••47',
          canReveal: false,
          paymentTransactionId: 'tx-2',
          razorpayOrderId: 'order_web_2',
          razorpayPaymentId: 'pay_web_2',
          amountPaise: 199900,
          amountInr: 1999,
          planCode: 'yearly_1999',
          planName: 'Yearly Pro',
          billingCycle: 'yearly',
          status: 'ACTIVE',
          createdAt: '2026-12-10T10:00:00.000Z',
          expiresAt: '2026-12-11T10:00:00.000Z',
          customerName: 'Asha Buyer',
          customerEmail: 'asha@example.com',
          customerPhone: '+919988776655',
          redeemedAt: null,
          redeemedByUserId: null,
          redeemedByName: null,
          redeemedByPhone: null,
          revokedAt: null,
          revocationReason: null,
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, hasMore: false },
    });

    renderCouponsPage();

    await waitFor(() => {
      expect(screen.getByText('••••47')).toBeInTheDocument();
    });
    expect(screen.queryByText('Copy Coupon')).not.toBeInTheDocument();
    expect(screen.queryByText('Revoke')).not.toBeInTheDocument();
  });
});
