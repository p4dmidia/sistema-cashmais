import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { Receipt, RefreshCw } from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import { useAffiliateAuth } from '@/react-app/hooks/useAuth';
import {
  type OrganoWalletEntry,
  fetchWalletStatement,
} from '@/react-app/lib/organoOffice';
import { formatBRL } from '@/react-app/lib/organoCatalog';

const ENTRY_LABELS: Record<string, string> = {
  referral_bonus: 'Comissão de Indicação',
  network_commission: 'Comissão da Rede',
  self_purchase_bonus: 'Benefício Compra Própria (Nível 0)',
  career_product_bonus: 'Bônus Plano de Carreira',
  withdrawal: 'Saque',
  withdrawal_refund: 'Estorno de Saque',
};

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  available: { label: 'Disponível', cls: 'bg-[#1F361D]/10 text-[#1F361D]' },
  blocked: { label: 'Bloqueado (Mês)', cls: 'bg-amber-50 text-amber-800' },
  pending_release: { label: 'Pendente Liberação', cls: 'bg-blue-50 text-blue-800' },
  forfeited: { label: 'Expirado (Inativo)', cls: 'bg-red-50 text-red-700' },
  paid: { label: 'Pago', cls: 'bg-emerald-50 text-emerald-800' },
};

export default function Extract() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAffiliateAuth();
  const [entries, setEntries] = useState<OrganoWalletEntry[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    loadEntries();
  }, [user, authLoading, filter]);

  const loadEntries = async () => {
    setLoading(true);
    try {
      const data = await fetchWalletStatement(filter, 200);
      setEntries(data);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar extrato.');
    } finally {
      setLoading(false);
    }
  };

  const filters = [
    { id: 'all', label: 'Todas' },
    { id: 'referral_bonus', label: 'Indicações (R$ 80)' },
    { id: 'network_commission', label: 'Rede (10 Níveis)' },
    { id: 'self_purchase_bonus', label: 'Compra Própria (Nível 0)' },
    { id: 'career_product_bonus', label: 'Bônus Carreira' },
  ];

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Transparência Financeira
            </p>
            <h1 className="text-2xl font-medium text-[#1A1A1A] mt-1">Extrato de Comissões</h1>
            <p className="text-xs text-[#767676] mt-1">
              Veja exatamente de onde veio cada ganho, qual produto gerou e em qual nível da rede.
            </p>
          </div>
          <button
            type="button"
            onClick={loadEntries}
            disabled={loading}
            className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap gap-2">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3.5 py-2 text-xs border transition-colors ${
                filter === f.id
                  ? 'bg-[#1F361D] text-white border-[#1F361D]'
                  : 'bg-white text-[#4A4A4A] border-[#E5E5E5] hover:border-[#1A1A1A]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Tabela */}
        <div className="bg-white border border-[#E5E5E5]">
          {loading ? (
            <div className="p-16 flex justify-center">
              <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : entries.length === 0 ? (
            <div className="p-14 text-center space-y-2">
              <Receipt className="w-10 h-10 text-[#BDBDBD] mx-auto" />
              <p className="text-sm font-medium text-[#1A1A1A]">Nenhuma movimentação encontrada</p>
              <p className="text-xs text-[#767676]">
                Suas comissões de indicação, compras próprias e ganhos de rede aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#F0F0F0]">
              {entries.map((entry) => {
                const st = STATUS_LABELS[entry.status] || {
                  label: entry.status,
                  cls: 'bg-gray-100 text-gray-700',
                };
                return (
                  <div
                    key={entry.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF9F6]/60"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#1A1A1A]">
                          {ENTRY_LABELS[entry.entry_type] || entry.entry_type}
                        </span>
                        {entry.source_level !== null && entry.source_level > 0 && (
                          <span className="text-[10px] px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] text-[#4A4A4A]">
                            {entry.source_level}º nível
                          </span>
                        )}
                        <span className={`text-[10px] px-2 py-0.5 font-medium ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>
                      <p className="text-xs text-[#4A4A4A]">
                        {entry.description || entry.source_product_name || 'Lançamento financeiro'}
                      </p>
                      <p className="text-[11px] text-[#767676]">
                        {new Date(entry.created_at).toLocaleString('pt-BR')} • Competência {entry.reference_month}
                        {entry.source_affiliate_name ? ` • Origem: ${entry.source_affiliate_name}` : ''}
                      </p>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <p
                        className={`text-base font-semibold ${
                          entry.status === 'forfeited'
                            ? 'text-[#999999] line-through'
                            : entry.amount < 0
                              ? 'text-red-600'
                              : 'text-[#1F361D]'
                        }`}
                      >
                        {entry.amount >= 0 ? '+' : ''}
                        {formatBRL(entry.amount)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
