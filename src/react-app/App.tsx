import { BrowserRouter as Router, Routes, Route } from 'react-router';
import { Toaster } from 'react-hot-toast';
import { Suspense, lazy } from 'react';
import { setupAuthInterceptor } from '@/react-app/hooks/useAuth';

// Storefront principal (carregamento imediato)
import Home from '@/react-app/pages/Home';
import Shop from '@/react-app/pages/Shop';
import ProductDetail from '@/react-app/pages/ProductDetail';

// Lazy-loaded routes para máxima velocidade de carregamento inicial
const Contact = lazy(() => import('@/react-app/pages/Contact'));
const Cart = lazy(() => import('@/react-app/pages/Cart'));
const Checkout = lazy(() => import('@/react-app/pages/Checkout'));
const MyOrders = lazy(() => import('@/react-app/pages/MyOrders'));
const Login = lazy(() => import('@/react-app/pages/Login'));
const Register = lazy(() => import('@/react-app/pages/Register'));
const AuthCallback = lazy(() => import('@/react-app/pages/AuthCallback'));
const AffiliatePasswordRecovery = lazy(() => import('@/react-app/pages/AffiliatePasswordRecovery'));
const AffiliatePasswordReset = lazy(() => import('@/react-app/pages/AffiliatePasswordReset'));
const LegalPage = lazy(() => import('@/react-app/pages/LegalPage'));
const VideoTutorials = lazy(() => import('@/react-app/pages/VideoTutorials'));

// Escritório Virtual Organo Conecta (lazy)
const Dashboard = lazy(() => import('@/react-app/pages/Dashboard'));
const Profile = lazy(() => import('@/react-app/pages/Profile'));
const Extract = lazy(() => import('@/react-app/pages/Extract'));
const Network = lazy(() => import('@/react-app/pages/Network'));
const Career = lazy(() => import('@/react-app/pages/Career'));
const Withdrawal = lazy(() => import('@/react-app/pages/Withdrawal'));

// Painel Administrativo Organo Conecta (lazy)
const AdminLogin = lazy(() => import('@/react-app/pages/admin/AdminLogin'));
const AdminDashboard = lazy(() => import('@/react-app/pages/admin/AdminDashboard'));
const OrdersManagement = lazy(() => import('@/react-app/pages/admin/OrdersManagement'));
const ProductsManagement = lazy(() => import('@/react-app/pages/admin/ProductsManagement'));
const BannersManagement = lazy(() => import('@/react-app/pages/admin/BannersManagement'));
const MonthlyClosings = lazy(() => import('@/react-app/pages/admin/MonthlyClosings'));
const AwardsManagement = lazy(() => import('@/react-app/pages/admin/AwardsManagement'));
const WithdrawalsManagement = lazy(() => import('@/react-app/pages/admin/WithdrawalsManagement'));
const AffiliatesManagement = lazy(() => import('@/react-app/pages/admin/AffiliatesManagement'));
const SystemSettings = lazy(() => import('@/react-app/pages/admin/SystemSettings'));
const Reports = lazy(() => import('@/react-app/pages/admin/Reports'));
const TutorialsManagement = lazy(() => import('@/react-app/pages/admin/TutorialsManagement'));
const AdminUsersManagement = lazy(() => import('@/react-app/pages/admin/AdminUsersManagement'));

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
      </div>
    </Router>
  );
}

export default App;
