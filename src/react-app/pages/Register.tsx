import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import bcrypt from 'bcryptjs';
import toast from 'react-hot-toast';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Package,
  Image as ImageIcon,
  QrCode,
  CreditCard,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import OrganoPixPaymentBox, { type OrganoPixData } from '@/react-app/components/OrganoPixPaymentBox';
import OrganoContractModal, {
  ORGANO_CONTRACT_VERSION,
} from '@/react-app/components/OrganoContractModal';
import {
  type OrganoShippingOption,
  STORE_PICKUP_OPTION,
  calculateOrganoShipping,
} from '@/react-app/lib/organoShipping';
import { supabase } from '@/react-app/lib/supabase';
import {
  fetchOrganoMlmConfig,
  type OrganoMlmSettings,
  DEFAULT_ORGANO_SETTINGS,
} from '@/react-app/lib/organoRules';
import {
  fetchPublicProducts,
  type OrganoProduct,
  formatBRL,
} from '@/react-app/lib/organoCatalog';
import { getReferralCookie } from '@/react-app/lib/organoCart';

function formatCPF(value: string) {
  return value
    .replace(/\D/g, '')
    .slice(0, 11)
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})/, '$1-$2');
}

function validateCPF(cpf: string): boolean {
  const digits = cpf.replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(digits[i], 10) * (10 - i);
  let rem = (sum * 10) % 11;
  if (rem === 10 || rem === 11) rem = 0;
  if (rem !== parseInt(digits[9], 10)) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(digits[i], 10) * (11 - i);
  rem = (sum * 10) % 11;
  if (rem === 10 || rem === 11) rem = 0;
  return rem === parseInt(digits[10], 10);
}

function formatPhone(value: string) {
  const d = value.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 10) return d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').trim();
  return d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3').trim();
}

