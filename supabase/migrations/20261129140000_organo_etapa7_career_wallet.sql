-- =====================================================================
-- ORGANO CONECTA - ETAPA 7: PLANO DE CARREIRA 7 ESTRELAS, CARTEIRA E SAQUES
-- 100% atômico, cumulativo (pontos nunca zeram), saques por carteira e janela
-- =====================================================================

-- 1. PREMIAÇÕES CONQUISTADAS NO PLANO DE CARREIRA (Concessão única por estrela)
CREATE TABLE IF NOT EXISTS public.organo_affiliate_rank_awards (
  id BIGSERIAL PRIMARY KEY,
  affiliate_id INTEGER NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  rank_level INTEGER NOT NULL REFERENCES public.organo_career_ranks(rank_level),
  rank_name TEXT NOT NULL,
  points_at_achievement NUMERIC(12,2) NOT NULL,
  reward_type TEXT NOT NULL CHECK (reward_type IN ('product_bonus', 'physical_prize')),
  reward_value NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  reward_description TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'credited', 'delivered')),
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  delivery_notes TEXT,
  delivered_by_admin_id BIGINT NULL REFERENCES public.admin_users(id) ON DELETE SET NULL,
  UNIQUE(affiliate_id, rank_level)
);

CREATE INDEX IF NOT EXISTS idx_organo_awards_affiliate ON public.organo_affiliate_rank_awards(affiliate_id, rank_level);
CREATE INDEX IF NOT EXISTS idx_organo_awards_status ON public.organo_affiliate_rank_awards(delivery_status, achieved_at DESC);

