'use client';

import { useEffect, useState, useCallback } from 'react';

export type AdminSessionError = 'unauthenticated' | 'unavailable' | null;

export interface AdminSessionState {
  authenticated: boolean;
  isLoading: boolean;
  error: AdminSessionError;
  email: string | null;
  name: string | null;
  role: 'super_admin' | 'university_admin' | null;
  isSuperAdmin: boolean;
  refresh: () => Promise<void>;
}

/** Classify /api/auth/admin-session so a 429, 5xx, or network error is not treated as signed-out. */
export function classifyAdminSessionResponse(
  status: number | null,
  body?: { authenticated?: unknown } | null
): 'authenticated' | 'unauthenticated' | 'unavailable' {
  if (status === null) return 'unavailable';
  if (status === 401 || status === 403) return 'unauthenticated';
  if (status < 200 || status >= 300) return 'unavailable';
  return body && body.authenticated ? 'authenticated' : 'unauthenticated';
}

export function useAdminSession(): AdminSessionState {
  const [authenticated, setAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<AdminSessionError>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [role, setRole] = useState<'super_admin' | 'university_admin' | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/admin-session', {
        credentials: 'include',
        cache: 'no-store',
      });
      let body: {
        authenticated?: unknown;
        email?: string;
        name?: string;
        role?: AdminSessionState['role'];
        isSuperAdmin?: boolean;
      } | null = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      const kind = classifyAdminSessionResponse(res.status, body);
      if (kind === 'unavailable') {
        setError('unavailable');
        return;
      }
      if (kind === 'authenticated' && body) {
        setAuthenticated(true);
        setEmail(body.email || null);
        setName(body.name || body.email || null);
        setRole(body.role || null);
        setIsSuperAdmin(Boolean(body.isSuperAdmin));
        setError(null);
        return;
      }
      setAuthenticated(false);
      setEmail(null);
      setName(null);
      setRole(null);
      setIsSuperAdmin(false);
      setError('unauthenticated');
    } catch {
      setError('unavailable');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return {
    authenticated,
    isLoading,
    error,
    email,
    name,
    role,
    isSuperAdmin,
    refresh,
  };
}
