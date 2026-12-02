import { supabase } from '@/react-app/lib/supabase';

export interface OrganoMlmSettings {
  id: number;
  site_name: string;
  whatsapp_number: string;
  support_email: string;

  registration_fee: number;
  registration_products_count: number;
  referral_bonus_mode: 'percentage' | 'fixed';
  referral_bonus_value: number;
  referral_bonus_immediate: boolean;
  referral_withdrawal_daily: boolean;

  matrix_depth: number;
  matrix_width: number;
  commission_mode: 'fixed_per_unit' | 'percentage';
  default_member_product_price: number;
  self_purchase_bonus_value: number;
  last_level_to_network_head: boolean;
  last_level_always_network_head: boolean;
  network_head_affiliate_id: number | null;

  points_per_real: number;
  min_monthly_products_for_activation: number;
  monthly_release_day_start: number;
  monthly_release_day_end: number;
  monthly_withdrawal_day_start: number;
  monthly_withdrawal_day_end: number;
  min_withdrawal_amount: number;
  withdrawal_fee_percentage: number;
  updated_at?: string;
}

export interface OrganoCommissionLevel {
  level: number;
  fixed_amount: number;
  reference_percentage: number;
  is_active: boolean;
}

export interface OrganoCareerRank {
  rank_level: number;
  name: string;
  min_points: number;
  reward_type: 'product_bonus' | 'physical_prize';
  reward_value: number;
  reward_description: string;
  is_active: boolean;
}

export interface AffiliateSummary {
  id: number;
  full_name: string;
  email: string;
  referral_code: string;
  is_active?: boolean;
}

export interface OrganoMlmConfig {
  settings: OrganoMlmSettings;
  levels: OrganoCommissionLevel[];
  career_ranks: OrganoCareerRank[];
  network_head: AffiliateSummary | null;
}

export const DEFAULT_ORGANO_SETTINGS: OrganoMlmSettings = {
  id: 1,
  site_name: 'Organo Conecta',
  whatsapp_number: '',
  support_email: '',
  registration_fee: 200,
  registration_products_count: 2,
  referral_bonus_mode: 'percentage',
  referral_bonus_value: 40,
  referral_bonus_immediate: true,
  referral_withdrawal_daily: true,
  matrix_depth: 10,
  matrix_width: 3,
  commission_mode: 'fixed_per_unit',
  default_member_product_price: 65,
  self_purchase_bonus_value: 0,
  last_level_to_network_head: true,
  last_level_always_network_head: false,
  network_head_affiliate_id: null,
  points_per_real: 1,
  min_monthly_products_for_activation: 1,
  monthly_release_day_start: 5,
  monthly_release_day_end: 10,
  monthly_withdrawal_day_start: 5,
  monthly_withdrawal_day_end: 10,
  min_withdrawal_amount: 0,
  withdrawal_fee_percentage: 0,
};

export const DEFAULT_ORGANO_LEVELS: OrganoCommissionLevel[] = [
  { level: 1, fixed_amount: 5.0, reference_percentage: 8.47, is_active: true },
  { level: 2, fixed_amount: 4.0, reference_percentage: 6.77, is_active: true },
  { level: 3, fixed_amount: 3.5, reference_percentage: 5.93, is_active: true },
  { level: 4, fixed_amount: 3.0, reference_percentage: 5.08, is_active: true },
  { level: 5, fixed_amount: 2.5, reference_percentage: 4.23, is_active: true },
  { level: 6, fixed_amount: 2.0, reference_percentage: 3.38, is_active: true },
  { level: 7, fixed_amount: 1.5, reference_percentage: 2.54, is_active: true },
  { level: 8, fixed_amount: 1.3, reference_percentage: 2.2, is_active: true },
  { level: 9, fixed_amount: 1.2, reference_percentage: 2.03, is_active: true },
  { level: 10, fixed_amount: 1.0, reference_percentage: 1.69, is_active: true },
];

