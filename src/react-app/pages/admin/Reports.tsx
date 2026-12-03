import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  FileDown,
  RefreshCw,
  TrendingUp,
  ShoppingBag,
  Users,
  Wallet,
  Award,
  BarChart3,
  PieChart as PieChartIcon,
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
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import { supabase } from '@/react-app/lib/supabase';
import { formatBRL } from '@/react-app/lib/organoCatalog';

interface ReportSummary {
  gross_revenue: number;
  store_revenue: number;
  registration_revenue: number;
  orders_paid: number;
  orders_pending: number;
  referral_commissions: number;
  network_commissions: number;
  total_commissions: number;
  company_net_margin: number;
  new_affiliates: number;
  withdrawals_paid: number;
  withdrawals_pending: number;
}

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

interface ReportOrder {
  id: number;
  order_number: string;
  order_type: string;
  customer_name: string;
  customer_email: string;
  total_amount: number;
  payment_method: string | null;
  payment_status: string;
  status: string;
  created_at: string;
}

interface OrganoReportData {
  summary: ReportSummary;
  daily_series: DailyPoint[];
  top_products: TopProduct[];
  orders: ReportOrder[];
}

const EMPTY_SUMMARY: ReportSummary = {
  gross_revenue: 0,
  store_revenue: 0,
  registration_revenue: 0,
  orders_paid: 0,
  orders_pending: 0,
  referral_commissions: 0,
  network_commissions: 0,
  total_commissions: 0,
  company_net_margin: 0,
  new_affiliates: 0,
  withdrawals_paid: 0,
  withdrawals_pending: 0,
};

const DONUT_COLORS = ['#1F361D', '#8C8356'];

