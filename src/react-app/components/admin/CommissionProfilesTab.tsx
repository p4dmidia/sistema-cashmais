import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Plus,
  Edit2,
  Trash2,
  Copy,
  Layers,
  CheckCircle2,
  Save,
  X,
  RefreshCw,
} from 'lucide-react';
import {
  type CommissionMode,
  type OrganoCommissionLevel,
  type OrganoCommissionProfile,
  fetchAdminCommissionProfiles,
  saveAdminCommissionProfile,
  deleteAdminCommissionProfile,
} from '@/react-app/lib/organoRules';
import { formatBRL } from '@/react-app/lib/organoCatalog';

interface CommissionProfilesTabProps {
  matrixDepth: number;
}

function buildEmptyLevels(depth: number): OrganoCommissionLevel[] {
  return Array.from({ length: Math.max(1, depth) }, (_, idx) => ({
    level: idx + 1,
    fixed_amount: 0,
    reference_percentage: 0,
    is_active: true,
  }));
}

function normalizeLevelsForDepth(
  existing: OrganoCommissionLevel[],
  depth: number
): OrganoCommissionLevel[] {
  const map = new Map<number, OrganoCommissionLevel>();
  existing.forEach((l) => map.set(l.level, l));
  return Array.from({ length: Math.max(1, depth) }, (_, idx) => {
    const lvl = idx + 1;
    const found = map.get(lvl);
    return found
      ? { ...found }
      : { level: lvl, fixed_amount: 0, reference_percentage: 0, is_active: true };
  });
}

