-- =====================================================================
-- ORGANO CONECTA - ETAPA 6: PONTUAÇÃO 1:1, ATIVAÇÃO MENSAL E FECHAMENTO
-- 100% atômico, auditável e dinâmico via organo_mlm_settings
-- =====================================================================

-- 1. CONTROLE DE ATIVAÇÃO MENSAL POR PARTICIPANTE
CREATE TABLE IF NOT EXISTS public.organo_monthly_activations (
  id BIGSERIAL PRIMARY KEY,
  affiliate_id INTEGER NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  reference_month TEXT NOT NULL, -- YYYY-MM
  products_purchased_count INTEGER NOT NULL DEFAULT 0,
  total_spent NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  is_active BOOLEAN NOT NULL DEFAULT false,
  activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(affiliate_id, reference_month)
);

CREATE INDEX IF NOT EXISTS idx_organo_activations_month ON public.organo_monthly_activations(reference_month, is_active);

-- 2. LIVRO-RAZÃO DE PONTUAÇÃO INDIVIDUAL (1 ponto = R$ 1,00 dinâmico, cumulativo vitalício)
CREATE TABLE IF NOT EXISTS public.organo_points_ledger (
  id BIGSERIAL PRIMARY KEY,
  affiliate_id INTEGER NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  wallet_entry_id BIGINT NULL REFERENCES public.organo_wallet_ledger(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('self_purchase_bonus', 'network_commission', 'admin_adjustment')),
  points NUMERIC(12,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'forfeited')),
  source_order_id BIGINT NULL REFERENCES public.organo_orders(id) ON DELETE SET NULL,
  source_level INTEGER NULL,
  reference_month TEXT NOT NULL, -- YYYY-MM
  description TEXT,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organo_points_affiliate ON public.organo_points_ledger(affiliate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organo_points_month_status ON public.organo_points_ledger(reference_month, status);

-- 3. HISTÓRICO DE FECHAMENTOS MENSAIS
CREATE TABLE IF NOT EXISTS public.organo_monthly_closings (
  id BIGSERIAL PRIMARY KEY,
  reference_month TEXT NOT NULL UNIQUE, -- YYYY-MM
  status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'released')),
  active_affiliates_count INTEGER NOT NULL DEFAULT 0,
  inactive_affiliates_count INTEGER NOT NULL DEFAULT 0,
  total_commissions_approved NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_commissions_forfeited NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_self_bonus_approved NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_points_confirmed NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_points_forfeited NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  closed_by_admin_id BIGINT NULL REFERENCES public.admin_users(id) ON DELETE SET NULL,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  released_by_admin_id BIGINT NULL REFERENCES public.admin_users(id) ON DELETE SET NULL,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.organo_monthly_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_points_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_monthly_closings ENABLE ROW LEVEL SECURITY;

