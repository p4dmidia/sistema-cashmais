import { useEffect, useState } from 'react';
import { authenticatedFetch } from '@/react-app/lib/authFetch';

export interface AuthUser {
  id: number;
  email?: string;
  full_name?: string;
  avatar_url?: string;
  cpf?: string;
  phone?: string;
  referral_code?: string;
  profile?: {
    role: string;
  };
}

export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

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

      // Em rotas /admin verifica admin primeiro; nas demais verifica participante primeiro
      if (isAdminRoute && adminToken) {
        const response = await authenticatedFetch('/api/admin/me');
        if (response.ok) {
          const data = await response.json();
          setUser({ ...data.admin, profile: { role: 'admin' } });
          setLoading(false);
          return;
        }
        if (response.status === 401) {
          localStorage.removeItem('admin_token');
        }
      }

      if (affToken) {
        const response = await authenticatedFetch('/api/affiliate/me');
        if (response.ok) {
          const data = await response.json();
          setUser({ ...data, profile: { role: 'affiliate' } });
          setLoading(false);
          return;
        }
        if (response.status === 401) {
          localStorage.removeItem('affiliate_token');
          localStorage.removeItem('affiliate_user');
        }
      }

      if (!isAdminRoute && adminToken) {
        const response = await authenticatedFetch('/api/admin/me');
        if (response.ok) {
          const data = await response.json();
          setUser({ ...data.admin, profile: { role: 'admin' } });
          setLoading(false);
          return;
        }
        if (response.status === 401) {
          localStorage.removeItem('admin_token');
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