-- 2. SAQUES ORGANO CONECTA (Separados por origem: referral diário vs monthly dias 05-10)
CREATE TABLE IF NOT EXISTS public.organo_withdrawals (
  id BIGSERIAL PRIMARY KEY,
  affiliate_id INTEGER NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  wallet_source TEXT NOT NULL CHECK (wallet_source IN ('referral', 'monthly')),
  amount_requested NUMERIC(12,2) NOT NULL CHECK (amount_requested > 0),
  fee_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(12,2) NOT NULL CHECK (net_amount >= 0),
  pix_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  admin_notes TEXT,
  processed_by_admin_id BIGINT NULL REFERENCES public.admin_users(id) ON DELETE SET NULL,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organo_withdrawals_affiliate ON public.organo_withdrawals(affiliate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organo_withdrawals_status ON public.organo_withdrawals(status, created_at DESC);

ALTER TABLE public.organo_affiliate_rank_awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_withdrawals ENABLE ROW LEVEL SECURITY;

-- 3. MOTOR AUTOMÁTICO DO PLANO DE CARREIRA (7 ESTRELAS — CUMULATIVO, NUNCA ZERA PONTOS!)
CREATE OR REPLACE FUNCTION public.organo_sync_affiliate_career(p_affiliate_id INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_aff public.affiliates;
  v_rank RECORD;
  v_new_awards INTEGER := 0;
  v_highest_rank INTEGER := 0;
  v_ref_month TEXT := TO_CHAR(NOW(), 'YYYY-MM');
BEGIN
  SELECT * INTO v_aff FROM public.affiliates WHERE id = p_affiliate_id FOR UPDATE;
  IF v_aff.id IS NULL THEN
    RETURN jsonb_build_object('error', 'affiliate_not_found');
  END IF;

  v_highest_rank := COALESCE(v_aff.current_star_rank, 0);

  FOR v_rank IN
    SELECT *
    FROM public.organo_career_ranks
    WHERE is_active = true AND min_points <= COALESCE(v_aff.total_points, 0)
    ORDER BY rank_level ASC
  LOOP
    IF v_rank.rank_level > v_highest_rank THEN
      v_highest_rank := v_rank.rank_level;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.organo_affiliate_rank_awards
      WHERE affiliate_id = v_aff.id AND rank_level = v_rank.rank_level
    ) THEN
      INSERT INTO public.organo_affiliate_rank_awards (
        affiliate_id, rank_level, rank_name, points_at_achievement,
        reward_type, reward_value, reward_description,
        delivery_status, achieved_at
      ) VALUES (
        v_aff.id, v_rank.rank_level, v_rank.name, v_aff.total_points,
        v_rank.reward_type, v_rank.reward_value, v_rank.reward_description,
        CASE WHEN v_rank.reward_type = 'product_bonus' THEN 'credited' ELSE 'pending' END,
        NOW()
      );

      -- Estrelas com bônus em produtos já creditam automaticamente na carteira de bônus de produtos!
      IF v_rank.reward_type = 'product_bonus' AND v_rank.reward_value > 0 THEN
        INSERT INTO public.organo_wallet_ledger (
          affiliate_id, entry_type, amount, status,
          reference_month, description, released_at, created_at, updated_at
        ) VALUES (
          v_aff.id, 'career_product_bonus', v_rank.reward_value, 'available',
          v_ref_month, 'Premiação ' || v_rank.name || ' — ' || v_rank.reward_description,
          NOW(), NOW(), NOW()
        );
      END IF;

      v_new_awards := v_new_awards + 1;
    END IF;
  END LOOP;

  IF v_highest_rank <> COALESCE(v_aff.current_star_rank, 0) THEN
    UPDATE public.affiliates
    SET current_star_rank = v_highest_rank, updated_at = NOW()
    WHERE id = v_aff.id;
  END IF;

  RETURN jsonb_build_object(
    'affiliate_id', v_aff.id,
    'total_points', v_aff.total_points,
    'current_star_rank', v_highest_rank,
    'new_awards_granted', v_new_awards
  );
END;
$$;

-- 4. ATUALIZAR organo_run_monthly_closing PARA DISPARAR AS 7 ESTRELAS AUTOMATICAMENTE!
CREATE OR REPLACE FUNCTION public.organo_run_monthly_closing(
  p_session_token TEXT,
  p_reference_month TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_preview JSONB;
  v_closing public.organo_monthly_closings;
  v_rec RECORD;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  IF EXISTS (SELECT 1 FROM public.organo_monthly_closings WHERE reference_month = p_reference_month) THEN
    RAISE EXCEPTION 'O mês % já foi fechado anteriormente', p_reference_month;
  END IF;

  v_preview := public.organo_preview_monthly_closing(p_session_token, p_reference_month);

  UPDATE public.organo_wallet_ledger
  SET status = 'pending_release', updated_at = NOW()
  WHERE reference_month = p_reference_month
    AND entry_type = 'self_purchase_bonus'
    AND status = 'blocked';

  UPDATE public.organo_wallet_ledger w
  SET status = 'pending_release', updated_at = NOW()
  FROM public.organo_monthly_activations m
  WHERE w.affiliate_id = m.affiliate_id
    AND w.reference_month = m.reference_month
    AND m.is_active = true
    AND w.reference_month = p_reference_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked';

  UPDATE public.organo_wallet_ledger w
  SET status = 'forfeited', updated_at = NOW()
  WHERE w.reference_month = p_reference_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked';

  UPDATE public.organo_points_ledger p
  SET status = 'confirmed', confirmed_at = NOW()
  WHERE p.reference_month = p_reference_month
    AND p.status = 'pending'
    AND (
      p.source_type = 'self_purchase_bonus'
      OR EXISTS (
        SELECT 1 FROM public.organo_monthly_activations m
        WHERE m.affiliate_id = p.affiliate_id AND m.reference_month = p.reference_month AND m.is_active = true
      )
    );

  UPDATE public.organo_points_ledger
  SET status = 'forfeited'
  WHERE reference_month = p_reference_month
    AND status = 'pending';

  FOR v_rec IN
    SELECT affiliate_id, SUM(points) AS pts
    FROM public.organo_points_ledger
    WHERE reference_month = p_reference_month AND status = 'confirmed'
    GROUP BY affiliate_id
  LOOP
    UPDATE public.affiliates
    SET total_points = total_points + v_rec.pts, updated_at = NOW()
    WHERE id = v_rec.affiliate_id;

    -- Verifica e libera estrelas/premiações automaticamente!
    PERFORM public.organo_sync_affiliate_career(v_rec.affiliate_id);
  END LOOP;

  INSERT INTO public.organo_monthly_closings (
    reference_month, status,
    active_affiliates_count, inactive_affiliates_count,
    total_commissions_approved, total_commissions_forfeited,
    total_self_bonus_approved, total_points_confirmed, total_points_forfeited,
    closed_by_admin_id, closed_at, created_at
  ) VALUES (
    p_reference_month, 'closed',
    (v_preview->>'active_affiliates_count')::INTEGER,
    (v_preview->>'inactive_affiliates_count')::INTEGER,
    (v_preview->>'total_commissions_approved')::NUMERIC,
    (v_preview->>'total_commissions_forfeited')::NUMERIC,
    (v_preview->>'total_self_bonus_approved')::NUMERIC,
    (v_preview->>'total_points_confirmed')::NUMERIC,
    (v_preview->>'total_points_forfeited')::NUMERIC,
    v_admin_id, NOW(), NOW()
  )
  RETURNING * INTO v_closing;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (v_admin_id, 'RUN_MONTHLY_CLOSING', 'organo_monthly_closings', v_closing.id, to_jsonb(v_closing), NOW());

  RETURN to_jsonb(v_closing);
END;
$$;

-- 5. RPC PRINCIPAL DO PARTICIPANTE: RESUMO COMPLETO (CARTEIRA SEPARADA + PONTOS + CARREIRA + ATIVAÇÃO)
CREATE OR REPLACE FUNCTION public.organo_get_participant_dashboard(p_affiliate_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_aff_id INTEGER;
  v_aff public.affiliates;
  v_settings public.organo_mlm_settings;
  v_curr_month TEXT := TO_CHAR(NOW(), 'YYYY-MM');
  v_act RECORD;
  v_pix_key TEXT;
  v_direct_referrals INTEGER := 0;

  -- Carteira separada
  v_ref_earned NUMERIC(12,2) := 0;
  v_ref_withdrawn NUMERIC(12,2) := 0;
  v_monthly_avail_earned NUMERIC(12,2) := 0;
  v_monthly_withdrawn NUMERIC(12,2) := 0;
  v_blocked NUMERIC(12,2) := 0;
  v_pending_release NUMERIC(12,2) := 0;
  v_network_total NUMERIC(12,2) := 0;
  v_self_total NUMERIC(12,2) := 0;
  v_career_bonus NUMERIC(12,2) := 0;
  v_pending_withdrawals NUMERIC(12,2) := 0;
  v_points_this_month NUMERIC(12,2) := 0;

  v_ranks JSONB;
  v_awards JSONB;
  v_next_rank JSONB;
BEGIN
  v_aff_id := public.organo_verify_affiliate_session(p_affiliate_token);
  IF v_aff_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada';
  END IF;

  SELECT * INTO v_aff FROM public.affiliates WHERE id = v_aff_id;
  SELECT * INTO v_settings FROM public.organo_mlm_settings WHERE id = 1;

  -- PIX salvo em user_settings
  SELECT us.pix_key INTO v_pix_key
  FROM public.user_profiles up
  INNER JOIN public.user_settings us ON us.user_id = up.id
  WHERE up.mocha_user_id = 'affiliate_' || v_aff_id::TEXT
  LIMIT 1;

  -- Indicações diretas (referred_by_id!)
  SELECT COUNT(*) INTO v_direct_referrals
  FROM public.affiliates
  WHERE referred_by_id = v_aff_id AND is_active = true;

  -- Ativação do mês atual
  SELECT products_purchased_count, is_active INTO v_act
  FROM public.organo_monthly_activations
  WHERE affiliate_id = v_aff_id AND reference_month = v_curr_month;

  -- Saldos detalhados do ledger
  SELECT
    COALESCE(SUM(CASE WHEN entry_type = 'referral_bonus' AND status = 'available' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN entry_type IN ('network_commission', 'self_purchase_bonus') AND status = 'available' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status = 'blocked' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status = 'pending_release' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN entry_type = 'network_commission' AND status <> 'forfeited' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN entry_type = 'self_purchase_bonus' AND status <> 'forfeited' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN entry_type = 'career_product_bonus' AND status = 'available' THEN amount ELSE 0 END), 0)
  INTO v_ref_earned, v_monthly_avail_earned, v_blocked, v_pending_release, v_network_total, v_self_total, v_career_bonus
  FROM public.organo_wallet_ledger
  WHERE affiliate_id = v_aff_id;

  -- Saques (pendentes + aprovados + pagos descontam do saldo disponível da respectiva carteira)
  SELECT
    COALESCE(SUM(CASE WHEN wallet_source = 'referral' AND status IN ('pending', 'approved', 'paid') THEN amount_requested ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN wallet_source = 'monthly' AND status IN ('pending', 'approved', 'paid') THEN amount_requested ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status = 'pending' THEN amount_requested ELSE 0 END), 0)
  INTO v_ref_withdrawn, v_monthly_withdrawn, v_pending_withdrawals
  FROM public.organo_withdrawals
  WHERE affiliate_id = v_aff_id;

  -- Pontos gerados no mês atual
  SELECT COALESCE(SUM(points), 0) INTO v_points_this_month
  FROM public.organo_points_ledger
  WHERE affiliate_id = v_aff_id AND reference_month = v_curr_month AND status <> 'forfeited';

  -- Plano de Carreira e Conquistas
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.rank_level ASC), '[]'::jsonb)
  INTO v_ranks
  FROM public.organo_career_ranks r
  WHERE r.is_active = true;

  SELECT COALESCE(jsonb_agg(to_jsonb(aw) ORDER BY aw.rank_level ASC), '[]'::jsonb)
  INTO v_awards
  FROM public.organo_affiliate_rank_awards aw
  WHERE aw.affiliate_id = v_aff_id;

  SELECT to_jsonb(r) INTO v_next_rank
  FROM public.organo_career_ranks r
  WHERE r.is_active = true AND r.min_points > COALESCE(v_aff.total_points, 0)
  ORDER BY r.min_points ASC
  LIMIT 1;

  RETURN jsonb_build_object(
    'affiliate', jsonb_build_object(
      'id', v_aff.id,
      'full_name', v_aff.full_name,
      'email', v_aff.email,
      'cpf', v_aff.cpf,
      'phone', v_aff.phone,
      'referral_code', v_aff.referral_code,
      'total_points', COALESCE(v_aff.total_points, 0),
      'current_star_rank', COALESCE(v_aff.current_star_rank, 0),
      'direct_referrals', v_direct_referrals,
      'pix_key', v_pix_key,
      'created_at', v_aff.created_at
    ),
    'activation', jsonb_build_object(
      'reference_month', v_curr_month,
      'is_active_this_month', COALESCE(v_act.is_active, false),
      'products_purchased', COALESCE(v_act.products_purchased_count, 0),
      'min_required', v_settings.min_monthly_products_for_activation
    ),
    'wallet', jsonb_build_object(
      'referral_available', GREATEST(0, v_ref_earned - v_ref_withdrawn),
      'monthly_available', GREATEST(0, v_monthly_avail_earned - v_monthly_withdrawn),
      'total_available', GREATEST(0, v_ref_earned - v_ref_withdrawn) + GREATEST(0, v_monthly_avail_earned - v_monthly_withdrawn),
      'blocked_balance', v_blocked,
      'pending_release_balance', v_pending_release,
      'career_product_bonus_balance', v_career_bonus,
      'total_referral_earned', v_ref_earned,
      'total_network_earned', v_network_total,
      'total_self_bonus_earned', v_self_total,
      'pending_withdrawals', v_pending_withdrawals
    ),
    'points', jsonb_build_object(
      'total_accumulated', COALESCE(v_aff.total_points, 0),
      'this_month', v_points_this_month
    ),
    'career', jsonb_build_object(
      'current_star_rank', COALESCE(v_aff.current_star_rank, 0),
      'next_rank', v_next_rank,
      'ranks', v_ranks,
      'awards', v_awards
    ),
    'rules', jsonb_build_object(
      'referral_withdrawal_daily', v_settings.referral_withdrawal_daily,
      'monthly_withdrawal_day_start', v_settings.monthly_withdrawal_day_start,
      'monthly_withdrawal_day_end', v_settings.monthly_withdrawal_day_end,
      'min_withdrawal_amount', v_settings.min_withdrawal_amount,
      'withdrawal_fee_percentage', v_settings.withdrawal_fee_percentage,
      'matrix_depth', v_settings.matrix_depth
    )
  );
END;
$$;

-- 6. RPC: EXTRATO DETALHADO (Com produto, comprador e nível de origem!)
CREATE OR REPLACE FUNCTION public.organo_get_wallet_statement(
  p_affiliate_token TEXT,
  p_entry_type TEXT DEFAULT 'all',
  p_limit INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_aff_id INTEGER;
  v_result JSONB;
BEGIN
  v_aff_id := public.organo_verify_affiliate_session(p_affiliate_token);
  IF v_aff_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', w.id,
      'entry_type', w.entry_type,
      'amount', w.amount,
      'status', w.status,
      'source_order_id', w.source_order_id,
      'source_product_name', w.source_product_name,
      'source_level', w.source_level,
      'source_affiliate_name', sa.full_name,
      'reference_month', w.reference_month,
      'description', w.description,
      'released_at', w.released_at,
      'created_at', w.created_at
    ) ORDER BY w.created_at DESC
  ), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT * FROM public.organo_wallet_ledger
    WHERE affiliate_id = v_aff_id
      AND (p_entry_type IS NULL OR p_entry_type = 'all' OR entry_type = p_entry_type)
    ORDER BY created_at DESC
    LIMIT LEAST(500, GREATEST(1, COALESCE(p_limit, 100)))
  ) w
  LEFT JOIN public.affiliates sa ON sa.id = w.source_affiliate_id;

  RETURN v_result;
