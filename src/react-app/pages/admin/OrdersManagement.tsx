import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ShoppingBag,
  Search,
  RefreshCw,
  CheckCircle2,
  Truck,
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

const ORDER_STATUS_OPTIONS = [
  { value: 'awaiting_payment', label: 'Aguardando Pagamento' },
  { value: 'paid', label: 'Pago' },
  { value: 'preparing', label: 'Em Separação' },
  { value: 'shipped', label: 'Enviado' },
  { value: 'delivered', label: 'Entregue' },
  { value: 'cancelled', label: 'Cancelado' },
];

function OrdersManagementContent() {
  const [orders, setOrders] = useState<OrganoOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [trackingDrafts, setTrackingDrafts] = useState<Record<number, string>>({});

  const ordersPagination = usePagination(orders, 10);

  useEffect(() => {
    ordersPagination.setPage(1);
    loadOrders();
  }, [statusFilter]);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminOrganoOrders(statusFilter, search);
      setOrders(data);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar pedidos.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPayment = async (order: OrganoOrder) => {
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

  const handleStatusChange = async (order: OrganoOrder, newStatus: string) => {
    setUpdatingId(order.id);
    try {
      await updateAdminOrganoOrder({
        orderId: order.id,
        status: newStatus,
        paymentStatus: newStatus === 'paid' ? 'approved' : undefined,
      });
      toast.success('Status atualizado!');
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao atualizar status.');
    } finally {
      setUpdatingId(null);
    }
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

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="organo-input md:w-56 text-xs"
          >
            <option value="all">Todos os status</option>
            {ORDER_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-2">
            <ShoppingBag className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            <p className="text-sm font-medium text-[#1A1A1A]">Nenhum pedido encontrado</p>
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
                      <span
                        className={`text-[10px] uppercase tracking-wider px-2 py-0.5 font-medium ${
                          order.payment_status === 'approved'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        Pagamento: {order.payment_status}
                      </span>
                    </div>
                    <p className="text-xs text-[#4A4A4A] mt-1">
                      <strong>{order.customer_name}</strong> ({order.customer_email})
                      {order.customer_phone ? ` • ${order.customer_phone}` : ''}
                    </p>
                    <p className="text-[11px] text-[#767676]">
                      {new Date(order.created_at).toLocaleString('pt-BR')} • {order.shipping_method}
                      {order.shipping_address?.city
                        ? ` • ${order.shipping_address.city}/${order.shipping_address.state}`
                        : ''}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-lg font-semibold text-[#1A1A1A]">
                      {formatBRL(order.total_amount)}
                    </p>
                    <p className="text-[11px] text-[#767676]">
                      Subtotal {formatBRL(order.subtotal)} + Frete {formatBRL(order.shipping_cost)}
                    </p>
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
                  <div className="flex flex-wrap items-center gap-2">
                    {order.payment_status !== 'approved' && (
                      <button
                        type="button"
                        disabled={updatingId === order.id}
                        onClick={() => handleConfirmPayment(order)}
                        className="organo-btn-forest px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Confirmar Pagamento</span>
                      </button>
                    )}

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
