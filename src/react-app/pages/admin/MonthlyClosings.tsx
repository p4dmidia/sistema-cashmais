import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  CalendarCheck,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Unlock,
  Lock,
  Award,
  Users,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import { supabase } from '@/react-app/lib/supabase';
import { formatBRL } from '@/react-app/lib/organoCatalog';

interface ClosingRecord {
  id: number;
  reference_month: string;
  status: 'closed' | 'released';
  active_affiliates_count: number;
  inactive_affiliates_count: number;
  total_commissions_approved: number;
  total_commissions_forfeited: number;
  total_self_bonus_approved: number;
  total_points_confirmed: number;
  total_points_forfeited: number;
  closed_at: string;
  released_at: string | null;
}

interface ClosingPreview {
  reference_month: string;
  already_closed: boolean;
  closing_record: ClosingRecord | null;
  active_affiliates_count: number;
  inactive_affiliates_count: number;
  total_self_bonus_approved: number;
  total_commissions_approved: number;
  total_commissions_forfeited: number;
  total_points_confirmed: number;
  total_points_forfeited: number;
}

function getCurrentMonthStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function MonthlyClosingsContent() {
  const [referenceMonth, setReferenceMonth] = useState(getCurrentMonthStr());
  const [preview, setPreview] = useState<ClosingPreview | null>(null);
  const [history, setHistory] = useState<ClosingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);

  const historyPagination = usePagination(history, 10);

  useEffect(() => {
    loadData();
  }, [referenceMonth]);

  const getToken = () => localStorage.getItem('admin_token') || '';

  const loadData = async () => {
    setLoading(true);
    try {
      const token = getToken();
      const [prevRes, histRes] = await Promise.all([
        supabase.rpc('organo_preview_monthly_closing', {
          p_session_token: token,
          p_reference_month: referenceMonth,
        }),
        supabase.rpc('organo_admin_list_closings', {
          p_session_token: token,
        }),
      ]);

      if (prevRes.error) throw new Error(prevRes.error.message);
      if (histRes.error) throw new Error(histRes.error.message);

      setPreview(prevRes.data as ClosingPreview);
      setHistory(Array.isArray(histRes.data) ? histRes.data : []);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar fechamento mensal.');
    } finally {
      setLoading(false);
    }
  };

  const handleRunClosing = async () => {
    if (
      !confirm(
        `Confirma o FECHAMENTO MENSAL da competência ${referenceMonth}?\n\nParticipantes ativos terão seus ganhos e pontos consolidados; inativos perderão as comissões e pontos de rede deste mês (indicações de R$ 80 permanecem intactas).`
      )
    ) {
      return;
    }

    setProcessing(true);
    try {
      const { error } = await supabase.rpc('organo_run_monthly_closing', {
        p_session_token: getToken(),
        p_reference_month: referenceMonth,
      });
      if (error) throw new Error(error.message);
      toast.success(`Fechamento mensal de ${referenceMonth} concluído com sucesso!`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao executar fechamento.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReleaseBalances = async (monthStr: string) => {
    if (
      !confirm(
        `Confirma a LIBERAÇÃO DOS SALDOS de ${monthStr} para saque (janela dias 05 a 10)?`
      )
    ) {
      return;
    }

    setProcessing(true);
    try {
      const { data, error } = await supabase.rpc('organo_release_monthly_balances', {
        p_session_token: getToken(),
        p_reference_month: monthStr,
      });
      if (error) throw new Error(error.message);
      toast.success(
        `Saldos de ${monthStr} liberados! Total: ${formatBRL(Number(data?.released_total || 0))}`
      );
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao liberar saldos.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold mb-1">
              Calendário Financeiro
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A]">Fechamento Mensal & Liberação</h1>
            <p className="text-sm text-[#767676] mt-1">
              Valide ativações mensais, consolide pontos vitalícios e libere saldos entre os dias 05 e 10.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <input
              type="month"
              value={referenceMonth}
              onChange={(e) => setReferenceMonth(e.target.value)}
              className="organo-input w-auto py-2 text-xs"
            />
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>

        {/* Selo de Automação Ativa no Banco de Dados (pg_cron) */}
        <div className="bg-[#1F361D]/5 border border-[#1F361D]/25 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#1F361D]">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              <strong>Automação ativa no banco de dados:</strong> fechamento mensal automático todo{' '}
              <strong>dia 01 (00:05)</strong> e liberação automática dos saldos todo{' '}
              <strong>dia 05 (00:10)</strong>. Os botões abaixo permanecem disponíveis para conferência ou execução manual.
            </span>
          </div>
        </div>

        {loading || !preview ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {/* Status do mês selecionado */}
            <div className="bg-white border border-[#E5E5E5] p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[#1A1A1A] flex items-center gap-2">
                    <CalendarCheck className="w-5 h-5 text-[#1F361D]" />
                    <span>Competência: {preview.reference_month}</span>
                  </h2>
                  <p className="text-xs text-[#767676] mt-0.5">
                    {preview.already_closed
                      ? preview.closing_record?.status === 'released'
                        ? 'Mês fechado e saldos liberados para saque.'
                        : 'Mês fechado — saldos pendentes de liberação (dias 05 a 10).'
                      : 'Prévia em tempo real antes de confirmar o fechamento mensal.'}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  {!preview.already_closed ? (
                    <button
                      type="button"
                      disabled={processing}
                      onClick={handleRunClosing}
                      className="organo-btn-forest px-5 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>{processing ? 'Processando...' : 'Executar Fechamento Mensal'}</span>
                    </button>
                  ) : preview.closing_record?.status === 'closed' ? (
                    <button
                      type="button"
                      disabled={processing}
                      onClick={() => handleReleaseBalances(preview.reference_month)}
                      className="organo-btn-primary px-5 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>{processing ? 'Liberando...' : 'Liberar Saldos p/ Saque'}</span>
                    </button>
                  ) : (
                    <span className="px-3.5 py-2 bg-[#1F361D]/10 text-[#1F361D] text-xs font-semibold inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Mês Liberado</span>
                    </span>
                  )}
                </div>
              </div>

              {/* KPIs da prévia ou do registro fechado */}
              {(() => {
                const src = preview.closing_record || preview;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-4">
                      <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                        <span>Ativação Mensal</span>
                        <Users className="w-4 h-4 text-[#1F361D]" />
                      </div>
                      <p className="text-xl font-semibold text-[#1F361D] mt-1">
                        {src.active_affiliates_count} ativos
                      </p>
                      <p className="text-[11px] text-[#767676] mt-0.5">
                        {src.inactive_affiliates_count} inativos no mês
                      </p>
                    </div>

                    <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-4">
                      <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                        Comissões de Rede (Aprovadas)
                      </p>
                      <p className="text-xl font-semibold text-[#1A1A1A] mt-1">
                        {formatBRL(
                          Number(src.total_commissions_approved || 0) +
                            Number(src.total_self_bonus_approved || 0)
                        )}
                      </p>
                      <p className="text-[11px] text-[#767676] mt-0.5">
                        Rede: {formatBRL(Number(src.total_commissions_approved || 0))}
                      </p>
                    </div>

                    <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-4">
                      <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                        <span>Perdidos por Inatividade</span>
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                      </div>
                      <p className="text-xl font-semibold text-amber-700 mt-1">
                        {formatBRL(Number(src.total_commissions_forfeited || 0))}
                      </p>
                      <p className="text-[11px] text-[#767676] mt-0.5">
                        {Number(src.total_points_forfeited || 0).toFixed(1)} pontos expirados
                      </p>
                    </div>

                    <div className="bg-[#1F361D] text-white p-4">
                      <div className="flex items-center justify-between text-white/75 text-[11px] uppercase tracking-wider">
                        <span>Pontos Consolidados</span>
                        <Award className="w-4 h-4" />
                      </div>
                      <p className="text-xl font-semibold mt-1">
                        {Number(src.total_points_confirmed || 0).toFixed(1)} pts
                      </p>
                      <p className="text-[11px] text-white/75 mt-0.5">
                        Acumulativos no plano 7 estrelas
                      </p>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Histórico de fechamentos */}
            <div className="bg-white border border-[#E5E5E5]">
              <div className="px-6 py-4 border-b border-[#E5E5E5]">
                <h2 className="text-sm font-semibold text-[#1A1A1A]">
                  Histórico de Fechamentos Mensais ({history.length})
                </h2>
              </div>

              {history.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#767676]">
                  Nenhum fechamento mensal executado ainda.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676] bg-[#FAF9F6]">
                        <th className="py-3 px-4">Mês</th>
                        <th className="py-3 px-3">Ativos / Inativos</th>
                        <th className="py-3 px-3">Aprovado</th>
                        <th className="py-3 px-3">Perdido</th>
                        <th className="py-3 px-3">Pontos</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-4 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F0F0]">
                      {historyPagination.paginatedItems.map((c) => (
                        <tr key={c.id} className="hover:bg-[#FAF9F6]/60">
                          <td className="py-3 px-4 font-semibold text-[#1A1A1A]">{c.reference_month}</td>
                          <td className="py-3 px-3">
                            {c.active_affiliates_count} / {c.inactive_affiliates_count}
                          </td>
                          <td className="py-3 px-3 font-medium text-[#1F361D]">
                            {formatBRL(Number(c.total_commissions_approved) + Number(c.total_self_bonus_approved))}
                          </td>
                          <td className="py-3 px-3 text-amber-700">
                            {formatBRL(Number(c.total_commissions_forfeited))}
                          </td>
                          <td className="py-3 px-3">{Number(c.total_points_confirmed).toFixed(1)} pts</td>
                          <td className="py-3 px-3">
                            {c.status === 'released' ? (
                              <span className="px-2 py-0.5 bg-[#1F361D]/10 text-[#1F361D] font-medium">
                                Liberado
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-amber-50 text-amber-800 font-medium">
                                Fechado (Aguardando Liberação)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {c.status === 'closed' && (
                              <button
                                type="button"
                                disabled={processing}
                                onClick={() => handleReleaseBalances(c.reference_month)}
                                className="organo-btn-primary px-3 py-1.5 text-[11px]"
                              >
                                Liberar
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <AdminPagination
              page={historyPagination.page}
              totalPages={historyPagination.totalPages}
              totalItems={historyPagination.totalItems}
              pageSize={historyPagination.pageSize}
              onPageChange={historyPagination.setPage}
              itemLabel="fechamentos"
            />
          </>
        )}
      </div>
    </AdminLayout>
  );
}

export default function MonthlyClosings() {
  return (
    <WithAdminAuth>
      <MonthlyClosingsContent />
    </WithAdminAuth>
  );
}
