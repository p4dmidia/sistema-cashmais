import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { Trash2, Plus, Minus, ShoppingBag, ArrowRight, Image as ImageIcon, Sparkles, AlertTriangle } from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import { supabase } from '@/react-app/lib/supabase';
import {
  type OrganoCart,
  fetchOrganoCart,
  setOrganoCartItemQuantity,
} from '@/react-app/lib/organoCart';
import { formatBRL } from '@/react-app/lib/organoCatalog';

export default function Cart() {
  const navigate = useNavigate();
  const [cart, setCart] = useState<OrganoCart | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [pendingKitBanner, setPendingKitBanner] = useState<{
    order_number: string;
    total_amount: number;
  } | null>(null);

  useEffect(() => {
    fetchOrganoCart()
      .then((c) => {
        setCart(c);
        if (!c.is_member_pricing) {
          try {
            const raw = localStorage.getItem('organo_pending_reg');
            if (raw) {
              const saved = JSON.parse(raw);
              if (saved?.cpf || saved?.email) {
                supabase
                  .rpc('organo_check_checkout_identity', {
                    p_cpf: saved.cpf || null,
                    p_email: saved.email || null,
                  })
                  .then(({ data }) => {
                    if ((data as any)?.status === 'pending_registration') {
                      setPendingKitBanner({
                        order_number: (data as any).order_number,
                        total_amount: Number((data as any).total_amount || 0),
                      });
                    } else {
                      localStorage.removeItem('organo_pending_reg');
                    }
                  });
              }
            }
          } catch {}
        }
      })
      .catch((err) => toast.error(err?.message || 'Erro ao carregar carrinho.'))
      .finally(() => setLoading(false));
  }, []);

  const handleQtyChange = async (productId: number, newQty: number) => {
    setUpdatingId(productId);
    try {
      const updated = await setOrganoCartItemQuantity(productId, newQty);
      setCart(updated);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao atualizar quantidade.');
    } finally {
      setUpdatingId(null);
    }
  };

  const totalUnitsEligible = (cart?.items || [])
    .filter((i) => i.commission_enabled)
    .reduce((s, i) => s + i.quantity, 0);

  return (
    <StoreLayout>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <h1 className="text-2xl sm:text-3xl font-medium text-[#1A1A1A] text-center mb-10">
          Carrinho de Compras
        </h1>

        {pendingKitBanner && (
          <div className="mb-8 border border-amber-300 bg-amber-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 text-xs text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-sm">
                  Você tem um Kit de Cadastro aguardando pagamento (#{pendingKitBanner.order_number})
                </p>
                <p className="text-amber-900">
                  Comprar produtos avulsos por este carrinho <strong>não ativa</strong> sua conta nem o sistema de comissões. Se você deseja concluir sua adesão ({formatBRL(pendingKitBanner.total_amount)}), finalize seu Kit de Cadastro.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/cadastro"
                className="organo-btn-forest px-4 py-2.5 text-xs uppercase tracking-wider whitespace-nowrap"
              >
                Finalizar Kit de Cadastro
              </Link>
            </div>
          </div>
        )}

        {loading ? (
          <div className="py-20 flex justify-center">
            <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="max-w-md mx-auto text-center py-16 border border-[#EFEFEF] bg-[#FAF9F6] px-6 space-y-4">
            <ShoppingBag className="w-10 h-10 text-[#BDBDBD] mx-auto stroke-[1.3]" />
            <h2 className="text-base font-medium text-[#1A1A1A]">Seu carrinho está vazio</h2>
            <p className="text-xs text-[#767676]">
              Explore nossos produtos naturais e adicione itens para continuar.
            </p>
            <Link
              to="/produtos"
              className="organo-btn-primary inline-block px-7 py-3 text-xs uppercase tracking-wider"
            >
              Ver Produtos
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 items-start">
            {/* Lista de itens */}
            <div className="lg:col-span-2 divide-y divide-[#EFEFEF] border-t border-b border-[#EFEFEF]">
              {cart.items.map((item) => (
                <div key={item.product_id} className="py-5 flex gap-4 sm:gap-5 items-center">
                  <Link
                    to={`/produto/${item.slug}`}
                    className="w-20 h-24 bg-[#FAF9F6] border border-[#EFEFEF] shrink-0 overflow-hidden flex items-center justify-center"
                  >
                    {item.main_image_url ? (
                      <img src={item.main_image_url} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-[#CCCCCC]" />
                    )}
                  </Link>

                  <div className="flex-1 min-w-0 space-y-1">
                    <Link
                      to={`/produto/${item.slug}`}
                      className="text-sm font-medium text-[#1A1A1A] hover:text-[#1F361D] line-clamp-2"
                    >
                      {item.name}
                    </Link>
                    <p className="text-xs text-[#767676]">
                      {formatBRL(item.unit_price)} / unidade
                      {cart.is_member_pricing && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 bg-[#1F361D]/10 text-[#1F361D] font-medium">
                          Preço Participante
                        </span>
                      )}
                    </p>

                    <div className="pt-2 flex items-center gap-4">
                      <div className="border border-[#DCDCDC] h-9 w-24 flex items-center justify-between px-2">
                        <button
                          type="button"
                          disabled={updatingId === item.product_id}
                          onClick={() => handleQtyChange(item.product_id, item.quantity - 1)}
                          className="p-0.5 text-[#4A4A4A] hover:text-[#1A1A1A] disabled:opacity-40"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-medium">{item.quantity}</span>
                        <button
                          type="button"
                          disabled={updatingId === item.product_id || item.quantity >= item.stock_quantity}
                          onClick={() => handleQtyChange(item.product_id, item.quantity + 1)}
                          className="p-0.5 text-[#4A4A4A] hover:text-[#1A1A1A] disabled:opacity-40"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={updatingId === item.product_id}
                        onClick={() => handleQtyChange(item.product_id, 0)}
                        className="text-xs text-[#767676] hover:text-red-600 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remover</span>
                      </button>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-[#1A1A1A]">
                      {formatBRL(item.line_total)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Resumo */}
            <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-6 space-y-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A]">
                Resumo do Pedido
              </h2>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between text-[#555555]">
                  <span>Subtotal ({cart.total_count} {cart.total_count === 1 ? 'item' : 'itens'})</span>
                  <span className="font-medium text-[#1A1A1A]">{formatBRL(cart.subtotal)}</span>
                </div>
                <div className="flex justify-between text-[#555555]">
                  <span>Frete</span>
                  <span>Calculado no checkout</span>
                </div>
              </div>

              {cart.is_member_pricing && totalUnitsEligible > 0 && (
                <div className="p-3 bg-white border border-[#1F361D]/20 text-[11px] text-[#1F361D] flex items-start gap-2">
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Preço exclusivo de participante aplicado — esta compra ativa sua participação mensal na Organo Conecta.
                  </span>
                </div>
              )}

              <div className="border-t border-[#E5E5E5] pt-4 flex justify-between items-baseline">
                <span className="text-sm font-medium text-[#1A1A1A]">Total</span>
                <span className="text-xl font-semibold text-[#1A1A1A]">
                  {formatBRL(cart.subtotal)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => navigate('/checkout')}
                className="w-full h-12 organo-btn-primary text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2"
              >
                <span>Finalizar Compra</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <Link
                to="/produtos"
                className="block text-center text-xs text-[#767676] hover:text-[#1A1A1A] underline"
              >
                Continuar comprando
              </Link>
            </div>
          </div>
        )}
      </div>
    </StoreLayout>
  );
}
