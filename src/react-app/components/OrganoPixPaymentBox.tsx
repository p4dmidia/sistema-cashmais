import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, Check, QrCode, RefreshCw, CheckCircle2, Clock } from 'lucide-react';
import { formatBRL } from '@/react-app/lib/organoCatalog';

export interface OrganoPixData {
  paymentId: string | number;
  qrCode: string;
  qrCodeBase64: string | null;
  ticketUrl?: string | null;
  expiresAt?: string | null;
}

interface OrganoPixPaymentBoxProps {
  pix: OrganoPixData;
  amount: number;
  onPaid?: () => void;
}

export default function OrganoPixPaymentBox({
  pix,
  amount,
  onPaid,
}: OrganoPixPaymentBoxProps) {
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [paid, setPaid] = useState(false);

  const checkStatus = async (manual = false) => {
    if (paid) return;
    if (manual) setChecking(true);
    try {
      const res = await fetch(
        `/api/organo/mercadopago?payment_id=${encodeURIComponent(String(pix.paymentId))}`
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data.paid || data.status === 'approved') {
        setPaid(true);
        toast.success('Pagamento PIX confirmado com sucesso!');
        onPaid?.();
      } else if (manual) {
        toast('Pagamento ainda não confirmado. Aguarde alguns segundos após pagar no seu banco.');
      }
    } catch {
      // ignora erro temporário de rede no polling
    } finally {
      if (manual) setChecking(false);
    }
  };

  useEffect(() => {
    if (paid) return;
    const interval = setInterval(() => {
      checkStatus(false);
    }, 5000);
    return () => clearInterval(interval);
  }, [pix.paymentId, paid]);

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
    return (
      <div className="p-6 bg-[#1F361D]/5 border border-[#1F361D]/30 space-y-3 text-center">
        <CheckCircle2 className="w-12 h-12 text-[#1F361D] mx-auto" />
        <h2 className="text-base font-semibold text-[#1F361D]">
          Pagamento PIX Confirmado!
        </h2>
        <p className="text-xs text-[#4A4A4A]">
          Recebemos o seu pagamento de <strong>{formatBRL(amount)}</strong>. Seu pedido já foi liberado automaticamente.
        </p>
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