export default function CommissionProfilesTab({ matrixDepth }: CommissionProfilesTabProps) {
  const [profiles, setProfiles] = useState<OrganoCommissionProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Estado do editor (null = fechado)
  const [editing, setEditing] = useState<{
    id: number | null;
    name: string;
    description: string;
    commission_mode: CommissionMode;
    is_active: boolean;
    levels: OrganoCommissionLevel[];
  } | null>(null);

  const [simPrice, setSimPrice] = useState<number>(200);

  const loadProfiles = async () => {
    setLoading(true);
    try {
      const list = await fetchAdminCommissionProfiles();
      setProfiles(list);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar grupos de comissão.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfiles();
  }, []);

  const openNew = () => {
    setEditing({
      id: null,
      name: '',
      description: '',
      commission_mode: 'percentage',
      is_active: true,
      levels: buildEmptyLevels(matrixDepth),
    });
  };

  const openEdit = (p: OrganoCommissionProfile) => {
    setEditing({
      id: p.id,
      name: p.name,
      description: p.description || '',
      commission_mode: p.commission_mode,
      is_active: p.is_active,
      levels: normalizeLevelsForDepth(p.levels, matrixDepth),
    });
  };

  const openDuplicate = (p: OrganoCommissionProfile) => {
    setEditing({
      id: null,
      name: `${p.name} (Cópia)`,
      description: p.description || '',
      commission_mode: p.commission_mode,
      is_active: true,
      levels: normalizeLevelsForDepth(p.levels, matrixDepth),
    });
  };

  const updateLevelValue = (
    level: number,
    field: 'fixed_amount' | 'reference_percentage',
    rawValue: string
  ) => {
    const num = Math.max(0, parseFloat(rawValue) || 0);
    setEditing((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        levels: prev.levels.map((l) =>
          l.level === level
            ? {
                ...l,
                [field]: field === 'reference_percentage' ? Math.min(100, num) : num,
                is_active: true,
              }
            : l
        ),
      };
    });
  };

  const editorTotals = useMemo(() => {
    if (!editing) return { totalFixed: 0, totalPct: 0, simTotalBRL: 0 };
    const totalFixed = editing.levels.reduce((s, l) => s + Number(l.fixed_amount || 0), 0);
    const totalPct = editing.levels.reduce((s, l) => s + Number(l.reference_percentage || 0), 0);
    const simTotalBRL =
      editing.commission_mode === 'fixed_per_unit'
        ? totalFixed
        : (simPrice * totalPct) / 100;
    return { totalFixed, totalPct, simTotalBRL };
  }, [editing, simPrice]);

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      toast.error('Informe um nome para o grupo de comissão.');
      return;
    }
    setSaving(true);
    try {
      await saveAdminCommissionProfile(
        {
          id: editing.id,
          name: editing.name.trim(),
          description: editing.description.trim() || null,
          commission_mode: editing.commission_mode,
          is_active: editing.is_active,
        },
        editing.levels
      );
      toast.success(
        editing.id
          ? 'Grupo de comissão atualizado com sucesso!'
          : 'Novo grupo de comissão criado!'
      );
      setEditing(null);
      await loadProfiles();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar grupo de comissão.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: OrganoCommissionProfile) => {
    const warn =
      p.products_count > 0
        ? `Este grupo possui ${p.products_count} produto(s) vinculado(s). Ao excluir, eles voltarão automaticamente para a Regra Padrão do Site.\n\nDeseja excluir "${p.name}"?`
        : `Deseja excluir o grupo de comissão "${p.name}"?`;
    if (!confirm(warn)) return;
    try {
      await deleteAdminCommissionProfile(p.id);
      toast.success('Grupo excluído.');
      await loadProfiles();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao excluir grupo.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Aba */}
      <div className="bg-white border border-[#E5E5E5] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#1A1A1A] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#1F361D]" />
            <span>Grupos de Comissão Personalizados por Produto</span>
          </h2>
          <p className="text-xs text-[#767676] mt-1">
            Crie regras próprias (em <strong>%</strong> ou <strong>R$ fixo</strong> por nível) para linhas específicas de produtos (ex.: Purificadores, Cosméticos, Promocionais). Produtos sem grupo seguem automaticamente a <strong>Regra Padrão do Site</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadProfiles}
            disabled={loading}
            className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="organo-btn-forest px-4 py-2 text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Grupo</span>
          </button>
        </div>
      </div>

      {/* Editor de Grupo (quando aberto) */}
      {editing && (
        <div className="bg-white border-2 border-[#1F361D]/30 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-[#E5E5E5] pb-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
                {editing.id ? 'Editando Grupo' : 'Novo Grupo de Comissão'}
              </p>
              <h3 className="text-lg font-semibold text-[#1A1A1A]">
                {editing.name || 'Configurar Regra Personalizada'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="p-1.5 text-[#767676] hover:text-[#1A1A1A]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                Nome do Grupo *
              </label>
              <input
                type="text"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="Ex: Linha Purificadores, Cosméticos Zeólita..."
                className="organo-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                Descrição Interna (Opcional)
              </label>
              <input
                type="text"
                value={editing.description}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                placeholder="Ex: 18% distribuídos nos 10 níveis para linha de alto ticket"
                className="organo-input"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#F0F0F0]">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#1A1A1A]">
                Modo de Cálculo deste Grupo
              </label>
              <div className="flex flex-wrap gap-3">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer px-3.5 py-2 border border-[#E5E5E5] bg-[#FAF9F6]">
                  <input
                    type="radio"
                    name="profile_comm_mode"
                    checked={editing.commission_mode === 'percentage'}
                    onChange={() => setEditing({ ...editing, commission_mode: 'percentage' })}
                    className="accent-[#1F361D]"
                  />
                  <span>Percentual (%) sobre o valor pago do produto</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer px-3.5 py-2 border border-[#E5E5E5] bg-[#FAF9F6]">
                  <input
                    type="radio"
                    name="profile_comm_mode"
                    checked={editing.commission_mode === 'fixed_per_unit'}
                    onChange={() => setEditing({ ...editing, commission_mode: 'fixed_per_unit' })}
                    className="accent-[#1F361D]"
                  />
                  <span>Valor Fixo (R$) por unidade vendida</span>
                </label>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1A1A] cursor-pointer">
              <input
                type="checkbox"
                checked={editing.is_active}
                onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
                className="w-4 h-4 accent-[#1F361D]"
              />
              <span>Grupo Ativo</span>
            </label>
          </div>

          {/* Simulador ao vivo */}
          <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              <span className="text-[#4A4A4A] font-medium">Simular produto de:</span>
              <div className="relative w-32">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#767676]">R$</span>
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={simPrice}
                  onChange={(e) => setSimPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                  className="organo-input pl-8 py-1.5 text-xs bg-white"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Total distribuído:{' '}
                <strong className="text-[#1F361D]">
                  {editing.commission_mode === 'percentage'
                    ? `${editorTotals.totalPct.toFixed(2)}% (${formatBRL(editorTotals.simTotalBRL)})`
                    : formatBRL(editorTotals.totalFixed)}
                </strong>
              </span>
              {simPrice > 0 && (
                <span className="text-[#767676]">
                  Margem restante:{' '}
                  <strong className="text-[#1A1A1A]">
                    {formatBRL(Math.max(0, simPrice - editorTotals.simTotalBRL))}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Tabela de Níveis do Grupo */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676]">
                  <th className="py-2.5 pr-4">Nível</th>
                  <th className="py-2.5 px-3">
                    {editing.commission_mode === 'percentage'
                      ? 'Percentual (%)'
                      : 'Valor Fixo por Unidade (R$)'}
                  </th>
                  <th className="py-2.5 px-3">Simulação ({formatBRL(simPrice)})</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F0]">
                {editing.levels.map((lvl) => {
                  const val =
                    editing.commission_mode === 'percentage'
                      ? lvl.reference_percentage
                      : lvl.fixed_amount;
                  const pays = val > 0;
                  const simVal =
                    editing.commission_mode === 'percentage'
                      ? (simPrice * lvl.reference_percentage) / 100
                      : lvl.fixed_amount;
                  return (
                    <tr key={lvl.level} className="hover:bg-[#FAF9F6]/60">
                      <td className="py-2 pr-4 font-medium text-[#1A1A1A]">
                        {lvl.level}º nível
                      </td>
                      <td className="py-2 px-3">
                        {editing.commission_mode === 'percentage' ? (
                          <div className="relative max-w-[140px]">
                            <input
                              type="number"
                              step="0.1"
                              min={0}
                              max={100}
                              value={lvl.reference_percentage}
                              onChange={(e) =>
                                updateLevelValue(lvl.level, 'reference_percentage', e.target.value)
                              }
                              className="organo-input pr-7 py-1.5 text-xs"
                            />
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#767676]">
                              %
                            </span>
                          </div>
                        ) : (
                          <div className="relative max-w-[150px]">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#767676]">
                              R$
                            </span>
                            <input
                              type="number"
                              step="0.10"
                              min={0}
                              value={lvl.fixed_amount}
                              onChange={(e) =>
                                updateLevelValue(lvl.level, 'fixed_amount', e.target.value)
                              }
                              className="organo-input pl-8 py-1.5 text-xs"
                            />
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-[#4A4A4A] font-medium">
                        {formatBRL(simVal)}
                      </td>
                      <td className="py-2 px-3">
                        {pays ? (
                          <span className="inline-flex items-center gap-1 text-[#1F361D] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Ativo
                          </span>
                        ) : (
                          <span className="text-[#767676]">Não paga (0)</span>
                        )}
                      </td>
                      <td className="py-2 pl-3 text-right">
                        {pays && (
                          <button
                            type="button"
                            onClick={() =>
                              updateLevelValue(
                                lvl.level,
                                editing.commission_mode === 'percentage'
                                  ? 'reference_percentage'
                                  : 'fixed_amount',
                                '0'
                              )
                            }
                            className="text-[#767676] hover:text-red-600 underline"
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

          <div className="flex justify-end gap-3 pt-4 border-t border-[#E5E5E5]">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="organo-btn-outline px-5 py-2.5 text-xs uppercase tracking-wider"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="organo-btn-forest px-6 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Salvando...' : 'Salvar Grupo'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Lista de Grupos Cadastrados */}
      {loading ? (
        <div className="bg-white border border-[#E5E5E5] p-14 flex justify-center">
          <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : profiles.length === 0 ? (
        <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-2.5">
          <Layers className="w-10 h-10 text-[#BDBDBD] mx-auto" />
          <p className="text-sm font-medium text-[#1A1A1A]">
            Nenhum grupo personalizado criado ainda
          </p>
          <p className="text-xs text-[#767676] max-w-md mx-auto">
            Atualmente todos os produtos utilizam a <strong>Regra Padrão do Site</strong> (aba <em>Matriz &amp; Comissões</em>). Clique em <strong>Novo Grupo</strong> para criar regras específicas para outros produtos.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => {
            const totalPct = p.levels.reduce((s, l) => s + Number(l.reference_percentage || 0), 0);
            const totalFixed = p.levels.reduce((s, l) => s + Number(l.fixed_amount || 0), 0);
            const activeLevelsCount = p.levels.filter((l) =>
              p.commission_mode === 'percentage'
                ? l.reference_percentage > 0
                : l.fixed_amount > 0
            ).length;

            return (
              <div key={p.id} className="bg-white border border-[#E5E5E5] p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#1A1A1A]">{p.name}</h3>
                      {p.description && (
                        <p className="text-xs text-[#767676] mt-0.5">{p.description}</p>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold uppercase shrink-0 ${
                        p.is_active
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-gray-100 text-gray-600 border border-gray-200'
                      }`}
                    >
                      {p.is_active ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                    <span className="px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E5E5] text-[#1F361D] font-semibold">
                      {p.commission_mode === 'percentage'
                        ? `Percentual: ${totalPct.toFixed(2)}% total`
                        : `Valor Fixo: ${formatBRL(totalFixed)}/un`}
                    </span>
                    <span className="px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E5E5] text-[#555555]">
                      {activeLevelsCount} nível(is) ativo(s)
                    </span>
                    <span className="px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E5E5] text-[#555555]">
                      {p.products_count} produto(s) vinculado(s)
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F0F0F0]">
                  <button
                    type="button"
                    onClick={() => openDuplicate(p)}
                    className="organo-btn-outline px-3 py-1.5 text-[11px] inline-flex items-center gap-1"
                    title="Duplicar grupo"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Duplicar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="organo-btn-outline px-3 py-1.5 text-[11px] inline-flex items-center gap-1 text-[#1F361D]"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Editar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p)}
                    className="px-2.5 py-1.5 text-[11px] border border-[#E5E5E5] text-red-600 hover:bg-red-50"
                    title="Excluir grupo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
