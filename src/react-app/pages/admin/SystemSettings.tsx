import { useState, useEffect, useMemo } from 'react';
import toast from 'react-hot-toast';
import {
  Save,
  Users,
  DollarSign,
  Award,
  Calendar,
  Store,
  CheckCircle2,
  AlertTriangle,
  Search,
  X,
  RefreshCw,
  Plus,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import {
  type OrganoMlmSettings,
  type OrganoCommissionLevel,
  type OrganoCareerRank,
  type AffiliateSummary,
  DEFAULT_ORGANO_SETTINGS,
  DEFAULT_ORGANO_LEVELS,
  DEFAULT_ORGANO_RANKS,
  fetchOrganoMlmConfig,
  saveOrganoMlmConfig,
  searchAffiliatesForAdmin,
  calculateReferralBonus,
} from '@/react-app/lib/organoRules';

type SettingsTab = 'matrix' | 'registration' | 'calendar' | 'career' | 'store';

function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(value || 0));
}

function SystemSettingsContent() {
  const [activeTab, setActiveTab] = useState<SettingsTab>('matrix');
  const [settings, setSettings] = useState<OrganoMlmSettings>(DEFAULT_ORGANO_SETTINGS);
  const [levels, setLevels] = useState<OrganoCommissionLevel[]>(DEFAULT_ORGANO_LEVELS);
  const [careerRanks, setCareerRanks] = useState<OrganoCareerRank[]>(DEFAULT_ORGANO_RANKS);
  const [networkHead, setNetworkHead] = useState<AffiliateSummary | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Busca do Cabeça de Rede
  const [headQuery, setHeadQuery] = useState('');
  const [headResults, setHeadResults] = useState<AffiliateSummary[]>([]);
  const [searchingHead, setSearchingHead] = useState(false);
  const [showHeadDropdown, setShowHeadDropdown] = useState(false);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const config = await fetchOrganoMlmConfig();
      setSettings(config.settings);
      setLevels(ensureLevelsForDepth(config.levels, config.settings.matrix_depth));
      setCareerRanks(config.career_ranks.length ? config.career_ranks : DEFAULT_ORGANO_RANKS);
      setNetworkHead(config.network_head);
      setHasUnsavedChanges(false);
    } catch (err: any) {
      setLoadError(err?.message || 'Erro ao carregar configurações do Supabase.');
    } finally {
      setIsLoading(false);
    }
  };

  const ensureLevelsForDepth = (
    currentLevels: OrganoCommissionLevel[],
    depth: number
  ): OrganoCommissionLevel[] => {
    const map = new Map<number, OrganoCommissionLevel>();
    for (const l of currentLevels) {
      map.set(l.level, l);
    }
    const result: OrganoCommissionLevel[] = [];
    for (let i = 1; i <= depth; i++) {
      const existing = map.get(i);
      result.push(
        existing
          ? { ...existing, is_active: true }
          : { level: i, fixed_amount: 0, reference_percentage: 0, is_active: true }
      );
    }
    return result;
  };

  const updateSetting = <K extends keyof OrganoMlmSettings>(
    key: K,
    value: OrganoMlmSettings[K]
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setHasUnsavedChanges(true);
  };

  const handleDepthChange = (rawValue: string) => {
    const parsed = Math.max(1, Math.min(20, parseInt(rawValue, 10) || 1));
    setSettings((prev) => ({ ...prev, matrix_depth: parsed }));
    setLevels((prev) => ensureLevelsForDepth(prev, parsed));
    setHasUnsavedChanges(true);
  };

  const handleLevelChange = (
    levelNum: number,
    field: 'fixed_amount' | 'reference_percentage',
    rawValue: string
  ) => {
    const num = Math.max(0, parseFloat(rawValue) || 0);
    setLevels((prev) =>
      prev.map((l) => {
        if (l.level !== levelNum) return l;
        if (field === 'fixed_amount') {
          const effectiveBase = Math.max(
            1,
            settings.default_member_product_price - settings.self_purchase_bonus_value
          );
          const autoPct = Number(((num / effectiveBase) * 100).toFixed(2));
          return { ...l, fixed_amount: num, reference_percentage: autoPct };
        }
        return { ...l, reference_percentage: num };
      })
    );
    setHasUnsavedChanges(true);
  };

  const handleCareerChange = (
    rankLevel: number,
    field: keyof OrganoCareerRank,
    value: any
  ) => {
    setCareerRanks((prev) =>
      prev.map((r) => (r.rank_level === rankLevel ? { ...r, [field]: value } : r))
    );
    setHasUnsavedChanges(true);
  };

  const handleAddCareerRank = () => {
    const nextLevel = careerRanks.length
      ? Math.max(...careerRanks.map((r) => r.rank_level)) + 1
      : 1;
    if (nextLevel > 20) {
      toast.error('Máximo de 20 graduações atingido.');
      return;
    }
    const lastPoints = careerRanks.length
      ? careerRanks[careerRanks.length - 1].min_points
      : 0;
    setCareerRanks((prev) => [
      ...prev,
      {
        rank_level: nextLevel,
        name: `${nextLevel}ª Estrela`,
        min_points: lastPoints + 10000,
        reward_type: 'physical_prize',
        reward_value: 0,
        reward_description: 'Nova premiação',
        is_active: true,
      },
    ]);
    setHasUnsavedChanges(true);
  };

  const handleSearchHead = async (query: string) => {
    setHeadQuery(query);
    setShowHeadDropdown(true);
    setSearchingHead(true);
    try {
      const results = await searchAffiliatesForAdmin(query);
      setHeadResults(results);
    } finally {
      setSearchingHead(false);
    }
  };

  const handleSelectHead = (aff: AffiliateSummary) => {
    setNetworkHead(aff);
    updateSetting('network_head_affiliate_id', aff.id);
    setShowHeadDropdown(false);
    setHeadQuery('');
  };

  const handleClearHead = () => {
    setNetworkHead(null);
    updateSetting('network_head_affiliate_id', null);
  };

  // Cálculos em tempo real para conferência instantânea do Admin
  const activeLevels = useMemo(
    () => levels.filter((l) => l.level <= settings.matrix_depth),
    [levels, settings.matrix_depth]
  );

  const totalLevelsAmount = useMemo(
    () => activeLevels.reduce((sum, l) => sum + Number(l.fixed_amount || 0), 0),
    [activeLevels]
  );

  const totalLevelsPct = useMemo(
    () => activeLevels.reduce((sum, l) => sum + Number(l.reference_percentage || 0), 0),
    [activeLevels]
  );

  const totalDistributedPerUnit = useMemo(
    () => Number(settings.self_purchase_bonus_value || 0) + totalLevelsAmount,
    [settings.self_purchase_bonus_value, totalLevelsAmount]
  );

  const effectiveProductCost = useMemo(
    () =>
      Math.max(
        0,
        Number(settings.default_member_product_price || 0) -
          Number(settings.self_purchase_bonus_value || 0)
      ),
    [settings.default_member_product_price, settings.self_purchase_bonus_value]
  );

  const referralBonusBRL = useMemo(
    () => calculateReferralBonus(settings),
    [settings]
  );

  const companyRegistrationShare = useMemo(
    () => Math.max(0, Number(settings.registration_fee || 0) - referralBonusBRL),
    [settings.registration_fee, referralBonusBRL]
  );

  const handleSave = async () => {
    if (settings.monthly_release_day_start > settings.monthly_release_day_end) {
      toast.error('O dia inicial de liberação não pode ser maior que o dia final.');
      return;
    }
    if (settings.monthly_withdrawal_day_start > settings.monthly_withdrawal_day_end) {
      toast.error('O dia inicial de saque não pode ser maior que o dia final.');
      return;
    }

    setIsSaving(true);
    try {
      const saved = await saveOrganoMlmConfig(settings, activeLevels, careerRanks);
      setSettings(saved.settings);
      setLevels(ensureLevelsForDepth(saved.levels, saved.settings.matrix_depth));
      setCareerRanks(saved.career_ranks);
      setNetworkHead(saved.network_head);
      setHasUnsavedChanges(false);
      toast.success('Regras de negócio salvas no Supabase com sucesso!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar configurações no Supabase.');
    } finally {
      setIsSaving(false);
    }
  };

  const tabs: { id: SettingsTab; label: string; icon: typeof Users }[] = [
    { id: 'matrix', label: 'Matriz & Comissões', icon: Users },
    { id: 'registration', label: 'Adesão & Indicação', icon: DollarSign },
    { id: 'calendar', label: 'Ativação, Pontos & Saques', icon: Calendar },
    { id: 'career', label: 'Plano de Carreira', icon: Award },
    { id: 'store', label: 'Loja & Contato', icon: Store },
  ];

  return (
    <AdminLayout theme="organo">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold mb-1">
              Motor de Regras Organo Conecta
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A]">
              Configurações e Regras de Negócio
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Todo o sistema (loja, cadastro, rede, pontos, saques e carreira) consulta estas regras em tempo real no Supabase.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={loadConfig}
              disabled={isLoading || isSaving}
              className="organo-btn-outline px-3.5 py-2.5 text-xs inline-flex items-center gap-1.5"
              title="Recarregar do Supabase"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Recarregar</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isLoading || Boolean(loadError)}
              className="organo-btn-primary px-5 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Salvar Regras</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Status de alterações não salvas */}
        {hasUnsavedChanges && !loadError && (
          <div className="bg-[#8C8356]/10 border border-[#8C8356]/40 px-4 py-3 flex items-center justify-between text-xs text-[#1A1A1A]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#8C8356] shrink-0" />
              <span>Você tem alterações não salvas. Clique em <strong>Salvar Regras</strong> para gravar no Supabase.</span>
            </div>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="underline font-semibold text-[#1F361D] ml-4"
            >
              Salvar agora
            </button>
          </div>
        )}

        {/* Erro de carga / Migração pendente */}
        {loadError && (
          <div className="bg-red-50 border border-red-200 p-5 space-y-2">
            <div className="flex items-center gap-2 text-red-800 font-semibold text-sm">
              <AlertTriangle className="w-4 h-4" />
              <span>Não foi possível carregar as regras do Supabase</span>
            </div>
            <p className="text-xs text-red-700">{loadError}</p>
            <p className="text-xs text-[#4A4A4A]">
              Certifique-se de que a migração SQL{' '}
              <code className="bg-white px-1.5 py-0.5 border border-[#E5E5E5] text-[11px]">
                supabase/migrations/20261129_organo_etapa1_rules.sql
              </code>{' '}
              foi executada no SQL Editor do projeto Supabase.
            </p>
          </div>
        )}

        {/* Loading */}
        {isLoading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex flex-col items-center justify-center gap-3">
            <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-[#767676]">Carregando regras vigentes do Supabase...</p>
          </div>
        ) : !loadError ? (
          <>
            {/* Tabs */}
            <div className="flex flex-wrap gap-1 border-b border-[#E5E5E5]">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-4 py-3 text-xs font-medium inline-flex items-center gap-2 border-b-2 transition-colors ${
                      active
                        ? 'border-[#1F361D] text-[#1F361D] bg-white'
                        : 'border-transparent text-[#767676] hover:text-[#1A1A1A]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* ABA 1: MATRIZ & COMISSÕES */}
            {activeTab === 'matrix' && (
              <div className="space-y-6">
                {/* Resumo ao vivo por produto */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white border border-[#E5E5E5] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">Preço Participante</p>
                    <p className="text-xl font-semibold text-[#1A1A1A] mt-1">
                      {formatBRL(settings.default_member_product_price)}
                    </p>
                    <p className="text-[11px] text-[#767676] mt-0.5">
                      Custo efetivo: {formatBRL(effectiveProductCost)}
                    </p>
                  </div>
                  <div className="bg-white border border-[#E5E5E5] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">Nível 0 (Comprador)</p>
                    <p className="text-xl font-semibold text-[#1F361D] mt-1">
                      {formatBRL(settings.self_purchase_bonus_value)}
                    </p>
                    <p className="text-[11px] text-[#767676] mt-0.5">
                      {(settings.self_purchase_bonus_value * settings.points_per_real).toFixed(1)} pontos/un
                    </p>
                  </div>
                  <div className="bg-white border border-[#E5E5E5] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">
                      Rede ({settings.matrix_depth} níveis)
                    </p>
                    <p className="text-xl font-semibold text-[#1F361D] mt-1">
                      {formatBRL(totalLevelsAmount)}
                    </p>
                    <p className="text-[11px] text-[#767676] mt-0.5">
                      {totalLevelsPct.toFixed(2)}% sobre base efetiva
                    </p>
                  </div>
                  <div className="bg-[#1F361D] text-white p-4">
                    <p className="text-[11px] uppercase tracking-wider text-white/75">Total Distribuído / un</p>
                    <p className="text-xl font-semibold mt-1">
                      {formatBRL(totalDistributedPerUnit)}
                    </p>
                    <p className="text-[11px] text-white/75 mt-0.5">
                      Nível 0 + {settings.matrix_depth} níveis da matriz
                    </p>
                  </div>
                </div>

                {/* Estrutura da Matriz */}
                <div className="bg-white border border-[#E5E5E5] p-6 space-y-5">
                  <div>
                    <h2 className="text-base font-semibold text-[#1A1A1A]">
                      Estrutura da Matriz e Benefício de Compra Própria
                    </h2>
                    <p className="text-xs text-[#767676] mt-0.5">
                      Escolha a profundidade (quantos níveis recebem comissão) e os valores base por produto.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                        Profundidade da Matriz (1 a 20)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={settings.matrix_depth}
                        onChange={(e) => handleDepthChange(e.target.value)}
                        className="organo-input"
                      />
                      <p className="text-[11px] text-[#767676] mt-1">
                        Padrão Organo: 10 níveis
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                        Tipo de Matriz (Largura)
                      </label>
                      <select
                        value={settings.matrix_width}
                        onChange={(e) => updateSetting('matrix_width', Number(e.target.value))}
                        className="organo-input"
                      >
                        <option value={3}>Matriz Ternária (3 pernas + escolha de perna)</option>
                        <option value={2}>Matriz Binária (2 pernas)</option>
                        <option value={0}>Unilevel Aberto (sem limite por nível)</option>
                      </select>
                      <p className="text-[11px] text-[#767676] mt-1">
                        Mantém escolha Esquerda/Centro/Direita
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                        Preço Padrão Participante (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={settings.default_member_product_price}
                        onChange={(e) =>
                          updateSetting('default_member_product_price', Math.max(0, parseFloat(e.target.value) || 0))
                        }
                        className="organo-input"
                      />
                      <p className="text-[11px] text-[#767676] mt-1">Padrão Organo: R$ 65,00</p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                        Benefício Compra Própria — Nível 0 (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={settings.self_purchase_bonus_value}
                        onChange={(e) =>
                          updateSetting('self_purchase_bonus_value', Math.max(0, parseFloat(e.target.value) || 0))
                        }
                        className="organo-input"
                      />
                      <p className="text-[11px] text-[#767676] mt-1">
                        Coloque 0 para não pagar nível 0
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#F0F0F0]">
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-2">
                      Modo de Cálculo das Comissões por Nível
                    </label>
                    <div className="flex flex-wrap gap-3">
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer px-3.5 py-2 border border-[#E5E5E5] bg-[#FAF9F6]">
                        <input
                          type="radio"
                          name="commission_mode"
                          checked={settings.commission_mode === 'fixed_per_unit'}
                          onChange={() => updateSetting('commission_mode', 'fixed_per_unit')}
                          className="accent-[#1F361D]"
                        />
                        <span>Valor fixo em R$ por unidade comprada (Recomendado Organo)</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer px-3.5 py-2 border border-[#E5E5E5] bg-[#FAF9F6]">
                        <input
                          type="radio"
                          name="commission_mode"
                          checked={settings.commission_mode === 'percentage'}
                          onChange={() => updateSetting('commission_mode', 'percentage')}
                          className="accent-[#1F361D]"
                        />
                        <span>Percentual (%) sobre o valor do produto</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* Tabela de Valores por Nível */}
                <div className="bg-white border border-[#E5E5E5] p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-[#1A1A1A]">
                        Distribuição por Nível (1º ao {settings.matrix_depth}º nível)
                      </h2>
                      <p className="text-xs text-[#767676] mt-0.5">
                        Para <strong>não pagar</strong> um nível específico, basta colocar <strong>0</strong> no campo de valor.
                      </p>
                    </div>
                    <span className="text-xs font-medium px-3 py-1 bg-[#FAF9F6] border border-[#E5E5E5] text-[#1F361D]">
                      Soma dos {settings.matrix_depth} níveis: {formatBRL(totalLevelsAmount)}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676]">
                          <th className="py-2.5 pr-4">Nível</th>
                          <th className="py-2.5 px-3">Valor Fixo por Produto (R$)</th>
                          <th className="py-2.5 px-3">Percentual Referência (%)</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 pl-3 text-right">Ação Rápida</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0F0F0] text-sm">
                        {activeLevels.map((lvl) => {
                          const pays =
                            settings.commission_mode === 'fixed_per_unit'
                              ? lvl.fixed_amount > 0
                              : lvl.reference_percentage > 0;
                          const isLast = lvl.level === settings.matrix_depth;
                          return (
                            <tr key={lvl.level} className="hover:bg-[#FAF9F6]/60">
                              <td className="py-2.5 pr-4 font-medium text-[#1A1A1A] whitespace-nowrap">
                                {lvl.level}º nível
                                {isLast && settings.last_level_to_network_head && (
                                  <span className="ml-2 text-[10px] px-2 py-0.5 bg-[#1F361D]/10 text-[#1F361D] font-semibold">
                                    Cabeça de Rede
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="relative max-w-[160px]">
                                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[#767676]">
                                    R$
                                  </span>
                                  <input
                                    type="number"
                                    step="0.10"
                                    min={0}
                                    value={lvl.fixed_amount}
                                    onChange={(e) =>
                                      handleLevelChange(lvl.level, 'fixed_amount', e.target.value)
                                    }
                                    className="organo-input pl-9 py-1.5 text-sm"
                                  />
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="relative max-w-[130px]">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min={0}
                                    max={100}
                                    value={lvl.reference_percentage}
                                    onChange={(e) =>
                                      handleLevelChange(
                                        lvl.level,
                                        'reference_percentage',
                                        e.target.value
                                      )
                                    }
                                    className="organo-input pr-7 py-1.5 text-sm"
                                  />
                                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#767676]">
                                    %
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {pays ? (
                                  <span className="inline-flex items-center gap-1 text-xs text-[#1F361D] font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Ativo
                                  </span>
                                ) : (
                                  <span className="text-xs text-[#767676]">Não paga (R$ 0)</span>
                                )}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                {pays && (
                                  <button
                                    type="button"
                                    onClick={() => handleLevelChange(lvl.level, 'fixed_amount', '0')}
                                    className="text-xs text-[#767676] hover:text-red-600 underline"
                                  >
                                    Zerar
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Regra do Último Nível / Cabeça de Rede */}
                <div className="bg-white border border-[#E5E5E5] p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#1A1A1A]">
                      Regra do {settings.matrix_depth}º Nível (Cabeça de Rede)
                    </h2>
                    <p className="text-xs text-[#767676] mt-0.5">
                      Defina como o valor do último nível ({formatBRL(activeLevels[activeLevels.length - 1]?.fixed_amount || 0)}) é direcionado ao Cabeça de Rede.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <label className="flex items-start gap-3 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.last_level_to_network_head}
                        onChange={(e) =>
                          updateSetting('last_level_to_network_head', e.target.checked)
                        }
                        className="mt-0.5 accent-[#1F361D]"
                      />
                      <span>
                        <strong>Habilitar direcionamento ao Cabeça de Rede</strong> — quando a cadeia acima do comprador tiver menos de {settings.matrix_depth} níveis, destinar o valor do {settings.matrix_depth}º nível ao Cabeça de Rede selecionado abaixo.
                      </span>
                    </label>

                    {settings.last_level_to_network_head && (
                      <label className="flex items-start gap-3 text-xs cursor-pointer pl-6">
                        <input
                          type="checkbox"
                          checked={settings.last_level_always_network_head}
                          onChange={(e) =>
                            updateSetting('last_level_always_network_head', e.target.checked)
                          }
                          className="mt-0.5 accent-[#1F361D]"
                        />
                        <span>
                          <strong>Sempre enviar o {settings.matrix_depth}º nível para o Cabeça de Rede fixo</strong> (mesmo quando houver um participante no {settings.matrix_depth}º nível acima).
                        </span>
                      </label>
                    )}
                  </div>

                  {settings.last_level_to_network_head && (
                    <div className="pt-2 relative max-w-lg">
                      <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                        Conta Cabeça de Rede (Topo)
                      </label>

                      {networkHead ? (
                        <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#FAF9F6] border border-[#1F361D]/30">
                          <div className="text-xs">
                            <p className="font-semibold text-[#1A1A1A]">
                              #{networkHead.id} — {networkHead.full_name}
                            </p>
                            <p className="text-[#767676]">
                              {networkHead.email} • Código: {networkHead.referral_code}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleClearHead}
                            className="p-1 text-[#767676] hover:text-red-600"
                            title="Remover seleção"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="relative">
                          <Search className="w-4 h-4 text-[#767676] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={headQuery}
                            onFocus={() => handleSearchHead(headQuery)}
                            onChange={(e) => handleSearchHead(e.target.value)}
                            placeholder="Buscar participante por nome, e-mail, código ou ID..."
                            className="organo-input pl-9"
                          />

                          {showHeadDropdown && (
                            <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#DCDCDC] shadow-lg max-h-56 overflow-y-auto">
                              {searchingHead ? (
                                <div className="p-3 text-xs text-[#767676]">Buscando no Supabase...</div>
                              ) : headResults.length === 0 ? (
                                <div className="p-3 text-xs text-[#767676]">Nenhum participante encontrado.</div>
                              ) : (
                                headResults.map((aff) => (
                                  <button
                                    key={aff.id}
                                    type="button"
                                    onClick={() => handleSelectHead(aff)}
                                    className="w-full text-left px-3.5 py-2.5 hover:bg-[#FAF9F6] border-b border-[#F2F2F2] last:border-b-0 text-xs"
                                  >
                                    <p className="font-medium text-[#1A1A1A]">
                                      #{aff.id} — {aff.full_name}
                                    </p>
                                    <p className="text-[#767676]">
                                      {aff.email} • Cód: {aff.referral_code}
                                    </p>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ABA 2: ADESÃO & INDICAÇÃO */}
            {activeTab === 'registration' && (
              <div className="bg-white border border-[#E5E5E5] p-6 space-y-6">
                <div>
                  <h2 className="text-base font-semibold text-[#1A1A1A]">
                    Cadastro de Participantes e Comissão de Indicação Direta
                  </h2>
                  <p className="text-xs text-[#767676] mt-0.5">
                    Paga 1 única vez por novo cadastro confirmado ao indicador direto (independente da posição na matriz).
                  </p>
                </div>

                {/* Simulador instantâneo */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#FAF9F6] border border-[#E5E5E5] p-4">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">Valor do Cadastro</p>
                    <p className="text-lg font-semibold text-[#1A1A1A] mt-0.5">
                      {formatBRL(settings.registration_fee)}
                    </p>
                    <p className="text-[11px] text-[#767676]">
                      Inclui {settings.registration_products_count} produto(s)
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">Comissão do Indicador</p>
                    <p className="text-lg font-semibold text-[#1F361D] mt-0.5">
                      {formatBRL(referralBonusBRL)}
                    </p>
                    <p className="text-[11px] text-[#767676]">
                      {settings.referral_bonus_immediate ? 'Disponível imediatamente' : 'Bloqueado até fechamento'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#767676]">Restante para Empresa</p>
                    <p className="text-lg font-semibold text-[#1A1A1A] mt-0.5">
                      {formatBRL(companyRegistrationShare)}
                    </p>
                    <p className="text-[11px] text-[#767676]">Receita líquida de adesão</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Valor do Cadastro / Adesão (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={settings.registration_fee}
                      onChange={(e) =>
                        updateSetting('registration_fee', Math.max(0, parseFloat(e.target.value) || 0))
                      }
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Produtos Obrigatórios Inclusos no Cadastro
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={settings.registration_products_count}
                      onChange={(e) =>
                        updateSetting(
                          'registration_products_count',
                          Math.max(0, parseInt(e.target.value, 10) || 0)
                        )
                      }
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Modo da Comissão de Indicação
                    </label>
                    <select
                      value={settings.referral_bonus_mode}
                      onChange={(e) =>
                        updateSetting(
                          'referral_bonus_mode',
                          e.target.value as 'percentage' | 'fixed'
                        )
                      }
                      className="organo-input"
                    >
                      <option value="percentage">Percentual (%) sobre o valor do cadastro</option>
                      <option value="fixed">Valor Fixo em R$</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      {settings.referral_bonus_mode === 'percentage'
                        ? 'Percentual de Indicação (%)'
                        : 'Valor Fixo de Indicação (R$)'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={settings.referral_bonus_value}
                      onChange={(e) =>
                        updateSetting(
                          'referral_bonus_value',
                          Math.max(0, parseFloat(e.target.value) || 0)
                        )
                      }
                      className="organo-input"
                    />
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#F0F0F0]">
                  <label className="flex items-start gap-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.referral_bonus_immediate}
                      onChange={(e) =>
                        updateSetting('referral_bonus_immediate', e.target.checked)
                      }
                      className="mt-0.5 accent-[#1F361D]"
                    />
                    <span>
                      <strong>Liberação imediata na carteira:</strong> ao confirmar pagamento do cadastro, credita imediatamente na carteira do indicador sem depender de ativação mensal.
                    </span>
                  </label>

                  <label className="flex items-start gap-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.referral_withdrawal_daily}
                      onChange={(e) =>
                        updateSetting('referral_withdrawal_daily', e.target.checked)
                      }
                      className="mt-0.5 accent-[#1F361D]"
                    />
                    <span>
                      <strong>Saque diário liberado para comissão de indicação:</strong> permite solicitar saque do saldo de indicações todos os dias (desmarque para restringir também à janela mensal dos dias {settings.monthly_withdrawal_day_start} a {settings.monthly_withdrawal_day_end}).
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* ABA 3: ATIVAÇÃO, PONTOS & SAQUES */}
            {activeTab === 'calendar' && (
              <div className="bg-white border border-[#E5E5E5] p-6 space-y-6">
                <div>
                  <h2 className="text-base font-semibold text-[#1A1A1A]">
                    Ativação Mensal, Pontuação e Calendário de Saques
                  </h2>
                  <p className="text-xs text-[#767676] mt-0.5">
                    Define o requisito mensal de atividade, taxa de conversão em pontos e janelas de liberação e saque.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Mínimo de Produtos/Mês para Ativação
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={settings.min_monthly_products_for_activation}
                      onChange={(e) =>
                        updateSetting(
                          'min_monthly_products_for_activation',
                          Math.max(0, parseInt(e.target.value, 10) || 0)
                        )
                      }
                      className="organo-input"
                    />
                    <p className="text-[11px] text-[#767676] mt-1">Padrão Organo: 1 produto/mês</p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Pontos Gerados por R$ 1,00 Recebido
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      value={settings.points_per_real}
                      onChange={(e) =>
                        updateSetting('points_per_real', Math.max(0, parseFloat(e.target.value) || 0))
                      }
                      className="organo-input"
                    />
                    <p className="text-[11px] text-[#767676] mt-1">Padrão Organo: 1 ponto = R$ 1,00</p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Valor Mínimo para Saque (R$)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min={0}
                      value={settings.min_withdrawal_amount}
                      onChange={(e) =>
                        updateSetting(
                          'min_withdrawal_amount',
                          Math.max(0, parseFloat(e.target.value) || 0)
                        )
                      }
                      className="organo-input"
                    />
                    <p className="text-[11px] text-[#767676] mt-1">0 = sem valor mínimo</p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Liberação Mensal — Dia Inicial
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={settings.monthly_release_day_start}
                      onChange={(e) =>
                        updateSetting(
                          'monthly_release_day_start',
                          Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1))
                        )
                      }
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Liberação Mensal — Dia Final
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={settings.monthly_release_day_end}
                      onChange={(e) =>
                        updateSetting(
                          'monthly_release_day_end',
                          Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1))
                        )
                      }
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Taxa sobre Saque (%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      value={settings.withdrawal_fee_percentage}
                      onChange={(e) =>
                        updateSetting(
                          'withdrawal_fee_percentage',
                          Math.max(0, Math.min(100, parseFloat(e.target.value) || 0))
                        )
                      }
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Solicitação de Saque Mensal — Dia Inicial
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={settings.monthly_withdrawal_day_start}
                      onChange={(e) =>
                        updateSetting(
                          'monthly_withdrawal_day_start',
                          Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1))
                        )
                      }
                      className="organo-input"
                    />
                    <p className="text-[11px] text-[#767676] mt-1">Padrão Organo: dia 05</p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Solicitação de Saque Mensal — Dia Final
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={settings.monthly_withdrawal_day_end}
                      onChange={(e) =>
                        updateSetting(
                          'monthly_withdrawal_day_end',
                          Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1))
                        )
                      }
                      className="organo-input"
                    />
                    <p className="text-[11px] text-[#767676] mt-1">Padrão Organo: dia 10</p>
                  </div>
                </div>
              </div>
            )}

            {/* ABA 4: PLANO DE CARREIRA (7 ESTRELAS) */}
            {activeTab === 'career' && (
              <div className="bg-white border border-[#E5E5E5] p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#1A1A1A]">
                      Plano de Carreira — Graduações e Premiações
                    </h2>
                    <p className="text-xs text-[#767676] mt-0.5">
                      Pontos são cumulativos e nunca zeram ao atingir uma estrela. Cada premiação é concedida 1 única vez.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCareerRank}
                    className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar Estrela</span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676]">
                        <th className="py-2.5 pr-3">Graduação</th>
                        <th className="py-2.5 px-2">Pontos Mínimos</th>
                        <th className="py-2.5 px-2">Tipo de Prêmio</th>
                        <th className="py-2.5 px-2">Bônus (R$)</th>
                        <th className="py-2.5 px-2">Descrição da Premiação</th>
                        <th className="py-2.5 pl-2 text-center">Ativa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F0F0] text-xs">
                      {careerRanks.map((rank) => (
                        <tr key={rank.rank_level}>
                          <td className="py-2.5 pr-3 min-w-[125px]">
                            <input
                              type="text"
                              value={rank.name}
                              onChange={(e) =>
                                handleCareerChange(rank.rank_level, 'name', e.target.value)
                              }
                              className="organo-input py-1.5 text-xs"
                            />
                          </td>
                          <td className="py-2.5 px-2 min-w-[115px]">
                            <input
                              type="number"
                              min={0}
                              value={rank.min_points}
                              onChange={(e) =>
                                handleCareerChange(
                                  rank.rank_level,
                                  'min_points',
                                  Math.max(0, parseFloat(e.target.value) || 0)
                                )
                              }
                              className="organo-input py-1.5 text-xs"
                            />
                          </td>
                          <td className="py-2.5 px-2 min-w-[155px]">
                            <select
                              value={rank.reward_type}
                              onChange={(e) =>
                                handleCareerChange(
                                  rank.rank_level,
                                  'reward_type',
                                  e.target.value
                                )
                              }
                              className="organo-input py-1.5 text-xs"
                            >
                              <option value="product_bonus">Bônus em Produtos</option>
                              <option value="physical_prize">Prêmio Físico</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-2 min-w-[110px]">
                            <input
                              type="number"
                              step="10"
                              min={0}
                              disabled={rank.reward_type !== 'product_bonus'}
                              value={rank.reward_value}
                              onChange={(e) =>
                                handleCareerChange(
                                  rank.rank_level,
                                  'reward_value',
                                  Math.max(0, parseFloat(e.target.value) || 0)
                                )
                              }
                              className="organo-input py-1.5 text-xs disabled:bg-[#F5F5F5] disabled:text-[#A0A0A0]"
                            />
                          </td>
                          <td className="py-2.5 px-2 min-w-[230px]">
                            <input
                              type="text"
                              value={rank.reward_description}
                              onChange={(e) =>
                                handleCareerChange(
                                  rank.rank_level,
                                  'reward_description',
                                  e.target.value
                                )
                              }
                              className="organo-input py-1.5 text-xs"
                            />
                          </td>
                          <td className="py-2.5 pl-2 text-center">
                            <input
                              type="checkbox"
                              checked={rank.is_active}
                              onChange={(e) =>
                                handleCareerChange(
                                  rank.rank_level,
                                  'is_active',
                                  e.target.checked
                                )
                              }
                              className="accent-[#1F361D]"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ABA 5: LOJA & CONTATO */}
            {activeTab === 'store' && (
              <div className="bg-white border border-[#E5E5E5] p-6 space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-[#1A1A1A]">
                    Identidade e Canais de Contato da Loja
                  </h2>
                  <p className="text-xs text-[#767676] mt-0.5">
                    Informações exibidas no rodapé, página de contato e botão flutuante do WhatsApp.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Nome da Plataforma / Loja
                    </label>
                    <input
                      type="text"
                      value={settings.site_name}
                      onChange={(e) => updateSetting('site_name', e.target.value)}
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      WhatsApp Flutuante (com DDD, ex: 5511999999999)
                    </label>
                    <input
                      type="text"
                      value={settings.whatsapp_number}
                      onChange={(e) => updateSetting('whatsapp_number', e.target.value)}
                      placeholder="5511999999999"
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      E-mail de Suporte / Contato
                    </label>
                    <input
                      type="email"
                      value={settings.support_email}
                      onChange={(e) => updateSetting('support_email', e.target.value)}
                      placeholder="contato@grupoorgano.com.br"
                      className="organo-input"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Rodapé de confirmação */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <p className="text-[11px] text-[#767676]">
                {settings.updated_at
                  ? `Última atualização salva no Supabase: ${new Date(settings.updated_at).toLocaleString('pt-BR')}`
                  : 'Regras carregadas diretamente do Supabase.'}
              </p>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="organo-btn-primary px-6 py-3 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Salvando no Supabase...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Salvar Todas as Regras</span>
                  </>
                )}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </AdminLayout>
  );
}

export default function SystemSettings() {
  return (
    <WithAdminAuth>
      <SystemSettingsContent />
    </WithAdminAuth>
  );
}
