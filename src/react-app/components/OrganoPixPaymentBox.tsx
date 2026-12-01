import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { Copy, Check, QrCode, RefreshCw, CheckCircle2, Clock, ArrowRight } from 'lucide-react';
import { formatBRL } from '@/react-app/lib/organoCatalog';
import { supabase } from '@/react-app/lib/supabase';

export interface OrganoPixData {
  paymentId: string | number;
  qrCode: string;
  qrCodeBase64: string | null;
  ticketUrl?: string | null;
  expiresAt?: string | null;
}

interface OrganoPixPaymentBoxProps {
  pix: OrganoPixData;
  orderNumber: string;
  amount: number;
  redirectTo?: string;
  redirectLabel?: string;
  redirectSeconds?: number;
  onPaid?: () => void;
}

export default function OrganoPixPaymentBox({
  pix,
  orderNumber,
  amount,
  redirectTo = '/login',
  redirectLabel = 'tela de login',
  redirectSeconds = 3,
  onPaid,
}: OrganoPixPaymentBoxProps) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [countdown, setCountdown] = useState(redirectSeconds);
  const paidRef = useRef(false);

  const markAsPaid = () => {
    if (paidRef.current) return;
    paidRef.current = true;
    setPaid(true);
    setCountdown(redirectSeconds);
    toast.success('Pagamento concluído com sucesso!');
    onPaid?.();
  };

  const checkStatus = async (manual = false) => {
    if (paidRef.current) return;
    if (manual) setChecking(true);
    try {
      // Verifica em paralelo:
      // 1) Banco Supabase (detecta aprovação manual pelo Admin OU webhook já processado)
      // 2) Gateway Mercado Pago (detecta aprovação instantânea no PIX)
      const [dbResult, mpResult] = await Promise.all([
        supabase
          .rpc('organo_check_order_payment_status', { p_order_number: orderNumber })
          .then(
            (r) => Boolean(r.data?.paid),
            () => false
          ),
        pix.paymentId
          ? fetch(
              `/api/organo/mercadopago?payment_id=${encodeURIComponent(String(pix.paymentId))}`
            )
              .then(async (r) => {
                if (!r.ok) return false;
                const data = await r.json();
                return Boolean(data.paid || data.status === 'approved');
              })
              .catch(() => false)
          : Promise.resolve(false),
      ]);

      if (dbResult || mpResult) {
        markAsPaid();
      } else if (manual) {
        toast('Pagamento ainda não confirmado. Aguarde alguns segundos após pagar no seu banco.');
      }
    } catch {
      // ignora erro temporário de rede no polling
    } finally {
      if (manual) setChecking(false);
    }
  };

  // Polling automático a cada 3 segundos até detectar confirmação (gateway ou admin)
  useEffect(() => {
    if (paid) return;
    checkStatus(false);
    const interval = setInterval(() => {
      checkStatus(false);
    }, 3000);
    return () => clearInterval(interval);
  }, [pix.paymentId, orderNumber, paid]);

  // Contador regressivo de redirecionamento após pagamento confirmado
  useEffect(() => {
    if (!paid) return;
    if (countdown <= 0) {
      navigate(redirectTo);
      return;
    }
    const timer = setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [paid, countdown, navigate, redirectTo]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pix.qrCode);
      setCopied(true);
      toast.success('Código PIX copiado!');
      setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error('Não foi possível copiar automaticamente. Selecione e copie o código.');
    }
  };

  if (paid) {
    const progressPct = Math.min(
      100,
      Math.max(0, ((redirectSeconds - countdown) / Math.max(1, redirectSeconds)) * 100)
    );
    return (
      <div className="p-7 bg-[#1F361D]/5 border border-[#1F361D]/30 space-y-5 text-center">
        <div className="w-16 h-16 rounded-full bg-[#1F361D] text-white flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
            Pagamento Concluído
          </p>
          <h2 className="text-xl font-semibold text-[#1F361D]">
            Obrigado! Seu pagamento foi confirmado!
          </h2>
          <p className="text-xs text-[#4A4A4A] max-w-md mx-auto">
            Recebemos a confirmação do seu pagamento de{' '}
            <strong className="text-[#1A1A1A]">{formatBRL(amount)}</strong> (Pedido{' '}
            <strong className="text-[#1A1A1A]">#{orderNumber}</strong>). Tudo já foi liberado com sucesso!
          </p>
        </div>

        <div className="max-w-xs mx-auto space-y-2 pt-1">
          <p className="text-xs font-medium text-[#1F361D]">
            Redirecionando para a {redirectLabel} em{' '}
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#1F361D] text-white font-semibold mx-0.5">
              {countdown}
            </span>{' '}
            {countdown === 1 ? 'segundo' : 'segundos'}...
          </p>
          <div className="w-full h-1.5 bg-[#1F361D]/15 overflow-hidden">
            <div
              className="h-full bg-[#1F361D] transition-all duration-1000 ease-linear"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate(redirectTo)}
          className="organo-btn-forest px-6 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
        >
          <span>Ir agora</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="p-6 bg-[#FAF9F6] border border-[#E5E5E5] space-y-5 text-center">
      <div className="space-y-1">
        <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold inline-flex items-center gap-1.5">
          <QrCode className="w-3.5 h-3.5" />
          <span>Pagamento via PIX — Aprovação Instantânea</span>
        </p>
        <p className="text-xs text-[#555555]">
          Escaneie o QR Code no aplicativo do seu banco ou copie o código abaixo para pagar{' '}
          <strong className="text-[#1A1A1A]">{formatBRL(amount)}</strong>.
        </p>
      </div>

      {pix.qrCodeBase64 && (
        <div className="bg-white border border-[#E5E5E5] p-4 inline-block mx-auto">
          <img
            src={`data:image/png;base64,${pix.qrCodeBase64}`}
            alt="QR Code PIX"
            className="w-52 h-52 object-contain mx-auto"
          />
        </div>
      )}

      <div className="space-y-2 text-left">
        <label className="block text-[11px] uppercase tracking-wider text-[#767676] font-medium">
          PIX Copia e Cola
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            readOnly
            value={pix.qrCode}
            onFocus={(e) => e.currentTarget.select()}
            className="organo-input font-mono text-[11px] bg-white flex-1"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="organo-btn-primary px-5 py-2.5 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copiado!' : 'Copiar PIX'}</span>
          </button>
        </div>
      </div>

      <div className="pt-2 border-t border-[#E5E5E5] flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-[#767676]">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#6F8241]" />
          Verificando pagamento automaticamente...
        </span>
        <button
          type="button"
          onClick={() => checkStatus(true)}
          disabled={checking}
          className="inline-flex items-center gap-1.5 text-[#1F361D] font-medium hover:underline"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Verificando...' : 'Já paguei, verificar agora'}</span>
        </button>
      </div>
    </div>
  );
}
