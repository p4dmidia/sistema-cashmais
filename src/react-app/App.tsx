import { BrowserRouter as Router, Routes, Route } from 'react-router';
import { Toaster } from 'react-hot-toast';
import { Component, Suspense, lazy, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { setupAuthInterceptor } from '@/react-app/hooks/useAuth';

const CHUNK_RELOAD_KEY = 'organo_chunk_reload_at';

function triggerSafeChunkReload(): boolean {
  try {
    const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (Date.now() - lastReload > 15000) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return true;
    }
  } catch {}
  return false;
}

function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('ChunkLoadError')
  );
}

function lazyWithRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      if (isChunkLoadError(err) && triggerSafeChunkReload()) {
        // Mantém Suspense aguardando enquanto a página recarrega com o deploy novo
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}

class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; isChunkError: boolean }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, isChunkError: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, isChunkError: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (isChunkLoadError(error)) {
      triggerSafeChunkReload();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
          <div className="bg-white border border-[#E5E5E5] p-8 max-w-md w-full text-center space-y-4">
            <h1 className="text-lg font-semibold text-[#1A1A1A]">
              {this.state.isChunkError ? 'Nova versão disponível' : 'Ops! Algo deu errado'}
            </h1>
            <p className="text-sm text-[#767676]">
              {this.state.isChunkError
                ? 'O sistema foi atualizado recentemente. Clique abaixo para carregar a versão mais recente.'
                : 'Ocorreu um erro inesperado ao carregar esta tela.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="organo-btn-primary px-6 py-2.5 text-xs uppercase tracking-wider"
            >
              Atualizar Página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Storefront principal (carregamento imediato)
import Home from '@/react-app/pages/Home';
import Shop from '@/react-app/pages/Shop';
import ProductDetail from '@/react-app/pages/ProductDetail';

// Lazy-loaded routes com auto-recuperação pós-deploy
const Contact = lazyWithRetry(() => import('@/react-app/pages/Contact'));
const Cart = lazyWithRetry(() => import('@/react-app/pages/Cart'));
const Checkout = lazyWithRetry(() => import('@/react-app/pages/Checkout'));
const MyOrders = lazyWithRetry(() => import('@/react-app/pages/MyOrders'));
const Login = lazyWithRetry(() => import('@/react-app/pages/Login'));
const Register = lazyWithRetry(() => import('@/react-app/pages/Register'));
const AuthCallback = lazyWithRetry(() => import('@/react-app/pages/AuthCallback'));
const AffiliatePasswordRecovery = lazyWithRetry(() => import('@/react-app/pages/AffiliatePasswordRecovery'));
const AffiliatePasswordReset = lazyWithRetry(() => import('@/react-app/pages/AffiliatePasswordReset'));
const LegalPage = lazyWithRetry(() => import('@/react-app/pages/LegalPage'));
const VideoTutorials = lazyWithRetry(() => import('@/react-app/pages/VideoTutorials'));

// Escritório Virtual Organo Conecta (lazy)
const Dashboard = lazyWithRetry(() => import('@/react-app/pages/Dashboard'));
const Profile = lazyWithRetry(() => import('@/react-app/pages/Profile'));
const Extract = lazyWithRetry(() => import('@/react-app/pages/Extract'));
const Network = lazyWithRetry(() => import('@/react-app/pages/Network'));
const Career = lazyWithRetry(() => import('@/react-app/pages/Career'));
const Withdrawal = lazyWithRetry(() => import('@/react-app/pages/Withdrawal'));

// Painel Administrativo Organo Conecta (lazy)
const AdminLogin = lazyWithRetry(() => import('@/react-app/pages/admin/AdminLogin'));
const AdminDashboard = lazyWithRetry(() => import('@/react-app/pages/admin/AdminDashboard'));
const OrdersManagement = lazyWithRetry(() => import('@/react-app/pages/admin/OrdersManagement'));
const ProductsManagement = lazyWithRetry(() => import('@/react-app/pages/admin/ProductsManagement'));
const BannersManagement = lazyWithRetry(() => import('@/react-app/pages/admin/BannersManagement'));
const MonthlyClosings = lazyWithRetry(() => import('@/react-app/pages/admin/MonthlyClosings'));
const AwardsManagement = lazyWithRetry(() => import('@/react-app/pages/admin/AwardsManagement'));
const WithdrawalsManagement = lazyWithRetry(() => import('@/react-app/pages/admin/WithdrawalsManagement'));
const AffiliatesManagement = lazyWithRetry(() => import('@/react-app/pages/admin/AffiliatesManagement'));
const SystemSettings = lazyWithRetry(() => import('@/react-app/pages/admin/SystemSettings'));
const Reports = lazyWithRetry(() => import('@/react-app/pages/admin/Reports'));
const TutorialsManagement = lazyWithRetry(() => import('@/react-app/pages/admin/TutorialsManagement'));
const AdminUsersManagement = lazyWithRetry(() => import('@/react-app/pages/admin/AdminUsersManagement'));

function PageLoader() {
  return (
    <div className="min-h-[60vh] bg-white flex items-center justify-center">
      <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function App() {
  setupAuthInterceptor();
  return (
    <Router>
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 3500,
          style: { background: '#1F361D', color: '#fff', fontSize: '13px' },
        }}
      />
      <div className="min-h-screen bg-white text-[#1A1A1A]">
        <RouteErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <Routes>
            {/* Storefront E-commerce Organo Conecta */}
            <Route path="/" element={<Home />} />
            <Route path="/produtos" element={<Shop />} />
            <Route path="/produto/:slug" element={<ProductDetail />} />
            <Route path="/contato" element={<Contact />} />
            <Route path="/carrinho" element={<Cart />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/meus-pedidos" element={<MyOrders />} />

            {/* Autenticação Participante */}
            <Route path="/login" element={<Login />} />
            <Route path="/cadastro" element={<Register />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/afiliado/recuperar-senha" element={<AffiliatePasswordRecovery />} />
            <Route path="/afiliado/resetar-senha" element={<AffiliatePasswordReset />} />

            {/* Escritório Virtual do Participante */}
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/rede" element={<Network />} />
            <Route path="/extrato" element={<Extract />} />
            <Route path="/saque" element={<Withdrawal />} />
            <Route path="/carreira" element={<Career />} />
            <Route path="/perfil" element={<Profile />} />
            <Route path="/tutoriais" element={<VideoTutorials />} />

            {/* Painel Administrativo */}
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/admin/pedidos" element={<OrdersManagement />} />
            <Route path="/admin/produtos" element={<ProductsManagement />} />
            <Route path="/admin/banners" element={<BannersManagement />} />
            <Route path="/admin/fechamento" element={<MonthlyClosings />} />
            <Route path="/admin/premiacoes" element={<AwardsManagement />} />
            <Route path="/admin/withdrawals" element={<WithdrawalsManagement />} />
            <Route path="/admin/affiliates" element={<AffiliatesManagement />} />
            <Route path="/admin/reports" element={<Reports />} />
            <Route path="/admin/settings" element={<SystemSettings />} />
            <Route path="/admin/tutoriais" element={<TutorialsManagement />} />
            <Route path="/admin/usuarios" element={<AdminUsersManagement />} />

            {/* Institucional */}
            <Route path="/termos" element={<LegalPage />} />
            <Route path="/privacidade" element={<LegalPage />} />

            <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </div>
    </Router>
  );
}

export default App;
