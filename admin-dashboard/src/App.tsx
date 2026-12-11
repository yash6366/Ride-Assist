import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ProtectedRoute, RoleRoute } from './components/RouteGuards';
import { AdminLayout } from './layouts/AdminLayout';
import { LoginPage } from './pages/LoginPage';
import { UnauthorizedPage } from './pages/UnauthorizedPage';
import { DashboardOverviewPage } from './pages/DashboardOverviewPage';
import { DriversPage } from './pages/DriversPage';
import { DriverDetailPage } from './pages/DriverDetailPage';
import { SubscriptionsPage } from './pages/SubscriptionsPage';
import { CouponsPage } from './pages/CouponsPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { PaymentDetailPage } from './pages/PaymentDetailPage';
import { RideActivityPage } from './pages/RideActivityPage';
import { PlatformsPage } from './pages/PlatformsPage';
import { SupportTicketsPage } from './pages/SupportTicketsPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { SettingsPage } from './pages/SettingsPage';

export const AdminRoutes: React.FC = () => (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route element={<ProtectedRoute />}>
      <Route element={<AdminLayout />}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardOverviewPage />} />
        <Route path="/drivers" element={<DriversPage />} />
        <Route path="/drivers/:userId" element={<DriverDetailPage />} />
        <Route path="/subscriptions" element={<SubscriptionsPage />} />
        <Route path="/coupons" element={<CouponsPage />} />
        <Route path="/payments" element={<PaymentsPage />} />
        <Route path="/payments/:transactionId" element={<PaymentDetailPage />} />
        <Route path="/ride-activity" element={<RideActivityPage />} />
        <Route path="/platforms" element={<PlatformsPage />} />
        <Route path="/support-tickets" element={<SupportTicketsPage />} />
        <Route
          path="/admin-users"
          element={
            <RoleRoute allowedRoles={['super_admin']}>
              <AdminUsersPage />
            </RoleRoute>
          }
        />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/dashboard" replace />} />
  </Routes>
);

export const App: React.FC = () => (
  <ThemeProvider>
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <AdminRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  </ThemeProvider>
);

export default App;
