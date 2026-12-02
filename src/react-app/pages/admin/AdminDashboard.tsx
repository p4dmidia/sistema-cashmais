import { useEffect, useMemo, useState } from 'react';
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
  TrendingUp,
  AlertCircle,
  BarChart3,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from 'recharts';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import { supabase } from '@/react-app/lib/supabase';
import { fetchAdminProducts, formatBRL } from '@/react-app/lib/organoCatalog';
import { fetchAdminOrganoOrders, type OrganoOrder } from '@/react-app/lib/organoCart';
import {
  fetchAdminOrganoWithdrawals,
  fetchAdminOrganoAwards,
} from '@/react-app/lib/organoOffice';

interface DailyPoint {
  date: string;
  label: string;
  revenue: number;
  commissions: number;
  orders_count: number;
}

interface TopProduct {
  name: string;
  quantity: number;
  revenue: number;
}

const CONVERSION_COLORS = ['#1F361D', '#D97706'];

const DEFAULT_ADMIN_METRICS = {
  totalRevenuePaid: 0,
  storeRevenue: 0,
  registrationRevenue: 0,
  totalCommissions: 0,
  companyNetMargin: 0,
  ordersPaid: 0,
  ordersAwaitingPayment: 0,
  totalOrders: 0,
  newAffiliates14d: 0,
  activeProducts: 0,
  starterKitProducts: 0,
  pendingWithdrawalsCount: 0,
  pendingWithdrawalsAmount: 0,
  pendingAwardsCount: 0,
};

let cachedAdminDashboard: {
  token: string;
  metrics: typeof DEFAULT_ADMIN_METRICS;
  recentOrders: OrganoOrder[];
  dailySeries: DailyPoint[];
  topProducts: TopProduct[];
} | null = null;

function getInitialAdminDashboardCache() {
  const token = typeof window !== 'undefined' ? localStorage.getItem('admin_token') || '' : '';
  if (!token || !cachedAdminDashboard || cachedAdminDashboard.token !== token) return null;
  return cachedAdminDashboard;
}

