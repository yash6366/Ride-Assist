import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AdminRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { adminApi } from '../services/adminApi';

vi.mock('../services/adminApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/adminApi')>();
  return {
    ...actual,
    adminApi: { ...actual.adminApi, logout: vi.fn(), getOverview: vi.fn(() => new Promise(() => undefined)) },
  };
});

/** Final-audit regression: Logout used to do nothing once the 15-minute access token had expired. */
describe('admin logout', () => {
  it('always clears the local session, even when the server logout call fails', async () => {
    vi.mocked(adminApi.logout).mockRejectedValueOnce(new Error('401 expired access token'));
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider initialAdmin={{ id: 'a1', email: 'ops@rideassist.in', role: 'admin' }} skipSessionRestore>
            <MemoryRouter initialEntries={['/dashboard']}>
              <AdminRoutes />
            </MemoryRouter>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    );
    const buttons = await screen.findAllByRole('button', { name: /Logout/i });
    await user.click(buttons[0]).catch(() => undefined);
    expect(await screen.findByText(/Sign In to Admin Console/i)).toBeInTheDocument();
    expect(adminApi.logout).toHaveBeenCalledTimes(1);
  });
});
