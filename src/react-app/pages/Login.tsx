import React, { useState } from 'react';
import { Link } from 'react-router';
import toast from 'react-hot-toast';
import { withNoAffiliateAuth } from '@/react-app/components/withAuth';
import { Eye, EyeOff, AlertCircle, QrCode, CreditCard, Clock, ArrowLeft } from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import OrganoLogo from '@/react-app/components/OrganoLogo';
import OrganoPixPaymentBox, { type OrganoPixData } from '@/react-app/components/OrganoPixPaymentBox';
import { supabase } from '@/react-app/lib/supabase';
import { formatBRL } from '@/react-app/lib/organoCatalog';

interface PendingRegistration {
  order_id: number;
  order_number: string;
  total_amount: number;
  shipping_method?: string;
  shipping_cost?: number;
  payment_method: string;
  customer_name: string;
  customer_email: string;
  customer_cpf: string;
  referral_code: string;
}

function Login() {
  const [formData, setFormData] = useState({ cpf: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [isLoading, setIsLoading] = useState(false);

  // Retomada de pagamento pendente
  const [pendingReg, setPendingReg] = useState<PendingRegistration | null>(null);
  const [generatingPayment, setGeneratingPayment] = useState(false);
  const [pixData, setPixData] = useState<OrganoPixData | null>(null);

  const formatCPF = (value: string) =>
    value
      .replace(/\D/g, '')
      .slice(0, 11)
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})/, '$1-$2');

  const validateCPF = (cpf: string) => {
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
  };

  const handleGeneratePendingPayment = async (method: 'pix' | 'credit_card') => {
    if (!pendingReg) return;
    setGeneratingPayment(true);
    try {
      const mpRes = await fetch('/api/organo/mercadopago', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: pendingReg.order_id,
          order_number: pendingReg.order_number,
          total_amount: pendingReg.total_amount,
          customer_email: pendingReg.customer_email,
          customer_name: pendingReg.customer_name,
          customer_cpf: pendingReg.customer_cpf,
          payment_method: method,
          origin: window.location.origin,
          retry_nonce: String(Date.now()),
        }),
      });

      const mpData = await mpRes.json();
      if (!mpRes.ok) {
        toast.error(mpData?.error || 'Não foi possível gerar o pagamento agora.');
        return;
      }

      if (method === 'pix' && mpData.qr_code) {
        setPixData({
          paymentId: mpData.payment_id,
          qrCode: mpData.qr_code,
          qrCodeBase64: mpData.qr_code_base64 || null,
          ticketUrl: mpData.ticket_url || null,
          expiresAt: mpData.expires_at || null,
        });
        toast.success('Novo QR Code PIX gerado!');
      } else if (method === 'credit_card' && (mpData.init_point || mpData.sandbox_init_point)) {
        window.location.href = mpData.init_point || mpData.sandbox_init_point;
      } else {
        toast.error('Gateway indisponível no momento. Tente novamente em instantes.');
      }
    } catch {
      toast.error('Erro de conexão ao gerar pagamento.');
    } finally {
      setGeneratingPayment(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    setPendingReg(null);
    setPixData(null);

    if (!validateCPF(formData.cpf)) {
      setErrors({ cpf: 'CPF inválido.' });
      return;
    }
    if (!formData.password) {
      setErrors({ password: 'Senha é obrigatória.' });
      return;
    }

    setIsLoading(true);
    try {
      const cpfDigits = formData.cpf.replace(/\D/g, '');
      const response = await fetch('/api/affiliate/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cpf: cpfDigits, password: formData.password }),
      });

      const data = await response.json();
      if (response.ok) {
        const token = data?.token;
        if (!token) {
          setErrors({ general: 'Falha ao receber token de sessão. Tente novamente.' });
          return;
        }
        localStorage.setItem('affiliate_token', token);
        if (data?.affiliate) {
          localStorage.setItem('affiliate_user', JSON.stringify(data.affiliate));
        }
        window.location.href = '/dashboard';
        return;
      }

      // Verifica se o motivo do bloqueio é um cadastro com pagamento pendente (validando a senha)
      try {
        const { data: pendingData, error: pendingErr } = await supabase.rpc(
          'organo_get_pending_registration_for_login',
          {
            p_cpf: cpfDigits,
            p_password: formData.password,
          }
        );
        if (!pendingErr && pendingData && (pendingData as any).pending) {
          setPendingReg(pendingData as PendingRegistration);
          return;
        }
      } catch {
        // segue fluxo normal de erro
      }

      if (response.status === 401) {
        setErrors({ general: 'CPF ou senha inválidos.' });
      } else if (response.status === 403) {
        setErrors({ general: 'Conta inativa ou aguardando confirmação do pagamento de adesão.' });
      } else {
        setErrors({ general: data.error || 'Erro ao fazer login. Tente novamente.' });
      }
    } catch {
      setErrors({ general: 'Erro de conexão. Tente novamente.' });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <StoreLayout>
      <div className="max-w-md mx-auto px-4 py-14 sm:py-20">
        {pendingReg ? (
          <div className="bg-white border border-[#E5E5E5] p-6 sm:p-8 space-y-5">
            <div className="text-center space-y-2">
              <OrganoLogo variant="full" className="mx-auto mb-2" />
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                <Clock className="w-3.5 h-3.5" />
                <span>Pagamento de Adesão Pendente</span>
              </div>
              <h1 className="text-lg font-medium text-[#1A1A1A] pt-1">
                Olá, {pendingReg.customer_name.split(' ')[0]}!
              </h1>
              <p className="text-xs text-[#666666] leading-relaxed">
                Seu cadastro já foi iniciado (pedido{' '}
                <strong className="font-mono text-[#1A1A1A]">#{pendingReg.order_number}</strong> •{' '}
                <strong className="text-[#1F361D]">{formatBRL(pendingReg.total_amount)}</strong>), mas
                o pagamento ainda não foi confirmado. Escolha abaixo para finalizar agora:
              </p>
            </div>

            {pixData ? (
              <OrganoPixPaymentBox
                orderNumber={pendingReg.order_number}
                amount={pendingReg.total_amount}
                pix={pixData}
                onPaid={() => {
                  try {
                    localStorage.removeItem('organo_pending_reg');
                  } catch {}
                  toast.success('Pagamento aprovado! Agora você já pode entrar no Escritório Virtual.');
                  setPixData(null);
                  setPendingReg(null);
                }}
              />
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={generatingPayment}
                  onClick={() => handleGeneratePendingPayment('pix')}
                  className="w-full h-11 organo-btn-forest text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{generatingPayment ? 'Gerando...' : 'Gerar Novo QR Code PIX'}</span>
                </button>
                <button
                  type="button"
                  disabled={generatingPayment}
                  onClick={() => handleGeneratePendingPayment('credit_card')}
                  className="w-full h-11 organo-btn-outline text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Pagar com Cartão de Crédito</span>
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-[#EFEFEF] flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setPendingReg(null);
                  setPixData(null);
                }}
                className="text-[#767676] hover:text-[#1A1A1A] inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar ao Login</span>
              </button>
              <Link to="/cadastro" className="text-[#1F361D] underline font-medium">
                Alterar produtos/frete
              </Link>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-[#E5E5E5] p-8 space-y-6">
            <div className="text-center space-y-2">
              <OrganoLogo variant="full" className="mx-auto mb-2" />
              <h1 className="text-xl font-medium text-[#1A1A1A]">Acessar Escritório Virtual</h1>
              <p className="text-xs text-[#767676]">Entre com seu CPF e senha de participante</p>
            </div>

            {errors.general && (
              <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errors.general}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1">CPF</label>
                <input
                  type="text"
                  value={formData.cpf}
                  onChange={(e) => {
                    setFormData((p) => ({ ...p, cpf: formatCPF(e.target.value) }));
                    if (errors.cpf) setErrors((p) => ({ ...p, cpf: '' }));
                  }}
                  placeholder="000.000.000-00"
                  className="organo-input"
                  required
                />
                {errors.cpf && <p className="text-xs text-red-600 mt-1">{errors.cpf}</p>}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Senha</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={formData.password}
                    onChange={(e) => {
                      setFormData((p) => ({ ...p, password: e.target.value }));
                      if (errors.password || errors.general) setErrors({});
                    }}
                    placeholder="Sua senha"
                    className="organo-input pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#767676] hover:text-[#1A1A1A]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && <p className="text-xs text-red-600 mt-1">{errors.password}</p>}
              </div>

              <div className="text-right">
                <Link
                  to="/afiliado/recuperar-senha"
                  className="text-xs text-[#767676] hover:text-[#1F361D] underline"
                >
                  Esqueci minha senha
                </Link>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 organo-btn-primary text-xs uppercase tracking-wider"
              >
                {isLoading ? 'Entrando...' : 'Entrar'}
              </button>
            </form>

            <div className="pt-4 border-t border-[#EFEFEF] text-center text-xs text-[#767676]">
              Ainda não faz parte?{' '}
              <Link to="/cadastro" className="text-[#1F361D] font-semibold underline">
                Cadastre-se na Organo Conecta
              </Link>
            </div>
          </div>
        )}
      </div>
    </StoreLayout>
  );
}

export default withNoAffiliateAuth(Login);
