import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { cmsApi } from './api';
import type { AdminUser } from './types';

interface AuthContextValue {
  loading: boolean;
  backendOffline: boolean;
  initialized: boolean;
  authenticated: boolean;
  user: AdminUser | null;
  engine: string | null;
  refreshAuth: () => Promise<void>;
  setAuthenticatedUser: (user: AdminUser | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  loading: true,
  backendOffline: false,
  initialized: false,
  authenticated: false,
  user: null,
  engine: null,
  refreshAuth: async () => {},
  setAuthenticatedUser: () => {},
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [backendOffline, setBackendOffline] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState<AdminUser | null>(null);
  const [engine, setEngine] = useState<string | null>(null);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await cmsApi.getAuthStatus();
      setBackendOffline(false);
      setInitialized(status.initialized);
      setUser(status.authenticated ? status.user : null);
      setEngine(status.engine ?? null);
    } catch {
      setBackendOffline(true);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const setAuthenticatedUser = useCallback((nextUser: AdminUser | null) => {
    setUser(nextUser);
    if (nextUser) {
      setInitialized(true);
      setBackendOffline(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await cmsApi.logout();
    } catch {
      // ignore
    }
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      backendOffline,
      initialized,
      authenticated: Boolean(user),
      user,
      engine,
      refreshAuth,
      setAuthenticatedUser,
      logout,
    }),
    [backendOffline, engine, initialized, loading, logout, refreshAuth, setAuthenticatedUser, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  return useContext(AuthContext);
}
