import { useEffect, useState } from 'react';
import { authenticatedFetch } from '@/react-app/lib/authFetch';
import { supabase } from '@/react-app/lib/supabase';
import type { AdminPermissionsMap } from '@/react-app/lib/organoAdminPermissions';

export interface AuthUser {
  id: number;
  email?: string;
  full_name?: string;
  avatar_url?: string;
  cpf?: string;
  phone?: string;
  referral_code?: string;
  username?: string;
  is_super_admin?: boolean;
  permissions?: AdminPermissionsMap | null;
  profile?: {
    role: string;
  };
}

// ======================= SHARED IN-MEMORY SESSION CACHE =======================
// Keyed strictly by token so account switches or logouts never serve stale sessions.
const SESSION_FRESH_MS = 2 * 60 * 1000; // 2 min before silent background revalidation

let cachedAdmin: { token: string; user: AuthUser; fetchedAt: number } | null = null;
let cachedAffiliate: { token: string; user: AuthUser; fetchedAt: number } | null = null;
let inFlightAdmin: { token: string; promise: Promise<AuthUser | null> } | null = null;
let inFlightAffiliate: { token: string; promise: Promise<AuthUser | null> } | null = null;

export function clearAuthCache() {
  cachedAdmin = null;
  cachedAffiliate = null;
  inFlightAdmin = null;
  inFlightAffiliate = null;
}

export function getCachedAdminUser(): AuthUser | null {
  const token = localStorage.getItem('admin_token');
  if (!token || !cachedAdmin || cachedAdmin.token !== token) return null;
  return cachedAdmin.user;
}

export function getCachedAffiliateUser(): AuthUser | null {
  const token = localStorage.getItem('affiliate_token');
  if (!token || !cachedAffiliate || cachedAffiliate.token !== token) return null;
  return cachedAffiliate.user;
}

export async function verifyAdminSession(forceRefresh = false): Promise<AuthUser | null> {
  const token = localStorage.getItem('admin_token');
  if (!token) {
    cachedAdmin = null;
    return null;
  }

  if (
    !forceRefresh &&
    cachedAdmin &&
    cachedAdmin.token === token &&
    Date.now() - cachedAdmin.fetchedAt < SESSION_FRESH_MS
  ) {
    return cachedAdmin.user;
  }

  if (inFlightAdmin && inFlightAdmin.token === token) {
    return inFlightAdmin.promise;
  }

  const promise = (async (): Promise<AuthUser | null> => {
    try {
      // Caminho rápido e com permissões: RPC direta no Supabase (~30ms)
      const { data: rpcAdmin, error: rpcErr } = await supabase.rpc('organo_admin_get_my_permissions', {
        p_session_token: token,
      });

      if (!rpcErr && rpcAdmin && (rpcAdmin as any).id) {
        const a = rpcAdmin as any;
        const adminUser: AuthUser = {
          id: Number(a.id),
          username: a.username,
          email: a.email,
          full_name: a.full_name,
          is_super_admin: Boolean(a.is_super_admin),
          permissions: a.permissions ?? null,
          profile: { role: 'admin' },
        };
        cachedAdmin = { token, user: adminUser, fetchedAt: Date.now() };
        return adminUser;
      }

      if (rpcErr && /inválida|expirada|ausente/i.test(rpcErr.message || '')) {
        localStorage.removeItem('admin_token');
        cachedAdmin = null;
        return null;
      }

      // Fallback automático para /api/admin/me caso a migration ainda não tenha sido aplicada
      const response = await authenticatedFetch('/api/admin/me');
      if (response.ok) {
        const data = await response.json();
        const adminUser: AuthUser = { ...data.admin, profile: { role: 'admin' } };
        cachedAdmin = { token, user: adminUser, fetchedAt: Date.now() };
        return adminUser;
      }
      if (response.status === 401) {
        localStorage.removeItem('admin_token');
        cachedAdmin = null;
      }
      return null;
    } catch (err) {
      console.error('Admin auth check error:', err);
      return cachedAdmin && cachedAdmin.token === token ? cachedAdmin.user : null;
    } finally {
      if (inFlightAdmin?.token === token) inFlightAdmin = null;
    }
  })();

  inFlightAdmin = { token, promise };
  return promise;
}