export const DEFAULT_ORGANO_RANKS: OrganoCareerRank[] = [
  { rank_level: 1, name: '1ª Estrela', min_points: 1000, reward_type: 'product_bonus', reward_value: 500, reward_description: 'R$ 500,00 em bônus para comprar produtos', is_active: true },
  { rank_level: 2, name: '2ª Estrela', min_points: 5000, reward_type: 'product_bonus', reward_value: 1500, reward_description: 'R$ 1.500,00 em bônus para comprar produtos', is_active: true },
  { rank_level: 3, name: '3ª Estrela', min_points: 10000, reward_type: 'product_bonus', reward_value: 3000, reward_description: 'R$ 3.000,00 em bônus para comprar produtos', is_active: true },
  { rank_level: 4, name: '4ª Estrela', min_points: 20000, reward_type: 'physical_prize', reward_value: 0, reward_description: '1 notebook novo', is_active: true },
  { rank_level: 5, name: '5ª Estrela', min_points: 50000, reward_type: 'physical_prize', reward_value: 0, reward_description: '1 iPhone novo do ano', is_active: true },
  { rank_level: 6, name: '6ª Estrela', min_points: 70000, reward_type: 'physical_prize', reward_value: 0, reward_description: '1 moto zero quilômetro', is_active: true },
  { rank_level: 7, name: '7ª Estrela', min_points: 100000, reward_type: 'physical_prize', reward_value: 0, reward_description: '1 Toyota Corolla zero quilômetro', is_active: true },
];

/**
 * Lê todas as regras dinâmicas direto do Supabase (fonte única de verdade).
 */
export async function fetchOrganoMlmConfig(): Promise<OrganoMlmConfig> {
  const { data, error } = await supabase.rpc('organo_get_mlm_config');
  if (error) {
    throw new Error(error.message || 'Erro ao carregar regras de negócio no Supabase');
  }
  if (!data || !data.settings) {
    throw new Error('Configurações do Organo Conecta não inicializadas no Supabase');
  }

  return {
    settings: {
      ...DEFAULT_ORGANO_SETTINGS,
      ...data.settings,
      registration_fee: Number(data.settings.registration_fee ?? 200),
      registration_products_count: Number(data.settings.registration_products_count ?? 2),
      referral_bonus_value: Number(data.settings.referral_bonus_value ?? 40),
      matrix_depth: Number(data.settings.matrix_depth ?? 10),
      matrix_width: Number(data.settings.matrix_width ?? 3),
      default_member_product_price: Number(data.settings.default_member_product_price ?? 65),
      self_purchase_bonus_value: Number(data.settings.self_purchase_bonus_value ?? 0),
      points_per_real: Number(data.settings.points_per_real ?? 1),
      min_monthly_products_for_activation: Number(data.settings.min_monthly_products_for_activation ?? 1),
      monthly_release_day_start: Number(data.settings.monthly_release_day_start ?? 5),
      monthly_release_day_end: Number(data.settings.monthly_release_day_end ?? 10),
      monthly_withdrawal_day_start: Number(data.settings.monthly_withdrawal_day_start ?? 5),
      monthly_withdrawal_day_end: Number(data.settings.monthly_withdrawal_day_end ?? 10),
      min_withdrawal_amount: Number(data.settings.min_withdrawal_amount ?? 0),
      withdrawal_fee_percentage: Number(data.settings.withdrawal_fee_percentage ?? 0),
    },
    levels: (data.levels || []).map((l: any) => ({
      level: Number(l.level),
      fixed_amount: Number(l.fixed_amount ?? 0),
      reference_percentage: Number(l.reference_percentage ?? 0),
      is_active: Boolean(l.is_active),
    })),
    career_ranks: (data.career_ranks || []).map((r: any) => ({
      rank_level: Number(r.rank_level),
      name: String(r.name),
      min_points: Number(r.min_points ?? 0),
      reward_type: r.reward_type === 'physical_prize' ? 'physical_prize' : 'product_bonus',
      reward_value: Number(r.reward_value ?? 0),
      reward_description: String(r.reward_description ?? ''),
      is_active: Boolean(r.is_active),
    })),
    network_head: data.network_head || null,
  };
}

/**
 * Salva todas as regras atomicamente no Supabase validando a sessão administrativa.
 */
export async function saveOrganoMlmConfig(
  settings: OrganoMlmSettings,
  levels: OrganoCommissionLevel[],
  careerRanks: OrganoCareerRank[]
): Promise<OrganoMlmConfig> {
  const adminToken = localStorage.getItem('admin_token') || '';
  if (!adminToken) {
    throw new Error('Sessão administrativa não encontrada. Faça login novamente no painel Admin.');
  }

  const { data, error } = await supabase.rpc('organo_save_mlm_config', {
    p_session_token: adminToken,
    p_settings: settings,
    p_levels: levels,
    p_career_ranks: careerRanks,
  });

  if (error) {
    throw new Error(error.message || 'Erro ao salvar regras no Supabase');
  }

  return data as OrganoMlmConfig;
}

