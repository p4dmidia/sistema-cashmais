import { supabase } from '@/react-app/lib/supabase';
import type { OrganoCareerRank } from '@/react-app/lib/organoRules';

export interface OrganoAward {
  id: number;
  affiliate_id: number;
  rank_level: number;
  rank_name: string;
  points_at_achievement: number;
  reward_type: 'product_bonus' | 'physical_prize';
  reward_value: number;
  reward_description: string;
  delivery_status: 'pending' | 'credited' | 'delivered';
  achieved_at: string;
  delivered_at: string | null;
  delivery_notes: string | null;
  // Admin joined fields
  full_name?: string;
  email?: string;
  phone?: string;
  referral_code?: string;
  total_points?: number;
}

export interface OrganoParticipantDashboard {
  affiliate: {
    id: number;
    full_name: string;
    email: string;
    cpf: string;
    phone: string | null;
    referral_code: string;
    total_points: number;
    current_star_rank: number;
    direct_referrals: number;
    pix_key: string | null;
    created_at: string;
  };
  activation: {
    reference_month: string;
    is_active_this_month: boolean;
    products_purchased: number;
    min_required: number;
  };
  wallet: {
    referral_available: number;
    monthly_available: number;
    total_available: number;
    blocked_balance: number;
    pending_release_balance: number;
    career_product_bonus_balance: number;
    total_referral_earned: number;
    total_network_earned: number;
    total_self_bonus_earned: number;
    pending_withdrawals: number;
  };
  points: {
    total_accumulated: number;
    this_month: number;
  };
  career: {
    current_star_rank: number;
    next_rank: OrganoCareerRank | null;
    ranks: OrganoCareerRank[];
    awards: OrganoAward[];
  };
  rules: {
    referral_withdrawal_daily: boolean;
    monthly_withdrawal_day_start: number;
    monthly_withdrawal_day_end: number;
    min_withdrawal_amount: number;
    withdrawal_fee_percentage: number;
    matrix_depth: number;
  };
}

export interface OrganoWalletEntry {
  id: number;
  entry_type: string;
  amount: number;
  status: string;
  source_order_id: number | null;
  source_product_name: string | null;
  source_level: number | null;
  source_affiliate_name: string | null;
  reference_month: string;
  description: string | null;
  released_at: string | null;
  created_at: string;
}

export interface OrganoWithdrawal {
  id: number;
  affiliate_id: number;
  wallet_source: 'referral' | 'monthly';
  amount_requested: number;
  fee_amount: number;
  net_amount: number;
  pix_key: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  admin_notes: string | null;
  processed_at: string | null;
  created_at: string;
  // Admin joined fields
  full_name?: string;
  email?: string;
  cpf?: string;
}

function getAffToken(): string {
  const t = localStorage.getItem('affiliate_token') || '';
  if (!t) throw new Error('Sessão expirada. Faça login novamente.');
  return t;
}

function getAdminToken(): string {
  const t = localStorage.getItem('admin_token') || '';
  if (!t) throw new Error('Sessão administrativa ausente.');
  return t;
}

let cachedParticipantDashboard: { token: string; data: OrganoParticipantDashboard } | null = null;

export function getCachedParticipantDashboard(): OrganoParticipantDashboard | null {
  const token = typeof window !== 'undefined' ? localStorage.getItem('affiliate_token') || '' : '';
  if (!token || !cachedParticipantDashboard || cachedParticipantDashboard.token !== token) {
    return null;
  }
  return cachedParticipantDashboard.data;
}

export async function fetchParticipantDashboard(): Promise<OrganoParticipantDashboard> {
  const token = getAffToken();
  const { data, error } = await supabase.rpc('organo_get_participant_dashboard', {
    p_affiliate_token: token,
  });
  if (error) throw new Error(error.message);
  const parsed = data as OrganoParticipantDashboard;
  cachedParticipantDashboard = { token, data: parsed };
  return parsed;
}

export async function fetchWalletStatement(entryType = 'all', limit = 150): Promise<OrganoWalletEntry[]> {
  const { data, error } = await supabase.rpc('organo_get_wallet_statement', {
    p_affiliate_token: getAffToken(),
    p_entry_type: entryType,
    p_limit: limit,
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
}

export async function requestOrganoWithdrawal(params: {
  walletSource: 'referral' | 'monthly';
  amount: number;
  pixKey?: string;
}): Promise<OrganoWithdrawal> {
  const { data, error } = await supabase.rpc('organo_request_withdrawal', {
    p_affiliate_token: getAffToken(),
    p_wallet_source: params.walletSource,
    p_amount: params.amount,
    p_pix_key: params.pixKey || null,
  });
  if (error) throw new Error(error.message);
  return data as OrganoWithdrawal;
}

export async function fetchMyOrganoWithdrawals(): Promise<OrganoWithdrawal[]> {
  const { data, error } = await supabase.rpc('organo_list_my_withdrawals', {
    p_affiliate_token: getAffToken(),
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
}

export async function fetchAdminOrganoWithdrawals(status = 'all'): Promise<OrganoWithdrawal[]> {
  const { data, error } = await supabase.rpc('organo_admin_list_withdrawals', {
    p_session_token: getAdminToken(),
    p_status: status,
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
}

export async function processAdminOrganoWithdrawal(
  withdrawalId: number,
  newStatus: 'approved' | 'paid' | 'rejected',
  notes?: string
): Promise<OrganoWithdrawal> {
  const { data, error } = await supabase.rpc('organo_admin_process_withdrawal', {
    p_session_token: getAdminToken(),
    p_withdrawal_id: withdrawalId,
    p_new_status: newStatus,
    p_notes: notes || null,
  });
  if (error) throw new Error(error.message);
  return data as OrganoWithdrawal;
}

export async function fetchAdminOrganoAwards(status = 'all'): Promise<OrganoAward[]> {
  const { data, error } = await supabase.rpc('organo_admin_list_awards', {
    p_session_token: getAdminToken(),
    p_status: status,
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
}

export async function markAdminAwardDelivered(awardId: number, notes?: string): Promise<OrganoAward> {
  const { data, error } = await supabase.rpc('organo_admin_mark_award_delivered', {
    p_session_token: getAdminToken(),
    p_award_id: awardId,
    p_notes: notes || null,
  });
  if (error) throw new Error(error.message);
  return data as OrganoAward;
}
