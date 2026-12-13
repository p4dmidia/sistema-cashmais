import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ShoppingBag,
  Search,
  RefreshCw,
  CheckCircle2,
  Truck,
  Eye,
  EyeOff,
  X,
  MapPin,
  User,
  Copy,
  CreditCard,
  Package,
  PackageCheck,
  Lock,
  BarChart3,
  XCircle,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import {
  type OrganoOrder,
  fetchAdminOrganoOrders,
  updateAdminOrganoOrder,
} from '@/react-app/lib/organoCart';
import { formatBRL } from '@/react-app/lib/organoCatalog';
import { supabase } from '@/react-app/lib/supabase';

const DEFAULT_LOGISTICS_PASSWORD = 'organo2026';

const ORDER_STATUS_OPTIONS = [
  { value: 'awaiting_payment', label: 'Aguardando Pagamento' },
  { value: 'paid', label: 'Pago' },
  { value: 'preparing', label: 'Em Separação' },
  { value: 'shipped', label: 'Enviado' },
  { value: 'delivered', label: 'Entregue' },
  { value: 'cancelled', label: 'Cancelado' },
];

const ACTIVE_STATUS_FILTER_OPTIONS = ORDER_STATUS_OPTIONS.filter(
  (o) => o.value !== 'delivered' && o.value !== 'cancelled'
);

function isOrderCancelled(o: OrganoOrder): boolean {
  if (o.payment_status === 'approved') return false;
  return (
    o.status === 'cancelled' ||
    ['cancelled', 'rejected', 'refunded'].includes(String(o.payment_status || '').toLowerCase())
  );
}

