import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { api, setAccessToken } from '../services/api';
import type { ApiError } from '../services/api';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'super_admin' | 'admin' | 'member' | 'editor';
  must_change_password?: boolean;
}

export const OBFUSCATED_ADMIN_PATH = '';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password?: string, totp?: string) => Promise<User>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const isHydratingRef = useRef<boolean>(true);

  // Purge any legacy localStorage tokens on mount & hydrate session from server via HttpOnly cookie
  useEffect(() => {
    try {
      localStorage.removeItem('wenclims_admin_user');
      localStorage.removeItem('wenclims_admin_token');
    } catch {
      // Ignore storage access errors in restricted browsing modes
    }

    let cancelled = false;
    isHydratingRef.current = true;

    api
      .getMe()
      .then((res) => {
        if (!cancelled) {
          setUser(res?.user ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAccessToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          isHydratingRef.current = false;
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Listen for token expiry events dispatched by the API client
  useEffect(() => {
    const handleSessionExpired = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setAccessToken(null);
      setUser(null);

      // Avoid full-page reload loops during initial hydration or when already on /login
      const normalizedPath = window.location.pathname.replace(/\/+$/, '');
      if (!isHydratingRef.current && !normalizedPath.endsWith('/login')) {
        window.location.replace('/admin/login');
        console.warn('Session expired:', detail?.message);
      }
    };
    window.addEventListener('sessionExpired', handleSessionExpired);
    return () => window.removeEventListener('sessionExpired', handleSessionExpired);
  }, []);

  const login = async (email: string, password?: string, totp?: string): Promise<User> => {
    if (!email || !password) {
      throw new Error('Please enter both email and password.');
    }

    try {
      const response = await api.login({
        email,
        password,
        ...(totp ? { totp: totp.trim() } : {}),
      });
      setAccessToken(response.token || null);
      const nextUser: User = {
        ...response.user,
        must_change_password: Boolean(response.must_change_password ?? response.user?.must_change_password),
      };
      setUser(nextUser);
      return nextUser;
    } catch (err: unknown) {
      setAccessToken(null);
      setUser(null);
      const apiErr = err as ApiError;
      if (apiErr?.requires_2fa) {
        throw apiErr;
      }
      throw new Error(apiErr?.message || 'Invalid email or password.');
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network error on logout
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: !!user,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
