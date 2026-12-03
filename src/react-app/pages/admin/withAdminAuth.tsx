import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { getCachedAdminUser, verifyAdminSession, type AuthUser } from '@/react-app/hooks/useAuth';
import {
  canAccessAdminScreen,
  countEnabledAdminScreens,
  getFirstAllowedAdminPath,
  getScreenKeyByPath,
} from '@/react-app/lib/organoAdminPermissions';

interface WithAdminAuthProps {
  children: React.ReactNode;
}

export default function WithAdminAuth({ children }: WithAdminAuthProps) {
  const cached = getCachedAdminUser();
  const [adminUser, setAdminUser] = useState<AuthUser | null>(cached);
  const [isLoading, setIsLoading] = useState<boolean>(() => !cached);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(cached));
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let mounted = true;

    const checkAuth = async () => {
      const adminToken = localStorage.getItem('admin_token') || '';
      if (!adminToken) {
        if (mounted) {
          setAdminUser(null);
          setIsAuthenticated(false);
          setIsLoading(false);
          navigate('/admin/login');
        }
        return;
      }

      const resolved = await verifyAdminSession();
      if (!mounted) return;

      if (resolved) {
        setAdminUser(resolved);
        setIsAuthenticated(true);
        setIsLoading(false);
      } else {
        setAdminUser(null);
        setIsAuthenticated(false);
        setIsLoading(false);
        navigate('/admin/login');
      }
    };

    checkAuth();

    return () => {
      mounted = false;
    };
  }, [navigate]);

  // Redireciona automaticamente se o usuário tentar abrir uma tela para a qual não tem permissão
  useEffect(() => {
    if (isLoading || !isAuthenticated || !adminUser) return;
    const screenKey = getScreenKeyByPath(location.pathname);
    if (!screenKey) return;

    if (!canAccessAdminScreen(adminUser, screenKey)) {
      const enabledCount = countEnabledAdminScreens(adminUser);
      if (enabledCount > 0) {
        const target = getFirstAllowedAdminPath(adminUser);
        if (target !== location.pathname) {
          navigate(target, { replace: true });
        }
      }
    }
  }, [isLoading, isAuthenticated, adminUser, location.pathname, navigate]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-[#1F361D] border-t-transparent"></div>
      </div>
    );
  }

  if (!isAuthenticated || !adminUser) {
    return null;
  }

  const currentScreen = getScreenKeyByPath(location.pathname);
  if (currentScreen && !canAccessAdminScreen(adminUser, currentScreen)) {
    const enabledCount = countEnabledAdminScreens(adminUser);
    if (enabledCount > 0) {
      return null;
    }
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
        <div className="bg-white border border-[#E5E5E5] p-8 max-w-md w-full text-center space-y-4">
          <h1 className="text-lg font-semibold text-[#1A1A1A]">Acesso não liberado</h1>
          <p className="text-sm text-[#767676]">
            Nenhuma tela foi habilitada para este usuário. Solicite ao administrador principal a liberação das permissões.
          </p>
          <button
            type="button"
            onClick={() => {
              localStorage.removeItem('admin_token');
              window.location.href = '/admin/login';
            }}
            className="organo-btn-primary px-6 py-2.5 text-xs uppercase tracking-wider"
          >
            Voltar ao Login
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
