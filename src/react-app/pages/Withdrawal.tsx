import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router';
import toast from 'react-hot-toast';
import { Wallet, Clock, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import { useAffiliateAuth } from '@/react-app/hooks/useAuth';
import {
  type OrganoParticipantDashboard,
  type OrganoWithdrawal,
  fetchParticipantDashboard,
  fetchMyOrganoWithdrawals,
  requestOrganoWithdrawal,
} from '@/react-app/lib/organoOffice';
import { formatBRL } from '@/react-app/lib/organoCatalog';

export default function Withdrawal() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAffiliateAuth();

  const [dash, setDash] = useState<OrganoParticipantDashboard | null>(null);
  const [withdrawals, setWithdrawals] = useState<OrganoWithdrawal[]>([]);
  const [loading, setLoading] = useState(true);

  const [walletSource, setWalletSource] = useState<'referral' | 'monthly'>('referral');
  const [amount, setAmount] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    loadAll();
  }, [user, authLoading]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [d, w] = await Promise.all([
        fetchParticipantDashboard(),
        fetchMyOrganoWithdrawals(),
      ]);
      setDash(d);
      setWithdrawals(w);
      if (d.affiliate.pix_key) setPixKey((prev) => prev || d.affiliate.pix_key || '');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar carteira.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(amount);
    if (!val || val <= 0) {
      toast.error('Digite um valor válido.');
      return;
    }
    if (!pixKey.trim()) {
      toast.error('Informe sua chave PIX.');
      return;
    }

    setSubmitting(true);
    try {
      await requestOrganoWithdrawal({
        walletSource,
        amount: val,
        pixKey: pixKey.trim(),
      });
      toast.success(
        `Solicitação de saque enviada! Os pagamentos são feitos entre os dias ${dash?.rules.monthly_withdrawal_day_start ?? 5} e ${dash?.rules.monthly_withdrawal_day_end ?? 10} de cada mês.`
      );
      setAmount('');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível solicitar o saque.');
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading || loading) {
    return (
      <Layout>
        <div className="py-24 flex justify-center">
          <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
        </div>
      </Layout>
    );
  }

  if (!dash) return null;

  const selectedBalance =
    walletSource === 'referral'
      ? dash.wallet.referral_available
      : dash.wallet.monthly_available;

  const todayDay = new Date().getDate();
  const startDay = dash.rules.monthly_withdrawal_day_start;
  const endDay = dash.rules.monthly_withdrawal_day_end;
  const isWithinWithdrawalWindow = todayDay >= startDay && todayDay <= endDay;

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="border-b border-[#E5E5E5] pb-5">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
            Carteira Financeira
          </p>
          <h1 className="text-2xl font-medium text-[#1A1A1A] mt-1">Solicitar Saque via PIX</h1>
          <p className="text-xs text-[#767676] mt-1">
            As solicitações e pagamentos de saque via PIX ficam disponíveis entre os dias{' '}
            <strong className="text-[#1A1A1A]">{startDay}</strong> e{' '}
            <strong className="text-[#1A1A1A]">{endDay}</strong> de cada mês.
          </p>
        </div>

        {!isWithinWithdrawalWindow && (
          <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-3 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Solicitação de saque fechada no momento (hoje é dia {todayDay})
              </p>
              <p className="text-amber-800 mt-0.5">
                O botão para solicitar saque é liberado automaticamente entre os dias{' '}
                <strong>{startDay}</strong> e <strong>{endDay}</strong> de cada mês. Seu saldo disponível continua garantido na carteira.
              </p>
            </div>
          </div>
        )}

        {/* Saldos separados */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setWalletSource('referral')}
            className={`p-5 border text-left transition-colors ${
              walletSource === 'referral'
                ? 'bg-[#1F361D] text-white border-[#1F361D]'
                : 'bg-white text-[#1A1A1A] border-[#E5E5E5] hover:border-[#1F361D]'
            }`}
          >
            <p className="text-[11px] uppercase tracking-wider opacity-75">
              Indicação Disponível
            </p>
            <p className="text-2xl font-semibold mt-1">{formatBRL(dash.wallet.referral_available)}</p>
            <p className="text-[11px] opacity-75 mt-1">
              Pagamentos dias {dash.rules.monthly_withdrawal_day_start} a {dash.rules.monthly_withdrawal_day_end} • Não depende de ativação
            </p>
          </button>

          <button
            type="button"
            onClick={() => setWalletSource('monthly')}
            className={`p-5 border text-left transition-colors ${
              walletSource === 'monthly'
                ? 'bg-[#1F361D] text-white border-[#1F361D]'
                : 'bg-white text-[#1A1A1A] border-[#E5E5E5] hover:border-[#1F361D]'
            }`}
          >
            <p className="text-[11px] uppercase tracking-wider opacity-75">
              Mensal Liberado
            </p>
            <p className="text-2xl font-semibold mt-1">{formatBRL(dash.wallet.monthly_available)}</p>
            <p className="text-[11px] opacity-75 mt-1">
              Pagamentos dias {dash.rules.monthly_withdrawal_day_start} a {dash.rules.monthly_withdrawal_day_end} • Rede + Comissões
            </p>
          </button>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <p className="text-[11px] uppercase tracking-wider text-[#767676]">
              Bloqueado / Pendente
            </p>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-1">
              {formatBRL(dash.wallet.blocked_balance + dash.wallet.pending_release_balance)}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">Aguardando fechamento/liberação</p>
          </div>
        </div>

        {/* Formulário de saque */}
        <form onSubmit={handleSubmit} className="bg-white border border-[#E5E5E5] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#1F361D]" />
              <span>
                Sacar de: {walletSource === 'referral' ? 'Comissões de Indicação' : 'Ganhos Mensais Liberados'}
              </span>
            </h2>
            <span className="text-xs text-[#1F361D] font-semibold">
              Disponível: {formatBRL(selectedBalance)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Valor do Saque (R$) *</label>
              <input
                type="number"
                step="0.01"
                min={dash.rules.min_withdrawal_amount || 1}
                max={selectedBalance}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0,00"
                className="organo-input"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Chave PIX *</label>
              <input
                type="text"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                placeholder="CPF, e-mail, celular ou chave aleatória"
                className="organo-input"
                required
              />
            </div>
          </div>

          {!dash.affiliate.pix_key && (
            <p className="text-[11px] text-amber-700 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Você também pode deixar sua chave PIX salva no{' '}
              <Link to="/perfil" className="underline font-medium">
                seu Perfil
              </Link>
              .
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || selectedBalance <= 0 || !isWithinWithdrawalWindow}
            className="organo-btn-primary px-8 py-3 text-xs uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {!isWithinWithdrawalWindow
              ? `Saque disponível entre os dias ${startDay} e ${endDay}`
              : submitting
                ? 'Enviando solicitação...'
                : 'Solicitar Saque'}
          </button>
        </form>

        {/* Histórico de saques */}
        <div className="bg-white border border-[#E5E5E5]">
          <div className="px-6 py-4 border-b border-[#E5E5E5]">
            <h2 className="text-sm font-semibold text-[#1A1A1A]">
              Histórico de Saques ({withdrawals.length})
            </h2>
          </div>

          {withdrawals.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#767676]">
              Nenhum saque solicitado ainda.
            </div>
          ) : (
            <div className="divide-y divide-[#F0F0F0] text-xs">
              {withdrawals.map((w) => (
                <div key={w.id} className="p-4 sm:px-6 flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <p className="font-medium text-[#1A1A1A]">
                      {w.wallet_source === 'referral' ? 'Comissão Indicação' : 'Ganhos Mensais'} • PIX: {w.pix_key}
                    </p>
                    <p className="text-[11px] text-[#767676]">
                      {new Date(w.created_at).toLocaleString('pt-BR')}
                      {w.admin_notes ? ` • ${w.admin_notes}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-[#1A1A1A]">{formatBRL(w.net_amount)}</p>
                    <span className="inline-flex items-center gap-1 text-[11px] mt-0.5">
                      {w.status === 'paid' || w.status === 'approved' ? (
                        <span className="text-[#1F361D] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> {w.status === 'paid' ? 'Pago' : 'Aprovado'}
                        </span>
                      ) : w.status === 'rejected' ? (
                        <span className="text-red-600 inline-flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" /> Rejeitado
                        </span>
                      ) : (
                        <span className="text-amber-700 inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> Pendente
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