/**
 * Busca afiliados no Supabase para selecionar a conta Cabeça de Rede (Admin autenticado).
 */
export async function searchAffiliatesForAdmin(query: string): Promise<AffiliateSummary[]> {
  const adminToken = localStorage.getItem('admin_token') || '';
  if (!adminToken) return [];

  const { data, error } = await supabase.rpc('organo_admin_search_affiliates', {
    p_session_token: adminToken,
    p_query: query,
  });

  if (error) {
    console.error('[organoRules] Erro ao buscar afiliados:', error);
    return [];
  }

  return Array.isArray(data) ? data : [];
}

/**
 * Helper puro para calcular quanto o indicador recebe por cadastro conforme a regra atual.
 */
export function calculateReferralBonus(settings: Pick<OrganoMlmSettings, 'registration_fee' | 'referral_bonus_mode' | 'referral_bonus_value'>): number {
  if (settings.referral_bonus_mode === 'percentage') {
    return Number(((settings.registration_fee * settings.referral_bonus_value) / 100).toFixed(2));
  }
  return Number(settings.referral_bonus_value.toFixed(2));
}

// ======================= GRUPOS / PERFIS DE COMISSÃO PERSONALIZADOS =======================

export type CommissionMode = 'fixed_per_unit' | 'percentage';

export interface OrganoCommissionProfile {
  id: number;
  name: string;
  description: string | null;
  commission_mode: CommissionMode;
  is_active: boolean;
  products_count: number;
  levels: OrganoCommissionLevel[];
  created_at?: string;
  updated_at?: string;
}

export async function fetchAdminCommissionProfiles(): Promise<OrganoCommissionProfile[]> {
  const adminToken = localStorage.getItem('admin_token') || '';
  if (!adminToken) return [];

  const { data, error } = await supabase.rpc('organo_admin_list_commission_profiles', {
    p_session_token: adminToken,
  });

  if (error) {
    throw new Error(error.message || 'Erro ao carregar grupos de comissão');
  }

  return Array.isArray(data)
    ? data.map((p: any) => ({
        id: Number(p.id),
        name: String(p.name || ''),
        description: p.description || null,
        commission_mode: p.commission_mode === 'fixed_per_unit' ? 'fixed_per_unit' : 'percentage',
        is_active: Boolean(p.is_active),
        products_count: Number(p.products_count ?? 0),
        levels: Array.isArray(p.levels)
          ? p.levels.map((l: any) => ({
              level: Number(l.level),
              fixed_amount: Number(l.fixed_amount ?? 0),
              reference_percentage: Number(l.reference_percentage ?? 0),
              is_active: Boolean(l.is_active ?? true),
            }))
          : [],
        created_at: p.created_at,
        updated_at: p.updated_at,
      }))
    : [];
}

export async function saveAdminCommissionProfile(
  profile: {
    id?: number | null;
    name: string;
    description?: string | null;
    commission_mode: CommissionMode;
    is_active: boolean;
  },
  levels: OrganoCommissionLevel[]
): Promise<OrganoCommissionProfile> {
  const adminToken = localStorage.getItem('admin_token') || '';
  if (!adminToken) {
    throw new Error('Sessão administrativa não encontrada.');
  }

  const { data, error } = await supabase.rpc('organo_admin_save_commission_profile', {
    p_session_token: adminToken,
    p_profile: profile,
    p_levels: levels,
  });

  if (error) {
    throw new Error(error.message || 'Erro ao salvar grupo de comissão');
  }

  return data as OrganoCommissionProfile;
}

export async function deleteAdminCommissionProfile(profileId: number): Promise<void> {
  const adminToken = localStorage.getItem('admin_token') || '';
  if (!adminToken) {
    throw new Error('Sessão administrativa não encontrada.');
  }

  const { error } = await supabase.rpc('organo_admin_delete_commission_profile', {
    p_session_token: adminToken,
    p_profile_id: profileId,
  });

  if (error) {
    throw new Error(error.message || 'Erro ao excluir grupo de comissão');
  }
}
