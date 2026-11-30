import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  ShoppingBag,
  Package,
  CreditCard,
  Award,
  CalendarCheck,
  Settings,
  RefreshCw,
  ArrowRight,
  DollarSign,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import { fetchAdminProducts, formatBRL } from '@/react-app/lib/organoCatalog';
import { fetchAdminOrganoOrders, type OrganoOrder } from '@/react-app/lib/organoCart';
import {
  fetchAdminOrganoWithdrawals,
  fetchAdminOrganoAwards,
} from '@/react-app/lib/organoOffice';

function AdminDashboardContent() {
  const [loading, setLoading] = useState(true);
  const [recentOrders, setRecentOrders] = useState<OrganoOrder[]>([]);
  const [metrics, setMetrics] = useState({
    totalRevenuePaid: 0,
    ordersAwaitingPayment: 0,
    totalOrders: 0,
    activeProducts: 0,
    starterKitProducts: 0,
    pendingWithdrawalsCount: 0,
    pendingWithdrawalsAmount: 0,
    pendingAwardsCount: 0,
  });

  useEffect(() => {
    loadDashboard();
  }, []);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const [orders, products, withdrawals, awards] = await Promise.all([
        fetchAdminOrganoOrders('all', '').catch(() => []),
        fetchAdminProducts().catch(() => []),
        fetchAdminOrganoWithdrawals('pending').catch(() => []),
        fetchAdminOrganoAwards('pending').catch(() => []),
      ]);

      const paidOrders = orders.filter((o) => o.payment_status === 'approved');
      const totalRevenuePaid = paidOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
      const ordersAwaitingPayment = orders.filter((o) => o.status === 'awaiting_payment').length;
      const pendingWithdrawalsAmount = withdrawals.reduce(
        (s, w) => s + Number(w.amount_requested || 0),
        0
      );

      setMetrics({
        totalRevenuePaid,
        ordersAwaitingPayment,
        totalOrders: orders.length,
        activeProducts: products.filter((p) => p.is_active).length,
        starterKitProducts: products.filter((p) => p.is_active && p.is_starter_kit_eligible).length,
        pendingWithdrawalsCount: withdrawals.length,
        pendingWithdrawalsAmount,
        pendingAwardsCount: awards.length,
      });
      setRecentOrders(orders.slice(0, 8));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Painel Executivo
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A] mt-1">
              Dashboard Organo Conecta
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Visão em tempo real do e-commerce, adesões, saques e premiações 7 Estrelas.
            </p>
          </div>
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#1F361D] text-white p-5">
                <div className="flex items-center justify-between text-white/75 text-[11px] uppercase tracking-wider">
                  <span>Receita Confirmada</span>
                  <DollarSign className="w-4 h-4" />
                </div>
                <p className="text-2xl font-semibold mt-2">
                  {formatBRL(metrics.totalRevenuePaid)}
                </p>
                <p className="text-[11px] text-white/75 mt-1">
                  {metrics.totalOrders} pedidos ({metrics.ordersAwaitingPayment} aguardando)
                </p>
              </div>

              <div className="bg-white border border-[#E5E5E5] p-5">
                <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                  <span>Catálogo Ativo</span>
                  <Package className="w-4 h-4 text-[#1F361D]" />
                </div>
                <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
                  {metrics.activeProducts} produtos
                </p>
                <p className="text-[11px] text-[#767676] mt-1">
                  {metrics.starterKitProducts} elegíveis no Kit R$ 200
                </p>
              </div>

              <div className="bg-white border border-[#E5E5E5] p-5">
                <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                  <span>Saques Pendentes</span>
                  <CreditCard className="w-4 h-4 text-amber-600" />
                </div>
                <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
                  {formatBRL(metrics.pendingWithdrawalsAmount)}
                </p>
                <p className="text-[11px] text-[#767676] mt-1">
                  {metrics.pendingWithdrawalsCount} solicitação(ões) pendente(s)
                </p>
              </div>

              <div className="bg-white border border-[#E5E5E5] p-5">
                <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                  <span>Prêmios 7★ Pendentes</span>
                  <Award className="w-4 h-4 text-[#8C8356]" />
                </div>
                <p className="text-2xl font-semibold text-[#8C8356] mt-2">
                  {metrics.pendingAwardsCount}
                </p>
                <p className="text-[11px] text-[#767676] mt-1">Aguardando entrega física</p>
              </div>
            </div>

            {/* Atalhos rápidos */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <Link to="/admin/produtos" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3">
                <Package className="w-4 h-4 text-[#1F361D]" />
                <span className="font-medium">Gerenciar Produtos</span>
              </Link>
              <Link to="/admin/pedidos" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3">
                <ShoppingBag className="w-4 h-4 text-[#1F361D]" />
                <span className="font-medium">Pedidos & Pagamentos</span>
              </Link>
              <Link to="/admin/fechamento" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3">
                <CalendarCheck className="w-4 h-4 text-[#1F361D]" />
                <span className="font-medium">Fechamento Mensal</span>
              </Link>
              <Link to="/admin/settings" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3">
                <Settings className="w-4 h-4 text-[#8C8356]" />
                <span className="font-medium">Regras da Matriz</span>
              </Link>
            </div>

            {/* Últimos Pedidos */}
            <div className="bg-white border border-[#E5E5E5]">
              <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#1A1A1A]">Últimos Pedidos</h2>
                <Link
                  to="/admin/pedidos"
                  className="text-xs text-[#1F361D] hover:underline inline-flex items-center gap-1"
                >
                  <span>Ver todos</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {recentOrders.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#767676]">
                  Nenhum pedido registrado ainda.
                </div>
              ) : (
                <div className="divide-y divide-[#F0F0F0] text-xs">
                  {recentOrders.map((o) => (
                    <div key={o.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-semibold text-[#1A1A1A]">
                          #{o.order_number} — {o.customer_name}
                        </p>
                        <p className="text-[11px] text-[#767676]">
                          {o.order_type === 'registration_kit' ? 'Kit Cadastro' : 'Loja'} •{' '}
                          {new Date(o.created_at).toLocaleString('pt-BR')}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-[#1A1A1A]">{formatBRL(o.total_amount)}</p>
                        <span
                          className={`text-[10px] uppercase font-medium ${
                            o.payment_status === 'approved' ? 'text-[#1F361D]' : 'text-amber-700'
                          }`}
                        >
                          {o.payment_status === 'approved' ? 'Pago' : 'Pendente'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </AdminLayout>
  );
}

export default function AdminDashboard() {
  return (
    <WithAdminAuth>
      <AdminDashboardContent />
    </WithAdminAuth>
  );
}
