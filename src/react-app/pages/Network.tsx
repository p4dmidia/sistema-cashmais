import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { Users, Activity, Settings2, Eye, EyeOff, TreePine } from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import { useAffiliateAuth } from '@/react-app/hooks/useAuth';
import { supabase } from '@/react-app/lib/supabase';
import PreferenceToggle from '@/react-app/components/PreferenceToggle';
import TernaryNetworkTree from '@/react-app/components/TernaryNetworkTree';

interface NetworkMember {
  id: number;
  email: string;
  cpf: string;
  level: number;
  is_active_this_month: boolean;
  last_purchase_date: string;
  total_purchases: number;
  created_at: string;
}

interface NetworkStats {
  level1: number;
  level2: number;
  level3: number;
  level4: number;
  level5: number;
  level6: number;
  level7: number;
  level8: number;
  level9: number;
  level10: number;
  total_active: number;
  total_inactive: number;
}

type PreferenceType = 'left' | 'right' | 'center' | 'auto';

let cachedNetworkState: {
  token: string;
  members: NetworkMember[];
  stats: NetworkStats | null;
  treeData: any | null;
  preference: PreferenceType;
} | null = null;

function getInitialNetworkCache() {
  const token = typeof window !== 'undefined' ? localStorage.getItem('affiliate_token') || '' : '';
  if (!token || !cachedNetworkState || cachedNetworkState.token !== token) return null;
  return cachedNetworkState;
}

function buildNestedTreeFromFlat(root: any, flatNodes: any[]) {
  if (!root) return null;
  const map = new Map<string, any>();
  const rootCopy = { ...root, id: String(root.id), children: [] as any[] };
  map.set(rootCopy.id, rootCopy);

  const sorted = [...(flatNodes || [])].sort((a, b) => (a.level || 0) - (b.level || 0));
  for (const n of sorted) {
    const nodeCopy = { ...n, id: String(n.id), children: [] as any[] };
    map.set(nodeCopy.id, nodeCopy);
    const parent = map.get(String(n.sponsor_id));
    if (parent) {
      parent.children.push(nodeCopy);
    }
  }
  return rootCopy;
}

