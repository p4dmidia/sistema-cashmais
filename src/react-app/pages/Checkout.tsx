import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import {
  CheckCircle2,
  Truck,
  CreditCard,
  QrCode,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  UserCheck,
  X,
} from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import OrganoPixPaymentBox, { type OrganoPixData } from '@/react-app/components/OrganoPixPaymentBox';
import { useAuth } from '@/react-app/hooks/useAuth';
import { supabase } from '@/react-app/lib/supabase';
import {
  type OrganoCart,
  fetchOrganoCart,
  createOrganoOrder,
} from '@/react-app/lib/organoCart';
import { formatBRL } from '@/react-app/lib/organoCatalog';
import {
  type OrganoShippingOption,
  STORE_PICKUP_OPTION,
  calculateOrganoShipping,
} from '@/react-app/lib/organoShipping';

export default function Checkout() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [cart, setCart] = useState<OrganoCart | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Dados cliente
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [cpf, setCpf] = useState('');
  const [phone, setPhone] = useState('');

  // Endereço
  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [loadingCep, setLoadingCep] = useState(false);

  // Frete (Melhor Envio + Retirada) & Pagamento
  const [deliveryMode, setDeliveryMode] = useState<'delivery' | 'pickup'>('delivery');
  const [shippingOptions, setShippingOptions] = useState<OrganoShippingOption[]>([]);
  const [selectedShipping, setSelectedShipping] = useState<OrganoShippingOption | null>(null);
  const [loadingShipping, setLoadingShipping] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'credit_card'>('pix');

  // Pedido criado
  const [createdOrder, setCreatedOrder] = useState<{
    id: number;
    order_number: string;
    total_amount: number;
    payment_method: 'pix' | 'credit_card';
    pixData?: OrganoPixData | null;
    mpInitPoint?: string | null;
    mpMessage?: string | null;
    isKitOrder?: boolean;
  } | null>(null);

  // Trava inteligente de Kit de Adesão pendente ou Participante já ativo no Checkout
  const [pendingKitModal, setPendingKitModal] = useState<{
    first_name?: string;
    order_id: number;
    order_number: string;
    total_amount: number;
    subtotal?: number;
    shipping_cost?: number;
    shipping_method?: string;
  } | null>(null);
  const [confirmRetailOnly, setConfirmRetailOnly] = useState(false);
  const [activeAffiliateModal, setActiveAffiliateModal] = useState<{ first_name?: string } | null>(null);
  const [resumingKitPayment, setResumingKitPayment] = useState(false);
  const [topPendingBanner, setTopPendingBanner] = useState<{
    order_number: string;
    total_amount: number;
  } | null>(null);

  useEffect(() => {
    if (user) {
      setTopPendingBanner(null);
      return;
    }
    try {
      const raw = localStorage.getItem('organo_pending_reg');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved?.cpf && !saved?.email) return;
      supabase
        .rpc('organo_check_checkout_identity', {
          p_cpf: saved.cpf || null,
          p_email: saved.email || null,
        })
        .then(({ data }) => {
          if ((data as any)?.status === 'pending_registration') {
            setTopPendingBanner({
              order_number: (data as any).order_number,
              total_amount: Number((data as any).total_amount || 0),
            });
          } else {
            localStorage.removeItem('organo_pending_reg');
          }
        });
    } catch {}
  }, [user]);

  useEffect(() => {
    fetchOrganoCart()
      .then((c) => {
        setCart(c);
        if (c.items.length === 0) {
          toast.error('Seu carrinho está vazio.');
          navigate('/carrinho');
        }
      })
      .catch(() => navigate('/carrinho'))
      .finally(() => setLoading(false));
  }, [navigate]);

  useEffect(() => {
    if (user) {
      if (user.full_name) setName((prev) => prev || user.full_name || '');
      if (user.email) setEmail((prev) => prev || user.email || '');
      if ((user as any).cpf) setCpf((prev) => prev || (user as any).cpf || '');
      if ((user as any).phone) setPhone((prev) => prev || (user as any).phone || '');
    }
  }, [user]);

  const handleCepBlur = async () => {
    const digits = cep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setLoadingCep(true);
    setLoadingShipping(true);
    try {
      const [viaCepData, meRes] = await Promise.all([
        fetch(`https://viacep.com.br/ws/${digits}/json/`)
          .then((r) => r.json())
          .catch(() => ({ erro: true })),
        calculateOrganoShipping(
          digits,
          (cart?.items || []).map((i) => ({
            id: i.product_id,
            quantity: i.quantity,
            price: i.unit_price,
            weight_grams: 500,
            width_cm: 12,
            height_cm: 18,
            length_cm: 16,
          }))
        ).catch((err) => {
          toast.error(err?.message || 'Erro ao calcular frete.');
          return { provider: 'error', options: [] as OrganoShippingOption[] };
        }),
      ]);

      if (!viaCepData.erro) {
        setStreet(viaCepData.logradouro || '');
        setNeighborhood(viaCepData.bairro || '');
        setCity(viaCepData.localidade || '');
        setStateUf(viaCepData.uf || '');
      }

      setShippingOptions(meRes.options);
      if (meRes.options.length > 0) {
        setSelectedShipping(meRes.options[0]);
      } else {
        setSelectedShipping(null);
      }
    } finally {
      setLoadingCep(false);
      setLoadingShipping(false);
    }
  };

  const activeShippingOption =
    deliveryMode === 'pickup' ? STORE_PICKUP_OPTION : selectedShipping;
  const shippingMethod = activeShippingOption
    ? activeShippingOption.id === 'RETIRADA'
      ? 'RETIRADA'
      : activeShippingOption.name
    : 'RETIRADA';
  const shippingCost = activeShippingOption ? activeShippingOption.price : 0;

  const totalAmount = (cart?.subtotal || 0) + shippingCost;

  const executeRetailOrderCreation = async () => {
    setSubmitting(true);
    try {
      const order = await createOrganoOrder({
        customer: { name: name.trim(), email: email.trim(), cpf: cpf.trim(), phone: phone.trim() },
        shippingAddress: {
          mode: deliveryMode === 'pickup' ? 'RETIRADA' : 'ENTREGA',
          cep: cep.trim(),
          street: street.trim(),
          number: number.trim(),
          complement: complement.trim(),
          neighborhood: neighborhood.trim(),
          city: city.trim(),
          state: stateUf.trim().toUpperCase(),
          shipping_details:
            deliveryMode === 'delivery' && selectedShipping
              ? {
                  id: selectedShipping.id,
                  name: selectedShipping.name,
                  company: selectedShipping.company,
                  delivery_time: selectedShipping.delivery_time,
                  delivery_label: selectedShipping.delivery_label,
                  price: selectedShipping.price,
                }
              : undefined,
        },
        shippingMethod,
        shippingCost,
        paymentMethod,
      });

      // Cria PIX Transparente (QR Code na tela) ou Preferência Cartão (redirect direto MP)
      let pixData: OrganoPixData | null = null;
      let mpInitPoint: string | null = null;
      let mpMessage: string | null = null;
      try {
        const mpRes = await fetch('/api/organo/mercadopago', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            order_id: order.id,
            order_number: order.order_number,
            total_amount: order.total_amount,
            customer_email: email.trim(),
            customer_name: name.trim(),
            customer_cpf: cpf.trim(),
            payment_method: paymentMethod,
            origin: window.location.origin,
          }),
        });
        if (mpRes.ok) {
          const mpData = await mpRes.json();
          if (mpData.mode === 'mercadopago_pix' && mpData.qr_code) {
            pixData = {
              paymentId: mpData.payment_id,
              qrCode: mpData.qr_code,
              qrCodeBase64: mpData.qr_code_base64 || null,
              ticketUrl: mpData.ticket_url || null,
              expiresAt: mpData.expires_at || null,
            };
          } else {
            mpInitPoint = mpData.init_point || mpData.sandbox_init_point || null;
          }
          mpMessage = mpData.message || null;
        }
      } catch {
        // fallback gracioso quando em dev sem serverless MP
      }

      setCreatedOrder({
        id: order.id,
        order_number: order.order_number,
        total_amount: order.total_amount,
        payment_method: paymentMethod,
        pixData,
        mpInitPoint,
        mpMessage,
      });

      if (paymentMethod === 'credit_card' && mpInitPoint) {
        toast.success('Redirecionando para o pagamento no Mercado Pago...');
        window.location.href = mpInitPoint;
        return;
      }

      toast.success(`Pedido ${order.order_number} criado com sucesso!`);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao finalizar pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      toast.error('Preencha nome e e-mail.');
      return;
    }
    if (deliveryMode === 'delivery') {
      if (!cep.trim() || !street.trim() || !number.trim() || !city.trim()) {
        toast.error('Preencha o endereço completo de entrega.');
        return;
      }
      if (!selectedShipping) {
        toast.error('Informe seu CEP e selecione uma opção de frete (ou escolha Retirar na Loja).');
        return;
      }
    }

    // Se visitante não logado, verifica antes se já iniciou o Kit R$ 200 (ou se já é afiliado ativo)
    if (!user) {
      setSubmitting(true);
      try {
        const { data: identity } = await supabase.rpc('organo_check_checkout_identity', {
          p_cpf: cpf.trim() || null,
          p_email: email.trim() || null,
        });

        if ((identity as any)?.status === 'pending_registration') {
          setConfirmRetailOnly(false);
          setPendingKitModal(identity as any);
          setSubmitting(false);
          return;
        }

        if ((identity as any)?.status === 'active_affiliate') {
          setActiveAffiliateModal({ first_name: (identity as any).first_name });
          setSubmitting(false);
          return;
        }
      } catch {
        // se falhar a checagem auxiliar, segue fluxo normal do checkout
      } finally {
        setSubmitting(false);
      }
    }

    await executeRetailOrderCreation();
  };

  const handlePayPendingKitNow = async () => {
    if (!pendingKitModal) return;
    setResumingKitPayment(true);
    try {
      const mpRes = await fetch('/api/organo/mercadopago', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: pendingKitModal.order_id,
          order_number: pendingKitModal.order_number,
          total_amount: pendingKitModal.total_amount,
          customer_email: email.trim(),
          customer_name: name.trim(),
          customer_cpf: cpf.trim(),
          payment_method: paymentMethod,
          origin: window.location.origin,
          retry_nonce: String(Date.now()),
        }),
      });
      const mpData = await mpRes.json().catch(() => ({}));
      if (!mpRes.ok) {
        toast.error(mpData?.error || 'Não foi possível gerar o pagamento do Kit agora.');
        return;
      }

      if (paymentMethod === 'credit_card' && (mpData.init_point || mpData.sandbox_init_point)) {
        window.location.href = mpData.init_point || mpData.sandbox_init_point;
        return;
      }

      if (mpData.qr_code) {
        setCreatedOrder({
          id: pendingKitModal.order_id,
          order_number: pendingKitModal.order_number,
          total_amount: Number(pendingKitModal.total_amount),
          payment_method: 'pix',
          pixData: {
            paymentId: mpData.payment_id,
            qrCode: mpData.qr_code,
            qrCodeBase64: mpData.qr_code_base64 || null,
            ticketUrl: mpData.ticket_url || null,
            expiresAt: mpData.expires_at || null,
          },
          isKitOrder: true,
        });
        setPendingKitModal(null);
        toast.success('Novo QR Code PIX do seu Kit de Cadastro gerado!');
      } else {
        toast.error('Não foi possível gerar o QR Code. Tente pelo botão de alterar o Kit.');
      }
    } catch {
      toast.error('Erro de conexão ao gerar pagamento do Kit.');
    } finally {
      setResumingKitPayment(false);
    }
  };

  const handleConfirmRetailOnlyOrder = async () => {
    if (!confirmRetailOnly) {
      toast.error('Confirme que entendeu que esta compra não ativa sua conta na rede.');
      return;
    }
    setPendingKitModal(null);
    setSubmitting(true);
    try {
      await supabase.rpc('organo_cancel_pending_registration', {
        p_cpf: cpf.trim() || null,
        p_email: email.trim() || null,
      });
      try {
        localStorage.removeItem('organo_pending_reg');
      } catch {}
    } catch {
      // prossegue com pedido avulso mesmo assim
    }
    setTopPendingBanner(null);
    await executeRetailOrderCreation();
  };

  if (loading) {
    return (
      <StoreLayout>
        <div className="py-24 flex justify-center">
          <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
        </div>
      </StoreLayout>
    );
  }

  if (createdOrder) {
    return (
      <StoreLayout>
        <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-6">
          <CheckCircle2 className="w-14 h-14 text-[#1F361D] mx-auto stroke-[1.5]" />
          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Pedido Registrado
            </p>
            <h1 className="text-2xl font-medium text-[#1A1A1A]">
              Pedido #{createdOrder.order_number}
            </h1>
            <p className="text-sm text-[#555555]">
              Valor total: <strong className="text-[#1A1A1A]">{formatBRL(createdOrder.total_amount)}</strong>
            </p>
          </div>

          {createdOrder.pixData ? (
            <OrganoPixPaymentBox
              pix={createdOrder.pixData}
              orderNumber={createdOrder.order_number}
              amount={createdOrder.total_amount}
              redirectTo={createdOrder.isKitOrder ? '/login' : user ? '/meus-pedidos' : '/login'}
              redirectLabel={createdOrder.isKitOrder ? 'tela de login' : user ? 'seus pedidos' : 'tela de login'}
              redirectSeconds={3}
              onPaid={() => {
                if (createdOrder.isKitOrder) {
                  try {
                    localStorage.removeItem('organo_pending_reg');
                  } catch {}
                }
              }}
            />
          ) : createdOrder.mpInitPoint ? (
            <div className="p-6 bg-[#FAF9F6] border border-[#E5E5E5] space-y-4">
              <p className="text-xs text-[#4A4A4A]">
                {createdOrder.payment_method === 'credit_card'
                  ? 'Redirecionando para o pagamento com Cartão via Mercado Pago. Se não abriu automaticamente, clique abaixo:'
                  : 'Clique abaixo para concluir o pagamento com segurança via Mercado Pago.'}
              </p>
              <a
                href={createdOrder.mpInitPoint}
                className="organo-btn-primary px-8 py-3.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
              >
                <span>Pagar no Mercado Pago</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          ) : (
            <div className="p-6 bg-[#FAF9F6] border border-[#E5E5E5] text-xs text-[#4A4A4A] space-y-2">
              <p className="font-semibold text-[#1A1A1A]">Aguardando confirmação do pagamento</p>
              <p>
                {createdOrder.mpMessage ||
                  'Seu pedido foi salvo no sistema. Assim que o pagamento for confirmado, ele será liberado automaticamente.'}
              </p>
            </div>
          )}

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {user && (
              <Link
                to="/meus-pedidos"
                className="organo-btn-forest px-6 py-3 text-xs uppercase tracking-wider"
              >
                Acompanhar Meus Pedidos
              </Link>
            )}
            <Link
              to="/produtos"
              className="organo-btn-outline px-6 py-3 text-xs uppercase tracking-wider"
            >
              Voltar à Loja
            </Link>
          </div>
        </div>
      </StoreLayout>
    );
  }

  return (
    <StoreLayout>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <h1 className="text-2xl sm:text-3xl font-medium text-[#1A1A1A] text-center mb-10">
          Finalizar Compra
        </h1>

        {topPendingBanner && !user && (
          <div className="mb-8 border border-amber-300 bg-amber-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 text-xs text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-sm">
                  Você tem um Kit de Cadastro aguardando pagamento (#{topPendingBanner.order_number})
                </p>
                <p className="text-amber-900">
                  Este checkout é para <strong>compras avulsas na loja</strong> e não ativa seu acesso ao sistema de participantes. Para concluir sua adesão ({formatBRL(topPendingBanner.total_amount)}), finalize seu Kit.
                </p>
              </div>
            </div>
            <Link
              to="/cadastro"
              className="organo-btn-forest px-4 py-2.5 text-xs uppercase tracking-wider shrink-0 text-center"
            >
              Finalizar meu Kit R$ 200
            </Link>
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-10 items-start">
          {/* Formulário Esquerda */}
          <div className="lg:col-span-2 space-y-8">
            {/* 1. Dados Pessoais */}
            <div className="border border-[#E5E5E5] p-6 space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A]">
                1. Dados do Cliente
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Nome Completo *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">E-mail *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">CPF</label>
                  <input
                    type="text"
                    value={cpf}
                    onChange={(e) => setCpf(e.target.value)}
                    placeholder="000.000.000-00"
                    className="organo-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">WhatsApp / Telefone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="organo-input"
                  />
                </div>
              </div>
            </div>

            {/* 2. Endereço de Entrega & Frete Melhor Envio */}
            <div className="border border-[#E5E5E5] p-6 space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#1F361D]" />
                <span>2. Entrega e Frete (Melhor Envio)</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setDeliveryMode('delivery')}
                  className={`p-3.5 border text-left transition-colors ${
                    deliveryMode === 'delivery'
                      ? 'border-[#1F361D] bg-[#FAF9F6]'
                      : 'border-[#E5E5E5] hover:border-[#999999]'
                  }`}
                >
                  <p className="font-semibold text-[#1A1A1A]">Receber no meu endereço</p>
                  <p className="text-[#767676] text-[11px]">Cálculo real via Melhor Envio pelo CEP</p>
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryMode('pickup')}
                  className={`p-3.5 border text-left transition-colors ${
                    deliveryMode === 'pickup'
                      ? 'border-[#1F361D] bg-[#FAF9F6]'
                      : 'border-[#E5E5E5] hover:border-[#999999]'
                  }`}
                >
                  <p className="font-semibold text-[#1A1A1A]">{STORE_PICKUP_OPTION.name}</p>
                  <p className="text-[#1F361D] font-semibold text-[11px]">
                    {STORE_PICKUP_OPTION.delivery_label}
                  </p>
                </button>
              </div>

              {deliveryMode === 'delivery' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-4 pt-2">
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium mb-1">
                        CEP * {(loadingCep || loadingShipping) && <span className="text-[#6F8241]">(calculando...)</span>}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={cep}
                          onChange={(e) => setCep(e.target.value)}
                          onBlur={handleCepBlur}
                          placeholder="00000-000"
                          maxLength={9}
                          className="organo-input flex-1"
                        />
                        <button
                          type="button"
                          onClick={handleCepBlur}
                          disabled={loadingShipping}
                          className="organo-btn-outline px-3 text-[11px] uppercase tracking-wider shrink-0"
                        >
                          Calcular
                        </button>
                      </div>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium mb-1">Rua / Avenida *</label>
                      <input
                        type="text"
                        required
                        value={street}
                        onChange={(e) => setStreet(e.target.value)}
                        className="organo-input"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium mb-1">Número *</label>
                      <input
                        type="text"
                        required
                        value={number}
                        onChange={(e) => setNumber(e.target.value)}
                        className="organo-input"
                      />
                    </div>
                    <div className="sm:col-span-2">
                    <label className="block text-xs font-medium mb-1">Complemento</label>
                    <input
                      type="text"
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      className="organo-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium mb-1">Bairro *</label>
                    <input
                      type="text"
                      required
                      value={neighborhood}
                      onChange={(e) => setNeighborhood(e.target.value)}
                      className="organo-input"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium mb-1">Cidade *</label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="organo-input"
                    />
                  </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium mb-1">UF *</label>
                      <input
                        type="text"
                        required
                        maxLength={2}
                        value={stateUf}
                        onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                        placeholder="SP"
                        className="organo-input uppercase"
                      />
                    </div>
                  </div>

                  {shippingOptions.length > 0 && (
                    <div className="space-y-2 pt-3 border-t border-[#F0F0F0]">
                      <p className="text-xs font-semibold text-[#1A1A1A]">
                        Escolha a transportadora (Melhor Envio):
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        {shippingOptions.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setSelectedShipping(opt)}
                            className={`p-3 border text-left flex items-center justify-between gap-3 transition-colors ${
                              selectedShipping?.id === opt.id
                                ? 'border-[#1F361D] bg-[#FAF9F6]'
                                : 'border-[#E5E5E5] hover:border-[#999999]'
                            }`}
                          >
                            <div>
                              <p className="font-semibold text-[#1A1A1A]">{opt.name}</p>
                              <p className="text-[11px] text-[#767676]">{opt.delivery_label}</p>
                            </div>
                            <span className="font-semibold text-[#1F361D] shrink-0">
                              {formatBRL(opt.price)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* 3. Pagamento (Mercado Pago) */}
            <div className="border border-[#E5E5E5] p-6 space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A]">
                3. Pagamento (Mercado Pago)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('pix')}
                  className={`p-4 border text-left flex items-center gap-3 ${
                    paymentMethod === 'pix'
                      ? 'border-[#1F361D] bg-[#FAF9F6]'
                      : 'border-[#E5E5E5]'
                  }`}
                >
                  <QrCode className="w-5 h-5 text-[#1F361D]" />
                  <div>
                    <p className="font-semibold text-[#1A1A1A]">PIX</p>
                    <p className="text-[#767676] text-[11px]">Aprovação instantânea</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('credit_card')}
                  className={`p-4 border text-left flex items-center gap-3 ${
                    paymentMethod === 'credit_card'
                      ? 'border-[#1F361D] bg-[#FAF9F6]'
                      : 'border-[#E5E5E5]'
                  }`}
                >
                  <CreditCard className="w-5 h-5 text-[#1F361D]" />
                  <div>
                    <p className="font-semibold text-[#1A1A1A]">Cartão de Crédito</p>
                    <p className="text-[#767676] text-[11px]">Parcelado via Mercado Pago</p>
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* Resumo Direita */}
          <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-6 space-y-5 sticky top-24">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A]">
              Resumo
            </h2>

            <div className="divide-y divide-[#EAEAEA] text-xs">
              {(cart?.items || []).map((item) => (
                <div key={item.product_id} className="py-2.5 flex justify-between gap-2">
                  <span className="text-[#333333]">
                    {item.quantity}x {item.name}
                  </span>
                  <span className="font-medium text-[#1A1A1A] shrink-0">
                    {formatBRL(item.line_total)}
                  </span>
                </div>
              ))}
            </div>

            <div className="border-t border-[#E5E5E5] pt-3 space-y-2 text-xs">
              <div className="flex justify-between text-[#555555]">
                <span>Subtotal</span>
                <span>{formatBRL(cart?.subtotal || 0)}</span>
              </div>
              <div className="flex justify-between text-[#555555]">
                <span>Frete ({shippingMethod})</span>
                <span>{shippingCost === 0 ? 'Grátis' : formatBRL(shippingCost)}</span>
              </div>
              <div className="flex justify-between text-base font-semibold text-[#1A1A1A] pt-2 border-t border-[#E5E5E5]">
                <span>Total</span>
                <span>{formatBRL(totalAmount)}</span>
              </div>
            </div>

            {!user && (
              <div className="p-3 bg-white border border-[#E5E5E5] text-[11px] text-[#555555] leading-relaxed">
                Compra avulsa no varejo (sem vínculo na rede). Quer se tornar participante?{' '}
                <Link to="/cadastro" className="text-[#1F361D] font-semibold underline">
                  Faça sua adesão no Kit R$ 200
                </Link>
                .
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 organo-btn-primary text-xs uppercase tracking-wider"
            >
              {submitting ? 'Processando pedido...' : 'Confirmar Pedido'}
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#767676]">
              <ShieldCheck className="w-4 h-4 text-[#1F361D]" />
              <span>Ambiente seguro • Dados salvos no Supabase</span>
            </div>
          </div>
        </form>
      </div>

      {/* MODAL: DETECÇÃO DE KIT DE ADESÃO PENDENTE */}
      {pendingKitModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-lg shadow-xl my-auto">
            <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-amber-800">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h2 className="text-base font-semibold text-[#1A1A1A]">
                  Você já iniciou seu Kit de Adesão!
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPendingKitModal(null)}
                className="p-1 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="bg-amber-50 border border-amber-200 p-4 space-y-1.5 text-amber-950">
                <p>
                  {pendingKitModal.first_name ? (
                    <>Olá, <strong>{pendingKitModal.first_name}</strong>! </>
                  ) : null}
                  Encontramos o pedido do seu <strong>Kit de Adesão</strong> aguardando pagamento:
                </p>
                <p className="font-mono font-semibold text-[#1A1A1A]">
                  #{pendingKitModal.order_number} • {formatBRL(Number(pendingKitModal.total_amount))}
                </p>
              </div>

              <p className="text-[#4A4A4A] leading-relaxed">
                <strong>Atenção:</strong> esta compra avulsa no carrinho da loja{' '}
                <strong className="text-red-700">NÃO ativa sua conta de participante</strong> nem libera o sistema de indicações e comissões. Para participar, é necessário concluir o pagamento do Kit de Adesão.
              </p>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={resumingKitPayment}
                  onClick={handlePayPendingKitNow}
                  className="w-full h-11 organo-btn-forest text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <QrCode className="w-4 h-4" />
                  <span>
                    {resumingKitPayment
                      ? 'Gerando pagamento...'
                      : `Pagar Meu Kit de Adesão Agora (${formatBRL(Number(pendingKitModal.total_amount))})`}
                  </span>
                </button>

                <Link
                  to="/cadastro"
                  className="w-full h-10 organo-btn-outline text-xs uppercase tracking-wider inline-flex items-center justify-center"
                >
                  Alterar os 2 produtos ou frete do Kit
                </Link>
              </div>

              <div className="border-t border-[#E5E5E5] pt-4 space-y-3">
                <p className="font-semibold text-[#1A1A1A]">
                  Quer desistir do cadastro e comprar apenas este pedido avulso para testar?
                </p>
                <label className="flex items-start gap-2.5 cursor-pointer text-[#555555]">
                  <input
                    type="checkbox"
                    checked={confirmRetailOnly}
                    onChange={(e) => setConfirmRetailOnly(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#1F361D]"
                  />
                  <span>
                    Entendo que esta compra avulsa <strong>não ativa</strong> minha participação na rede (poderei me cadastrar como participante depois se desejar).
                  </span>
                </label>

                <button
                  type="button"
                  disabled={!confirmRetailOnly || submitting}
                  onClick={handleConfirmRetailOnlyOrder}
                  className="w-full py-2.5 px-4 border border-[#D4D4D4] text-xs font-medium text-[#333333] hover:bg-[#FAF9F6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Continuar apenas com a compra avulsa ({formatBRL(totalAmount)})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PARTICIPANTE JÁ ATIVO SEM LOGIN */}
      {activeAffiliateModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-md shadow-xl">
            <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-[#1F361D]" />
                <h2 className="text-base font-semibold text-[#1A1A1A]">
                  Você já é Participante Ativo!
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveAffiliateModal(null)}
                className="p-1 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <p className="text-[#4A4A4A] leading-relaxed">
                {activeAffiliateModal.first_name ? (
                  <>Olá, <strong>{activeAffiliateModal.first_name}</strong>! </>
                ) : null}
                Identificamos que você já tem cadastro ativo na Organo Conecta. Faça login antes de comprar para aproveitar o <strong>preço de participante</strong> e contar pontos na sua ativação mensal!
              </p>
              <div className="space-y-2.5">
                <Link
                  to="/login"
                  className="w-full h-11 organo-btn-forest text-xs uppercase tracking-wider inline-flex items-center justify-center"
                >
                  Fazer Login para Comprar com Desconto
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setActiveAffiliateModal(null);
                    executeRetailOrderCreation();
                  }}
                  className="w-full py-2.5 border border-[#E5E5E5] text-[#555555] hover:bg-[#FAF9F6] text-xs"
                >
                  Continuar sem login (preço de varejo)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </StoreLayout>
  );
}