function ReportsContent() {
  const [days, setDays] = useState<number>(30);
  const [orderType, setOrderType] = useState<'all' | 'store' | 'registration_kit'>('all');
  const [data, setData] = useState<OrganoReportData>({
    summary: EMPTY_SUMMARY,
    daily_series: [],
    top_products: [],
    orders: [],
  });
  const [loading, setLoading] = useState(true);

  const loadReports = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('admin_token') || '';
      const { data: res, error } = await supabase.rpc('organo_admin_get_reports', {
        p_session_token: token,
        p_days: days,
        p_order_type: orderType,
      });
      if (error) throw new Error(error.message);
      setData({
        summary: { ...EMPTY_SUMMARY, ...(res?.summary || {}) },
        daily_series: Array.isArray(res?.daily_series) ? res.daily_series : [],
        top_products: Array.isArray(res?.top_products) ? res.top_products : [],
        orders: Array.isArray(res?.orders) ? res.orders : [],
      });
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar relatórios.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, [days, orderType]);

  const { summary } = data;

  const revenueSplit = useMemo(() => {
    const items = [
      { name: 'Vendas da Loja', value: Number(summary.store_revenue || 0) },
      { name: 'Kits de Adesão', value: Number(summary.registration_revenue || 0) },
    ];
    return items;
  }, [summary.store_revenue, summary.registration_revenue]);

  const totalSplit = revenueSplit[0].value + revenueSplit[1].value;

  const marginPct =
    summary.gross_revenue > 0
      ? ((summary.company_net_margin / summary.gross_revenue) * 100).toFixed(1)
      : '0.0';

  const topProductsChart = useMemo(
    () =>
      data.top_products.map((p) => ({
        ...p,
        shortName: p.name.length > 26 ? `${p.name.slice(0, 26)}…` : p.name,
      })),
    [data.top_products]
  );

  const reportOrdersPagination = usePagination(data.orders, 10);

  const handleExportPDF = async () => {
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const periodLabel = days === 0 ? 'Todo o período' : `Últimos ${days} dias`;

      doc.setFontSize(16);
      doc.setTextColor(31, 54, 29);
      doc.text('GRUPO ORGANO — Relatório Gerencial', 40, 46);

      doc.setFontSize(10);
      doc.setTextColor(100, 100, 100);
      doc.text(
        `Período: ${periodLabel} • Gerado em ${new Date().toLocaleString('pt-BR')}`,
        40,
        64
      );

      autoTable(doc, {
        startY: 82,
        head: [['Indicador', 'Valor']],
        body: [
          ['Faturamento Total Pago', formatBRL(summary.gross_revenue)],
          ['Vendas da Loja', formatBRL(summary.store_revenue)],
          ['Kits de Adesão', formatBRL(summary.registration_revenue)],
          ['Comissões Distribuídas (Indicação + Rede)', formatBRL(summary.total_commissions)],
          ['Margem Líquida Empresa', `${formatBRL(summary.company_net_margin)} (${marginPct}%)`],
          ['Pedidos Pagos / Pendentes', `${summary.orders_paid} pagos / ${summary.orders_pending} pendentes`],
          ['Novos Participantes', String(summary.new_affiliates)],
          ['Saques PIX Pagos / Pendentes', `${formatBRL(summary.withdrawals_paid)} / ${formatBRL(summary.withdrawals_pending)}`],
        ],
        headStyles: { fillColor: [31, 54, 29] },
        styles: { fontSize: 9 },
      });

      if (data.orders.length > 0) {
        const finalY = (doc as any).lastAutoTable?.finalY || 280;
        doc.setFontSize(12);
        doc.setTextColor(26, 26, 26);
        doc.text('Pedidos no Período', 40, finalY + 28);

        autoTable(doc, {
          startY: finalY + 38,
          head: [['Pedido', 'Tipo', 'Cliente', 'Data', 'Status', 'Total']],
          body: data.orders.map((o) => [
            o.order_number,
            o.order_type === 'registration_kit' ? 'Adesão' : 'Loja',
            o.customer_name || '-',
            new Date(o.created_at).toLocaleDateString('pt-BR'),
            o.payment_status === 'approved' ? 'Pago' : o.status === 'cancelled' ? 'Cancelado' : 'Aguardando',
            formatBRL(Number(o.total_amount || 0)),
          ]),
          headStyles: { fillColor: [31, 54, 29] },
          styles: { fontSize: 8 },
        });
      }

      doc.save(`relatorio-organo-${new Date().toISOString().slice(0, 10)}.pdf`);
      toast.success('PDF exportado com sucesso!');
    } catch (err) {
      toast.error('Erro ao gerar PDF.');
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Inteligência Financeira
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A] mt-1">
              Relatórios Gerenciais
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Acompanhe faturamento, comissões distribuídas, margem líquida, produtos mais vendidos e pedidos em tempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="organo-input w-auto py-2 text-xs bg-white"
            >
              <option value={7}>Últimos 7 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
              <option value={0}>Todo o período</option>
            </select>

            <select
              value={orderType}
              onChange={(e) => setOrderType(e.target.value as any)}
              className="organo-input w-auto py-2 text-xs bg-white"
            >
              <option value="all">Todos os pedidos</option>
              <option value="store">Apenas Loja</option>
              <option value="registration_kit">Apenas Kits de Adesão</option>
            </select>

            <button
              type="button"
              onClick={loadReports}
              disabled={loading}
              className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>

            <button
              type="button"
              onClick={handleExportPDF}
              disabled={loading}
              className="organo-btn-forest px-4 py-2 text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Exportar PDF</span>
            </button>
          </div>
        </div>

        {/* 5 Cards KPI */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-[#1F361D] text-white p-5">
            <div className="flex items-center justify-between text-white/75 text-[11px] uppercase tracking-wider">
              <span>Faturamento Pago</span>
              <TrendingUp className="w-4 h-4" />
            </div>
            <p className="text-2xl font-semibold mt-2">{formatBRL(summary.gross_revenue)}</p>
            <p className="text-[11px] text-white/75 mt-1">
              {summary.orders_paid} pedido(s) aprovado(s)
            </p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
              <span>Comissões Rede</span>
              <Wallet className="w-4 h-4 text-[#8C8356]" />
            </div>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
              {formatBRL(summary.total_commissions)}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">
              Indicação {formatBRL(summary.referral_commissions)} • Rede {formatBRL(summary.network_commissions)}
            </p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
              <span>Margem Líquida</span>
              <Award className="w-4 h-4 text-[#6F8241]" />
            </div>
            <p className="text-2xl font-semibold text-[#1F361D] mt-2">
              {formatBRL(summary.company_net_margin)}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">
              {marginPct}% após comissões
            </p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
              <span>Pedidos</span>
              <ShoppingBag className="w-4 h-4 text-[#1F361D]" />
            </div>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
              {summary.orders_paid + summary.orders_pending}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">
              {summary.orders_paid} pagos • {summary.orders_pending} aguardando
            </p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
              <span>Novos Participantes</span>
              <Users className="w-4 h-4 text-[#6F8241]" />
            </div>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
              {summary.new_affiliates}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">
              Saques pagos: {formatBRL(summary.withdrawals_paid)}
            </p>
          </div>
        </div>

        {/* Linha 1 de Gráficos: Evolução Diária (Área) + Receita por Origem (Rosca) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-[#E5E5E5] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                  Evolução Diária
                </p>
                <h2 className="text-base font-semibold text-[#1A1A1A]">
                  Faturamento × Comissões Distribuídas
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

            <div className="h-72 w-full">
              {loading ? (
                <div className="h-full flex items-center justify-center">
                  <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={180}>
                  <AreaChart
                    data={data.daily_series}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="organoRevGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#1F361D" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#1F361D" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="organoCommGrad" x1="0" y1="0" x2="0" y2="1">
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
                      minTickGap={20}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#767676' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `R$${v}`}
                      width={60}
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
                      fill="url(#organoRevGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="commissions"
                      stroke="#8C8356"
                      strokeWidth={2}
                      fill="url(#organoCommGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-6 flex flex-col justify-between space-y-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                Composição da Receita
              </p>
              <h2 className="text-base font-semibold text-[#1A1A1A] flex items-center gap-2">
                <PieChartIcon className="w-4 h-4 text-[#6F8241]" />
                <span>Loja vs. Kits de Adesão</span>
              </h2>
            </div>

            <div className="h-52 w-full">
              {totalSplit > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={180}>
                  <PieChart>
                    <Pie
                      data={revenueSplit}
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={82}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {revenueSplit.map((_, idx) => (
                        <Cell key={idx} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: any) => formatBRL(Number(value || 0))}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E5E5E5',
                        fontSize: '12px',
                        borderRadius: '0px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-[#767676]">
                  Sem vendas pagas neste período
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-[#F0F0F0] text-xs">
              {revenueSplit.map((item, idx) => {
                const pct = totalSplit > 0 ? ((item.value / totalSplit) * 100).toFixed(1) : '0.0';
                return (
                  <div key={item.name} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[#4A4A4A]">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: DONUT_COLORS[idx] }}
                      />
                      {item.name}
                    </span>
                    <span className="font-semibold text-[#1A1A1A]">
                      {formatBRL(item.value)}{' '}
                      <span className="text-[#767676] font-normal">({pct}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Linha 2 de Gráficos: Top Produtos Mais Vendidos + Resumo Comissões & Saques */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E5E5E5] p-6 space-y-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                Desempenho de Catálogo
              </p>
              <h2 className="text-base font-semibold text-[#1A1A1A] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#1F361D]" />
                <span>Produtos Mais Vendidos (R$)</span>
              </h2>
            </div>

            <div className="h-64 w-full">
              {topProductsChart.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={180}>
                  <BarChart
                    data={topProductsChart}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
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
                      width={145}
                      tick={{ fontSize: 11, fill: '#1A1A1A' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value: any, _name: any, props: any) => [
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
                    <Bar dataKey="revenue" fill="#6F8241" barSize={20} radius={[0, 2, 2, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-[#767676]">
                  Nenhum produto vendido no período selecionado.
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-6 space-y-5">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                Saúde Financeira da Rede
              </p>
              <h2 className="text-base font-semibold text-[#1A1A1A]">
                Distribuição de Comissões &amp; Saques PIX
              </h2>
            </div>

            <div className="space-y-4">
              {[
                {
                  label: 'Comissões de Indicação Direta',
                  value: summary.referral_commissions,
                  base: Math.max(summary.total_commissions, 1),
                  color: '#1F361D',
                },
                {
                  label: 'Comissões da Rede (10 Níveis)',
                  value: summary.network_commissions,
                  base: Math.max(summary.total_commissions, 1),
                  color: '#6F8241',
                },
                {
                  label: 'Saques PIX Pagos no Período',
                  value: summary.withdrawals_paid,
                  base: Math.max(summary.withdrawals_paid + summary.withdrawals_pending, 1),
                  color: '#8C8356',
                },
                {
                  label: 'Saques PIX Pendentes (a pagar dias 5–10)',
                  value: summary.withdrawals_pending,
                  base: Math.max(summary.withdrawals_paid + summary.withdrawals_pending, 1),
                  color: '#C5B98E',
                },
              ].map((row) => {
                const pct = Math.min(100, Math.round((Number(row.value || 0) / row.base) * 100));
                return (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#4A4A4A]">{row.label}</span>
                      <span className="font-semibold text-[#1A1A1A]">{formatBRL(row.value)}</span>
                    </div>
                    <div className="w-full h-2 bg-[#F0F0F0] overflow-hidden">
                      <div
                        className="h-full transition-all duration-500"
                        style={{ width: `${row.value > 0 ? Math.max(4, pct) : 0}%`, backgroundColor: row.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Tabela de Pedidos */}
        <div className="bg-white border border-[#E5E5E5]">
          <div className="px-6 py-4 border-b border-[#E5E5E5] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#1A1A1A]">
                Pedidos do Período ({data.orders.length})
              </h2>
              <p className="text-xs text-[#767676]">
                Listagem detalhada de vendas da loja e kits de adesão
              </p>
            </div>
            <span className="text-xs text-[#555555]">
              Total aprovado: <strong className="text-[#1F361D]">{formatBRL(summary.gross_revenue)}</strong>
            </span>
          </div>

          {loading ? (
            <div className="p-12 flex justify-center">
              <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : data.orders.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#767676]">
              Nenhum pedido encontrado para os filtros selecionados.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E5E5] bg-[#FAF9F6] text-[11px] uppercase tracking-wider text-[#767676]">
                    <th className="py-3 px-4">Pedido</th>
                    <th className="py-3 px-3">Tipo</th>
                    <th className="py-3 px-3">Cliente</th>
                    <th className="py-3 px-3">Data</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F0F0]">
                  {reportOrdersPagination.paginatedItems.map((o) => {
                    const isPaid = o.payment_status === 'approved';
                    const isCancelled = o.status === 'cancelled';
                    return (
                      <tr key={o.id} className="hover:bg-[#FAF9F6]/70">
                        <td className="py-3 px-4 font-mono font-medium text-[#1A1A1A]">
                          #{o.order_number}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              o.order_type === 'registration_kit'
                                ? 'bg-[#8C8356]/15 text-[#6b643f]'
                                : 'bg-[#1F361D]/10 text-[#1F361D]'
                            }`}
                          >
                            {o.order_type === 'registration_kit' ? 'Kit Cadastro' : 'Loja'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-medium text-[#1A1A1A]">{o.customer_name}</p>
                          <p className="text-[11px] text-[#767676]">{o.customer_email}</p>
                        </td>
                        <td className="py-3 px-3 text-[#555555]">
                          {new Date(o.created_at).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              isPaid
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : isCancelled
                                  ? 'bg-red-50 text-red-700 border border-red-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {isPaid ? 'Pago' : isCancelled ? 'Cancelado' : 'Aguardando'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-[#1A1A1A]">
                          {formatBRL(Number(o.total_amount || 0))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <AdminPagination
          page={reportOrdersPagination.page}
          totalPages={reportOrdersPagination.totalPages}
          totalItems={reportOrdersPagination.totalItems}
          pageSize={reportOrdersPagination.pageSize}
          onPageChange={reportOrdersPagination.setPage}
          itemLabel="pedidos"
        />
      </div>
    </AdminLayout>
  );
}

export default function Reports() {
  return (
    <WithAdminAuth>
      <ReportsContent />
    </WithAdminAuth>
  );
}