function getPaymentStatusMeta(status?: string | null): { label: string; badgeClass: string } {
  switch ((status || '').toLowerCase()) {
    case 'approved':
      return { label: 'Aprovado', badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200' };
    case 'rejected':
      return { label: 'Recusado', badgeClass: 'bg-red-50 text-red-700 border border-red-200' };
    case 'cancelled':
      return { label: 'Cancelado', badgeClass: 'bg-red-50 text-red-700 border border-red-200' };
    case 'refunded':
      return { label: 'Reembolsado', badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200' };
    case 'pending':
    default:
      return { label: 'Pendente', badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200' };
  }
}

type OrdersTab = 'active' | 'delivered' | 'cancelled';
type DeliveredPeriod = 'all' | 'today' | '7d' | 'this_month' | 'last_month';

function extractShortProductName(rawName: string): string {
  const clean = String(rawName || 'Produto').trim();
  // Quebra antes de travessões longos (– / —) ou pipe (|) para manter o nome curto limpo (ex: "Amargol .fase 2", "Depurgem .Q21")
  const split = clean.split(/\s*[–—|]\s*/);
  const first = (split[0] || clean).trim();
  return first.length >= 3 ? first : clean;
}

function OrdersManagementContent() {
  const [allOrders, setAllOrders] = useState<OrganoOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<OrdersTab>('active');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deliveredPeriod, setDeliveredPeriod] = useState<DeliveredPeriod>('all');
  const [search, setSearch] = useState('');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [trackingDrafts, setTrackingDrafts] = useState<Record<number, string>>({});
  const [selectedOrder, setSelectedOrder] = useState<OrganoOrder | null>(null);

  // Senha interna da logística para confirmar/alterar status Entregue
  const [logisticsPassword, setLogisticsPassword] = useState<string>(DEFAULT_LOGISTICS_PASSWORD);
  const [deliveryModal, setDeliveryModal] = useState<{
    order: OrganoOrder;
    targetStatus: string;
  } | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [showDeliveryPass, setShowDeliveryPass] = useState(false);

  const formatCpfDisplay = (raw?: string | null) => {
    const d = (raw || '').replace(/\D/g, '');
    if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    return raw || 'Não informado';
  };

  const formatCepDisplay = (raw?: string | null) => {
    const d = (raw || '').replace(/\D/g, '');
    if (d.length === 8) return d.replace(/(\d{5})(\d{3})/, '$1-$2');
    return raw || '-';
  };

  const isPickupOrder = (order: OrganoOrder) => {
    const m = (order.shipping_method || '').toUpperCase();
    const addrMode = (order.shipping_address?.mode || '').toUpperCase();
    return m === 'RETIRADA' || addrMode === 'RETIRADA' || m.includes('RETIRAR');
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado!`);
    } catch {
      toast.error('Não foi possível copiar automaticamente.');
    }
  };

  const handleCopyMelhorEnvioSummary = (order: OrganoOrder) => {
    const addr = order.shipping_address || {};
    const details = addr.shipping_details;
    const carrierLine = details?.company
      ? `${details.company} — ${details.name || order.shipping_method}`
      : order.shipping_method || 'Não informado';
    const itemsText = (order.items || [])
      .map((it) => `- ${it.quantity}x ${it.product_name} (${formatBRL(it.line_total)})`)
      .join('\n');

    const summary = [
      `PEDIDO: #${order.order_number}`,
      `DESTINATÁRIO: ${order.customer_name}`,
      `CPF: ${formatCpfDisplay(order.customer_cpf)}`,
      `E-MAIL: ${order.customer_email}`,
      `TELEFONE: ${order.customer_phone || 'Não informado'}`,
      isPickupOrder(order)
        ? `ENTREGA: Retirada na Loja (Santa Rosa/RS)`
        : [
            `CEP: ${formatCepDisplay(addr.cep)}`,
            `ENDEREÇO: ${addr.street || '-'}, ${addr.number || 'S/N'}${addr.complement ? ` — ${addr.complement}` : ''}`,
            `BAIRRO: ${addr.neighborhood || '-'}`,
            `CIDADE/UF: ${addr.city || '-'}/${addr.state || '-'}`,
          ].join('\n'),
      `FRETE ESCOLHIDO (MELHOR ENVIO): ${carrierLine} (${formatBRL(order.shipping_cost)})${details?.delivery_label ? ` — ${details.delivery_label}` : ''}`,
      `ITENS:\n${itemsText}`,
    ].join('\n');

    copyText(summary, 'Resumo completo p/ Melhor Envio');
  };

  const activeOrders = useMemo(
    () => allOrders.filter((o) => o.status !== 'delivered' && !isOrderCancelled(o)),
    [allOrders]
  );

  const deliveredOrdersAll = useMemo(
    () => allOrders.filter((o) => o.status === 'delivered'),
    [allOrders]
  );

  const cancelledOrdersAll = useMemo(
    () => allOrders.filter((o) => isOrderCancelled(o)),
    [allOrders]
  );

  const deliveredOrdersFiltered = useMemo(() => {
    if (deliveredPeriod === 'all') return deliveredOrdersAll;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOf7d = startOfToday - 6 * 24 * 60 * 60 * 1000;
    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();

    return deliveredOrdersAll.filter((o) => {
      const ts = new Date(o.created_at).getTime();
      if (deliveredPeriod === 'today') return ts >= startOfToday;
      if (deliveredPeriod === '7d') return ts >= startOf7d;
      if (deliveredPeriod === 'this_month') return ts >= startOfThisMonth;
      if (deliveredPeriod === 'last_month') return ts >= startOfLastMonth && ts < startOfThisMonth;
      return true;
    });
  }, [deliveredOrdersAll, deliveredPeriod]);

  const visibleOrders = useMemo(() => {
    if (activeTab === 'delivered') return deliveredOrdersFiltered;
    if (activeTab === 'cancelled') return cancelledOrdersAll;
    if (statusFilter === 'all') return activeOrders;
    return activeOrders.filter((o) => o.status === statusFilter);
  }, [activeTab, activeOrders, cancelledOrdersAll, statusFilter, deliveredOrdersFiltered]);

  // Agrupamento de produtos entregues (soma quantidade por produto)
  const deliveredProductSummary = useMemo(() => {
    const map = new Map<
      string,
      { key: string; shortName: string; fullName: string; quantity: number; ordersCount: number }
    >();

    for (const order of deliveredOrdersFiltered) {
      const seenInOrder = new Set<string>();
      for (const item of order.items || []) {
        const shortName = extractShortProductName(item.product_name);
        const key = shortName.toLowerCase();
        const existing = map.get(key);
        const qty = Number(item.quantity || 0);
        if (existing) {
          existing.quantity += qty;
          if (!seenInOrder.has(key)) {
            existing.ordersCount += 1;
            seenInOrder.add(key);
          }
        } else {
          map.set(key, {
            key,
            shortName,
            fullName: item.product_name,
            quantity: qty,
            ordersCount: 1,
          });
          seenInOrder.add(key);
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => b.quantity - a.quantity);
  }, [deliveredOrdersFiltered]);

  const totalDeliveredUnits = useMemo(
    () => deliveredProductSummary.reduce((acc, p) => acc + p.quantity, 0),
    [deliveredProductSummary]
  );

  const ordersPagination = usePagination(visibleOrders, 10);

  useEffect(() => {
    loadOrders();
    // Carrega senha customizada da logística se existir em organo_mlm_settings (silencioso)
    supabase
      .from('organo_mlm_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
      .then(
        ({ data }) => {
          const customPass = (data as any)?.delivery_confirm_password;
          if (typeof customPass === 'string' && customPass.trim().length > 0) {
            setLogisticsPassword(customPass.trim());
          }
        },
        () => {}
      );
  }, []);

  useEffect(() => {
    ordersPagination.setPage(1);
  }, [activeTab, statusFilter, deliveredPeriod]);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminOrganoOrders('all', search);
      setAllOrders(data);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar pedidos.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPayment = async (order: OrganoOrder, confirmReopen = false) => {
    if (confirmReopen) {
      const ok = window.confirm(
        `O pedido #${order.order_number} consta como ${getPaymentStatusMeta(order.payment_status).label.toUpperCase()}.\n\nConfirma que o cliente pagou e deseja aprovar manualmente e baixar o estoque?`
      );
      if (!ok) return;
    }
    setUpdatingId(order.id);
    try {
      await updateAdminOrganoOrder({
        orderId: order.id,
        status: 'paid',
        paymentStatus: 'approved',
      });
      toast.success(`Pagamento do pedido #${order.order_number} confirmado!`);
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao confirmar pagamento.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCancelOrder = async (order: OrganoOrder) => {
    const ok = window.confirm(
      `Cancelar o pedido #${order.order_number} de ${order.customer_name}?`
    );
    if (!ok) return;
    setUpdatingId(order.id);
    try {
      await updateAdminOrganoOrder({
        orderId: order.id,
        status: 'cancelled',
        paymentStatus: order.payment_status === 'approved' ? undefined : 'cancelled',
      });
      toast.success(`Pedido #${order.order_number} cancelado.`);
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao cancelar pedido.');
    } finally {
      setUpdatingId(null);
    }
  };

  const executeStatusUpdate = async (order: OrganoOrder, newStatus: string) => {
    setUpdatingId(order.id);
    try {
      await updateAdminOrganoOrder({
        orderId: order.id,
        status: newStatus,
        paymentStatus: newStatus === 'paid' ? 'approved' : undefined,
      });
      if (newStatus === 'delivered') {
        toast.success(`Pedido #${order.order_number} marcado como Entregue e movido para a aba Entregues!`);
      } else {
        toast.success('Status atualizado!');
      }
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao atualizar status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleStatusChange = async (order: OrganoOrder, newStatus: string) => {
    if (newStatus === order.status) return;
    // Exige senha interna da logística para marcar como Entregue ou reabrir um pedido já entregue
    if (newStatus === 'delivered' || order.status === 'delivered') {
      setPasswordInput('');
      setPasswordError('');
      setShowDeliveryPass(false);
      setDeliveryModal({ order, targetStatus: newStatus });
      return;
    }
    await executeStatusUpdate(order, newStatus);
  };

  const handleConfirmDeliveryPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryModal) return;

    if (passwordInput.trim() !== logisticsPassword) {
      setPasswordError('Senha da logística incorreta. Tente novamente.');
      return;
    }

    const { order, targetStatus } = deliveryModal;
    setDeliveryModal(null);
    setPasswordInput('');
    setPasswordError('');
    await executeStatusUpdate(order, targetStatus);
  };

  const handleSaveTracking = async (order: OrganoOrder) => {
    const code = trackingDrafts[order.id] ?? order.tracking_code ?? '';
    setUpdatingId(order.id);
    try {
      await updateAdminOrganoOrder({
        orderId: order.id,
        trackingCode: code,
        status: code && order.status === 'paid' ? 'shipped' : undefined,
      });
      toast.success('Código de rastreio salvo!');
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar rastreio.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold mb-1">
              Vendas & Logística
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A]">Gestão de Pedidos</h1>
            <p className="text-sm text-[#767676] mt-1">
              Acompanhe pedidos do e-commerce e kits de cadastro, confirme pagamentos e informe códigos de rastreio.
            </p>
          </div>
          <button
            type="button"
            onClick={loadOrders}
            disabled={loading}
            className="organo-btn-outline px-3.5 py-2.5 text-xs inline-flex items-center gap-1.5 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {/* Abas: Em Andamento x Entregues x Cancelados */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E5E5]">
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider border-b-2 transition-colors inline-flex items-center gap-2 ${
              activeTab === 'active'
                ? 'border-[#1F361D] text-[#1F361D]'
                : 'border-transparent text-[#767676] hover:text-[#1A1A1A]'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Em Andamento</span>
            <span className="px-2 py-0.5 text-[11px] bg-[#FAF9F6] border border-[#E5E5E5] text-[#1A1A1A]">
              {activeOrders.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('delivered')}
            className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider border-b-2 transition-colors inline-flex items-center gap-2 ${
              activeTab === 'delivered'
                ? 'border-[#1F361D] text-[#1F361D]'
                : 'border-transparent text-[#767676] hover:text-[#1A1A1A]'
            }`}
          >
            <PackageCheck className="w-4 h-4" />
            <span>Entregues</span>
            <span className="px-2 py-0.5 text-[11px] bg-[#1F361D]/10 text-[#1F361D]">
              {deliveredOrdersAll.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cancelled')}
            className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider border-b-2 transition-colors inline-flex items-center gap-2 ${
              activeTab === 'cancelled'
                ? 'border-[#1F361D] text-[#1F361D]'
                : 'border-transparent text-[#767676] hover:text-[#1A1A1A]'
            }`}
          >
            <XCircle className="w-4 h-4" />
            <span>Cancelados</span>
            <span className="px-2 py-0.5 text-[11px] bg-red-50 border border-red-200 text-red-700">
              {cancelledOrdersAll.length}
            </span>
          </button>
        </div>

        {/* Resumo de Produtos Entregues (visível na aba Entregues) */}
        {activeTab === 'delivered' && !loading && (
          <div className="bg-white border border-[#E5E5E5] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#F0F0F0] pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#1A1A1A] flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#1F361D]" />
                  <span>Resumo de Produtos Entregues</span>
                </h2>
                <p className="text-xs text-[#767676] mt-0.5">
                  Quantidade total expedida agrupada por produto nos pedidos entregues listados abaixo.
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E5E5] text-[#4A4A4A]">
                  Pedidos: <strong className="text-[#1A1A1A]">{deliveredOrdersFiltered.length}</strong>
                </span>
                <span className="px-2.5 py-1 bg-[#1F361D]/10 text-[#1F361D] font-semibold">
                  Total de Unidades: {totalDeliveredUnits} un
                </span>
              </div>
            </div>

            {deliveredProductSummary.length === 0 ? (
              <p className="text-xs text-[#767676]">
                Nenhum produto entregue encontrado neste filtro.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {deliveredProductSummary.map((prod) => (
                  <div
                    key={prod.key}
                    className="border border-[#E5E5E5] bg-[#FAF9F6] p-3.5 flex items-center justify-between gap-3"
                    title={prod.fullName}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1A1A1A] truncate">
                        {prod.shortName}
                      </p>
                      <p className="text-[11px] text-[#767676] mt-0.5">
                        em {prod.ordersCount} {prod.ordersCount === 1 ? 'pedido' : 'pedidos'}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 bg-[#1F361D] text-white text-xs font-semibold shrink-0">
                      {prod.quantity} un
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Filtros */}
        <div className="flex flex-col md:flex-row gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadOrders();
            }}
            className="relative flex-1 flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#767676] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por número do pedido, nome ou e-mail..."
                className="organo-input pl-9"
              />
            </div>
            <button type="submit" className="organo-btn-forest px-4 text-xs">
              Buscar
            </button>
          </form>

          {activeTab === 'active' ? (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="organo-input md:w-56 text-xs"
            >
              <option value="all">Todos em andamento</option>
              {ACTIVE_STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : activeTab === 'delivered' ? (
            <select
              value={deliveredPeriod}
              onChange={(e) => setDeliveredPeriod(e.target.value as DeliveredPeriod)}
              className="organo-input md:w-56 text-xs"
            >
              <option value="all">Todo o período</option>
              <option value="today">Hoje</option>
              <option value="7d">Últimos 7 dias</option>
              <option value="this_month">Este mês</option>
              <option value="last_month">Mês anterior</option>
            </select>
          ) : null}
        </div>

        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-2">
            {activeTab === 'delivered' ? (
              <PackageCheck className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            ) : activeTab === 'cancelled' ? (
              <XCircle className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            ) : (
              <ShoppingBag className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            )}
            <p className="text-sm font-medium text-[#1A1A1A]">
              {activeTab === 'delivered'
                ? 'Nenhum pedido entregue encontrado neste filtro'
                : activeTab === 'cancelled'
                  ? 'Nenhum pedido cancelado ou recusado'
                  : 'Nenhum pedido em andamento encontrado'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {ordersPagination.paginatedItems.map((order) => (
              <div key={order.id} className="bg-white border border-[#E5E5E5] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F2F2F2] pb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#1A1A1A]">
                        #{order.order_number}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] text-[#4A4A4A]">
                        {order.order_type === 'registration_kit' ? 'Kit Cadastro' : 'E-commerce'}
                      </span>
                      {(() => {
                        const pm = getPaymentStatusMeta(order.payment_status);
                        return (
                          <span
                            className={`text-[10px] uppercase tracking-wider px-2 py-0.5 font-medium ${pm.badgeClass}`}
                          >
                            Pagamento: {pm.label}
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-xs text-[#4A4A4A] mt-1">
                      <strong>{order.customer_name}</strong> ({order.customer_email})
                      {order.customer_phone ? ` • ${order.customer_phone}` : ''}
                    </p>
                    <p className="text-[11px] text-[#767676]">
                      {new Date(order.created_at).toLocaleString('pt-BR')} •{' '}
                      <strong className="text-[#1F361D]">{order.shipping_method}</strong>
                      {order.shipping_address?.city
                        ? ` • ${order.shipping_address.city}/${order.shipping_address.state}`
                        : ''}
                      {order.shipping_address?.cep ? ` • CEP ${formatCepDisplay(order.shipping_address.cep)}` : ''}
                    </p>
                    {!isPickupOrder(order) && order.shipping_address?.street && (
                      <p className="text-[11px] text-[#555555] mt-0.5 inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#6F8241] shrink-0" />
                        <span>
                          {order.shipping_address.street}, {order.shipping_address.number || 'S/N'}
                          {order.shipping_address.complement ? ` (${order.shipping_address.complement})` : ''}
                          {order.shipping_address.neighborhood ? ` — ${order.shipping_address.neighborhood}` : ''}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="text-right space-y-1.5">
                    <div>
                      <p className="text-lg font-semibold text-[#1A1A1A]">
                        {formatBRL(order.total_amount)}
                      </p>
                      <p className="text-[11px] text-[#767676]">
                        Subtotal {formatBRL(order.subtotal)} + Frete {formatBRL(order.shipping_cost)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(order)}
                      className="organo-btn-outline px-3 py-1.5 text-[11px] inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#1F361D]" />
                      <span>Ver Detalhes / Envio</span>
                    </button>
                  </div>
                </div>

                {/* Itens */}
                <div className="text-xs space-y-1 bg-[#FAF9F6] p-3 border border-[#F0F0F0]">
                  {(order.items || []).map((it) => (
                    <div key={it.id} className="flex justify-between">
                      <span>
                        {it.quantity}x {it.product_name}
                      </span>
                      <span className="font-medium">{formatBRL(it.line_total)}</span>
                    </div>
                  ))}
                </div>

                {/* Ações Admin */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {isOrderCancelled(order) ? (
                    <>
                      <p className="text-xs text-[#767676] italic">
                        Pedido cancelado/expirado — estoque não descontado e entrega bloqueada.
                      </p>
                      <button
                        type="button"
                        disabled={updatingId === order.id}
                        onClick={() => handleConfirmPayment(order, true)}
                        className="px-3 py-1.5 text-[11px] border border-[#E5E5E5] text-[#555555] hover:border-[#1F361D] hover:text-[#1F361D] transition-colors"
                      >
                        Reabrir e Confirmar Pagamento Manual
                      </button>
                    </>
                  ) : order.payment_status !== 'approved' ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => handleConfirmPayment(order)}
                          className="organo-btn-forest px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirmar Pagamento</span>
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => handleCancelOrder(order)}
                          className="px-3 py-2 text-xs border border-red-200 text-red-700 hover:bg-red-50 transition-colors inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancelar</span>
                        </button>
                      </div>
                      <span className="text-[11px] text-[#767676]">
                        Aguardando pagamento para liberar separação e entrega
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={order.status}
                          disabled={updatingId === order.id}
                          onChange={(e) => handleStatusChange(order, e.target.value)}
                          className="organo-input w-auto py-1.5 text-xs"
                        >
                          {ORDER_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>

                        {order.status !== 'delivered' && (
                          <button
                            type="button"
                            disabled={updatingId === order.id}
                            onClick={() => handleStatusChange(order, 'delivered')}
                            className="px-3 py-1.5 text-xs border border-[#1F361D]/40 bg-[#1F361D]/5 text-[#1F361D] hover:bg-[#1F361D] hover:text-white transition-colors inline-flex items-center gap-1.5 font-medium"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Marcar Entregue</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Truck className="w-4 h-4 text-[#767676]" />
                        <input
                          type="text"
                          value={trackingDrafts[order.id] ?? order.tracking_code ?? ''}
                          onChange={(e) =>
                            setTrackingDrafts((p) => ({ ...p, [order.id]: e.target.value }))
                          }
                          placeholder="Código de rastreio"
                          className="organo-input w-44 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => handleSaveTracking(order)}
                          className="organo-btn-outline px-3 py-1.5 text-xs"
                        >
                          Salvar
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))}
            <AdminPagination
              page={ordersPagination.page}
              totalPages={ordersPagination.totalPages}
              totalItems={ordersPagination.totalItems}
              pageSize={ordersPagination.pageSize}
              onPageChange={ordersPagination.setPage}
              itemLabel="pedidos"
            />
          </div>
        )}
      </div>

      {/* Modal Detalhes Completos do Pedido & Melhor Envio */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-3xl max-h-[90vh] flex flex-col my-auto">
            <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-semibold text-[#1A1A1A]">
                    Pedido #{selectedOrder.order_number}
                  </h2>
                  <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] text-[#4A4A4A]">
                    {selectedOrder.order_type === 'registration_kit' ? 'Kit Cadastro' : 'E-commerce'}
                  </span>
                  {(() => {
                    const pm = getPaymentStatusMeta(selectedOrder.payment_status);
                    return (
                      <span
                        className={`text-[10px] uppercase tracking-wider px-2 py-0.5 font-medium ${pm.badgeClass}`}
                      >
                        Pagamento: {pm.label}
                      </span>
                    );
                  })()}
                </div>
                <p className="text-xs text-[#767676] mt-0.5">
                  Realizado em {new Date(selectedOrder.created_at).toLocaleString('pt-BR')}
                  {selectedOrder.paid_at
                    ? ` • Pago em ${new Date(selectedOrder.paid_at).toLocaleString('pt-BR')}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs">
              {/* Bloco Destaque: Frete Escolhido (Melhor Envio) */}
              <div className="bg-[#1F361D]/5 border border-[#1F361D]/25 p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F361D] flex items-center gap-1.5">
                    <Truck className="w-4 h-4" />
                    <span>Frete Escolhido (Melhor Envio)</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleCopyMelhorEnvioSummary(selectedOrder)}
                    className="organo-btn-forest px-3 py-1.5 text-[11px] inline-flex items-center gap-1.5 self-start sm:self-auto"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar Dados p/ Melhor Envio</span>
                  </button>
                </div>

                {isPickupOrder(selectedOrder) ? (
                  <p className="text-sm font-semibold text-[#1A1A1A]">
                    Retirada na Loja / Unidade — Santa Rosa/RS (Frete Grátis)
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div className="bg-white border border-[#E5E5E5] p-3">
                      <p className="text-[10px] uppercase tracking-wider text-[#767676]">
                        Transportadora / Modalidade
                      </p>
                      <p className="text-sm font-semibold text-[#1A1A1A] mt-0.5">
                        {selectedOrder.shipping_address?.shipping_details?.company
                          ? `${selectedOrder.shipping_address.shipping_details.company} — ${
                              selectedOrder.shipping_address.shipping_details.name ||
                              selectedOrder.shipping_method
                            }`
                          : selectedOrder.shipping_method || 'Não informado'}
                      </p>
                      {selectedOrder.shipping_address?.shipping_details?.id && (
                        <p className="text-[11px] text-[#767676] font-mono mt-0.5">
                          ID Serviço ME: {selectedOrder.shipping_address.shipping_details.id}
                        </p>
                      )}
                    </div>
                    <div className="bg-white border border-[#E5E5E5] p-3">
                      <p className="text-[10px] uppercase tracking-wider text-[#767676]">
                        Valor do Frete Pago
                      </p>
                      <p className="text-sm font-semibold text-[#1F361D] mt-0.5">
                        {formatBRL(selectedOrder.shipping_cost)}
                      </p>
                      {selectedOrder.shipping_address?.shipping_details?.delivery_label && (
                        <p className="text-[11px] text-[#767676] mt-0.5">
                          Prazo: {selectedOrder.shipping_address.shipping_details.delivery_label}
                        </p>
                      )}
                    </div>
                    <div className="bg-white border border-[#E5E5E5] p-3">
                      <p className="text-[10px] uppercase tracking-wider text-[#767676]">
                        Código de Rastreio
                      </p>
                      <p className="text-sm font-mono font-semibold text-[#1A1A1A] mt-0.5">
                        {selectedOrder.tracking_code || 'Ainda não informado'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Grid Destinatário + Endereço Completo */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-[#E5E5E5] p-4 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-1.5 border-b border-[#F0F0F0] pb-2">
                    <User className="w-3.5 h-3.5 text-[#1F361D]" />
                    <span>Dados do Destinatário</span>
                  </h3>
                  <div className="space-y-1.5 text-[#4A4A4A]">
                    <p>
                      <span className="text-[#767676]">Nome:</span>{' '}
                      <strong className="text-[#1A1A1A]">{selectedOrder.customer_name}</strong>
                    </p>
                    <p className="flex items-center justify-between gap-2">
                      <span>
                        <span className="text-[#767676]">CPF:</span>{' '}
                        <strong className="font-mono text-[#1A1A1A]">
                          {formatCpfDisplay(selectedOrder.customer_cpf)}
                        </strong>
                      </span>
                      {selectedOrder.customer_cpf && (
                        <button
                          type="button"
                          onClick={() => copyText(selectedOrder.customer_cpf || '', 'CPF')}
                          className="text-[11px] text-[#1F361D] hover:underline inline-flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" /> Copiar
                        </button>
                      )}
                    </p>
                    <p>
                      <span className="text-[#767676]">E-mail:</span>{' '}
                      <strong className="text-[#1A1A1A]">{selectedOrder.customer_email}</strong>
                    </p>
                    <p>
                      <span className="text-[#767676]">Telefone / WhatsApp:</span>{' '}
                      <strong className="text-[#1A1A1A]">
                        {selectedOrder.customer_phone || 'Não informado'}
                      </strong>
                    </p>
                    {selectedOrder.referred_by_code && (
                      <p>
                        <span className="text-[#767676]">Código de Indicação:</span>{' '}
                        <strong className="font-mono text-[#1F361D]">
                          {selectedOrder.referred_by_code}
                        </strong>
                      </p>
                    )}
                  </div>
                </div>

                <div className="border border-[#E5E5E5] p-4 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-1.5 border-b border-[#F0F0F0] pb-2">
                    <MapPin className="w-3.5 h-3.5 text-[#1F361D]" />
                    <span>Endereço de Entrega</span>
                  </h3>
                  {isPickupOrder(selectedOrder) ? (
                    <p className="text-[#555555]">
                      Cliente optou por <strong>Retirada na Loja</strong> (Santa Rosa/RS).
                    </p>
                  ) : (
                    <div className="space-y-1.5 text-[#4A4A4A]">
                      <p className="flex items-center justify-between gap-2">
                        <span>
                          <span className="text-[#767676]">CEP:</span>{' '}
                          <strong className="font-mono text-[#1A1A1A]">
                            {formatCepDisplay(selectedOrder.shipping_address?.cep)}
                          </strong>
                        </span>
                        {selectedOrder.shipping_address?.cep && (
                          <button
                            type="button"
                            onClick={() =>
                              copyText(selectedOrder.shipping_address?.cep || '', 'CEP')
                            }
                            className="text-[11px] text-[#1F361D] hover:underline inline-flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" /> Copiar CEP
                          </button>
                        )}
                      </p>
                      <p>
                        <span className="text-[#767676]">Logradouro:</span>{' '}
                        <strong className="text-[#1A1A1A]">
                          {selectedOrder.shipping_address?.street || '-'},{' '}
                          {selectedOrder.shipping_address?.number || 'S/N'}
                        </strong>
                      </p>
                      {selectedOrder.shipping_address?.complement && (
                        <p>
                          <span className="text-[#767676]">Complemento:</span>{' '}
                          <strong className="text-[#1A1A1A]">
                            {selectedOrder.shipping_address.complement}
                          </strong>
                        </p>
                      )}
                      <p>
                        <span className="text-[#767676]">Bairro:</span>{' '}
                        <strong className="text-[#1A1A1A]">
                          {selectedOrder.shipping_address?.neighborhood || '-'}
                        </strong>
                      </p>
                      <p>
                        <span className="text-[#767676]">Cidade / UF:</span>{' '}
                        <strong className="text-[#1A1A1A]">
                          {selectedOrder.shipping_address?.city || '-'} /{' '}
                          {selectedOrder.shipping_address?.state || '-'}
                        </strong>
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Itens do Pedido */}
              <div className="border border-[#E5E5E5] p-4 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-1.5 border-b border-[#F0F0F0] pb-2">
                  <Package className="w-3.5 h-3.5 text-[#1F361D]" />
                  <span>Itens do Pedido ({(selectedOrder.items || []).length})</span>
                </h3>
                <div className="divide-y divide-[#F0F0F0]">
                  {(selectedOrder.items || []).map((it) => (
                    <div key={it.id} className="py-2 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-[#1A1A1A]">
                          {it.quantity}x {it.product_name}
                        </p>
                        <p className="text-[11px] text-[#767676]">
                          Unitário: {formatBRL(it.unit_price)}
                        </p>
                      </div>
                      <p className="font-semibold text-[#1A1A1A] whitespace-nowrap">
                        {formatBRL(it.line_total)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Resumo Financeiro e Pagamento */}
              <div className="border border-[#E5E5E5] bg-[#FAF9F6] p-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-1.5 border-b border-[#E5E5E5] pb-2">
                  <CreditCard className="w-3.5 h-3.5 text-[#1F361D]" />
                  <span>Pagamento &amp; Valores</span>
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div>
                    <p className="text-[10px] uppercase text-[#767676]">Forma de Pagamento</p>
                    <p className="font-semibold text-[#1A1A1A] uppercase mt-0.5">
                      {selectedOrder.payment_method === 'credit_card' ? 'Cartão de Crédito' : 'PIX'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-[#767676]">Subtotal</p>
                    <p className="font-semibold text-[#1A1A1A] mt-0.5">
                      {formatBRL(selectedOrder.subtotal)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-[#767676]">Frete</p>
                    <p className="font-semibold text-[#1A1A1A] mt-0.5">
                      {formatBRL(selectedOrder.shipping_cost)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-[#767676]">Total Pago</p>
                    <p className="text-sm font-bold text-[#1F361D] mt-0.5">
                      {formatBRL(selectedOrder.total_amount)}
                    </p>
                  </div>
                </div>
                {selectedOrder.payment_external_id && (
                  <p className="text-[11px] text-[#767676] pt-1 font-mono">
                    ID Pagamento ({selectedOrder.payment_provider}): {selectedOrder.payment_external_id}
                  </p>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-[#E5E5E5] bg-[#FAF9F6] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => handleCopyMelhorEnvioSummary(selectedOrder)}
                className="organo-btn-outline px-4 py-2 text-xs inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar Dados p/ Melhor Envio</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="organo-btn-primary px-5 py-2 text-xs uppercase tracking-wider"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL DE SENHA DA LOGÍSTICA PARA CONFIRMAR ENTREGA */}
      {deliveryModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-md shadow-xl">
            <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#1F361D]" />
                <h2 className="text-base font-semibold text-[#1A1A1A]">
                  {deliveryModal.targetStatus === 'delivered'
                    ? 'Confirmar Entrega do Pedido'
                    : 'Alterar Status de Pedido Entregue'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDeliveryModal(null)}
                className="p-1 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDeliveryPassword} className="p-6 space-y-4">
              <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-3.5 text-xs space-y-1">
                <p className="font-semibold text-[#1A1A1A]">
                  Pedido #{deliveryModal.order.order_number}
                </p>
                <p className="text-[#555555]">
                  Cliente: <strong>{deliveryModal.order.customer_name}</strong>
                </p>
                <p className="text-[#767676]">
                  {deliveryModal.targetStatus === 'delivered'
                    ? 'Após confirmar, este pedido será movido automaticamente para a aba Entregues.'
                    : 'Informe a senha da logística para mover este pedido de volta para Em Andamento.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                  Senha da Equipe de Logística
                </label>
                <div className="relative">
                  <input
                    type={showDeliveryPass ? 'text' : 'password'}
                    autoFocus
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      if (passwordError) setPasswordError('');
                    }}
                    placeholder="Digite a senha interna..."
                    className="organo-input pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeliveryPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#767676] hover:text-[#1A1A1A]"
                    tabIndex={-1}
                  >
                    {showDeliveryPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {passwordError && (
                  <p className="text-xs text-red-600 mt-1.5 font-medium">{passwordError}</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setDeliveryModal(null)}
                  className="organo-btn-outline px-4 py-2 text-xs uppercase tracking-wider"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="organo-btn-forest px-5 py-2 text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  <span>Confirmar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default function OrdersManagement() {
  return (
    <WithAdminAuth>
      <OrdersManagementContent />
    </WithAdminAuth>
  );
}
