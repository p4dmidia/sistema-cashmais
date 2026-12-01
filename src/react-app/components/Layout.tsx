import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router';
import {
  LayoutDashboard,
  Users,
  Receipt,
  DollarSign,
  Award,
  ShoppingBag,
  PlayCircle,
  User,
  LogOut,
  Menu,
  X,
  Store,
} from 'lucide-react';
import { type CashMaisUser } from '@/shared/types';
import { useAuth } from '@/react-app/hooks/useAuth';
import OrganoLogo from '@/react-app/components/OrganoLogo';

interface LayoutProps {
  children: React.ReactNode;
  user?: CashMaisUser | null;
  fullWidth?: boolean;
}

/**
 * Shell oficial do Escritório Virtual Organo Conecta (identidade clara minimalista).
 */
export default function Layout({ children, user, fullWidth = false }: LayoutProps) {
  const { user: authUser, logout: authLogout } = useAuth();
  const currentUser = user || authUser;
  const navigate = useNavigate();
  const location = useLocation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const navItems = [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Painel' },
    { to: '/rede', icon: Users, label: 'Minha Rede' },
    { to: '/extrato', icon: Receipt, label: 'Extrato' },
    { to: '/saque', icon: DollarSign, label: 'Saques' },
    { to: '/carreira', icon: Award, label: '7 Estrelas' },
    { to: '/meus-pedidos', icon: ShoppingBag, label: 'Pedidos' },
    { to: '/tutoriais', icon: PlayCircle, label: 'Tutoriais' },
    { to: '/perfil', icon: User, label: 'Perfil' },
  ];

  const handleLogout = async () => {
    const isAdmin = currentUser?.profile?.role === 'admin';
    await authLogout();
    navigate(isAdmin ? '/admin/login' : '/login');
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1A1A1A] flex flex-col">
      <header className="bg-white border-b border-[#E5E5E5] sticky top-0 z-40">
        <div
          className={`${
            fullWidth ? 'w-full px-4 sm:px-6 lg:px-8' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'
          }`}
        >
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsMenuOpen((v) => !v)}
                className="lg:hidden p-2 -ml-2 text-[#1A1A1A]"
                aria-label="Menu"
              >
                {isMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
              <Link to="/dashboard" className="flex items-center gap-2.5">
                <OrganoLogo variant="horizontal" />
                <span className="hidden sm:inline-block text-[10px] uppercase tracking-[0.16em] px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] text-[#6F8241] font-semibold">
                  Escritório
                </span>
              </Link>
            </div>

            {/* Navegação Desktop */}
            {currentUser && (
              <nav className="hidden lg:flex items-center gap-1">
                {navItems.map((item) => {
                  const active = location.pathname === item.to;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={`px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'text-[#1F361D] bg-[#1F361D]/8 border-b-2 border-[#1F361D]'
                          : 'text-[#555555] hover:text-[#1A1A1A]'
                      }`}
                    >
                      <item.icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            )}

            {/* Ações Direita */}
            <div className="flex items-center gap-3">
              <Link
                to="/produtos"
                className="text-xs font-medium text-[#1F361D] hover:underline inline-flex items-center gap-1.5"
              >
                <Store className="w-4 h-4" />
                <span className="hidden sm:inline">Loja</span>
              </Link>
              {currentUser && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs text-[#767676] hover:text-red-600 inline-flex items-center gap-1.5 pl-2 border-l border-[#E5E5E5]"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Sair</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Menu Mobile */}
        {isMenuOpen && currentUser && (
          <div className="lg:hidden bg-white border-t border-[#E5E5E5] px-4 py-3 space-y-1">
            {navItems.map((item) => {
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsMenuOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 text-sm ${
                    active
                      ? 'bg-[#1F361D] text-white font-medium'
                      : 'text-[#333333] hover:bg-[#FAF9F6]'
                  }`}
                >
                  <item.icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                handleLogout();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-red-600 border-t border-[#EFEFEF] mt-2 pt-3"
            >
              <LogOut className="w-4 h-4" />
              <span>Encerrar sessão</span>
            </button>
          </div>
        )}
      </header>

      <main
        className={`flex-1 py-8 ${
          fullWidth ? 'w-full px-4 sm:px-6 lg:px-8' : 'max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8'
        }`}
      >
        {children}
      </main>
    </div>
  );
}