-- 4. ATUALIZAR organo_process_paid_order PARA ALIMENTAR ATIVAÇÃO MENSAL + PONTOS AUTOMATICAMENTE!
CREATE OR REPLACE FUNCTION public.organo_process_paid_order(p_order_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_order public.organo_orders;
  v_settings public.organo_mlm_settings;
  v_aff public.affiliates;
  v_placement RECORD;
  v_ref_bonus NUMERIC(10,2);
  v_ref_month TEXT;
  v_item RECORD;
  v_lvl RECORD;
  v_curr_upline INTEGER;
  v_recipient INTEGER;
  v_comm_amount NUMERIC(10,2);
  v_points_amount NUMERIC(12,2);
  v_wallet_id BIGINT;
  v_entries_created INTEGER := 0;
  v_total_distributed NUMERIC(12,2) := 0;
  v_total_units_bought INTEGER := 0;
  v_new_count INTEGER;
BEGIN
  SELECT * INTO v_order FROM public.organo_orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Pedido não encontrado';
  END IF;

  IF v_order.commissions_processed THEN
    RETURN jsonb_build_object('already_processed', true, 'order_id', p_order_id);
  END IF;

  SELECT * INTO v_settings FROM public.organo_mlm_settings WHERE id = 1;
  v_ref_month := TO_CHAR(COALESCE(v_order.paid_at, NOW()), 'YYYY-MM');

  -- CASO A: PEDIDO DE ADESÃO (R$ 200 + 2 PRODUTOS -> R$ 80 IMEDIATO)
  IF v_order.order_type = 'registration_kit' AND v_order.affiliate_id IS NOT NULL THEN
    SELECT * INTO v_aff FROM public.affiliates WHERE id = v_order.affiliate_id FOR UPDATE;

    IF v_aff.sponsor_id IS NULL AND v_aff.referred_by_id IS NOT NULL THEN
      SELECT * INTO v_placement
      FROM public.organo_find_matrix_placement(v_aff.referred_by_id, v_settings.matrix_width, 15);

      UPDATE public.affiliates
      SET
        sponsor_id = v_placement.target_parent_id,
        position_slot = v_placement.target_slot,
        is_active = true,
        registration_status = 'active',
        updated_at = NOW()
      WHERE id = v_aff.id;
    ELSE
      UPDATE public.affiliates
      SET is_active = true, registration_status = 'active', updated_at = NOW()
      WHERE id = v_aff.id;
    END IF;

    IF v_aff.referred_by_id IS NOT NULL THEN
      IF v_settings.referral_bonus_mode = 'percentage' THEN
        v_ref_bonus := ROUND((v_order.total_amount * v_settings.referral_bonus_value) / 100.0, 2);
      ELSE
        v_ref_bonus := ROUND(v_settings.referral_bonus_value, 2);
      END IF;

      IF v_ref_bonus > 0 THEN
        INSERT INTO public.organo_wallet_ledger (
          affiliate_id, entry_type, amount, status,
          source_order_id, source_affiliate_id, source_level,
          reference_month, description,
          released_at, created_at, updated_at
        ) VALUES (
          v_aff.referred_by_id,
          'referral_bonus',
          v_ref_bonus,
          CASE WHEN v_settings.referral_bonus_immediate THEN 'available' ELSE 'blocked' END,
          v_order.id,
          v_aff.id,
          0,
          v_ref_month,
          'Comissão de indicação direta — Cadastro de ' || v_aff.full_name,
          CASE WHEN v_settings.referral_bonus_immediate THEN NOW() ELSE NULL END,
          NOW(), NOW()
        );
        v_entries_created := v_entries_created + 1;
        v_total_distributed := v_total_distributed + v_ref_bonus;
      END IF;
    END IF;

  -- CASO B: COMPRA DE PRODUTOS POR PARTICIPANTE (ATIVAÇÃO + NÍVEL 0 + N NÍVEIS + PONTOS)
  ELSIF v_order.order_type = 'ecommerce' AND v_order.affiliate_id IS NOT NULL THEN
    SELECT * INTO v_aff FROM public.affiliates WHERE id = v_order.affiliate_id;

    IF v_aff.id IS NOT NULL THEN
      FOR v_item IN
        SELECT * FROM public.organo_order_items
        WHERE order_id = v_order.id AND commission_enabled = true
      LOOP
        v_total_units_bought := v_total_units_bought + v_item.quantity;

        -- 1. Nível 0 — Benefício da Compra Própria
        IF v_settings.self_purchase_bonus_value > 0 THEN
          v_comm_amount := ROUND(v_settings.self_purchase_bonus_value * v_item.quantity, 2);
          INSERT INTO public.organo_wallet_ledger (
            affiliate_id, entry_type, amount, status,
            source_order_id, source_product_id, source_product_name,
            source_affiliate_id, source_level, reference_month, description,
            created_at, updated_at
          ) VALUES (
            v_aff.id, 'self_purchase_bonus', v_comm_amount, 'blocked',
            v_order.id, v_item.product_id, v_item.product_name,
            v_aff.id, 0, v_ref_month,
            'Benefício de compra própria (Nível 0) — ' || v_item.quantity || 'x ' || v_item.product_name,
            NOW(), NOW()
          )
          RETURNING id INTO v_wallet_id;

          v_points_amount := ROUND(v_comm_amount * v_settings.points_per_real, 2);
          IF v_points_amount > 0 THEN
            INSERT INTO public.organo_points_ledger (
              affiliate_id, wallet_entry_id, source_type, points, status,
              source_order_id, source_level, reference_month, description, created_at
            ) VALUES (
              v_aff.id, v_wallet_id, 'self_purchase_bonus', v_points_amount, 'pending',
              v_order.id, 0, v_ref_month,
              'Pontos compra própria (Nível 0) — ' || v_item.quantity || 'x ' || v_item.product_name,
              NOW()
            );
          END IF;

          v_entries_created := v_entries_created + 1;
          v_total_distributed := v_total_distributed + v_comm_amount;
        END IF;

        -- 2. Distribuição dinâmica nos níveis 1..matrix_depth + pontos correspondentes
        v_curr_upline := v_aff.sponsor_id;

        FOR v_lvl IN
          SELECT level, fixed_amount, reference_percentage, is_active
          FROM public.organo_commission_levels
          WHERE level >= 1 AND level <= v_settings.matrix_depth
          ORDER BY level ASC
        LOOP
          IF NOT v_lvl.is_active THEN
            v_comm_amount := 0;
          ELSIF v_settings.commission_mode = 'fixed_per_unit' THEN
            v_comm_amount := ROUND(v_lvl.fixed_amount * v_item.quantity, 2);
          ELSE
            v_comm_amount := ROUND((v_item.line_total * v_lvl.reference_percentage) / 100.0, 2);
          END IF;

          v_recipient := v_curr_upline;
          IF v_lvl.level = v_settings.matrix_depth AND v_settings.last_level_to_network_head THEN
            IF v_settings.last_level_always_network_head OR v_recipient IS NULL THEN
              v_recipient := v_settings.network_head_affiliate_id;
            END IF;
          END IF;

          IF v_comm_amount > 0 AND v_recipient IS NOT NULL THEN
            INSERT INTO public.organo_wallet_ledger (
              affiliate_id, entry_type, amount, status,
              source_order_id, source_product_id, source_product_name,
              source_affiliate_id, source_level, reference_month, description,
              created_at, updated_at
            ) VALUES (
              v_recipient, 'network_commission', v_comm_amount, 'blocked',
              v_order.id, v_item.product_id, v_item.product_name,
              v_aff.id, v_lvl.level, v_ref_month,
              'Comissão ' || v_lvl.level || 'º nível — ' || v_item.quantity || 'x ' || v_item.product_name || ' (' || v_aff.full_name || ')',
              NOW(), NOW()
            )
            RETURNING id INTO v_wallet_id;

            v_points_amount := ROUND(v_comm_amount * v_settings.points_per_real, 2);
            IF v_points_amount > 0 THEN
              INSERT INTO public.organo_points_ledger (
                affiliate_id, wallet_entry_id, source_type, points, status,
                source_order_id, source_level, reference_month, description, created_at
              ) VALUES (
                v_recipient, v_wallet_id, 'network_commission', v_points_amount, 'pending',
                v_order.id, v_lvl.level, v_ref_month,
                'Pontos ' || v_lvl.level || 'º nível — ' || v_item.quantity || 'x ' || v_item.product_name,
                NOW()
              );
            END IF;

            v_entries_created := v_entries_created + 1;
            v_total_distributed := v_total_distributed + v_comm_amount;
          END IF;

          IF v_curr_upline IS NOT NULL THEN
            SELECT sponsor_id INTO v_curr_upline FROM public.affiliates WHERE id = v_curr_upline;
          END IF;
        END LOOP;
      END LOOP;

      -- 3. Atualizar Ativação Mensal do comprador
      IF v_total_units_bought > 0 THEN
        INSERT INTO public.organo_monthly_activations (
          affiliate_id, reference_month, products_purchased_count, total_spent,
          is_active, activated_at, created_at, updated_at
        ) VALUES (
          v_aff.id, v_ref_month, v_total_units_bought, v_order.subtotal,
          (v_total_units_bought >= v_settings.min_monthly_products_for_activation),
          CASE WHEN v_total_units_bought >= v_settings.min_monthly_products_for_activation THEN NOW() ELSE NULL END,
          NOW(), NOW()
        )
        ON CONFLICT (affiliate_id, reference_month) DO UPDATE SET
          products_purchased_count = public.organo_monthly_activations.products_purchased_count + EXCLUDED.products_purchased_count,
          total_spent = public.organo_monthly_activations.total_spent + EXCLUDED.total_spent,
          is_active = (public.organo_monthly_activations.products_purchased_count + EXCLUDED.products_purchased_count) >= v_settings.min_monthly_products_for_activation,
          activated_at = COALESCE(
            public.organo_monthly_activations.activated_at,
            CASE WHEN (public.organo_monthly_activations.products_purchased_count + EXCLUDED.products_purchased_count) >= v_settings.min_monthly_products_for_activation THEN NOW() ELSE NULL END
          ),
          updated_at = NOW();
      END IF;
    END IF;
  END IF;

  UPDATE public.organo_orders
  SET commissions_processed = true, updated_at = NOW()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_type', v_order.order_type,
    'entries_created', v_entries_created,
    'total_distributed', v_total_distributed
  );
