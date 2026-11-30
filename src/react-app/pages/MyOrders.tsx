import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Package, Truck, Clock, CheckCircle2, XCircle } from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import { useAuth } from '@/react-app/hooks/useAuth';
import { type OrganoOrder, fetchMyOrganoOrders } from '@/react-app/lib/organoCart';
import { formatBRL } from '@/react-app/lib/organoCatalog';

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  awaiting_payment: { label: 'Aguardando Pagamento', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  paid: { label: 'Pago', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  preparing: { label: 'Em Separação', color: 'bg-blue-50 text-blue-800 border-blue-200' },
  shipped: { label: 'Enviado', color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  delivered: { label: 'Entregue', color: 'bg-[#1F361D]/10 text-[#1F361D] border-[#1F361D]/20' },
  cancelled: { label: 'Cancelado', color: 'bg-red-50 text-red-700 border-red-200' },
};

export default function MyOrders() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [orders, setOrders] = useState<OrganoOrder[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    fetchMyOrganoOrders()
      .then(setOrders)
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, [user, authLoading, navigate]);

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Histórico de Compras
            </p>
            <h1 className="text-2xl font-medium text-[#1A1A1A] mt-1">Meus Pedidos</h1>
            <p className="text-xs text-[#767676] mt-1">
              Acompanhe suas compras, kit de adesão e entregas na Organo Conecta.
            </p>
          </div>
          <Link to="/produtos" className="organo-btn-primary px-5 py-2.5 text-xs uppercase tracking-wider self-start">
            Nova Compra
          </Link>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : orders.length === 0 ? (
          <div className="py-16 text-center bg-[#FAF9F6] border border-[#EFEFEF] space-y-3">
            <Package className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            <p className="text-sm font-medium text-[#1A1A1A]">Você ainda não realizou pedidos</p>
            <Link to="/produtos" className="organo-btn-primary inline-block px-6 py-2.5 text-xs uppercase tracking-wider">
              Explorar Produtos
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const st = STATUS_MAP[order.status] || { label: order.status, color: 'bg-gray-50 text-gray-700 border-gray-200' };
              return (
                <div key={order.id} className="border border-[#E5E5E5] bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2F2F2] pb-3">
                    <div>
                      <p className="text-sm font-semibold text-[#1A1A1A]">
                        Pedido #{order.order_number}
                      </p>
                      <p className="text-[11px] text-[#767676]">
                        {new Date(order.created_at).toLocaleString('pt-BR')} •{' '}
                        {order.order_type === 'registration_kit' ? 'Kit de Cadastro' : 'Compra na Loja'}
                      </p>
                    </div>
                    <span className={`px-2.5 py-1 text-[11px] font-medium border ${st.color} inline-flex items-center gap-1`}>
                      {order.status === 'delivered' || order.status === 'paid' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : order.status === 'cancelled' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {st.label}
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    {(order.items || []).map((it) => (
                      <div key={it.id} className="flex justify-between text-[#333333]">
                        <span>
                          {it.quantity}x {it.product_name}
                        </span>
                        <span className="font-medium">{formatBRL(it.line_total)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#F2F2F2] text-xs">
                    <div className="text-[#767676]">
                      {order.tracking_code ? (
                        <span className="inline-flex items-center gap-1.5 text-[#1F361D] font-medium">
                          <Truck className="w-3.5 h-3.5" />
                          Rastreio: <span className="font-mono">{order.tracking_code}</span>
                        </span>
                      ) : (
                        <span>Frete: {order.shipping_method} ({formatBRL(order.shipping_cost)})</span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-[#1A1A1A]">
                      Total: {formatBRL(order.total_amount)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}