export default function Register() {
  const [settings, setSettings] = useState<OrganoMlmSettings>(DEFAULT_ORGANO_SETTINGS);
  const [kitProducts, setKitProducts] = useState<OrganoProduct[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);

  // Dados pessoais
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [contractModalOpen, setContractModalOpen] = useState(false);

  // Indicação
  const [referralCode, setReferralCode] = useState('');
  const [referrerInfo, setReferrerInfo] = useState<{ id: number; full_name: string; referral_code: string } | null>(null);
  const [checkingRef, setCheckingRef] = useState(false);

  // Produtos selecionados (array de product IDs; permite repetir ou combinar até atingir registration_products_count)
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);

  // Endereço & Frete (Melhor Envio ou Retirada na Loja)
  const [deliveryMode, setDeliveryMode] = useState<'delivery' | 'pickup'>('delivery');
  const [shippingOptions, setShippingOptions] = useState<OrganoShippingOption[]>([]);
  const [selectedShipping, setSelectedShipping] = useState<OrganoShippingOption | null>(null);
  const [loadingShipping, setLoadingShipping] = useState(false);
  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'credit_card'>('pix');

  const [submitting, setSubmitting] = useState(false);
  const [registrationResult, setRegistrationResult] = useState<{
    order_number: string;
    referral_code: string;
    total_amount: number;
    payment_method: 'pix' | 'credit_card';
    pixData?: OrganoPixData | null;
    mpInitPoint?: string | null;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refFromUrl = params.get('ref') || getReferralCookie() || '';
    if (refFromUrl) {
      const code = refFromUrl.trim().toUpperCase();
      setReferralCode(code);
      resolveReferrer(code);
    }

    Promise.all([
      fetchOrganoMlmConfig().catch(() => null),
      fetchPublicProducts({ starterKitOnly: true }),
    ])
      .then(([cfg, prods]) => {
        if (cfg) setSettings(cfg.settings);
        setKitProducts(prods.filter((p) => p.stock_quantity > 0));
      })
      .finally(() => setLoadingInit(false));
  }, []);

  const resolveReferrer = async (code: string) => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      setReferrerInfo(null);
      return;
    }
    setCheckingRef(true);
    try {
      const { data } = await supabase.rpc('organo_resolve_referrer', {
        p_referral_code: trimmed,
      });
      setReferrerInfo(data || null);
    } catch {
      setReferrerInfo(null);
    } finally {
      setCheckingRef(false);
    }
  };

  const requiredProducts = settings.registration_products_count;

  const toggleAddProduct = (productId: number) => {
    if (selectedProductIds.length >= requiredProducts) {
      toast.error(`Você já escolheu os ${requiredProducts} produtos incluídos no cadastro.`);
      return;
    }
    setSelectedProductIds((prev) => [...prev, productId]);
  };

  const removeOneProduct = (productId: number) => {
    setSelectedProductIds((prev) => {
      const idx = prev.lastIndexOf(productId);
      if (idx === -1) return prev;
      return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
    });
  };

  const getSelectedCount = (productId: number) =>
    selectedProductIds.filter((id) => id === productId).length;

  const handleCepBlur = async () => {
    const digits = cep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setLoadingShipping(true);
    try {
      const selectedProds = selectedProductIds
        .map((pid) => kitProducts.find((p) => p.id === pid))
        .filter((p): p is OrganoProduct => Boolean(p));

      const shippingItems =
        selectedProds.length > 0
          ? selectedProds.map((p) => ({
              id: p.id,
              weight_grams: p.weight_grams || 500,
              width_cm: p.width_cm || 12,
              height_cm: p.height_cm || 18,
              length_cm: p.length_cm || 16,
              quantity: 1,
              price: p.member_price || 65,
            }))
          : [{ id: 'kit-organo', weight_grams: 1000, width_cm: 16, height_cm: 20, length_cm: 20, quantity: 1, price: settings.registration_fee }];

      const [viaCepData, meRes] = await Promise.all([
        fetch(`https://viacep.com.br/ws/${digits}/json/`)
          .then((r) => r.json())
          .catch(() => ({ erro: true })),
        calculateOrganoShipping(digits, shippingItems).catch((err) => {
          toast.error(err?.message || 'Não foi possível calcular o frete para este CEP.');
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
      setLoadingShipping(false);
    }
  };

  const activeShipping = deliveryMode === 'pickup' ? STORE_PICKUP_OPTION : selectedShipping;
  const registrationShippingCost = activeShipping ? activeShipping.price : 0;
  const registrationTotalWithShipping = Number(
    (settings.registration_fee + registrationShippingCost).toFixed(2)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!fullName.trim()) return toast.error('Informe seu nome completo.');
    if (!validateCPF(cpf)) return toast.error('CPF inválido.');
    if (!email.trim() || !email.includes('@')) return toast.error('E-mail inválido.');
    if (password.length < 6) return toast.error('A senha deve ter pelo menos 6 caracteres.');
    if (password !== confirmPassword) return toast.error('As senhas não coincidem.');
    if (requiredProducts > 0 && selectedProductIds.length !== requiredProducts) {
      return toast.error(`Escolha exatamente ${requiredProducts} produto(s) do kit de cadastro.`);
    }
    if (deliveryMode === 'delivery') {
      if (!cep.trim() || !street.trim() || !number.trim() || !city.trim()) {
        return toast.error('Preencha seu endereço de entrega para envio dos produtos do kit.');
      }
      if (!selectedShipping) {
        return toast.error('Informe seu CEP e selecione uma opção de frete (ou escolha Retirar na Loja).');
      }
    }
    if (!acceptTerms) return toast.error('Aceite os termos de uso e privacidade.');

    setSubmitting(true);
    try {
      const rawHash = await bcrypt.hash(password, 10);
      // PostgreSQL pgcrypto crypt() exige prefixo $2a$ (compatível 100% com $2b$)
      const passwordHash = rawHash.replace(/^\$2b\$/, '$2a$');

      const { data, error } = await supabase.rpc('organo_register_participant', {
        p_full_name: fullName.trim(),
        p_cpf: cpf.replace(/\D/g, ''),
        p_email: email.trim().toLowerCase(),
        p_phone: phone.replace(/\D/g, '') || null,
        p_password_hash: passwordHash,
        p_referral_code: referralCode.trim().toUpperCase() || null,
        p_selected_product_ids: selectedProductIds,
        p_shipping_address:
          deliveryMode === 'pickup'
            ? {
                mode: 'RETIRADA',
                city: 'Santa Rosa',
                state: 'RS',
                contract_acceptance: {
                  version: ORGANO_CONTRACT_VERSION,
                  accepted_at: new Date().toISOString(),
                  user_agent: navigator.userAgent,
                },
              }
            : {
                mode: 'ENTREGA',
                cep: cep.trim(),
                street: street.trim(),
                number: number.trim(),
                complement: complement.trim(),
                neighborhood: neighborhood.trim(),
                city: city.trim(),
                state: stateUf.trim().toUpperCase(),
                shipping_details: activeShipping
                  ? {
                      id: activeShipping.id,
                      name: activeShipping.name,
                      company: activeShipping.company,
                      delivery_time: activeShipping.delivery_time,
                      delivery_label: activeShipping.delivery_label,
                      price: activeShipping.price,
                    }
                  : undefined,
                contract_acceptance: {
                  version: ORGANO_CONTRACT_VERSION,
                  accepted_at: new Date().toISOString(),
                  user_agent: navigator.userAgent,
                },
              },
        p_payment_method: paymentMethod,
        p_shipping_method:
          deliveryMode === 'pickup' ? 'RETIRADA' : activeShipping?.name || 'Melhor Envio',
        p_shipping_cost: registrationShippingCost,
      });

      if (error) throw new Error(error.message);

      // Cria PIX Transparente (QR Code na tela) ou Preferência Cartão (redirect direto MP)
      let pixData: OrganoPixData | null = null;
      let mpInitPoint: string | null = null;
      try {
        const mpRes = await fetch('/api/organo/mercadopago', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            order_id: data.order_id,
            order_number: data.order_number,
            total_amount: data.total_amount,
            customer_email: email.trim().toLowerCase(),
            customer_name: fullName.trim(),
            customer_cpf: cpf.trim(),
            payment_method: paymentMethod,
            origin: window.location.origin,
            retry_nonce: data.resumed ? String(Date.now()) : undefined,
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
        }
      } catch {}

      try {
        localStorage.setItem(
          'organo_pending_reg',
          JSON.stringify({
            order_id: data.order_id,
            order_number: data.order_number,
            total_amount: Number(data.total_amount),
            email: email.trim().toLowerCase(),
            cpf: cpf.trim(),
          })
        );
      } catch {}

      setRegistrationResult({
        order_number: data.order_number,
        referral_code: data.referral_code,
        total_amount: Number(data.total_amount),
        payment_method: paymentMethod,
        pixData,
        mpInitPoint,
      });

      if (paymentMethod === 'credit_card' && mpInitPoint) {
        toast.success('Cadastro registrado! Redirecionando para o Mercado Pago...');
        window.location.href = mpInitPoint;
        return;
      }

      toast.success('Cadastro registrado! Finalize o pagamento para liberar sua conta.');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao concluir cadastro.');
    } finally {
      setSubmitting(false);
    }
  };

  if (registrationResult) {
    return (
      <StoreLayout>
        <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-6">
          <CheckCircle2 className="w-14 h-14 text-[#1F361D] mx-auto stroke-[1.5]" />
          <div className="space-y-1.5">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Adesão Organo Conecta
            </p>
            <h1 className="text-2xl font-medium text-[#1A1A1A]">
              Cadastro Recebido!
            </h1>
            <p className="text-sm text-[#555555]">
              Pedido de adesão: <strong>#{registrationResult.order_number}</strong> • Valor:{' '}
              <strong>{formatBRL(registrationResult.total_amount)}</strong>
            </p>
            <p className="text-xs text-[#767676]">
              Seu código de indicação reservado:{' '}
              <span className="font-mono font-semibold text-[#1F361D]">{registrationResult.referral_code}</span>
            </p>
          </div>

          {registrationResult.pixData ? (
            <OrganoPixPaymentBox
              pix={registrationResult.pixData}
              orderNumber={registrationResult.order_number}
              amount={registrationResult.total_amount}
              redirectTo="/login"
              redirectLabel="tela de login"
              redirectSeconds={3}
              onPaid={() => {
                try {
                  localStorage.removeItem('organo_pending_reg');
                } catch {}
              }}
            />
          ) : registrationResult.mpInitPoint ? (
            <div className="p-6 bg-[#FAF9F6] border border-[#E5E5E5] space-y-4">
              <p className="text-xs text-[#4A4A4A]">
                {registrationResult.payment_method === 'credit_card'
                  ? 'Redirecionando para o pagamento com Cartão via Mercado Pago. Se não abriu automaticamente, clique abaixo:'
                  : `Conclua o pagamento de ${formatBRL(registrationResult.total_amount)} via Mercado Pago.`}
              </p>
              <a
                href={registrationResult.mpInitPoint}
                className="organo-btn-primary px-8 py-3.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
              >
                <span>Pagar Adesão no Mercado Pago</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          ) : (
            <div className="p-6 bg-[#FAF9F6] border border-[#E5E5E5] text-xs text-[#4A4A4A] space-y-2">
              <p className="font-semibold text-[#1A1A1A]">Aguardando confirmação do pagamento</p>
              <p>
                Assim que o pagamento de <strong>{formatBRL(registrationResult.total_amount)}</strong> for confirmado, seu acesso será liberado automaticamente e seus {requiredProducts} produtos serão separados para envio.
              </p>
            </div>
          )}

          <div className="flex justify-center gap-3 pt-2">
            <Link to="/login" className="organo-btn-forest px-6 py-3 text-xs uppercase tracking-wider">
              Ir para Login
            </Link>
            <Link to="/" className="organo-btn-outline px-6 py-3 text-xs uppercase tracking-wider">
              Voltar à Loja
            </Link>
          </div>
        </div>
      </StoreLayout>
    );
  }

  return (
    <StoreLayout>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <div className="text-center mb-10 space-y-2">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
            Faça Parte da Rede
          </p>
          <h1 className="text-2xl sm:text-3xl font-medium text-[#1A1A1A]">
            Cadastro de Participante
          </h1>
          <p className="text-sm text-[#767676] max-w-xl mx-auto">
            Adesão única de <strong className="text-[#1A1A1A]">{formatBRL(settings.registration_fee)}</strong> com{' '}
            <strong className="text-[#1A1A1A]">{requiredProducts} produtos incluídos</strong> sem cobrança adicional.
          </p>
        </div>

        {loadingInit ? (
          <div className="py-20 flex justify-center">
            <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-8">
            {/* PASSO 1: INDICADOR & DADOS PESSOAIS */}
            <div className="border border-[#E5E5E5] bg-white p-6 space-y-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A]">
                1. Dados Pessoais e Indicação
              </h2>

              {/* Código de Indicação */}
              <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-4 space-y-2">
                <label className="block text-xs font-medium text-[#1A1A1A]">
                  Código de Indicação <span className="text-[#767676] font-normal">(opcional)</span>
                </label>
                <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    onBlur={() => resolveReferrer(referralCode)}
                    placeholder="Ex: 3FE737E4"
                    className="organo-input sm:max-w-[220px] font-mono uppercase"
                  />
                  {checkingRef ? (
                    <span className="text-xs text-[#767676]">Verificando código...</span>
                  ) : referrerInfo ? (
                    <span className="text-xs text-[#1F361D] font-medium inline-flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4" />
                      Indicado por: <strong>{referrerInfo.full_name}</strong>
                    </span>
                  ) : referralCode.trim() ? (
                    <span className="text-xs text-amber-700 inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Código não encontrado ou inativo
                    </span>
                  ) : (
                    <span className="text-xs text-[#767676]">
                      Caso não tenha sido convidado por um participante, pode deixar em branco.
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Nome Completo *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">CPF *</label>
                  <input
                    type="text"
                    required
                    value={cpf}
                    onChange={(e) => setCpf(formatCPF(e.target.value))}
                    placeholder="000.000.000-00"
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">WhatsApp</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(formatPhone(e.target.value))}
                    placeholder="(11) 99999-9999"
                    className="organo-input"
                  />
                </div>
                <div className="sm:col-span-2">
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
                  <label className="block text-xs font-medium mb-1">Senha *</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="organo-input pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#767676]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Confirmar Senha *</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="organo-input"
                  />
                </div>
              </div>
            </div>

            {/* PASSO 2: ESCOLHA OBRIGATÓRIA DOS 2 PRODUTOS INCLUSOS */}
            {requiredProducts > 0 && (
              <div className="border border-[#E5E5E5] bg-white p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-2">
                      <Package className="w-4 h-4 text-[#1F361D]" />
                      <span>2. Escolha seus {requiredProducts} Produtos (Inclusos na Adesão)</span>
                    </h2>
                    <p className="text-xs text-[#767676] mt-0.5">
                      Sem cobrança adicional — os {requiredProducts} produtos já estão incluídos nos {formatBRL(settings.registration_fee)}.
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 text-xs font-semibold border ${
                      selectedProductIds.length === requiredProducts
                        ? 'bg-[#1F361D] text-white border-[#1F361D]'
                        : 'bg-[#FAF9F6] text-[#1A1A1A] border-[#E5E5E5]'
                    }`}
                  >
                    Selecionados: {selectedProductIds.length} / {requiredProducts}
                  </span>
                </div>

                {kitProducts.length === 0 ? (
                  <div className="p-6 bg-[#FAF9F6] border border-[#E5E5E5] text-center text-xs text-[#767676]">
                    Nenhum produto elegível para o kit de cadastro disponível no momento. Cadastre os produtos no Painel Admin marcando "Elegível Kit Cadastro".
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    {kitProducts.map((prod) => {
                      const count = getSelectedCount(prod.id);
                      return (
                        <div
                          key={prod.id}
                          className={`border p-3 flex flex-col justify-between transition-colors ${
                            count > 0 ? 'border-[#1F361D] bg-[#FAF9F6]' : 'border-[#E5E5E5] bg-white'
                          }`}
                        >
                          <div>
                            <div className="aspect-[4/4] bg-[#FAF9F6] overflow-hidden mb-3 flex items-center justify-center">
                              {prod.main_image_url ? (
                                <img
                                  src={prod.main_image_url}
                                  alt={prod.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <ImageIcon className="w-8 h-8 text-[#CCCCCC]" />
                              )}
                            </div>
                            <p className="text-xs font-medium text-[#1A1A1A] line-clamp-2">
                              {prod.name}
                            </p>
                          </div>

                          <div className="mt-3 pt-2 border-t border-[#F0F0F0] flex items-center justify-between">
                            {count > 0 ? (
                              <div className="flex items-center gap-2 w-full justify-between">
                                <button
                                  type="button"
                                  onClick={() => removeOneProduct(prod.id)}
                                  className="px-2.5 py-1 border border-[#DCDCDC] text-xs hover:border-[#1A1A1A]"
                                >
                                  -
                                </button>
                                <span className="text-xs font-semibold text-[#1F361D]">
                                  {count} selecionado(s)
                                </span>
                                <button
                                  type="button"
                                  disabled={selectedProductIds.length >= requiredProducts}
                                  onClick={() => toggleAddProduct(prod.id)}
                                  className="px-2.5 py-1 border border-[#DCDCDC] text-xs hover:border-[#1A1A1A] disabled:opacity-40"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={selectedProductIds.length >= requiredProducts}
                                onClick={() => toggleAddProduct(prod.id)}
                                className="w-full py-2 text-xs font-medium organo-btn-outline disabled:opacity-40"
                              >
                                Selecionar
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* PASSO 3: ENTREGA DO KIT (MELHOR ENVIO OU RETIRADA) & PAGAMENTO */}
            <div className="border border-[#E5E5E5] bg-white p-6 space-y-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A]">
                3. Entrega do Kit e Pagamento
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
                  <p className="text-[11px] text-[#767676]">
                    Frete calculado via Melhor Envio (pago à parte)
                  </p>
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
                  <p className="text-[11px] font-semibold text-[#1F361D]">
                    {STORE_PICKUP_OPTION.delivery_label}
                  </p>
                </button>
              </div>

              {deliveryMode === 'delivery' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium mb-1">
                        CEP * {loadingShipping && <span className="text-[#6F8241]">(calculando frete...)</span>}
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
                        className="organo-input uppercase"
                      />
                    </div>
                  </div>

                  {/* Opções de Frete Melhor Envio */}
                  {shippingOptions.length > 0 && (
                    <div className="space-y-2 pt-2">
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
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('pix')}
                  className={`p-3.5 border text-left flex items-center gap-3 ${
                    paymentMethod === 'pix' ? 'border-[#1F361D] bg-[#FAF9F6]' : 'border-[#E5E5E5]'
                  }`}
                >
                  <QrCode className="w-5 h-5 text-[#1F361D]" />
                  <div>
                    <p className="font-semibold">PIX (Mercado Pago)</p>
                    <p className="text-[11px] text-[#767676]">Liberação automática após confirmação</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('credit_card')}
                  className={`p-3.5 border text-left flex items-center gap-3 ${
                    paymentMethod === 'credit_card' ? 'border-[#1F361D] bg-[#FAF9F6]' : 'border-[#E5E5E5]'
                  }`}
                >
                  <CreditCard className="w-5 h-5 text-[#1F361D]" />
                  <div>
                    <p className="font-semibold">Cartão de Crédito</p>
                    <p className="text-[11px] text-[#767676]">Parcelamento via Mercado Pago</p>
                  </div>
                </button>
              </div>

              <div className="p-4 bg-[#FAF9F6] border border-[#E5E5E5] space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs text-[#333333] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#1F361D] shrink-0"
                  />
                  <span>
                    <strong>Li e concordo com os termos</strong> do{' '}
                    <button
                      type="button"
                      onClick={() => setContractModalOpen(true)}
                      className="underline font-semibold text-[#1F361D] hover:text-[#6F8241]"
                    >
                      Contrato de Adesão e Participação do Grupo Organo Conecta
                    </button>
                    , bem como os{' '}
                    <Link to="/termos" target="_blank" className="underline text-[#1F361D]">
                      Termos de Uso
                    </Link>{' '}
                    e a{' '}
                    <Link to="/privacidade" target="_blank" className="underline text-[#1F361D]">
                      Política de Privacidade
                    </Link>
                    .
                  </span>
                </label>

                <div className="pl-6">
                  <button
                    type="button"
                    onClick={() => setContractModalOpen(true)}
                    className="text-[11px] font-medium text-[#1F361D] hover:underline"
                  >
                    Visualizar contrato completo ({ORGANO_CONTRACT_VERSION}) →
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-[#EFEFEF]">
                <div className="space-y-0.5">
                  <p className="text-xs text-[#767676]">
                    Adesão ({requiredProducts} produtos): <strong>{formatBRL(settings.registration_fee)}</strong> •{' '}
                    Frete ({activeShipping ? activeShipping.name : 'a calcular'}):{' '}
                    <strong className="text-[#1F361D]">
                      {registrationShippingCost === 0 ? 'Grátis' : formatBRL(registrationShippingCost)}
                    </strong>
                  </p>
                  <p className="text-2xl font-semibold text-[#1A1A1A]">
                    Total: {formatBRL(registrationTotalWithShipping)}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-12 px-8 organo-btn-primary text-xs uppercase tracking-wider shrink-0"
                >
                  {submitting
                    ? 'Processando cadastro...'
                    : `Finalizar Cadastro (${formatBRL(registrationTotalWithShipping)})`}
                </button>
              </div>
            </div>

            <p className="text-center text-xs text-[#767676]">
              Já é participante?{' '}
              <Link to="/login" className="text-[#1F361D] font-medium underline">
                Entrar no escritório
              </Link>
            </p>
          </form>
        )}
      </div>

      <OrganoContractModal
        open={contractModalOpen}
        onClose={() => setContractModalOpen(false)}
        onAccept={() => setAcceptTerms(true)}
      />
    </StoreLayout>
  );
}
