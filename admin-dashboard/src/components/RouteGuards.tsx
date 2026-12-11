import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import type { AdminRole } from '../types/admin';

export const ProtectedRoute: React.FC = () => {
  const { isAuthenticated, isBootstrapping } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-navy-950">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-navy-200 border-t-blue-600" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Verifying admin session...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <Outlet />;
};

export const RoleRoute: React.FC<{ allowedRoles: AdminRole[]; children?: React.ReactNode }> = ({
  allowedRoles,
  children,
}) => {
  const { admin } = useAuth();

  if (!admin || !allowedRoles.includes(admin.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};