END;
$$;

-- 5. RPC ADMIN: PRÉVIA DO FECHAMENTO MENSAL (Simulação em tempo real sem alterar dados)
CREATE OR REPLACE FUNCTION public.organo_preview_monthly_closing(
  p_session_token TEXT,
  p_reference_month TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_existing public.organo_monthly_closings;
  v_active_count INTEGER := 0;
  v_inactive_count INTEGER := 0;
  v_comm_approved NUMERIC(12,2) := 0;
  v_comm_forfeited NUMERIC(12,2) := 0;
  v_self_approved NUMERIC(12,2) := 0;
  v_pts_confirmed NUMERIC(12,2) := 0;
  v_pts_forfeited NUMERIC(12,2) := 0;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  SELECT * INTO v_existing FROM public.organo_monthly_closings WHERE reference_month = p_reference_month;

  SELECT COUNT(*) INTO v_active_count
  FROM public.organo_monthly_activations
  WHERE reference_month = p_reference_month AND is_active = true;

  SELECT COUNT(*) INTO v_inactive_count
  FROM public.affiliates a
  WHERE a.is_active = true
    AND NOT EXISTS (
      SELECT 1 FROM public.organo_monthly_activations m
      WHERE m.affiliate_id = a.id AND m.reference_month = p_reference_month AND m.is_active = true
    );

  SELECT COALESCE(SUM(w.amount), 0) INTO v_self_approved
  FROM public.organo_wallet_ledger w
  WHERE w.reference_month = p_reference_month
    AND w.entry_type = 'self_purchase_bonus'
    AND w.status = 'blocked';

  SELECT
    COALESCE(SUM(CASE WHEN COALESCE(m.is_active, false) THEN w.amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN NOT COALESCE(m.is_active, false) THEN w.amount ELSE 0 END), 0)
  INTO v_comm_approved, v_comm_forfeited
  FROM public.organo_wallet_ledger w
  LEFT JOIN public.organo_monthly_activations m
    ON m.affiliate_id = w.affiliate_id AND m.reference_month = w.reference_month
  WHERE w.reference_month = p_reference_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked';

  SELECT
    COALESCE(SUM(CASE WHEN p.source_type = 'self_purchase_bonus' OR COALESCE(m.is_active, false) THEN p.points ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.source_type = 'network_commission' AND NOT COALESCE(m.is_active, false) THEN p.points ELSE 0 END), 0)
  INTO v_pts_confirmed, v_pts_forfeited
  FROM public.organo_points_ledger p
  LEFT JOIN public.organo_monthly_activations m
    ON m.affiliate_id = p.affiliate_id AND m.reference_month = p.reference_month
  WHERE p.reference_month = p_reference_month
    AND p.status = 'pending';

  RETURN jsonb_build_object(
    'reference_month', p_reference_month,
    'already_closed', v_existing.id IS NOT NULL,
    'closing_record', CASE WHEN v_existing.id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
    'active_affiliates_count', v_active_count,
    'inactive_affiliates_count', v_inactive_count,
    'total_self_bonus_approved', v_self_approved,
    'total_commissions_approved', v_comm_approved,
    'total_commissions_forfeited', v_comm_forfeited,
    'total_points_confirmed', v_pts_confirmed,
    'total_points_forfeited', v_pts_forfeited
  );
END;
$$;

-- 6. RPC ATÔMICA ADMIN: EXECUTAR FECHAMENTO MENSAL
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

  -- 1. Benefício de compra própria -> pending_release
  UPDATE public.organo_wallet_ledger
  SET status = 'pending_release', updated_at = NOW()
  WHERE reference_month = p_reference_month
    AND entry_type = 'self_purchase_bonus'
    AND status = 'blocked';

  -- 2. Comissões de rede de participantes ATIVOS -> pending_release
  UPDATE public.organo_wallet_ledger w
  SET status = 'pending_release', updated_at = NOW()
  FROM public.organo_monthly_activations m
  WHERE w.affiliate_id = m.affiliate_id
    AND w.reference_month = m.reference_month
    AND m.is_active = true
    AND w.reference_month = p_reference_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked';

  -- 3. Comissões de rede de participantes INATIVOS -> forfeited (perdidos, sem repasse!)
  UPDATE public.organo_wallet_ledger w
  SET status = 'forfeited', updated_at = NOW()
  WHERE w.reference_month = p_reference_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked';

  -- 4. Pontos de compra própria e de rede de ATIVOS -> confirmed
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

  -- 5. Pontos de rede de INATIVOS -> forfeited
  UPDATE public.organo_points_ledger
  SET status = 'forfeited'
  WHERE reference_month = p_reference_month
    AND status = 'pending';

  -- 6. Consolidar pontos confirmados no acumulado vitalício (affiliates.total_points — NUNCA ZERA!)
  FOR v_rec IN
    SELECT affiliate_id, SUM(points) AS pts
    FROM public.organo_points_ledger
    WHERE reference_month = p_reference_month AND status = 'confirmed'
    GROUP BY affiliate_id
  LOOP
    UPDATE public.affiliates
    SET total_points = total_points + v_rec.pts, updated_at = NOW()
    WHERE id = v_rec.affiliate_id;
  END LOOP;

  -- 7. Registrar fechamento mensal para histórico e auditoria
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

-- 7. RPC ATÔMICA ADMIN: LIBERAR SALDOS PENDENTES DO MÊS (DIAS 05 A 10)
CREATE OR REPLACE FUNCTION public.organo_release_monthly_balances(
  p_session_token TEXT,
  p_reference_month TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_closing public.organo_monthly_closings;
  v_released_count INTEGER;
  v_released_total NUMERIC(12,2);
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  SELECT * INTO v_closing FROM public.organo_monthly_closings WHERE reference_month = p_reference_month FOR UPDATE;
  IF v_closing.id IS NULL THEN
    RAISE EXCEPTION 'Execute o fechamento mensal de % antes de liberar os saldos', p_reference_month;
  END IF;
  IF v_closing.status = 'released' THEN
    RAISE EXCEPTION 'Os saldos de % já foram liberados anteriormente', p_reference_month;
  END IF;

  SELECT COUNT(*), COALESCE(SUM(amount), 0)
  INTO v_released_count, v_released_total
  FROM public.organo_wallet_ledger
  WHERE reference_month = p_reference_month AND status = 'pending_release';

  UPDATE public.organo_wallet_ledger
  SET status = 'available', released_at = NOW(), updated_at = NOW()
  WHERE reference_month = p_reference_month AND status = 'pending_release';

  UPDATE public.organo_monthly_closings
  SET status = 'released', released_by_admin_id = v_admin_id, released_at = NOW()
  WHERE id = v_closing.id
  RETURNING * INTO v_closing;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (v_admin_id, 'RELEASE_MONTHLY_BALANCES', 'organo_monthly_closings', v_closing.id, to_jsonb(v_closing), NOW());

  RETURN jsonb_build_object(
    'closing', to_jsonb(v_closing),
    'released_entries', v_released_count,
    'released_total', v_released_total
  );
END;
$$;

-- 8. RPC ADMIN: LISTAR HISTÓRICO DE FECHAMENTOS MENSAIS
CREATE OR REPLACE FUNCTION public.organo_admin_list_closings(p_session_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_result JSONB;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.reference_month DESC), '[]'::jsonb)
  INTO v_result
  FROM public.organo_monthly_closings c;
  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_preview_monthly_closing(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_run_monthly_closing(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_release_monthly_balances(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_list_closings(TEXT) TO anon, authenticated, service_role;
