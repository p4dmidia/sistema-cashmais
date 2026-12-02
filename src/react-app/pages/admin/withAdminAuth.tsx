import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getCachedAdminUser, verifyAdminSession } from '@/react-app/hooks/useAuth';

interface WithAdminAuthProps {
  children: React.ReactNode;
}

export default function WithAdminAuth({ children }: WithAdminAuthProps) {
  const cached = getCachedAdminUser();
  const [isLoading, setIsLoading] = useState<boolean>(() => !cached);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(cached));
  const navigate = useNavigate();

  useEffect(() => {
    let mounted = true;

    const checkAuth = async () => {
      const adminToken = localStorage.getItem('admin_token') || '';
      if (!adminToken) {
        if (mounted) {
          setIsAuthenticated(false);
          setIsLoading(false);
          navigate('/admin/login');
        }
        return;
      }

      const adminUser = await verifyAdminSession();
      if (!mounted) return;

      if (adminUser) {
        setIsAuthenticated(true);
        setIsLoading(false);
      } else {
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

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-[#1F361D] border-t-transparent"></div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return <>{children}</>;
}