END;
$$;

-- 7. RPC ATÔMICA: SOLICITAR SAQUE (Indicação Diário vs Mensal Dias 05-10)
CREATE OR REPLACE FUNCTION public.organo_request_withdrawal(
  p_affiliate_token TEXT,
  p_wallet_source TEXT,
  p_amount NUMERIC,
  p_pix_key TEXT DEFAULT NULL,
  p_day_override INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_aff_id INTEGER;
  v_settings public.organo_mlm_settings;
  v_dash JSONB;
  v_available NUMERIC(12,2);
  v_pix TEXT;
  v_day INTEGER;
  v_fee NUMERIC(12,2);
  v_net NUMERIC(12,2);
  v_row public.organo_withdrawals;
BEGIN
  v_aff_id := public.organo_verify_affiliate_session(p_affiliate_token);
  IF v_aff_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada';
  END IF;

  IF p_wallet_source NOT IN ('referral', 'monthly') THEN
    RAISE EXCEPTION 'Carteira inválida (use referral ou monthly)';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Informe um valor válido para saque';
  END IF;

  SELECT * INTO v_settings FROM public.organo_mlm_settings WHERE id = 1;
  IF p_amount < v_settings.min_withdrawal_amount THEN
    RAISE EXCEPTION 'Valor mínimo para saque é R$ %', v_settings.min_withdrawal_amount;
  END IF;

  -- Validar janela de saque conforme configuração dinâmica do Admin
  v_day := COALESCE(p_day_override, EXTRACT(DAY FROM NOW())::INTEGER);
  IF p_wallet_source = 'referral' THEN
    IF NOT v_settings.referral_withdrawal_daily AND (v_day < v_settings.monthly_withdrawal_day_start OR v_day > v_settings.monthly_withdrawal_day_end) THEN
      RAISE EXCEPTION 'Saques permitidos apenas entre os dias % e % de cada mês', v_settings.monthly_withdrawal_day_start, v_settings.monthly_withdrawal_day_end;
    END IF;
  ELSE
    IF v_day < v_settings.monthly_withdrawal_day_start OR v_day > v_settings.monthly_withdrawal_day_end THEN
      RAISE EXCEPTION 'Saques de ganhos mensais (rede/compra própria) são permitidos entre os dias % e % de cada mês', v_settings.monthly_withdrawal_day_start, v_settings.monthly_withdrawal_day_end;
    END IF;
  END IF;

  v_dash := public.organo_get_participant_dashboard(p_affiliate_token);
  v_pix := NULLIF(TRIM(COALESCE(p_pix_key, v_dash->'affiliate'->>'pix_key', '')), '');
  IF v_pix IS NULL THEN
    RAISE EXCEPTION 'Configure sua chave PIX no Perfil antes de solicitar saque';
  END IF;

  v_available := CASE
    WHEN p_wallet_source = 'referral' THEN (v_dash->'wallet'->>'referral_available')::NUMERIC
    ELSE (v_dash->'wallet'->>'monthly_available')::NUMERIC
  END;

  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Saldo insuficiente nesta carteira. Disponível: R$ %', v_available;
  END IF;

  v_fee := ROUND((p_amount * v_settings.withdrawal_fee_percentage) / 100.0, 2);
  v_net := GREATEST(0, p_amount - v_fee);

  INSERT INTO public.organo_withdrawals (
    affiliate_id, wallet_source, amount_requested, fee_amount, net_amount,
    pix_key, status, created_at, updated_at
  ) VALUES (
    v_aff_id, p_wallet_source, p_amount, v_fee, v_net,
    v_pix, 'pending', NOW(), NOW()
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

-- 8. RPC: LISTAR MEUS SAQUES
CREATE OR REPLACE FUNCTION public.organo_list_my_withdrawals(p_affiliate_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_aff_id INTEGER;
  v_result JSONB;
BEGIN
  v_aff_id := public.organo_verify_affiliate_session(p_affiliate_token);
  IF v_aff_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(w) ORDER BY w.created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM public.organo_withdrawals w
  WHERE w.affiliate_id = v_aff_id;

  RETURN v_result;
END;
$$;

-- 9. RPCs ADMIN: GESTÃO DE SAQUES E PREMIAÇÕES 7 ESTRELAS
CREATE OR REPLACE FUNCTION public.organo_admin_list_withdrawals(
  p_session_token TEXT,
  p_status TEXT DEFAULT 'all'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_result JSONB;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  SELECT COALESCE(jsonb_agg(
    to_jsonb(w) || jsonb_build_object(
      'full_name', a.full_name,
      'email', a.email,
      'cpf', a.cpf
    ) ORDER BY w.created_at DESC
  ), '[]'::jsonb)
  INTO v_result
  FROM public.organo_withdrawals w
  INNER JOIN public.affiliates a ON a.id = w.affiliate_id
  WHERE (p_status IS NULL OR p_status = 'all' OR w.status = p_status);

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.organo_admin_process_withdrawal(
  p_session_token TEXT,
  p_withdrawal_id BIGINT,
  p_new_status TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_row public.organo_withdrawals;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  IF p_new_status NOT IN ('approved', 'paid', 'rejected') THEN
    RAISE EXCEPTION 'Status de saque inválido';
  END IF;

  UPDATE public.organo_withdrawals
  SET
    status = p_new_status,
    admin_notes = COALESCE(NULLIF(TRIM(p_notes), ''), admin_notes),
    processed_by_admin_id = v_admin_id,
    processed_at = NOW(),
    updated_at = NOW()
  WHERE id = p_withdrawal_id
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Solicitação de saque não encontrada';
  END IF;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (v_admin_id, 'PROCESS_ORGANO_WITHDRAWAL', 'organo_withdrawals', v_row.id, to_jsonb(v_row), NOW());

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.organo_admin_list_awards(
  p_session_token TEXT,
  p_status TEXT DEFAULT 'all'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_result JSONB;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  SELECT COALESCE(jsonb_agg(
    to_jsonb(aw) || jsonb_build_object(
      'full_name', a.full_name,
      'email', a.email,
      'phone', a.phone,
      'referral_code', a.referral_code,
      'total_points', a.total_points
    ) ORDER BY aw.achieved_at DESC
  ), '[]'::jsonb)
  INTO v_result
  FROM public.organo_affiliate_rank_awards aw
  INNER JOIN public.affiliates a ON a.id = aw.affiliate_id
  WHERE (p_status IS NULL OR p_status = 'all' OR aw.delivery_status = p_status);

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.organo_admin_mark_award_delivered(
  p_session_token TEXT,
  p_award_id BIGINT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_row public.organo_affiliate_rank_awards;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  UPDATE public.organo_affiliate_rank_awards
  SET
    delivery_status = 'delivered',
    delivered_at = NOW(),
    delivery_notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    delivered_by_admin_id = v_admin_id
  WHERE id = p_award_id
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Premiação não encontrada';
  END IF;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (v_admin_id, 'DELIVER_CAREER_AWARD', 'organo_affiliate_rank_awards', v_row.id, to_jsonb(v_row), NOW());

  RETURN to_jsonb(v_row);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_sync_affiliate_career(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.organo_get_participant_dashboard(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_get_wallet_statement(TEXT, TEXT, INTEGER) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_request_withdrawal(TEXT, TEXT, NUMERIC, TEXT, INTEGER) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_list_my_withdrawals(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_list_withdrawals(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_process_withdrawal(TEXT, BIGINT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_list_awards(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_mark_award_delivered(TEXT, BIGINT, TEXT) TO anon, authenticated, service_role;