function AdminDashboardContent() {
  const initialCache = getInitialAdminDashboardCache();
  const [loading, setLoading] = useState(!initialCache);
  const [recentOrders, setRecentOrders] = useState<OrganoOrder[]>(initialCache?.recentOrders || []);
  const [dailySeries, setDailySeries] = useState<DailyPoint[]>(initialCache?.dailySeries || []);
  const [topProducts, setTopProducts] = useState<TopProduct[]>(initialCache?.topProducts || []);
  const [metrics, setMetrics] = useState(initialCache?.metrics || DEFAULT_ADMIN_METRICS);

  useEffect(() => {
    loadDashboard(Boolean(initialCache));
  }, []);

  const loadDashboard = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const adminToken = localStorage.getItem('admin_token') || '';
      const [orders, products, withdrawals, awards, reportRes] = await Promise.all([
        fetchAdminOrganoOrders('all', '').catch(() => []),
        fetchAdminProducts().catch(() => []),
        fetchAdminOrganoWithdrawals('pending').catch(() => []),
        fetchAdminOrganoAwards('pending').catch(() => []),
        supabase
          .rpc('organo_admin_get_reports', {
            p_session_token: adminToken,
            p_days: 14,
            p_order_type: 'all',
          })
          .then((r) => r.data || null, () => null),
      ]);

      const paidOrders = orders.filter((o) => o.payment_status === 'approved');
      const totalRevenuePaid = paidOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
      const ordersAwaitingPayment = orders.filter(
        (o) => o.payment_status !== 'approved' && o.status !== 'cancelled'
      ).length;
      const pendingWithdrawalsAmount = withdrawals.reduce(
        (s, w) => s + Number(w.amount_requested || 0),
        0
      );

      const summary = reportRes?.summary || {};

      const nextMetrics = {
        totalRevenuePaid,
        storeRevenue: Number(summary.store_revenue || 0),
        registrationRevenue: Number(summary.registration_revenue || 0),
        totalCommissions: Number(summary.total_commissions || 0),
        companyNetMargin: Number(summary.company_net_margin || 0),
        ordersPaid: paidOrders.length,
        ordersAwaitingPayment,
        totalOrders: orders.length,
        newAffiliates14d: Number(summary.new_affiliates || 0),
        activeProducts: products.filter((p) => p.is_active).length,
        starterKitProducts: products.filter((p) => p.is_active && p.is_starter_kit_eligible).length,
        pendingWithdrawalsCount: withdrawals.length,
        pendingWithdrawalsAmount,
        pendingAwardsCount: awards.length,
      };
      const nextDaily = Array.isArray(reportRes?.daily_series) ? reportRes.daily_series : [];
      const nextTop = Array.isArray(reportRes?.top_products) ? reportRes.top_products : [];
      const nextRecent = orders.slice(0, 6);

      setMetrics(nextMetrics);
      setDailySeries(nextDaily);
      setTopProducts(nextTop);
      setRecentOrders(nextRecent);

      if (adminToken) {
        cachedAdminDashboard = {
          token: adminToken,
          metrics: nextMetrics,
          recentOrders: nextRecent,
          dailySeries: nextDaily,
          topProducts: nextTop,
        };
      }
    } finally {
      setLoading(false);
    }
  };

  const conversionRate = useMemo(() => {
    const denom = metrics.ordersPaid + metrics.ordersAwaitingPayment;
    if (denom === 0) return 0;
    return Math.round((metrics.ordersPaid / denom) * 100);
  }, [metrics.ordersPaid, metrics.ordersAwaitingPayment]);

  const conversionData = useMemo(
    () => [
      { name: 'Pagos', value: metrics.ordersPaid },
      { name: 'Aguardando', value: metrics.ordersAwaitingPayment },
    ],
    [metrics.ordersPaid, metrics.ordersAwaitingPayment]
  );

  const marginPct = useMemo(() => {
    const rev14d = metrics.storeRevenue + metrics.registrationRevenue;
    if (rev14d <= 0) return '0.0';
    return ((metrics.companyNetMargin / rev14d) * 100).toFixed(1);
  }, [metrics.storeRevenue, metrics.registrationRevenue, metrics.companyNetMargin]);

  const topProductsChart = useMemo(
    () =>
      topProducts.slice(0, 5).map((p) => ({
        ...p,
        shortName: p.name.length > 22 ? `${p.name.slice(0, 22)}…` : p.name,
      })),
    [topProducts]
  );

  const hasAlerts =
    metrics.ordersAwaitingPayment > 0 ||
    metrics.pendingWithdrawalsCount > 0 ||
    metrics.pendingAwardsCount > 0;

  return (
    <AdminLayout theme="organo">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Painel Executivo
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A] mt-1">
              Dashboard Organo Conecta
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Visão gerencial em tempo real de receita, margem, conversão de pedidos e saúde da operação.
            </p>
          </div>
          <div className="flex items-center gap-2.5 self-start">
            <Link
              to="/admin/reports"
              className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#1F361D]" />
              <span>Relatório Completo</span>
            </Link>
            <button
              type="button"
              onClick={() => loadDashboard(false)}
              disabled={loading}
              className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {/* Faixa de Atenção Operacional */}
            {hasAlerts && (
              <div className="bg-amber-50/80 border border-amber-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-amber-900 font-medium">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Itens que requerem sua atenção agora:</span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {metrics.ordersAwaitingPayment > 0 && (
                    <Link
                      to="/admin/pedidos"
                      className="px-3 py-1 bg-white border border-amber-300 text-amber-900 font-medium hover:bg-amber-100 transition-colors"
                    >
                      {metrics.ordersAwaitingPayment} pedido(s) pendente(s) →
                    </Link>
                  )}
                  {metrics.pendingWithdrawalsCount > 0 && (
                    <Link
                      to="/admin/saques"
                      className="px-3 py-1 bg-white border border-amber-300 text-amber-900 font-medium hover:bg-amber-100 transition-colors"
                    >
                      {metrics.pendingWithdrawalsCount} saque(s) PIX ({formatBRL(metrics.pendingWithdrawalsAmount)}) →
                    </Link>
                  )}
                  {metrics.pendingAwardsCount > 0 && (
                    <Link
                      to="/admin/premiacoes"
                      className="px-3 py-1 bg-white border border-amber-300 text-amber-900 font-medium hover:bg-amber-100 transition-colors"
                    >
                      {metrics.pendingAwardsCount} prêmio(s) 7★ →
                    </Link>
                  )}
                </div>
              </div>
            )}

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
                  {metrics.ordersPaid} pago(s) • conversão de {conversionRate}%
                </p>
              </div>

              <div className="bg-white border border-[#E5E5E5] p-5">
                <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                  <span>Margem Empresa (14d)</span>
                  <TrendingUp className="w-4 h-4 text-[#6F8241]" />
                </div>
                <p className="text-2xl font-semibold text-[#1F361D] mt-2">
                  {formatBRL(metrics.companyNetMargin)}
                </p>
                <p className="text-[11px] text-[#767676] mt-1">
                  {marginPct}% retido • {formatBRL(metrics.totalCommissions)} em comissões
                </p>
              </div>

              <div className="bg-white border border-[#E5E5E5] p-5">
                <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                  <span>Saques PIX Pendentes</span>
                  <CreditCard className="w-4 h-4 text-amber-600" />
                </div>
                <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
                  {formatBRL(metrics.pendingWithdrawalsAmount)}
                </p>
                <p className="text-[11px] text-[#767676] mt-1">
                  {metrics.pendingWithdrawalsCount} solicitação(ões) • pagamentos dias 5–10
                </p>
              </div>

              <div className="bg-white border border-[#E5E5E5] p-5">
                <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                  <span>Operação &amp; Catálogo</span>
                  <Award className="w-4 h-4 text-[#8C8356]" />
                </div>
                <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
                  +{metrics.newAffiliates14d} <span className="text-sm font-normal text-[#767676]">participantes</span>
                </p>
                <p className="text-[11px] text-[#767676] mt-1">
                  {metrics.activeProducts} produto(s) ativo(s) • {metrics.pendingAwardsCount} prêmio(s) 7★
                </p>
              </div>
            </div>

            {/* Atalhos rápidos */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <Link to="/admin/produtos" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-3.5 flex items-center gap-3 transition-colors">
                <Package className="w-4 h-4 text-[#1F361D]" />
                <span className="font-medium">Gerenciar Produtos</span>
              </Link>
              <Link to="/admin/pedidos" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-3.5 flex items-center gap-3 transition-colors">
                <ShoppingBag className="w-4 h-4 text-[#1F361D]" />
                <span className="font-medium">Pedidos &amp; Pagamentos</span>
              </Link>
              <Link to="/admin/fechamento" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-3.5 flex items-center gap-3 transition-colors">
                <CalendarCheck className="w-4 h-4 text-[#1F361D]" />
                <span className="font-medium">Fechamento Mensal</span>
              </Link>
              <Link to="/admin/settings" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-3.5 flex items-center gap-3 transition-colors">
                <Settings className="w-4 h-4 text-[#8C8356]" />
                <span className="font-medium">Regras da Matriz</span>
              </Link>
            </div>

            {/* GRÁFICOS EXECUTIVOS — Linha 1: Ritmo Diário (2/3) + Conversão de Pedidos (1/3) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white border border-[#E5E5E5] p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                      Ritmo da Operação — Últimos 14 Dias
                    </p>
                    <h2 className="text-base font-semibold text-[#1A1A1A]">
                      Faturamento Pago × Comissões Geradas
                    </h2>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-[#555555]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#1F361D]" />
                      Faturamento
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#8C8356]" />
                      Comissões
                    </span>
                  </div>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200}>
                    <AreaChart data={dailySeries} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#1F361D" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#1F361D" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="dashCommGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#8C8356" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#8C8356" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEFEF" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#767676' }}
                        axisLine={{ stroke: '#E5E5E5' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#767676' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `R$${v}`}
                        width={58}
                      />
                      <Tooltip
                        formatter={(value: any, name: any) => [
                          formatBRL(Number(value || 0)),
                          name === 'revenue' ? 'Faturamento' : 'Comissões',
                        ]}
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E5E5E5',
                          fontSize: '12px',
                          borderRadius: '0px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="#1F361D"
                        strokeWidth={2.2}
                        fill="url(#dashRevGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="commissions"
                        stroke="#8C8356"
                        strokeWidth={2}
                        fill="url(#dashCommGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Conversão de Pedidos (Donut) */}
              <div className="bg-white border border-[#E5E5E5] p-6 flex flex-col justify-between space-y-4">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                    Eficiência de Checkout
                  </p>
                  <h2 className="text-base font-semibold text-[#1A1A1A]">
                    Conversão de Pedidos
                  </h2>
                </div>

                <div className="relative h-48 w-full">
                  {metrics.ordersPaid + metrics.ordersAwaitingPayment > 0 ? (
                    <>
                      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={180}>
                        <PieChart>
                          <Pie
                            data={conversionData}
                            cx="50%"
                            cy="50%"
                            innerRadius={56}
                            outerRadius={78}
                            paddingAngle={3}
                            dataKey="value"
                          >
                            {conversionData.map((_, idx) => (
                              <Cell key={idx} fill={CONVERSION_COLORS[idx]} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(v: any, name: any) => [`${v} pedido(s)`, name]}
                            contentStyle={{
                              backgroundColor: '#FFFFFF',
                              borderColor: '#E5E5E5',
                              fontSize: '12px',
                              borderRadius: '0px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-2xl font-semibold text-[#1F361D]">
                          {conversionRate}%
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-[#767676]">
                          Pagos
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-[#767676]">
                      Sem pedidos ainda
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-[#F0F0F0] text-xs">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[#4A4A4A]">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#1F361D]" />
                      Pedidos Pagos
                    </span>
                    <strong className="text-[#1A1A1A]">{metrics.ordersPaid}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[#4A4A4A]">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
                      Aguardando Pagamento
                    </span>
                    <strong className="text-[#1A1A1A]">{metrics.ordersAwaitingPayment}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Linha 2: Top Produtos + Últimos Pedidos */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Top Produtos + Origem da Receita */}
              <div className="bg-white border border-[#E5E5E5] p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                      Produtos Campeões (14d)
                    </p>
                    <h2 className="text-base font-semibold text-[#1A1A1A]">
                      Mais Vendidos por Faturamento
                    </h2>
                  </div>
                  <Link to="/admin/produtos" className="text-xs text-[#1F361D] hover:underline">
                    Catálogo →
                  </Link>
                </div>

                <div className="h-52 w-full">
                  {topProductsChart.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={180}>
                      <BarChart
                        data={topProductsChart}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFEFEF" horizontal={false} />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 11, fill: '#767676' }}
                          tickFormatter={(v) => `R$${v}`}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="shortName"
                          width={130}
                          tick={{ fontSize: 11, fill: '#1A1A1A' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(value: any, _n: any, props: any) => [
                            `${formatBRL(Number(value || 0))} (${props?.payload?.quantity || 0} un.)`,
                            'Vendas',
                          ]}
                          contentStyle={{
                            backgroundColor: '#FFFFFF',
                            borderColor: '#E5E5E5',
                            fontSize: '12px',
                            borderRadius: '0px',
                          }}
                        />
                        <Bar dataKey="revenue" fill="#6F8241" barSize={18} radius={[0, 2, 2, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-[#767676]">
                      Nenhuma venda paga nos últimos 14 dias.
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#F0F0F0] text-xs">
                  <div className="bg-[#FAF9F6] border border-[#EFEFEF] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-[#767676]">Loja (14d)</p>
                    <p className="text-base font-semibold text-[#1A1A1A] mt-0.5">
                      {formatBRL(metrics.storeRevenue)}
                    </p>
                  </div>
                  <div className="bg-[#FAF9F6] border border-[#EFEFEF] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-[#767676]">
                      Kits de Adesão (14d)
                    </p>
                    <p className="text-base font-semibold text-[#1F361D] mt-0.5">
                      {formatBRL(metrics.registrationRevenue)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Últimos Pedidos */}
              <div className="bg-white border border-[#E5E5E5] flex flex-col">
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
                  <div className="p-10 text-center text-xs text-[#767676] flex-1 flex items-center justify-center">
                    Nenhum pedido registrado ainda.
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0F0F0] text-xs flex-1">
                    {recentOrders.map((o) => (
                      <div key={o.id} className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#FAF9F6]/60">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1A1A1A] truncate">
                            #{o.order_number} — {o.customer_name}
                          </p>
                          <p className="text-[11px] text-[#767676]">
                            {o.order_type === 'registration_kit' ? 'Kit Cadastro' : 'Loja'} •{' '}
                            {new Date(o.created_at).toLocaleString('pt-BR')}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-semibold text-[#1A1A1A]">{formatBRL(o.total_amount)}</p>
                          <span
                            className={`inline-block mt-0.5 px-2 py-0.5 text-[10px] uppercase font-semibold ${
                              o.payment_status === 'approved'
                                ? 'bg-emerald-50 text-emerald-800'
                                : 'bg-amber-50 text-amber-800'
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
