import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Award, CheckCircle2, Clock, Gift, RefreshCw, Star } from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import {
  type OrganoAward,
  fetchAdminOrganoAwards,
  markAdminAwardDelivered,
} from '@/react-app/lib/organoOffice';
import { formatBRL } from '@/react-app/lib/organoCatalog';

function AwardsManagementContent() {
  const [awards, setAwards] = useState<OrganoAward[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<number | null>(null);

  const awardsPagination = usePagination(awards, 10);

  useEffect(() => {
    awardsPagination.setPage(1);
    loadAwards();
  }, [statusFilter]);

  const loadAwards = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminOrganoAwards(statusFilter);
      setAwards(data);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar premiações.');
    } finally {
      setLoading(false);
    }
  };

  const handleMarkDelivered = async (award: OrganoAward) => {
    const notes = prompt(
      `Confirmar entrega da premiação "${award.reward_description}" para ${award.full_name}?\n\nObservação/comprovante (opcional):`
    );
    if (notes === null) return;

    setProcessingId(award.id);
    try {
      await markAdminAwardDelivered(award.id, notes);
      toast.success('Premiação marcada como entregue!');
      await loadAwards();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao atualizar premiação.');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold mb-1">
              Plano de Carreira — 7 Estrelas
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A]">Controle de Premiações</h1>
            <p className="text-sm text-[#767676] mt-1">
              Acompanhe conquistas das 7 estrelas, bônus em produtos creditados e entregas de prêmios físicos.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="organo-input w-auto py-2 text-xs"
            >
              <option value="all">Todas</option>
              <option value="pending">Pendentes de Entrega</option>
              <option value="credited">Bônus Creditado</option>
              <option value="delivered">Entregues</option>
            </select>
            <button
              type="button"
              onClick={loadAwards}
              disabled={loading}
              className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : awards.length === 0 ? (
          <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-2">
            <Award className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            <p className="text-sm font-medium text-[#1A1A1A]">Nenhuma premiação registrada ainda</p>
            <p className="text-xs text-[#767676]">
              Assim que participantes atingirem as metas de pontuação (1.000 a 100.000 pts), as conquistas aparecerão aqui automaticamente.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
          <div className="bg-white border border-[#E5E5E5] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676] bg-[#FAF9F6]">
                  <th className="py-3 px-4">Participante</th>
                  <th className="py-3 px-3">Estrela</th>
                  <th className="py-3 px-3">Premiação</th>
                  <th className="py-3 px-3">Conquista</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F0]">
                {awardsPagination.paginatedItems.map((aw) => (
                  <tr key={aw.id} className="hover:bg-[#FAF9F6]/60">
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#1A1A1A]">{aw.full_name}</p>
                      <p className="text-[11px] text-[#767676]">
                        {aw.email} • {Number(aw.total_points || 0).toLocaleString('pt-BR')} pts
                      </p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#8C8356]">
                        <Star className="w-3.5 h-3.5 fill-current" />
                        {aw.rank_name}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <p className="text-[#1A1A1A] font-medium">{aw.reward_description}</p>
                      {aw.reward_type === 'product_bonus' && aw.reward_value > 0 && (
                        <p className="text-[11px] text-[#1F361D]">
                          Crédito automático: {formatBRL(aw.reward_value)}
                        </p>
                      )}
                      {aw.delivery_notes && (
                        <p className="text-[11px] text-[#767676]">Obs: {aw.delivery_notes}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-[#767676]">
                      {new Date(aw.achieved_at).toLocaleDateString('pt-BR')}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {aw.delivery_status === 'delivered' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#1F361D]/10 text-[#1F361D] font-medium">
                          <CheckCircle2 className="w-3 h-3" /> Entregue
                        </span>
                      ) : aw.delivery_status === 'credited' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-800 font-medium">
                          <Gift className="w-3 h-3" /> Bônus Creditado
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-800 font-medium">
                          <Clock className="w-3 h-3" /> Pendente Entrega
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {aw.delivery_status === 'pending' && (
                        <button
                          type="button"
                          disabled={processingId === aw.id}
                          onClick={() => handleMarkDelivered(aw)}
                          className="organo-btn-forest px-3 py-1.5 text-[11px]"
                        >
                          Marcar Entregue
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={awardsPagination.page}
            totalPages={awardsPagination.totalPages}
            totalItems={awardsPagination.totalItems}
            pageSize={awardsPagination.pageSize}
            onPageChange={awardsPagination.setPage}
            itemLabel="premiações"
          />
          </div>
        )}
      </div>
    </AdminLayout>
  );
}

export default function AwardsManagement() {
  return (
    <WithAdminAuth>
      <AwardsManagementContent />
    </WithAdminAuth>
  );
}
