import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  Users,
  Search,
  Eye,
  UserCheck,
  UserX,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Edit3,
  Trash2,
  X,
  AlertTriangle,
  Wallet,
  UserPlus,
  RefreshCw,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import { supabase } from '@/react-app/lib/supabase';

interface Affiliate {
  id: number;
  full_name: string;
  email: string;
  cpf: string;
  whatsapp: string | null;
  is_active: boolean;
  is_verified: boolean;
  referral_code: string;
  sponsor_id: number | null;
  direct_referrals: number;
  total_cashback: number;
  pending_commissions: number;
  created_at: string;
  last_access_at: string | null;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface GlobalStats {
  totalActive: number;
  totalInactive: number;
  totalCashbackGenerated: number;
  totalCommissionsPending: number;
  newAffiliatesThisMonth: number;
}

interface EditFormData {
  full_name: string;
  email: string;
  whatsapp: string;
}

let cachedAffiliatesPage: {
  token: string;
  affiliates: Affiliate[];
  globalStats: GlobalStats | null;
  pagination: Pagination;
} | null = null;

function getInitialAffiliatesCache() {
  const token = typeof window !== 'undefined' ? localStorage.getItem('admin_token') || '' : '';
  if (!token || !cachedAffiliatesPage || cachedAffiliatesPage.token !== token) return null;
  return cachedAffiliatesPage;
}

function AffiliatesManagementContent() {
  const initialCache = getInitialAffiliatesCache();
  const [affiliates, setAffiliates] = useState<Affiliate[]>(initialCache?.affiliates || []);
  const [globalStats, setGlobalStats] = useState<GlobalStats | null>(initialCache?.globalStats || null);
  const [pagination, setPagination] = useState<Pagination>(
    initialCache?.pagination || {
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
    }
  );
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isLoading, setIsLoading] = useState(!initialCache);
  const [actionLoading, setActionLoading] = useState<number | null>(null);

  const [editModal, setEditModal] = useState<{ open: boolean; affiliate: Affiliate | null }>({
    open: false,
    affiliate: null,
  });
  const [deleteModal, setDeleteModal] = useState<{ open: boolean; affiliate: Affiliate | null }>({
    open: false,
    affiliate: null,
  });
  const [viewModal, setViewModal] = useState<{ open: boolean; affiliate: Affiliate | null }>({
    open: false,
    affiliate: null,
  });

  const [editFormData, setEditFormData] = useState<EditFormData>({
    full_name: '',
    email: '',
    whatsapp: '',
  });
  const [editLoading, setEditLoading] = useState(false);

