import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { CreditCard, Check, X, Clock, RefreshCw, CheckCircle2 } from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import {
  type OrganoWithdrawal,
  fetchAdminOrganoWithdrawals,
  processAdminOrganoWithdrawal,
} from '@/react-app/lib/organoOffice';
import { formatBRL } from '@/react-app/lib/organoCatalog';

function WithdrawalsManagementContent() {
  const [withdrawals, setWithdrawals] = useState<OrganoWithdrawal[]>([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<number | null>(null);

  const withdrawalsPagination = usePagination(withdrawals, 10);

  useEffect(() => {
    withdrawalsPagination.setPage(1);
    loadWithdrawals();
  }, [statusFilter]);

  const loadWithdrawals = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminOrganoWithdrawals(statusFilter);
      setWithdrawals(data);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar saques.');
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (
    w: OrganoWithdrawal,
    newStatus: 'approved' | 'paid' | 'rejected'
  ) => {
    const label =
      newStatus === 'paid'
        ? 'Marcar como PAGO'
        : newStatus === 'approved'
          ? 'Aprovar'
          : 'Rejeitar e estornar saldo';
    const notes = prompt(`${label} o saque de ${formatBRL(w.net_amount)} para ${w.full_name}?\n\nObservação (opcional):`);
    if (notes === null) return;

    setProcessingId(w.id);
    try {
      await processAdminOrganoWithdrawal(w.id, newStatus, notes);
      toast.success('Solicitação de saque atualizada!');
      await loadWithdrawals();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao processar saque.');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Financeiro
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A] mt-1">Gestão de Saques PIX</h1>
            <p className="text-sm text-[#767676] mt-1">
              Aprove, registre pagamentos ou rejeite solicitações de saque (solicitação livre; pagamentos realizados entre os dias 05 e 10 de cada mês).
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="organo-input w-auto py-2 text-xs"
            >
              <option value="pending">Pendentes</option>
              <option value="approved">Aprovados</option>
              <option value="paid">Pagos</option>
              <option value="rejected">Rejeitados</option>
              <option value="all">Todos</option>
            </select>
            <button
              type="button"
              onClick={loadWithdrawals}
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
        ) : withdrawals.length === 0 ? (
          <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-2">
            <CreditCard className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            <p className="text-sm font-medium text-[#1A1A1A]">Nenhum saque neste filtro</p>
          </div>
        ) : (
          <div className="space-y-4">
          <div className="bg-white border border-[#E5E5E5] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676] bg-[#FAF9F6]">
                  <th className="py-3 px-4">Participante</th>
                  <th className="py-3 px-3">Carteira</th>
                  <th className="py-3 px-3">Chave PIX</th>
                  <th className="py-3 px-3">Valor Líquido</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F0]">
                {withdrawalsPagination.paginatedItems.map((w) => (
                  <tr key={w.id} className="hover:bg-[#FAF9F6]/60">
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#1A1A1A]">{w.full_name}</p>
                      <p className="text-[11px] text-[#767676]">
                        {w.email} • {new Date(w.created_at).toLocaleString('pt-BR')}
                      </p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] text-[11px]">
                        {w.wallet_source === 'referral' ? 'Indicação (Diário)' : 'Mensal (05–10)'}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-[#1A1A1A]">{w.pix_key}</td>
                    <td className="py-3 px-3 font-semibold text-[#1F361D] whitespace-nowrap">
                      {formatBRL(w.net_amount)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {w.status === 'paid' ? (
                        <span className="inline-flex items-center gap-1 text-[#1F361D] font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Pago
                        </span>
                      ) : w.status === 'approved' ? (
                        <span className="text-blue-700 font-medium">Aprovado</span>
                      ) : w.status === 'rejected' ? (
                        <span className="text-red-600 font-medium">Rejeitado</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Clock className="w-3.5 h-3.5" /> Pendente
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {(w.status === 'pending' || w.status === 'approved') && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={processingId === w.id}
                            onClick={() => handleAction(w, 'paid')}
                            className="organo-btn-forest px-3 py-1.5 text-[11px] inline-flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" /> Marcar Pago
                          </button>
                          <button
                            type="button"
                            disabled={processingId === w.id}
                            onClick={() => handleAction(w, 'rejected')}
                            className="px-2.5 py-1.5 text-[11px] border border-red-200 text-red-600 hover:bg-red-50 inline-flex items-center gap-1"
                          >
                            <X className="w-3 h-3" /> Rejeitar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={withdrawalsPagination.page}
            totalPages={withdrawalsPagination.totalPages}
            totalItems={withdrawalsPagination.totalItems}
            pageSize={withdrawalsPagination.pageSize}
            onPageChange={withdrawalsPagination.setPage}
            itemLabel="saques"
          />
          </div>
        )}
      </div>
    </AdminLayout>
  );
}

export default function WithdrawalsManagement() {
  return (
    <WithAdminAuth>
      <WithdrawalsManagementContent />
    </WithAdminAuth>
  );
}
