import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { Star, CheckCircle2, Lock, Gift, Award } from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import { useAffiliateAuth } from '@/react-app/hooks/useAuth';
import {
  type OrganoParticipantDashboard,
  fetchParticipantDashboard,
} from '@/react-app/lib/organoOffice';

export default function Career() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAffiliateAuth();
  const [data, setData] = useState<OrganoParticipantDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    fetchParticipantDashboard()
      .then(setData)
      .catch((err) => toast.error(err?.message || 'Erro ao carregar plano de carreira.'))
      .finally(() => setLoading(false));
  }, [user, authLoading, navigate]);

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

  const { points, career } = data;
  const awardsMap = new Map(career.awards.map((a) => [a.rank_level, a]));
  const nextRank = career.next_rank;
  const progressPct = nextRank
    ? Math.min(100, Math.round((points.total_accumulated / Math.max(1, nextRank.min_points)) * 100))
    : 100;

  return (
    <Layout>
      <div className="space-y-6">
        <div className="bg-white border border-[#E5E5E5] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
                Plano de Carreira Organo Conecta
              </p>
              <h1 className="text-2xl font-medium text-[#1A1A1A] mt-1">
                Graduação — 7 Estrelas
              </h1>
              <p className="text-xs text-[#767676] mt-1">
                Cada R$ 1,00 recebido em benefício próprio ou comissão de rede gera 1 ponto acumulativo vitalício (nunca zera!).
              </p>
            </div>
            <div className="bg-[#1F361D] text-white px-5 py-3.5 text-center shrink-0">
              <p className="text-[10px] uppercase tracking-wider text-white/75">Sua Graduação Atual</p>
              <p className="text-lg font-semibold flex items-center justify-center gap-1.5 mt-0.5">
                <Star className="w-4 h-4 fill-[#D6C98F] text-[#D6C98F]" />
                <span>
                  {career.current_star_rank > 0
                    ? `${career.current_star_rank}ª Estrela`
                    : 'Sem Estrela Ainda'}
                </span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#FAF9F6] border border-[#EFEFEF] p-4 text-xs">
            <div>
              <p className="text-[#767676]">Total de Pontos Acumulados</p>
              <p className="text-2xl font-semibold text-[#1A1A1A] mt-0.5">
                {points.total_accumulated.toLocaleString('pt-BR')} pts
              </p>
            </div>
            <div>
              <p className="text-[#767676]">Pontos Recebidos no Mês</p>
              <p className="text-2xl font-semibold text-[#1F361D] mt-0.5">
                +{points.this_month.toLocaleString('pt-BR')} pts
              </p>
            </div>
            <div>
              <p className="text-[#767676]">Próxima Estrela</p>
              <p className="text-2xl font-semibold text-[#8C8356] mt-0.5">
                {nextRank
                  ? `${Math.max(0, nextRank.min_points - points.total_accumulated).toLocaleString('pt-BR')} pts`
                  : 'Nível Máximo!'}
              </p>
            </div>
          </div>

          {nextRank && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span>
                  Progresso para <strong>{nextRank.name}</strong> ({nextRank.min_points.toLocaleString('pt-BR')} pts)
                </span>
                <span className="font-semibold text-[#1F361D]">{progressPct}%</span>
              </div>
              <div className="w-full h-3 bg-[#EFEFEF] overflow-hidden">
                <div
                  className="h-full bg-[#8C8356] transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Lista das 7 Estrelas */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {career.ranks.map((rank) => {
            const award = awardsMap.get(rank.rank_level);
            const achieved = Boolean(award) || points.total_accumulated >= rank.min_points;
            const pct = Math.min(100, Math.round((points.total_accumulated / Math.max(1, rank.min_points)) * 100));

            return (
              <div
                key={rank.rank_level}
                className={`border p-5 space-y-3 ${
                  achieved ? 'bg-white border-[#1F361D]' : 'bg-white border-[#E5E5E5]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Star
                        className={`w-4 h-4 ${
                          achieved ? 'text-[#8C8356] fill-[#8C8356]' : 'text-[#CCCCCC]'
                        }`}
                      />
                      <h3 className="text-base font-semibold text-[#1A1A1A]">{rank.name}</h3>
                    </div>
                    <p className="text-xs text-[#767676] mt-0.5">
                      Meta: {rank.min_points.toLocaleString('pt-BR')} pontos
                    </p>
                  </div>

                  {award ? (
                    <span className="px-2.5 py-1 text-[11px] font-medium bg-[#1F361D]/10 text-[#1F361D] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {award.delivery_status === 'delivered'
                        ? 'Entregue'
                        : award.delivery_status === 'credited'
                          ? 'Bônus Creditado'
                          : 'Conquistada'}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 text-[11px] bg-[#FAF9F6] border border-[#E5E5E5] text-[#767676] inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      {pct}%
                    </span>
                  )}
                </div>

                <div className="p-3 bg-[#FAF9F6] border border-[#EFEFEF] flex items-center gap-2.5 text-xs">
                  {rank.reward_type === 'product_bonus' ? (
                    <Gift className="w-4 h-4 text-[#8C8356] shrink-0" />
                  ) : (
                    <Award className="w-4 h-4 text-[#1F361D] shrink-0" />
                  )}
                  <span className="font-medium text-[#1A1A1A]">{rank.reward_description}</span>
                </div>

                {award ? (
                  <p className="text-[11px] text-[#6F8241]">
                    Conquistada em {new Date(award.achieved_at).toLocaleDateString('pt-BR')}
                    {award.delivered_at
                      ? ` • Entregue em ${new Date(award.delivered_at).toLocaleDateString('pt-BR')}`
                      : ''}
                  </p>
                ) : (
                  <div className="w-full h-1.5 bg-[#EFEFEF] overflow-hidden">
                    <div className="h-full bg-[#8C8356]" style={{ width: `${pct}%` }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Layout>
  );
}
