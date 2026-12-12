import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  adminApi,
  registerUnauthorizedHandler,
  setAccessToken,
} from '../services/adminApi';
import type { AdminRole, AdminUser } from '../types/admin';

interface AuthContextValue {
  admin: AdminUser | null;
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasRole: (...roles: AdminRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

interface AuthProviderProps {
  children: React.ReactNode;
  initialAdmin?: AdminUser | null;
  skipSessionRestore?: boolean;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({
  children,
  initialAdmin = null,
  skipSessionRestore = false,
}) => {
  const [admin, setAdmin] = useState<AdminUser | null>(initialAdmin);
  const [isBootstrapping, setIsBootstrapping] = useState(!skipSessionRestore && !initialAdmin);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const handleForcedLogout = useCallback(() => {
    setAccessToken(null);
    setAdmin(null);
    setSessionNotice('Your admin session expired or was revoked. Please sign in again.');
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(handleForcedLogout);
    return () => registerUnauthorizedHandler(null);
  }, [handleForcedLogout]);

  useEffect(() => {
    if (skipSessionRestore || initialAdmin) {
      setIsBootstrapping(false);
      return;
    }

    let cancelled = false;
    adminApi
      .restoreSession()
      .then((restored) => {
        if (!cancelled && restored) {
          setAdmin(restored);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAdmin(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsBootstrapping(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [initialAdmin, skipSessionRestore]);

  const login = useCallback(async (email: string, password: string) => {
    setSessionNotice(null);
    const result = await adminApi.login(email, password);
    setAdmin(result.admin);
  }, []);

  const logout = useCallback(async () => {
    try {
      await adminApi.logout();
    } catch {
      // Server revocation failed (offline / expired token); local sign-out must still complete.
    } finally {
      setAdmin(null);
      setSessionNotice(null);
    }
  }, []);

  const hasRole = useCallback(
    (...roles: AdminRole[]) => {
      if (!admin) return false;
      return roles.includes(admin.role);
    },
    [admin]
  );

  return (
    <AuthContext.Provider
      value={{
        admin,
        isBootstrapping,
        isAuthenticated: Boolean(admin),
        isSuperAdmin: admin?.role === 'super_admin',
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        login,
        logout,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