  const searchTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const isInitialDefaultQuery = Boolean(initialCache) && pagination.page === 1 && debouncedSearch === '';
    loadAffiliatesData(isInitialDefaultQuery);
  }, [pagination.page, debouncedSearch]);

  const loadAffiliatesData = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const adminToken = localStorage.getItem('admin_token') || '';

      // Caminho rápido: 1 única RPC agregada no Supabase (< 80ms)
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        'organo_admin_get_affiliates_overview',
        {
          p_session_token: adminToken,
          p_page: pagination.page,
          p_limit: pagination.limit,
          p_search: debouncedSearch,
        }
      );

      if (!rpcError && rpcData && Array.isArray((rpcData as any).affiliates)) {
        const nextStats = (rpcData as any).stats || null;
        const nextList = (rpcData as any).affiliates as Affiliate[];
        const nextPagination = (rpcData as any).pagination || {
          page: pagination.page,
          limit: pagination.limit,
          total: nextList.length,
          totalPages: 1,
        };

        if (nextStats) setGlobalStats(nextStats);
        setAffiliates(nextList);
        setPagination(nextPagination);

        if (adminToken && pagination.page === 1 && debouncedSearch === '') {
          cachedAffiliatesPage = {
            token: adminToken,
            affiliates: nextList,
            globalStats: nextStats,
            pagination: nextPagination,
          };
        }
        return;
      }

      // Fallback automático para as rotas legadas caso a RPC ainda não tenha sido aplicada
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const [statsResponse, affiliatesResponse] = await Promise.all([
        authenticatedFetch('/api/admin/affiliates/stats'),
        authenticatedFetch(
          `/api/admin/affiliates?${new URLSearchParams({
            page: pagination.page.toString(),
            limit: pagination.limit.toString(),
            ...(debouncedSearch && { search: debouncedSearch }),
          })}`
        ),
      ]);

      let nextStats: GlobalStats | null = globalStats;
      if (statsResponse.ok) {
        nextStats = await statsResponse.json();
        setGlobalStats(nextStats);
      }
      if (affiliatesResponse.ok) {
        const affiliatesData = await affiliatesResponse.json();
        const nextList = affiliatesData.affiliates || [];
        const nextPagination = affiliatesData.pagination || {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 0,
        };
        setAffiliates(nextList);
        setPagination(nextPagination);

        if (adminToken && pagination.page === 1 && debouncedSearch === '') {
          cachedAffiliatesPage = {
            token: adminToken,
            affiliates: nextList,
            globalStats: nextStats,
            pagination: nextPagination,
          };
        }
      }
    } catch (error) {
      console.error('Error loading affiliates data:', error);
      if (!silent) toast.error('Erro ao carregar participantes.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleStatus = async (affiliateId: number) => {
    setActionLoading(affiliateId);
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const response = await authenticatedFetch(
        `/api/admin/affiliates/${affiliateId}/toggle-status`,
        { method: 'PATCH' }
      );
      if (response.ok) {
        const data = await response.json();
        setAffiliates((prev) =>
          prev.map((a) => (a.id === affiliateId ? { ...a, is_active: data.newStatus } : a))
        );
        toast.success(data.newStatus ? 'Participante ativado.' : 'Participante desativado.');
        loadAffiliatesData(true);
      } else {
        const err = await response.json().catch(() => ({}));
        toast.error(err.error || 'Erro ao alterar status.');
      }
    } catch {
      toast.error('Erro de conexão.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleEdit = (affiliate: Affiliate) => {
    setEditFormData({
      full_name: affiliate.full_name,
      email: affiliate.email,
      whatsapp: affiliate.whatsapp || '',
    });
    setEditModal({ open: true, affiliate });
  };

  const handleSaveEdit = async () => {
    if (!editModal.affiliate) return;
    setEditLoading(true);
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const response = await authenticatedFetch(
        `/api/admin/affiliates/${editModal.affiliate.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(editFormData),
        }
      );
      if (response.ok) {
        setAffiliates((prev) =>
          prev.map((aff) =>
            aff.id === editModal.affiliate!.id ? { ...aff, ...editFormData } : aff
          )
        );
        setEditModal({ open: false, affiliate: null });
        toast.success('Participante atualizado com sucesso!');
      } else {
        const err = await response.json().catch(() => ({}));
        toast.error(err.error || 'Erro ao atualizar participante.');
      }
    } catch {
      toast.error('Erro de conexão.');
    } finally {
      setEditLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteModal.affiliate) return;
    setActionLoading(deleteModal.affiliate.id);
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const response = await authenticatedFetch(
        `/api/admin/affiliates/${deleteModal.affiliate.id}`,
        { method: 'DELETE' }
      );
      if (response.ok) {
        setAffiliates((prev) => prev.filter((aff) => aff.id !== deleteModal.affiliate!.id));
        setDeleteModal({ open: false, affiliate: null });
        toast.success('Participante removido.');
        loadAffiliatesData(true);
      } else {
        const err = await response.json().catch(() => ({}));
        toast.error(err.error || 'Erro ao excluir participante.');
      }
    } catch {
      toast.error('Erro de conexão.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearch(value);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => {
      setPagination((p) => ({ ...p, page: 1 }));
      setDebouncedSearch(value);
    }, 450);
  };

  const filteredAffiliates = React.useMemo(() => {
    if (!search) return affiliates;
    const term = search.toLowerCase();
    const digits = term.replace(/\D/g, '');
    return affiliates.filter(
      (a) =>
        a.full_name.toLowerCase().includes(term) ||
        a.email.toLowerCase().includes(term) ||
        a.referral_code.toLowerCase().includes(term) ||
        (digits && a.cpf.includes(digits))
    );
  }, [affiliates, search]);

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
      Number(value || 0)
    );

  const formatDateTime = (dateStr: string) =>
    new Date(dateStr).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold mb-1">
              Rede Organo Conecta
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A]">Gestão de Participantes</h1>
            <p className="text-sm text-[#767676] mt-1">
              Consulte todos os participantes, edite dados cadastrais, gerencie status e acompanhe indicações.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadAffiliatesData()}
            disabled={isLoading}
            className="organo-btn-outline px-3.5 py-2.5 text-xs inline-flex items-center gap-1.5 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isLoading ? 'Atualizando...' : 'Atualizar Dados'}</span>
          </button>
        </div>

        {/* KPIs */}
        {globalStats && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-[#1F361D] text-white p-5">
              <div className="flex items-center justify-between text-white/75 text-[11px] uppercase tracking-wider">
                <span>Ativos</span>
                <Users className="w-4 h-4" />
              </div>
              <p className="text-2xl font-semibold mt-2">{globalStats.totalActive}</p>
            </div>

            <div className="bg-white border border-[#E5E5E5] p-5">
              <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                <span>Inativos</span>
                <UserX className="w-4 h-4 text-red-500" />
              </div>
              <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
                {globalStats.totalInactive}
              </p>
            </div>

            <div className="bg-white border border-[#E5E5E5] p-5">
              <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                <span>Volume Gerado</span>
                <DollarSign className="w-4 h-4 text-[#1F361D]" />
              </div>
              <p className="text-2xl font-semibold text-[#1F361D] mt-2">
                {formatCurrency(globalStats.totalCashbackGenerated)}
              </p>
            </div>

            <div className="bg-white border border-[#E5E5E5] p-5">
              <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                <span>Pendentes</span>
                <Wallet className="w-4 h-4 text-[#8C8356]" />
              </div>
              <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
                {formatCurrency(globalStats.totalCommissionsPending)}
              </p>
            </div>

            <div className="bg-white border border-[#E5E5E5] p-5">
              <div className="flex items-center justify-between text-[#767676] text-[11px] uppercase tracking-wider">
                <span>Novos no Mês</span>
                <UserPlus className="w-4 h-4 text-[#6F8241]" />
              </div>
              <p className="text-2xl font-semibold text-[#1A1A1A] mt-2">
                {globalStats.newAffiliatesThisMonth}
              </p>
            </div>
          </div>
        )}

        {/* Busca */}
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#767676] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={handleSearchChange}
            placeholder="Buscar por nome, e-mail, CPF ou código..."
            className="organo-input pl-9"
          />
        </div>

        {/* Tabela */}
        <div className="bg-white border border-[#E5E5E5]">
          <div className="px-5 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1A1A1A]">Lista de Participantes</h2>
            <span className="text-xs text-[#767676]">
              {filteredAffiliates.length} de {pagination.total}
            </span>
          </div>

          {isLoading ? (
            <div className="p-16 flex justify-center">
              <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : filteredAffiliates.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#767676]">
              Nenhum participante encontrado.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676] bg-[#FAF9F6]">
                    <th className="py-3 px-4">Participante</th>
                    <th className="py-3 px-3">Código</th>
                    <th className="py-3 px-3">Indicações</th>
                    <th className="py-3 px-3">Ganhos</th>
                    <th className="py-3 px-3">Pendente</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F0F0]">
                  {filteredAffiliates.map((aff) => (
                    <tr key={aff.id} className="hover:bg-[#FAF9F6]/60">
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#1A1A1A]">{aff.full_name}</p>
                        <p className="text-[11px] text-[#767676]">{aff.email}</p>
                        <p className="text-[11px] text-[#9A9A9A] font-mono">CPF: {aff.cpf}</p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] font-mono text-[11px] text-[#1F361D] font-semibold">
                          {aff.referral_code}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-medium text-[#1A1A1A]">
                        {aff.direct_referrals}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-semibold text-[#1F361D]">
                        {formatCurrency(aff.total_cashback)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-[#4A4A4A]">
                        {formatCurrency(aff.pending_commissions)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-medium border ${
                            aff.is_active
                              ? 'bg-[#1F361D]/10 text-[#1F361D] border-[#1F361D]/20'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {aff.is_active ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewModal({ open: true, affiliate: aff })}
                            className="p-1.5 border border-[#E5E5E5] text-[#4A4A4A] hover:border-[#1F361D] hover:text-[#1F361D]"
                            title="Detalhes"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(aff)}
                            className="p-1.5 border border-[#E5E5E5] text-[#4A4A4A] hover:border-[#1F361D] hover:text-[#1F361D]"
                            title="Editar"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading === aff.id}
                            onClick={() => handleToggleStatus(aff.id)}
                            className="p-1.5 border border-[#E5E5E5] text-[#4A4A4A] hover:border-[#8C8356] hover:text-[#8C8356] disabled:opacity-40"
                            title={aff.is_active ? 'Desativar' : 'Ativar'}
                          >
                            {aff.is_active ? (
                              <UserX className="w-3.5 h-3.5" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading === aff.id}
                            onClick={() => setDeleteModal({ open: true, affiliate: aff })}
                            className="p-1.5 border border-[#E5E5E5] text-[#767676] hover:border-red-300 hover:text-red-600 disabled:opacity-40"
                            title="Excluir"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Paginação */}
          {pagination.totalPages > 1 && (
            <div className="px-5 py-3.5 border-t border-[#E5E5E5] flex items-center justify-between text-xs text-[#767676]">
              <span>
                Página {pagination.page} de {pagination.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPagination((p) => ({ ...p, page: p.page - 1 }))}
                  className="organo-btn-outline px-2.5 py-1.5 inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPagination((p) => ({ ...p, page: p.page + 1 }))}
                  className="organo-btn-outline px-2.5 py-1.5 inline-flex items-center gap-1 disabled:opacity-40"
                >
                  Próxima <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL DETALHES */}
      {viewModal.open && viewModal.affiliate && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-lg">
            <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1A1A1A]">Detalhes do Participante</h3>
              <button
                type="button"
                onClick={() => setViewModal({ open: false, affiliate: null })}
              >
                <X className="w-4 h-4 text-[#767676]" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[#767676]">Nome</p>
                  <p className="font-medium text-[#1A1A1A]">{viewModal.affiliate.full_name}</p>
                </div>
                <div>
                  <p className="text-[#767676]">Código</p>
                  <p className="font-mono font-semibold text-[#1F361D]">
                    {viewModal.affiliate.referral_code}
                  </p>
                </div>
                <div>
                  <p className="text-[#767676]">E-mail</p>
                  <p className="text-[#1A1A1A]">{viewModal.affiliate.email}</p>
                </div>
                <div>
                  <p className="text-[#767676]">CPF</p>
                  <p className="font-mono text-[#1A1A1A]">{viewModal.affiliate.cpf}</p>
                </div>
                <div>
                  <p className="text-[#767676]">WhatsApp</p>
                  <p className="text-[#1A1A1A]">{viewModal.affiliate.whatsapp || '—'}</p>
                </div>
                <div>
                  <p className="text-[#767676]">Cadastro</p>
                  <p className="text-[#1A1A1A]">{formatDateTime(viewModal.affiliate.created_at)}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDITAR */}
      {editModal.open && editModal.affiliate && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-md">
            <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1A1A1A]">Editar Participante</h3>
              <button
                type="button"
                onClick={() => setEditModal({ open: false, affiliate: null })}
              >
                <X className="w-4 h-4 text-[#767676]" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Nome Completo</label>
                <input
                  type="text"
                  value={editFormData.full_name}
                  onChange={(e) => setEditFormData((p) => ({ ...p, full_name: e.target.value }))}
                  className="organo-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">E-mail</label>
                <input
                  type="email"
                  value={editFormData.email}
                  onChange={(e) => setEditFormData((p) => ({ ...p, email: e.target.value }))}
                  className="organo-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">WhatsApp</label>
                <input
                  type="text"
                  value={editFormData.whatsapp}
                  onChange={(e) => setEditFormData((p) => ({ ...p, whatsapp: e.target.value }))}
                  className="organo-input"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E5E5]">
                <button
                  type="button"
                  onClick={() => setEditModal({ open: false, affiliate: null })}
                  className="organo-btn-outline px-4 py-2 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={editLoading}
                  onClick={handleSaveEdit}
                  className="organo-btn-primary px-5 py-2 text-xs uppercase tracking-wider"
                >
                  {editLoading ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EXCLUIR */}
      {deleteModal.open && deleteModal.affiliate && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-2 text-red-600 font-semibold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>Confirmar Exclusão</span>
            </div>
            <p className="text-xs text-[#4A4A4A]">
              Tem certeza que deseja excluir o participante{' '}
              <strong>{deleteModal.affiliate.full_name}</strong>? Esta ação não poderá ser desfeita.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteModal({ open: false, affiliate: null })}
                className="organo-btn-outline px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="bg-red-600 hover:bg-red-700 text-white px-5 py-2 text-xs font-medium"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default function AffiliatesManagement() {
  return (
    <WithAdminAuth>
      <AffiliatesManagementContent />
    </WithAdminAuth>
  );
}
