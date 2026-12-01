import React, { useEffect, useState, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router';
import {
  Search,
  User,
  ShoppingCart,
  Menu,
  X,
  LogOut,
  LayoutDashboard,
  Users,
  ShoppingBag,
  Shield,
  HelpCircle,
} from 'lucide-react';
import OrganoLogo from '@/react-app/components/OrganoLogo';
import { useAuth } from '@/react-app/hooks/useAuth';
import { fetchOrganoMlmConfig, type OrganoMlmSettings } from '@/react-app/lib/organoRules';
import { fetchOrganoCart, subscribeCartUpdates } from '@/react-app/lib/organoCart';

interface StoreLayoutProps {
  children: React.ReactNode;
  cartCount?: number;
  onCartClick?: () => void;
}

function getCookieValue(name: string): string | null {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

function setCookieValue(name: string, value: string, days = 30) {
  const maxAge = days * 24 * 60 * 60;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

export default function StoreLayout({
  children,
  cartCount,
  onCartClick,
}: StoreLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  const [liveCartCount, setLiveCartCount] = useState<number>(cartCount ?? 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountDropdownOpen, setAccountDropdownOpen] = useState(false);
  const [cookieAccepted, setCookieAccepted] = useState(() => getCookieValue('organo_cookies_ok') === '1');
  const [storeSettings, setStoreSettings] = useState<Pick<OrganoMlmSettings, 'site_name' | 'whatsapp_number' | 'support_email'>>({
    site_name: 'Organo Conecta',
    whatsapp_number: '',
    support_email: '',
  });

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Captura automática de ?ref=CODIGO em qualquer rota do e-commerce (salvo em cookie de 30 dias)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const ref = params.get('ref');
    if (ref && ref.trim()) {
      setCookieValue('organo_ref', ref.trim().toUpperCase(), 30);
    }
    const q = params.get('q');
    if (location.pathname === '/produtos' && q !== null) {
      setSearchQuery(q);
    }
  }, [location.search, location.pathname]);

  // Carrega contador real do carrinho no Supabase e escuta atualizações em tempo real
  useEffect(() => {
    let active = true;
    fetchOrganoCart()
      .then((c) => {
        if (active) setLiveCartCount(c.total_count);
      })
      .catch(() => {});
    const unsub = subscribeCartUpdates((c) => setLiveCartCount(c.total_count));
    return () => {
      active = false;
      unsub();
    };
  }, [user]);

  // Carrega WhatsApp e e-mail de suporte configurados no Admin (Supabase)
  useEffect(() => {
    let active = true;
    fetchOrganoMlmConfig()
      .then((cfg) => {
        if (!active) return;
        setStoreSettings({
          site_name: cfg.settings.site_name || 'Organo Conecta',
          whatsapp_number: cfg.settings.whatsapp_number || '',
          support_email: cfg.settings.support_email || '',
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Fecha dropdown de conta ao clicar fora
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setAccountDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/produtos?q=${encodeURIComponent(q)}` : '/produtos');
    setMobileMenuOpen(false);
  };

  const handleAcceptCookies = () => {
    setCookieValue('organo_cookies_ok', '1', 365);
    setCookieAccepted(true);
  };

  const handleCartButtonClick = () => {
    if (onCartClick) {
      onCartClick();
    } else {
      navigate('/carrinho');
    }
  };

  const role = user?.profile?.role;
  const whatsappDigits = (storeSettings.whatsapp_number || '').replace(/\D/g, '');
  const whatsappWithDdi =
    whatsappDigits.length === 10 || whatsappDigits.length === 11
      ? `55${whatsappDigits}`
      : whatsappDigits;
  const whatsappSupportMessage = encodeURIComponent(
    'Olá! Preciso de suporte na plataforma Grupo Organo.'
  );
  const whatsappHref = whatsappWithDdi
    ? `https://wa.me/${whatsappWithDdi}?text=${whatsappSupportMessage}`
    : `https://wa.me/?text=${whatsappSupportMessage}`;

  const navLinks = [
    { to: '/', label: 'Início' },
    { to: '/produtos', label: 'Produtos' },
    { to: '/contato', label: 'Contato' },
  ];

  return (
    <div className="min-h-screen bg-white text-[#1A1A1A] flex flex-col">
      {/* HEADER FIEL AOS PRINTS DO GRUPO ORGANO */}
      <header className="bg-white sticky top-0 z-40">
        {/* Linha 1: Busca (esquerda) | Logo (centro) | Conta + Carrinho (direita) */}
        <div className="border-b border-[#EFEFEF]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 grid grid-cols-3 items-center gap-4">
            {/* Esquerda: Busca Desktop / Menu Mobile */}
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden p-2 -ml-2 text-[#1A1A1A]"
                aria-label="Abrir menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>

              <form
                onSubmit={handleSearchSubmit}
                className="hidden md:flex items-center w-full max-w-[260px] border border-[#BFBFBF] bg-white h-10 px-3 focus-within:border-[#1F361D] transition-colors"
              >
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar"
                  className="w-full text-[13px] text-[#1A1A1A] placeholder-[#8A8A8A] bg-transparent focus:outline-none"
                />
                <button
                  type="submit"
                  className="text-[#1A1A1A] hover:text-[#1F361D] pl-2"
                  aria-label="Buscar produtos"
                >
                  <Search className="w-4 h-4 stroke-[1.6]" />
                </button>
              </form>
            </div>

            {/* Centro: Logo Grupo Organo */}
            <div className="flex justify-center">
              <Link to="/" aria-label="Página inicial Organo Conecta">
                <OrganoLogo variant="header" />
              </Link>
            </div>

            {/* Direita: Conta + Carrinho com contador */}
            <div className="flex items-center justify-end gap-5">
              {/* Ícone Conta / Login */}
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setAccountDropdownOpen((v) => !v)}
                  className="p-1 text-[#1A1A1A] hover:text-[#1F361D] transition-colors flex items-center gap-1.5"
                  aria-label="Minha conta"
                >
                  <User className="w-[22px] h-[22px] stroke-[1.5]" />
                  {user && (
                    <span className="hidden lg:inline text-xs font-medium text-[#1A1A1A] max-w-[100px] truncate">
                      {user.full_name?.split(' ')[0] || 'Conta'}
                    </span>
                  )}
                </button>

                {accountDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white border border-[#E5E5E5] shadow-lg py-1.5 z-50 text-xs">
                    {!user ? (
                      <>
                        <div className="px-4 py-2 border-b border-[#F2F2F2]">
                          <p className="font-semibold text-[#1A1A1A]">Acesse sua conta</p>
                          <p className="text-[11px] text-[#767676]">Área do Participante Organo</p>
                        </div>
                        <Link
                          to="/login"
                          onClick={() => setAccountDropdownOpen(false)}
                          className="block px-4 py-2.5 text-[#1A1A1A] hover:bg-[#FAF9F6] font-medium"
                        >
                          Entrar
                        </Link>
                        <Link
                          to="/cadastro"
                          onClick={() => setAccountDropdownOpen(false)}
                          className="block px-4 py-2.5 text-[#1F361D] hover:bg-[#FAF9F6] font-semibold"
                        >
                          Quero me Cadastrar
                        </Link>
                      </>
                    ) : role === 'admin' ? (
                      <>
                        <div className="px-4 py-2 border-b border-[#F2F2F2]">
                          <p className="font-semibold text-[#1A1A1A]">Administrador</p>
                        </div>
                        <Link
                          to="/admin/dashboard"
                          onClick={() => setAccountDropdownOpen(false)}
                          className="flex items-center gap-2 px-4 py-2.5 text-[#1A1A1A] hover:bg-[#FAF9F6]"
                        >
                          <Shield className="w-3.5 h-3.5 text-[#1F361D]" />
                          <span>Painel Admin</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setAccountDropdownOpen(false);
                            logout();
                          }}
                          className="w-full flex items-center gap-2 px-4 py-2.5 text-red-600 hover:bg-red-50 text-left"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sair</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="px-4 py-2 border-b border-[#F2F2F2]">
                          <p className="font-semibold text-[#1A1A1A] truncate">
                            {user.full_name || user.email}
                          </p>
                          <p className="text-[11px] text-[#6F8241]">Participante Organo Conecta</p>
                        </div>
                        <Link
                          to="/dashboard"
                          onClick={() => setAccountDropdownOpen(false)}
                          className="flex items-center gap-2 px-4 py-2.5 text-[#1A1A1A] hover:bg-[#FAF9F6]"
                        >
                          <LayoutDashboard className="w-3.5 h-3.5 text-[#1F361D]" />
                          <span>Meu Escritório</span>
                        </Link>
                        <Link
                          to="/rede"
                          onClick={() => setAccountDropdownOpen(false)}
                          className="flex items-center gap-2 px-4 py-2.5 text-[#1A1A1A] hover:bg-[#FAF9F6]"
                        >
                          <Users className="w-3.5 h-3.5 text-[#1F361D]" />
                          <span>Minha Rede</span>
                        </Link>
                        <Link
                          to="/meus-pedidos"
                          onClick={() => setAccountDropdownOpen(false)}
                          className="flex items-center gap-2 px-4 py-2.5 text-[#1A1A1A] hover:bg-[#FAF9F6]"
                        >
                          <ShoppingBag className="w-3.5 h-3.5 text-[#1F361D]" />
                          <span>Meus Pedidos</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setAccountDropdownOpen(false);
                            logout();
                          }}
                          className="w-full flex items-center gap-2 px-4 py-2.5 text-red-600 hover:bg-red-50 text-left border-t border-[#F2F2F2]"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sair</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Ícone Carrinho com badge numérico */}
              <button
                type="button"
                onClick={handleCartButtonClick}
                className="relative p-1 text-[#1A1A1A] hover:text-[#1F361D] transition-colors"
                aria-label="Carrinho de compras"
                title="Carrinho de compras"
              >
                <ShoppingCart className="w-[22px] h-[22px] stroke-[1.5]" />
                <span className="absolute -top-1 -right-2 min-w-[17px] h-[17px] px-1 rounded-full bg-[#4A4A4A] text-white text-[10px] font-medium flex items-center justify-center leading-none">
                  {cartCount !== undefined ? cartCount : liveCartCount}
                </span>
              </button>

              {/* Ícone Central de Ajuda / Tutoriais */}
              <Link
                to="/tutoriais"
                className="p-1 text-[#1A1A1A] hover:text-[#1F361D] transition-colors"
                aria-label="Central de Ajuda e Tutoriais"
                title="Central de Ajuda e Tutoriais"
              >
                <HelpCircle className="w-[22px] h-[22px] stroke-[1.5]" />
              </Link>
            </div>
          </div>
        </div>

        {/* Linha 2: Menu Principal Centralizado (Início | Produtos | Contato) */}
        <nav className="hidden md:block border-b border-[#EFEFEF] bg-white">
          <div className="max-w-7xl mx-auto px-4 flex items-center justify-center gap-9 h-11">
            {navLinks.map((item) => {
              const isActive =
                item.to === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`text-[13px] tracking-[0.02em] transition-colors ${
                    isActive
                      ? 'text-[#1F361D] font-medium'
                      : 'text-[#333333] hover:text-[#1F361D] font-normal'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Menu Mobile */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-b border-[#E5E5E5] px-4 py-4 space-y-4">
            <form
              onSubmit={handleSearchSubmit}
              className="flex items-center border border-[#BFBFBF] bg-white h-10 px-3"
            >
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar produtos..."
                className="w-full text-sm text-[#1A1A1A] placeholder-[#8A8A8A] focus:outline-none"
              />
              <button type="submit" className="text-[#1A1A1A] pl-2">
                <Search className="w-4 h-4" />
              </button>
            </form>
            <div className="flex flex-col space-y-2 text-sm">
              {navLinks.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1.5 text-[#1A1A1A] hover:text-[#1F361D]"
                >
                  {item.label}
                </Link>
              ))}
              {!user ? (
                <Link
                  to="/cadastro"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1.5 text-[#1F361D] font-medium"
                >
                  Quero ser Participante
                </Link>
              ) : (
                <Link
                  to={role === 'admin' ? '/admin/dashboard' : '/dashboard'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1.5 text-[#1F361D] font-medium"
                >
                  {role === 'admin' ? 'Painel Admin' : 'Meu Escritório'}
                </Link>
              )}
            </div>
          </div>
        )}
      </header>

      {/* CONTEÚDO PRINCIPAL */}
      <main className="flex-1">{children}</main>

      {/* RODAPÉ MINIMALISTA ORGANO CONECTA */}
      <footer className="bg-[#FAF9F6] border-t border-[#E5E5E5] mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-4 gap-8 text-xs text-[#555555]">
          <div className="space-y-3">
            <OrganoLogo variant="horizontal" />
            <p className="leading-relaxed text-[#767676]">
              Natural é cuidar do que importa. Produtos de origem vegetal selecionados com excelência pelo Grupo Organo.
            </p>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1A1A1A]">
              Navegação
            </h4>
            <ul className="space-y-2">
              <li><Link to="/" className="hover:text-[#1F361D]">Início</Link></li>
              <li><Link to="/produtos" className="hover:text-[#1F361D]">Produtos</Link></li>
              <li><Link to="/tutoriais" className="hover:text-[#1F361D]">Tutoriais e Ajuda</Link></li>
              <li><Link to="/contato" className="hover:text-[#1F361D]">Contato</Link></li>
              <li><Link to="/cadastro" className="hover:text-[#1F361D]">Seja um Participante</Link></li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1A1A1A]">
              Institucional
            </h4>
            <ul className="space-y-2">
              <li><Link to="/login" className="hover:text-[#1F361D]">Escritório Virtual</Link></li>
              <li><Link to="/termos" className="hover:text-[#1F361D]">Termos de Uso</Link></li>
              <li><Link to="/privacidade" className="hover:text-[#1F361D]">Política de Privacidade</Link></li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1A1A1A]">
              Atendimento
            </h4>
            {storeSettings.support_email && (
              <p className="text-[#555555]">{storeSettings.support_email}</p>
            )}
            {storeSettings.whatsapp_number && (
              <p className="text-[#555555]">WhatsApp: {storeSettings.whatsapp_number}</p>
            )}
            <p className="text-[#767676]">Pagamentos via PIX e Cartão de Crédito</p>
          </div>
        </div>

        <div className="border-t border-[#EAEAEA] py-4 text-center text-[11px] text-[#8A8A8A]">
          © {new Date().getFullYear()} {storeSettings.site_name} — Grupo Organo. Todos os direitos reservados.
        </div>
      </footer>

      {/* AVISO DISCRETO DE COOKIES (Canto inferior esquerdo — igual aos prints) */}
      {!cookieAccepted && (
        <div className="fixed bottom-4 left-4 z-40 max-w-[310px] bg-white border border-[#E5E5E5] shadow-md px-4 py-3 text-[11px] leading-relaxed text-[#333333]">
          Ao navegar por este site <strong>você aceita o uso de cookies</strong> para agilizar a sua experiência de compra.{' '}
          <button
            type="button"
            onClick={handleAcceptCookies}
            className="underline font-medium text-[#1A1A1A] hover:text-[#1F361D]"
          >
            Entendi
          </button>
        </div>
      )}

      {/* BOTÃO FLUTUANTE WHATSAPP (Canto inferior direito — sempre abre WhatsApp com mensagem de suporte) */}
      <a
        href={whatsappHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Falar pelo WhatsApp"
        title="Suporte via WhatsApp"
        className="fixed bottom-5 right-5 z-40 w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
          <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.391c1.453.797 3.094 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.078c-.25.703-1.438 1.344-2 1.422-.516.078-1.188.109-1.922-.125-.453-.141-1.031-.344-1.766-.656-3.094-1.344-5.109-4.469-5.266-4.672-.156-.203-1.266-1.688-1.266-3.219 0-1.531.797-2.281 1.078-2.594.281-.313.625-.391.828-.391.203 0 .406.002.594.016.188.016.438-.078.688.531.25.609.859 2.109.938 2.266.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.188-.328.406-.469.547-.156.156-.328.328-.141.641.188.313.844 1.391 1.813 2.25 1.25 1.109 2.297 1.453 2.609 1.609.313.156.5.141.688-.078.188-.219.797-.938 1.016-1.25.219-.313.438-.266.734-.156.297.109 1.891.891 2.219 1.047.328.156.547.234.625.375.078.141.078.813-.172 1.516z" />
        </svg>
      </a>
    </div>
  );
}