export default function NetworkPage() {
  const navigate = useNavigate();
  const { user: affiliateUser, loading: authLoading } = useAffiliateAuth();
  const initialCache = getInitialNetworkCache();

  const [loading, setLoading] = useState(!initialCache);
  const [members, setMembers] = useState<NetworkMember[]>(initialCache?.members || []);
  const [stats, setStats] = useState<NetworkStats | null>(initialCache?.stats || null);
  const [treeData, setTreeData] = useState<any | null>(initialCache?.treeData || null);
  const [preference, setPreference] = useState<PreferenceType>(initialCache?.preference || 'auto');
  const [updatingPreference, setUpdatingPreference] = useState(false);
  const [showInactive, setShowInactive] = useState(true);
  const [viewMode, setViewMode] = useState<'list' | 'tree'>('tree');

  useEffect(() => {
    if (!authLoading) {
      if (affiliateUser) {
        loadNetworkFastWithFallback();
      } else {
        navigate('/login');
      }
    }
  }, [affiliateUser, authLoading, navigate]);

  const loadNetworkFastWithFallback = async () => {
    const token = localStorage.getItem('affiliate_token') || '';

    // Busca preferência em paralelo sem travar a renderização principal
    fetchNetworkPreference();

    try {
      // Caminho rápido: 1 única RPC WITH RECURSIVE no Postgres (~50ms)
      const { data, error } = await supabase.rpc('organo_get_network_overview', {
        p_affiliate_token: token,
        p_max_depth: 5,
      });

      if (!error && data && (data as any).root) {
        const nextMembers = Array.isArray((data as any).members) ? (data as any).members : [];
        const nextStats = (data as any).stats || null;
        const nextTree = buildNestedTreeFromFlat((data as any).root, (data as any).tree_nodes || []);

        setMembers(nextMembers);
        setStats(nextStats);
        setTreeData(nextTree);
        setLoading(false);

        if (token) {
          cachedNetworkState = {
            token,
            members: nextMembers,
            stats: nextStats,
            treeData: nextTree,
            preference,
          };
        }
        return;
      }
    } catch {
      // fallback abaixo
    }

    // Fallback automático para as rotas legadas caso a RPC ainda não esteja no banco
    Promise.all([fetchNetworkMembers(), fetchNetworkStats()]).finally(() => setLoading(false));
  };

  const fetchNetworkMembers = async () => {
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const response = await authenticatedFetch('/api/network/members');
      if (response.ok) setMembers(await response.json());
    } catch {}
  };

  const fetchNetworkStats = async () => {
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const response = await authenticatedFetch('/api/network/stats');
      if (response.ok) setStats(await response.json());
    } catch {}
  };

  const fetchNetworkPreference = async () => {
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const response = await authenticatedFetch(`/api/affiliate/network/preference?t=${Date.now()}`);
      if (response.ok) {
        const data = await response.json();
        if (data.preference) setPreference(data.preference);
      }
    } catch {}
  };

  const handlePreferenceChange = async (newPreference: PreferenceType) => {
    setUpdatingPreference(true);
    const previous = preference;
    setPreference(newPreference);
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const response = await authenticatedFetch('/api/affiliate/network/preference', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preference: newPreference }),
      });
      if (response.ok) {
        toast.success('Preferência de perna salva!');
        await fetchNetworkPreference();
      } else {
        setPreference(previous);
        toast.error('Erro ao salvar preferência.');
      }
    } catch {
      setPreference(previous);
      toast.error('Erro de conexão ao salvar preferência.');
    } finally {
      setUpdatingPreference(false);
    }
  };

  const filteredMembers = showInactive
    ? members
    : members.filter((m) => m.is_active_this_month);

  if (authLoading || loading) {
    return (
      <Layout>
        <div className="py-24 flex justify-center">
          <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
        </div>
      </Layout>
    );
  }

  if (!affiliateUser) return null;

  return (
    <Layout>
      <div className="space-y-6">
        <div className="border-b border-[#E5E5E5] pb-5">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
            Matriz Ternária — 10 Níveis
          </p>
          <h1 className="text-2xl font-medium text-[#1A1A1A] mt-1">Minha Rede Organo Conecta</h1>
          <p className="text-xs text-[#767676] mt-1">
            Configure em qual perna posicionar novos indicados e acompanhe todos os 10 níveis da sua rede.
          </p>
        </div>

        {/* Resumo dos 10 Níveis */}
        {stats && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((level) => (
                <div key={level} className="bg-white border border-[#E5E5E5] p-3.5 text-center">
                  <p className="text-[11px] uppercase tracking-wider text-[#767676]">{level}º Nível</p>
                  <p className="text-xl font-semibold text-[#1A1A1A] mt-0.5">
                    {stats[`level${level}` as keyof NetworkStats] as number}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white border border-[#E5E5E5] p-5 flex items-center justify-between">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#767676]">Participantes Ativos</p>
                  <p className="text-2xl font-semibold text-[#1F361D] mt-1">{stats.total_active}</p>
                </div>
                <Activity className="w-6 h-6 text-[#1F361D]" />
              </div>
              <div className="bg-white border border-[#E5E5E5] p-5 flex items-center justify-between">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#767676]">Total na Rede</p>
                  <p className="text-2xl font-semibold text-[#1A1A1A] mt-1">
                    {stats.total_active + stats.total_inactive}
                  </p>
                  <p className="text-[11px] text-[#767676]">{stats.total_inactive} inativos</p>
                </div>
                <Users className="w-6 h-6 text-[#8C8356]" />
              </div>
            </div>
          </div>
        )}

        {/* Configuração de Escolha de Perna (Mantida 100%!) */}
        <div className="bg-white border border-[#E5E5E5] p-6">
          <div className="flex items-center gap-2 mb-4">
            <Settings2 className="w-4 h-4 text-[#1F361D]" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A]">
              Configuração de Crescimento (Escolha de Perna)
            </h2>
          </div>
          <PreferenceToggle
            value={preference}
            onChange={handlePreferenceChange}
            disabled={updatingPreference}
          />
        </div>

        {/* Visualização da Rede */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#1A1A1A] flex items-center gap-2">
              <TreePine className="w-4 h-4 text-[#1F361D]" />
              <span>Estrutura da Rede</span>
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'tree' ? 'list' : 'tree')}
                className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
              >
                {viewMode === 'tree' ? <Users className="w-3.5 h-3.5" /> : <TreePine className="w-3.5 h-3.5" />}
                <span>{viewMode === 'tree' ? 'Ver Lista' : 'Ver Árvore'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowInactive(!showInactive)}
                className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
              >
                {showInactive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showInactive ? 'Ocultar Inativos' : 'Mostrar Inativos'}</span>
              </button>
            </div>
          </div>

          {viewMode === 'tree' ? (
            <div className="bg-white border border-[#E5E5E5] p-4">
              <TernaryNetworkTree maxLevels={10} initialTreeData={treeData} />
            </div>
          ) : (
            <div className="bg-white border border-[#E5E5E5] divide-y divide-[#F0F0F0]">
              {filteredMembers.length === 0 ? (
                <div className="p-12 text-center text-xs text-[#767676]">
                  Nenhum participante encontrado neste filtro.
                </div>
              ) : (
                filteredMembers.map((member) => (
                  <div key={member.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[#1A1A1A]">{member.email}</span>
                        <span className="px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] text-[#4A4A4A]">
                          {member.level}º Nível
                        </span>
                        <span
                          className={`px-2 py-0.5 font-medium ${
                            member.is_active_this_month
                              ? 'bg-[#1F361D]/10 text-[#1F361D]'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {member.is_active_this_month ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#767676] mt-1">
                        CPF: {member.cpf} • Entrou em {new Date(member.created_at).toLocaleDateString('pt-BR')}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