export async function verifyAffiliateSession(forceRefresh = false): Promise<AuthUser | null> {
  const token = localStorage.getItem('affiliate_token');
  if (!token) {
    cachedAffiliate = null;
    return null;
  }

  if (
    !forceRefresh &&
    cachedAffiliate &&
    cachedAffiliate.token === token &&
    Date.now() - cachedAffiliate.fetchedAt < SESSION_FRESH_MS
  ) {
    return cachedAffiliate.user;
  }

  if (inFlightAffiliate && inFlightAffiliate.token === token) {
    return inFlightAffiliate.promise;
  }

  const promise = (async (): Promise<AuthUser | null> => {
    try {
      const response = await authenticatedFetch('/api/affiliate/me');
      if (response.ok) {
        const data = await response.json();
        const affUser: AuthUser = { ...data, profile: { role: 'affiliate' } };
        cachedAffiliate = { token, user: affUser, fetchedAt: Date.now() };
        return affUser;
      }
      if (response.status === 401) {
        localStorage.removeItem('affiliate_token');
        localStorage.removeItem('affiliate_user');
        cachedAffiliate = null;
      }
      return null;
    } catch (err) {
      console.error('Affiliate auth check error:', err);
      return cachedAffiliate && cachedAffiliate.token === token ? cachedAffiliate.user : null;
    } finally {
      if (inFlightAffiliate?.token === token) inFlightAffiliate = null;
    }
  })();

  inFlightAffiliate = { token, promise };
  return promise;
}

function getInitialCachedUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const isAdminRoute = window.location.pathname.startsWith('/admin');
  if (isAdminRoute) {
    return getCachedAdminUser() || getCachedAffiliateUser();
  }
  return getCachedAffiliateUser() || getCachedAdminUser();
}

export function useAuth() {
  const initialUser = getInitialCachedUser();
  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [loading, setLoading] = useState<boolean>(() => {
    if (initialUser) return false;
    if (typeof window === 'undefined') return true;
    const hasAnyToken = Boolean(
      localStorage.getItem('admin_token') || localStorage.getItem('affiliate_token')
    );
    return hasAnyToken;
  });

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    try {
      // Limpa tokens legados obsoletos do CashMais (Empresa / Caixa não existem no Organo Conecta)
      if (localStorage.getItem('company_token')) localStorage.removeItem('company_token');
      if (localStorage.getItem('cashier_token')) localStorage.removeItem('cashier_token');

      const isAdminRoute = window.location.pathname.startsWith('/admin');
      const adminToken = localStorage.getItem('admin_token');
      const affToken = localStorage.getItem('affiliate_token');

      if (!adminToken && !affToken) {
        setUser(null);
        setLoading(false);
        return;
      }

      // Em rotas /admin verifica admin primeiro; nas demais verifica participante primeiro
      if (isAdminRoute && adminToken) {
        const adminUser = await verifyAdminSession();
        if (adminUser) {
          setUser(adminUser);
          setLoading(false);
          return;
        }
      }

      if (affToken) {
        const affUser = await verifyAffiliateSession();
        if (affUser) {
          setUser(affUser);
          setLoading(false);
          return;
        }
      }

      if (!isAdminRoute && adminToken) {
        const adminUser = await verifyAdminSession();
        if (adminUser) {
          setUser(adminUser);
          setLoading(false);
          return;
        }
      }

      setUser(null);
    } catch (error) {
      console.error('Auth check error:', error);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    const role = user?.profile?.role;
    try {
      const endpoint = role === 'admin' ? '/api/admin/logout' : '/api/affiliate/logout';
      await authenticatedFetch(endpoint, { method: 'POST' });
    } catch {}
    localStorage.removeItem('affiliate_token');
    localStorage.removeItem('affiliate_user');
    localStorage.removeItem('admin_token');
    localStorage.removeItem('company_token');
    localStorage.removeItem('cashier_token');
    clearAuthCache();
    setUser(null);

    window.location.href = role === 'admin' ? '/admin/login' : '/login';
  };

  return { user, loading, logout, checkAuth };
}

export function useAffiliateAuth() {
  return useAuth();
}

export function useCompanyAuth() {
  return useAuth();
}

export function setupAuthInterceptor() {
  if ((window as any).__organoFetchPatched) return;
  (window as any).__organoFetchPatched = true;

  const originalFetch = window.fetch;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url;

    if (url.includes('/api/') && !url.includes('/api/organo/')) {
      const headers = new Headers(init?.headers || {});

      if (!headers.has('Authorization') && !headers.has('x-session-token')) {
        const affiliateToken = localStorage.getItem('affiliate_token');
        const adminToken = localStorage.getItem('admin_token');

        let token: string | null = null;
        if (url.includes('/api/admin')) {
          token = adminToken;
        } else if (url.includes('/api/affiliate')) {
          token = affiliateToken;
        } else {
          token = affiliateToken || adminToken;
        }

        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
          headers.set('x-session-token', token);
        }

        return originalFetch(input, { ...(init || {}), headers });
      }
    }
    return originalFetch(input, init);
  };
}
