import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  LayoutDashboard,
  CreditCard,
  Users,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  PlayCircle,
  ExternalLink,
  Package,
  Image as ImageIcon,
  ShoppingBag,
  CalendarCheck,
  Award,
  ShieldCheck,
} from 'lucide-react';
import OrganoLogo from './OrganoLogo';
import { useAuth } from '@/react-app/hooks/useAuth';
import {
  canAccessAdminScreen,
  getFirstAllowedAdminPath,
  type AdminScreenKey,
} from '@/react-app/lib/organoAdminPermissions';

interface AdminLayoutProps {
  children: React.ReactNode;
  theme?: 'legacy' | 'organo';
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user: adminUser, logout } = useAuth();

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/admin/login');
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setIsLoggingOut(false);
    }
  };

  const allMenuItems: { path: string; icon: any; label: string; key: AdminScreenKey }[] = [
    { path: '/admin/dashboard', icon: LayoutDashboard, label: 'Dashboard', key: 'dashboard' },
    { path: '/admin/pedidos', icon: ShoppingBag, label: 'Pedidos', key: 'orders' },
    { path: '/admin/produtos', icon: Package, label: 'Produtos', key: 'products' },
    { path: '/admin/banners', icon: ImageIcon, label: 'Banners', key: 'banners' },
    { path: '/admin/fechamento', icon: CalendarCheck, label: 'Fechamento Mensal', key: 'closings' },
    { path: '/admin/premiacoes', icon: Award, label: 'Premiações 7★', key: 'awards' },
    { path: '/admin/withdrawals', icon: CreditCard, label: 'Saques PIX', key: 'withdrawals' },
    { path: '/admin/affiliates', icon: Users, label: 'Participantes', key: 'affiliates' },
    { path: '/admin/reports', icon: BarChart3, label: 'Relatórios', key: 'reports' },
    { path: '/admin/settings', icon: Settings, label: 'Regras & Configs', key: 'settings' },
    { path: '/admin/tutoriais', icon: PlayCircle, label: 'Tutoriais', key: 'tutorials' },
    { path: '/admin/usuarios', icon: ShieldCheck, label: 'Usuários Admin', key: 'admin_users' },
  ];

  const menuItems = allMenuItems.filter((item) =>
    adminUser ? canAccessAdminScreen(adminUser, item.key) : true
  );
  const homeAdminPath = getFirstAllowedAdminPath(adminUser);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1A1A1A] flex flex-col">
      <header className="bg-white border-b border-[#E5E5E5] sticky top-0 z-40">
        <div className="w-full px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 text-[#1A1A1A] hover:bg-[#FAF9F6]"
              aria-label="Abrir menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <Link to={homeAdminPath} className="flex items-center gap-3">
              <OrganoLogo variant="horizontal" />
              <span className="hidden sm:inline-block text-[10px] uppercase tracking-[0.18em] px-2 py-0.5 bg-[#1F361D]/10 text-[#1F361D] font-semibold">
                Admin
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-4">
            <Link
              to="/"
              className="text-xs font-medium text-[#767676] hover:text-[#1F361D] inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Ver Loja</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="text-xs font-medium text-[#767676] hover:text-red-600 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">{isLoggingOut ? 'Saindo...' : 'Sair'}</span>
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden bg-white border-t border-[#E5E5E5] px-4 py-3 space-y-1">
            {menuItems.map((item) => {
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#1F361D] text-white'
                      : 'text-[#4A4A4A] hover:bg-[#FAF9F6] hover:text-[#1A1A1A]'
                  }`}
                >
                  <item.icon className="mr-3 h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        )}
      </header>

      <div className="flex flex-1">
        <aside className="hidden lg:flex w-60 bg-white border-r border-[#E5E5E5] flex-col shrink-0">
          <nav className="flex-1 p-4 space-y-1">
            {menuItems.map((item) => {
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`flex items-center px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#1F361D] text-white'
                      : 'text-[#4A4A4A] hover:bg-[#FAF9F6] hover:text-[#1A1A1A]'
                  }`}
                >
                  <item.icon
                    className={`mr-3 h-4 w-4 ${isActive ? 'text-white' : 'text-[#767676]'}`}
                  />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[#E5E5E5] p-4">
            <div className="text-xs text-[#767676] mb-3">
              <p className="font-semibold text-[#1A1A1A] truncate">
                {adminUser?.full_name || 'Administrador'}
              </p>
              <p className="truncate">{adminUser?.username ? `@${adminUser.username}` : 'Organo Conecta'}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="flex w-full items-center px-3 py-2 text-xs font-medium text-[#767676] hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
            >
              <LogOut className="mr-2.5 h-4 w-4" />
              {isLoggingOut ? 'Saindo...' : 'Encerrar sessão'}
            </button>
          </div>
        </aside>

        <main className="flex-1 p-4 sm:p-8 max-w-full overflow-x-hidden">{children}</main>
      </div>
    </div>
  );
}
