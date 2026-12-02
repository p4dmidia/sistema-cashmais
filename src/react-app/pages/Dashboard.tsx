import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import {
  Wallet,
  Users,
  Award,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Share2,
  ShoppingBag,
  ArrowRight,
  Star,
  Clock,
  Gift,
} from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import { useAffiliateAuth } from '@/react-app/hooks/useAuth';
import {
  type OrganoParticipantDashboard,
  fetchParticipantDashboard,
  getCachedParticipantDashboard,
} from '@/react-app/lib/organoOffice';
import { formatBRL } from '@/react-app/lib/organoCatalog';

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAffiliateAuth();
  const cachedDash = getCachedParticipantDashboard();
  const [data, setData] = useState<OrganoParticipantDashboard | null>(cachedDash);
  const [loading, setLoading] = useState(!cachedDash);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    fetchParticipantDashboard()
      .then(setData)
      .catch((err) => {
        if (!cachedDash) toast.error(err?.message || 'Erro ao carregar dados do escritório.');
      })
      .finally(() => setLoading(false));
  }, [user, authLoading, navigate]);

  const referralLink = data?.affiliate.referral_code
    ? `${window.location.origin}/cadastro?ref=${data.affiliate.referral_code}`
    : '';

  const handleCopyLink = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      toast.success('Link de indicação copiado!');
    } catch {
      toast.error('Não foi possível copiar automaticamente.');
    }
  };

  const handleShareWhatsApp = () => {
    if (!referralLink) return;
    const msg = `Conheça a Organo Conecta! Produtos naturais do Grupo Organo com comissões em até 10 níveis e plano de carreira 7 Estrelas.\n\nCadastre-se pelo meu link:\n${referralLink}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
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

  if (!data) return null;

  const { affiliate, activation, wallet, points, career } = data;
  const nextRank = career.next_rank;
  const progressPct = nextRank
    ? Math.min(100, Math.round((points.total_accumulated / Math.max(1, nextRank.min_points)) * 100))
    : 100;

  const todayDay = new Date().getDate();
  const wdStart = data.rules.monthly_withdrawal_day_start;
  const wdEnd = data.rules.monthly_withdrawal_day_end;
  const showWithdrawalReminder =
    todayDay >= wdStart && todayDay <= wdEnd && wallet.total_available > 0;

  return (
    <Layout>
      <div className="space-y-6">
        {/* Cabeçalho & Status de Ativação Mensal */}
        <div className="bg-white border border-[#E5E5E5] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Escritório Virtual Organo Conecta
            </p>
            <h1 className="text-2xl font-medium text-[#1A1A1A] mt-1">
              Olá, {affiliate.full_name.split(' ')[0]}!
            </h1>
            <p className="text-xs text-[#767676] mt-1">
              Código: <strong className="font-mono text-[#1A1A1A]">{affiliate.referral_code}</strong> •{' '}
              Indicações diretas: <strong className="text-[#1A1A1A]">{affiliate.direct_referrals}</strong>
            </p>
          </div>

          <div
            className={`p-4 border flex items-center justify-between gap-4 ${
              activation.is_active_this_month
                ? 'bg-[#1F361D]/5 border-[#1F361D]/25 text-[#1F361D]'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2.5 text-xs">
              {activation.is_active_this_month ? (
                <CheckCircle2 className="w-5 h-5 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 shrink-0" />
              )}
              <div>
                <p className="font-semibold">
                  {activation.is_active_this_month
                    ? `Ativo em ${activation.reference_month}`
                    : `Inativo em ${activation.reference_month}`}
                </p>
                <p className="text-[11px] opacity-80">
                  {activation.products_purchased} / {activation.min_required} produto(s) comprado(s) neste mês
                </p>
              </div>
            </div>

            {!activation.is_active_this_month && (
              <Link
                to="/produtos"
                className="organo-btn-primary px-3.5 py-2 text-[11px] uppercase tracking-wider shrink-0"
              >
                Ativar Agora
              </Link>
            )}
          </div>
        </div>

        {/* LEMBRETE DE SAQUE DISPONÍVEL (Entre os dias 5 e 10 enquanto houver saldo a sacar) */}
        {showWithdrawalReminder && (
          <div className="bg-[#1F361D]/5 border border-[#1F361D]/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#1F361D] text-white flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] uppercase tracking-[0.18em] text-[#6F8241] font-semibold">
                  Período de Saque Aberto (Dias {wdStart} a {wdEnd})
                </p>
                <p className="text-sm font-semibold text-[#1A1A1A]">
                  Você tem{' '}
                  <span className="text-[#1F361D]">{formatBRL(wallet.total_available)}</span>{' '}
                  disponível em comissões para saque até o dia {wdEnd}!
                </p>
                <p className="text-xs text-[#555555]">
                  Aproveite a janela aberta deste mês para solicitar sua transferência via PIX.
                </p>
              </div>
            </div>

            <Link
              to="/saque"
              className="organo-btn-forest px-5 py-2.5 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <span>Solicitar Saque</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {/* CARTEIRA SEPARADA (EXATAMENTE COMO NA ESPECIFICAÇÃO) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-[#1F361D] text-white p-5">
            <div className="flex items-center justify-between text-white/75 text-[11px] uppercase tracking-wider">
              <span>Indicação Disponível</span>
              <Wallet className="w-4 h-4" />
            </div>
            <p className="text-2xl font-semibold mt-2">{formatBRL(wallet.referral_available)}</p>
            <p className="text-[11px] text-white/75 mt-1">
              Pagamentos dias {data.rules.monthly_withdrawal_day_start} a {data.rules.monthly_withdrawal_day_end}
            </p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <p className="text-[11px] uppercase tracking-wider text-[#767676]">Mensal Liberado</p>
            <p className="text-2xl font-semibold text-[#1F361D] mt-2">
              {formatBRL(wallet.monthly_available)}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">
              Pagamentos dias {data.rules.monthly_withdrawal_day_start} a {data.rules.monthly_withdrawal_day_end}
            </p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
              <span>Bloqueado (Mês)</span>
              <Clock className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
              {formatBRL(wallet.blocked_balance)}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">Rede + Comissões</p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <p className="text-[11px] uppercase tracking-wider text-[#767676]">Pendente Liberação</p>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
              {formatBRL(wallet.pending_release_balance)}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">Aprovado no fechamento</p>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-5">
            <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
              <span>Bônus Produtos</span>
              <Gift className="w-4 h-4 text-[#8C8356]" />
            </div>
            <p className="text-2xl font-semibold text-[#8C8356] mt-2">
              {formatBRL(wallet.career_product_bonus_balance)}
            </p>
            <p className="text-[11px] text-[#767676] mt-1">Crédito Plano de Carreira</p>
          </div>
        </div>

        {/* PLANO DE CARREIRA 7 ESTRELAS + LINK DE INDICAÇÃO */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Progresso 7 Estrelas */}
          <div className="bg-white border border-[#E5E5E5] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                  Plano de Carreira — 7 Estrelas
                </p>
                <h2 className="text-lg font-semibold text-[#1A1A1A] flex items-center gap-2 mt-0.5">
                  <Star className="w-5 h-5 text-[#8C8356] fill-[#8C8356]" />
                  <span>
                    {career.current_star_rank > 0
                      ? `${career.current_star_rank}ª Estrela`
                      : 'Iniciante (0 Estrelas)'}
                  </span>
                </h2>
              </div>
              <Link
                to="/carreira"
                className="text-xs font-medium text-[#1F361D] hover:underline inline-flex items-center gap-1"
              >
                <span>Ver todas</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-[#FAF9F6] border border-[#EFEFEF] p-3.5 text-xs">
              <div>
                <p className="text-[#767676]">Pontos Acumulados</p>
                <p className="text-lg font-semibold text-[#1A1A1A]">
                  {points.total_accumulated.toLocaleString('pt-BR')} pts
                </p>
              </div>
              <div>
                <p className="text-[#767676]">Pontos no Mês</p>
                <p className="text-lg font-semibold text-[#1F361D]">
                  +{points.this_month.toLocaleString('pt-BR')} pts
                </p>
              </div>
            </div>

            {nextRank ? (
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-[#4A4A4A]">
                    Próxima meta: <strong>{nextRank.name}</strong> ({nextRank.reward_description})
                  </span>
                  <span className="font-semibold text-[#1F361D]">{progressPct}%</span>
                </div>
                <div className="w-full h-2.5 bg-[#EFEFEF] overflow-hidden">
                  <div
                    className="h-full bg-[#8C8356] transition-all duration-500"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#767676]">
                  Faltam{' '}
                  <strong>
                    {Math.max(0, nextRank.min_points - points.total_accumulated).toLocaleString('pt-BR')} pontos
                  </strong>{' '}
                  para alcançar {nextRank.name}. Seus pontos nunca zeram!
                </p>
              </div>
            ) : (
              <p className="text-xs text-[#1F361D] font-medium">
                Parabéns! Você atingiu a graduação máxima do Plano de Carreira!
              </p>
            )}
          </div>

          {/* Link de Indicação */}
          <div className="bg-white border border-[#E5E5E5] p-6 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                Indique e Ganhe
              </p>
              <h2 className="text-lg font-semibold text-[#1A1A1A]">Seu Link de Indicação</h2>
              <p className="text-xs text-[#767676]">
                Compartilhe seu link exclusivo. A cada novo cadastro confirmado, sua comissão de indicação cai imediatamente disponível na carteira!
              </p>
            </div>

            <div className="space-y-3">
              <div className="p-3 bg-[#FAF9F6] border border-[#E5E5E5] text-xs font-mono text-[#1A1A1A] break-all">
                {referralLink}
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="flex-1 organo-btn-primary py-2.5 px-4 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar Link</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="flex-1 organo-btn-forest py-2.5 px-4 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Atalhos Rápidos */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <Link to="/produtos" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3 transition-colors">
            <ShoppingBag className="w-5 h-5 text-[#8C8356]" />
            <div>
              <p className="font-semibold text-[#1A1A1A]">Comprar Produtos</p>
              <p className="text-[#767676]">Preço participante</p>
            </div>
          </Link>
          <Link to="/rede" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3 transition-colors">
            <Users className="w-5 h-5 text-[#1F361D]" />
            <div>
              <p className="font-semibold text-[#1A1A1A]">Minha Rede</p>
              <p className="text-[#767676]">10 níveis & pernas</p>
            </div>
          </Link>
          <Link to="/saque" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3 transition-colors">
            <Wallet className="w-5 h-5 text-[#1F361D]" />
            <div>
              <p className="font-semibold text-[#1A1A1A]">Solicitar Saque</p>
              <p className="text-[#767676]">Via PIX</p>
            </div>
          </Link>
          <Link to="/carreira" className="bg-white border border-[#E5E5E5] hover:border-[#1F361D] p-4 flex items-center gap-3 transition-colors">
            <Award className="w-5 h-5 text-[#8C8356]" />
            <div>
              <p className="font-semibold text-[#1A1A1A]">Plano 7 Estrelas</p>
              <p className="text-[#767676]">Prêmios e metas</p>
            </div>
          </Link>
        </div>
      </div>
    </Layout>
  );
}
