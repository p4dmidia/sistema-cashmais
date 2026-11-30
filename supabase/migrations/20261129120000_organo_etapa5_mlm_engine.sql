-- =====================================================================
-- ORGANO CONECTA - ETAPA 5: ADESÃO R$200 + MOTOR DE COMISSÕES 10 NÍVEIS
-- 100% dinâmico (lê organo_mlm_settings e organo_commission_levels)
-- Preserva 100% da Matriz Ternária + Escolha de Perna (leg_preference)
-- =====================================================================

-- 1. EVOLUÇÃO SEGURA DA TABELA affiliates (aditivo, não quebra nada do CashMais)
ALTER TABLE public.affiliates
  ADD COLUMN IF NOT EXISTS referred_by_id INTEGER NULL REFERENCES public.affiliates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS registration_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS registration_order_id BIGINT NULL REFERENCES public.organo_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS total_points NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS current_star_rank INTEGER NOT NULL DEFAULT 0;

-- Backfill seguro: para afiliados antigos sem referred_by_id, assume sponsor_id atual
UPDATE public.affiliates
SET referred_by_id = sponsor_id
WHERE referred_by_id IS NULL AND sponsor_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_affiliates_referred_by ON public.affiliates(referred_by_id);
CREATE INDEX IF NOT EXISTS idx_affiliates_reg_status ON public.affiliates(registration_status);

-- 2. LIVRO-RAZÃO FINANCEIRO IMUTÁVEL (WALLET LEDGER)
-- Separa perfeitamente Tipo 1 (Indicação), Tipo 2 (Rede 10 níveis), Tipo 3 (Compra Própria), Carreira e Saques
CREATE TABLE IF NOT EXISTS public.organo_wallet_ledger (
  id BIGSERIAL PRIMARY KEY,
  affiliate_id INTEGER NOT NULL REFERENCES public.affiliates(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'referral_bonus',
    'network_commission',
    'self_purchase_bonus',
    'career_product_bonus',
    'withdrawal',
    'withdrawal_refund',
    'inactivity_forfeiture',
    'admin_adjustment'
  )),
  amount NUMERIC(12,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'blocked' CHECK (status IN (
    'available',
    'blocked',
    'pending_release',
    'released',
    'forfeited',
    'paid'
  )),
  source_order_id BIGINT NULL REFERENCES public.organo_orders(id) ON DELETE SET NULL,
  source_product_id BIGINT NULL REFERENCES public.organo_products(id) ON DELETE SET NULL,
  source_product_name TEXT,
  source_affiliate_id INTEGER NULL REFERENCES public.affiliates(id) ON DELETE SET NULL,
  source_level INTEGER NULL,
  reference_month TEXT NOT NULL, -- formato YYYY-MM
  description TEXT,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organo_wallet_affiliate ON public.organo_wallet_ledger(affiliate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organo_wallet_month_status ON public.organo_wallet_ledger(reference_month, status, entry_type);
CREATE INDEX IF NOT EXISTS idx_organo_wallet_order ON public.organo_wallet_ledger(source_order_id);

ALTER TABLE public.organo_wallet_ledger ENABLE ROW LEVEL SECURITY;

-- 3. HELPER: BUSCAR PREFERÊNCIA DE PERNA DO PATROCINADOR (preserva escolha do escritório!)
CREATE OR REPLACE FUNCTION public.organo_get_leg_preference(p_affiliate_id INTEGER)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_raw TEXT;
BEGIN
  SELECT us.leg_preference INTO v_raw
  FROM public.user_profiles up
  INNER JOIN public.user_settings us ON us.user_id = up.id
  WHERE up.mocha_user_id = 'affiliate_' || p_affiliate_id::TEXT
  LIMIT 1;

  v_raw := LOWER(TRIM(COALESCE(v_raw, 'automatic')));
  IF v_raw IN ('left', 'esquerda', '0') THEN RETURN 'left'; END IF;
  IF v_raw IN ('center', 'centro', '1') THEN RETURN 'center'; END IF;
  IF v_raw IN ('right', 'direita', '2') THEN RETURN 'right'; END IF;
  RETURN 'automatic';
END;
$$;

-- 4. HELPER: ENCONTRAR POSIÇÃO NA MATRIZ TERNÁRIA RESPEITANDO A PERNA ESCOLHIDA (BFS ou Perna Fixa)
CREATE OR REPLACE FUNCTION public.organo_find_matrix_placement(
  p_root_sponsor_id INTEGER,
  p_matrix_width INTEGER DEFAULT 3,
  p_max_depth INTEGER DEFAULT 15
)
RETURNS TABLE(target_parent_id INTEGER, target_slot SMALLINT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_pref TEXT;
  v_slot_idx SMALLINT;
  v_curr_id INTEGER;
  v_child_id INTEGER;
  v_depth INTEGER := 0;
  v_queue INTEGER[];
  v_next_queue INTEGER[];
  v_slot SMALLINT;
  v_occupied BOOLEAN;
  v_node INTEGER;
BEGIN
  IF p_root_sponsor_id IS NULL THEN
    RETURN QUERY SELECT NULL::INTEGER, NULL::SMALLINT;
    RETURN;
  END IF;

  -- Unilevel aberto (largura 0): fica diretamente abaixo do indicador
  IF COALESCE(p_matrix_width, 3) <= 0 THEN
    RETURN QUERY SELECT p_root_sponsor_id, NULL::SMALLINT;
    RETURN;
  END IF;

  v_pref := public.organo_get_leg_preference(p_root_sponsor_id);

  -- Modo perna fixa (Esquerda=0, Centro=1, Direita=2)
  IF v_pref IN ('left', 'center', 'right') THEN
    v_slot_idx := CASE v_pref WHEN 'left' THEN 0 WHEN 'center' THEN 1 ELSE 2 END;
    IF v_slot_idx >= p_matrix_width THEN
      v_slot_idx := p_matrix_width - 1;
    END IF;

    v_curr_id := p_root_sponsor_id;
    v_depth := 0;
    WHILE v_depth <= p_max_depth LOOP
      SELECT a.id INTO v_child_id
      FROM public.affiliates a
      WHERE a.sponsor_id = v_curr_id
        AND a.position_slot = v_slot_idx
        AND a.is_active = true
      ORDER BY a.created_at ASC
      LIMIT 1;

      IF v_child_id IS NULL THEN
        RETURN QUERY SELECT v_curr_id, v_slot_idx;
        RETURN;
      END IF;

      v_curr_id := v_child_id;
      v_depth := v_depth + 1;
    END LOOP;
  END IF;

  -- Modo automático (BFS por nível preenchendo slots 0..matrix_width-1)
  v_queue := ARRAY[p_root_sponsor_id];
  v_depth := 0;
  WHILE array_length(v_queue, 1) > 0 AND v_depth <= p_max_depth LOOP
    v_next_queue := ARRAY[]::INTEGER[];
    FOREACH v_node IN ARRAY v_queue LOOP
      FOR v_slot IN 0..(p_matrix_width - 1) LOOP
        SELECT a.id INTO v_child_id
        FROM public.affiliates a
        WHERE a.sponsor_id = v_node
          AND a.position_slot = v_slot
          AND a.is_active = true
        LIMIT 1;

        IF v_child_id IS NULL THEN
          RETURN QUERY SELECT v_node, v_slot;
          RETURN;
        ELSE
          v_next_queue := array_append(v_next_queue, v_child_id);
        END IF;
      END LOOP;
    END LOOP;
    v_queue := v_next_queue;
    v_depth := v_depth + 1;
  END LOOP;

  RETURN QUERY SELECT p_root_sponsor_id, 0::SMALLINT;
END;
$$;

-- 5. RPC PÚBLICA: VALIDAR CÓDIGO DE INDICAÇÃO EM TEMPO REAL NO CADASTRO
CREATE OR REPLACE FUNCTION public.organo_resolve_referrer(p_referral_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_aff RECORD;
BEGIN
  IF p_referral_code IS NULL OR TRIM(p_referral_code) = '' THEN
    RETURN NULL;
  END IF;

  SELECT id, full_name, referral_code INTO v_aff
  FROM public.affiliates
  WHERE UPPER(referral_code) = UPPER(TRIM(p_referral_code))
    AND is_active = true
  LIMIT 1;

  IF v_aff.id IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_aff.id,
    'full_name', v_aff.full_name,
    'referral_code', v_aff.referral_code
  );
END;
$$;

-- 6. RPC ATÔMICA: CADASTRO DE PARTICIPANTE (R$ 200 + 2 PRODUTOS OBRIGATÓRIOS)
CREATE OR REPLACE FUNCTION public.organo_register_participant(
  p_full_name TEXT,
  p_cpf TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_password_hash TEXT,
  p_referral_code TEXT,
  p_selected_product_ids BIGINT[],
  p_shipping_address JSONB,
  p_payment_method TEXT DEFAULT 'pix'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_settings public.organo_mlm_settings;
  v_clean_cpf TEXT;
  v_clean_email TEXT;
  v_referrer_id INTEGER;
  v_new_aff_id INTEGER;
  v_new_ref_code TEXT;
  v_order_id BIGINT;
  v_order_number TEXT;
  v_pid BIGINT;
  v_prod RECORD;
  v_selected_count INTEGER;
  v_unit_share NUMERIC(10,2);
BEGIN
  SELECT * INTO v_settings FROM public.organo_mlm_settings WHERE id = 1;

  v_clean_cpf := REGEXP_REPLACE(COALESCE(p_cpf, ''), '\D', '', 'g');
  v_clean_email := LOWER(TRIM(COALESCE(p_email, '')));

  IF LENGTH(TRIM(COALESCE(p_full_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Nome completo é obrigatório';
  END IF;
  IF LENGTH(v_clean_cpf) <> 11 THEN
    RAISE EXCEPTION 'CPF inválido';
  END IF;
  IF v_clean_email = '' OR POSITION('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'E-mail inválido';
  END IF;

  IF EXISTS (SELECT 1 FROM public.affiliates WHERE cpf = v_clean_cpf) THEN
    RAISE EXCEPTION 'CPF já cadastrado na plataforma';
  END IF;
  IF EXISTS (SELECT 1 FROM public.affiliates WHERE LOWER(email) = v_clean_email) THEN
    RAISE EXCEPTION 'E-mail já cadastrado na plataforma';
  END IF;

  -- Validar quantidade obrigatória de produtos do kit conforme regra do Admin (padrão 2)
  v_selected_count := COALESCE(array_length(p_selected_product_ids, 1), 0);
  IF v_settings.registration_products_count > 0 AND v_selected_count <> v_settings.registration_products_count THEN
    RAISE EXCEPTION 'Escolha exatamente % produto(s) incluído(s) no cadastro', v_settings.registration_products_count;
  END IF;

  -- Resolver indicador direto (referred_by_id)
  IF p_referral_code IS NOT NULL AND TRIM(p_referral_code) <> '' THEN
    SELECT id INTO v_referrer_id
    FROM public.affiliates
    WHERE UPPER(referral_code) = UPPER(TRIM(p_referral_code)) AND is_active = true
    LIMIT 1;
    IF v_referrer_id IS NULL THEN
      RAISE EXCEPTION 'Código de indicação inválido ou inativo';
    END IF;
  ELSE
    v_referrer_id := v_settings.network_head_affiliate_id;
  END IF;

  -- Gerar código de indicação único
  LOOP
    v_new_ref_code := UPPER(SUBSTRING(MD5(RANDOM()::TEXT || CLOCK_TIMESTAMP()::TEXT), 1, 8));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.affiliates WHERE referral_code = v_new_ref_code);
  END LOOP;

  -- Criar participante como pendente de pagamento (só entra na matriz e ativa ao confirmar pagamento!)
  INSERT INTO public.affiliates (
    full_name, cpf, email, phone, password_hash,
    referred_by_id, sponsor_id, position_slot, referral_code,
    is_active, is_verified, registration_status,
    created_at, updated_at
  ) VALUES (
    TRIM(p_full_name), v_clean_cpf, v_clean_email, NULLIF(TRIM(COALESCE(p_phone, '')), ''), p_password_hash,
    v_referrer_id, NULL, NULL, v_new_ref_code,
    false, false, 'pending_payment',
    NOW(), NOW()
  )
  RETURNING id INTO v_new_aff_id;

  -- Criar pedido de adesão (R$ 200,00 dinâmico + os 2 produtos escolhidos sem custo adicional)
  v_order_number := 'CAD-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(MD5(RANDOM()::TEXT || CLOCK_TIMESTAMP()::TEXT), 1, 6));

  INSERT INTO public.organo_orders (
    order_number, order_type, affiliate_id, referred_by_code,
    customer_name, customer_email, customer_cpf, customer_phone,
    shipping_address, shipping_method, shipping_cost,
    subtotal, discount_amount, total_amount,
    payment_method, payment_provider, payment_status, status,
    created_at, updated_at
  ) VALUES (
    v_order_number, 'registration_kit', v_new_aff_id, UPPER(TRIM(COALESCE(p_referral_code, ''))),
    TRIM(p_full_name), v_clean_email, v_clean_cpf, NULLIF(TRIM(COALESCE(p_phone, '')), ''),
    COALESCE(p_shipping_address, '{}'::jsonb), 'KIT_CADASTRO', 0.00,
    v_settings.registration_fee, 0.00, v_settings.registration_fee,
    COALESCE(NULLIF(TRIM(p_payment_method), ''), 'pix'),
    'mercadopago', 'pending', 'awaiting_payment',
    NOW(), NOW()
  )
  RETURNING id INTO v_order_id;

  UPDATE public.affiliates SET registration_order_id = v_order_id WHERE id = v_new_aff_id;

  -- Registrar os produtos escolhidos no kit e baixar estoque
  IF v_selected_count > 0 THEN
    v_unit_share := ROUND(v_settings.registration_fee / v_selected_count, 2);
    FOREACH v_pid IN ARRAY p_selected_product_ids LOOP
      SELECT id, name, main_image_url, stock_quantity, is_starter_kit_eligible, is_active
      INTO v_prod
      FROM public.organo_products
      WHERE id = v_pid
      FOR UPDATE;

      IF v_prod.id IS NULL OR NOT v_prod.is_active OR NOT v_prod.is_starter_kit_eligible THEN
        RAISE EXCEPTION 'Um dos produtos selecionados não está disponível para o kit de cadastro';
      END IF;
      IF v_prod.stock_quantity < 1 THEN
        RAISE EXCEPTION 'Produto "%" sem estoque disponível', v_prod.name;
      END IF;

      INSERT INTO public.organo_order_items (
        order_id, product_id, product_name, product_image_url,
        quantity, unit_price, line_total, commission_enabled, created_at
      ) VALUES (
        v_order_id, v_prod.id, v_prod.name, v_prod.main_image_url,
        1, v_unit_share, v_unit_share, false, NOW()
      );

      UPDATE public.organo_products
      SET stock_quantity = GREATEST(0, stock_quantity - 1), updated_at = NOW()
      WHERE id = v_prod.id;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'affiliate_id', v_new_aff_id,
    'referral_code', v_new_ref_code,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_amount', v_settings.registration_fee,
    'status', 'pending_payment'
  );
END;
$$;

-- 7. MOTOR ATÔMICO CENTRAL: PROCESSAR PEDIDO PAGO (Adesão R$80 + Comissões 10 Níveis + Nível 0 R$6)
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
  v_entries_created INTEGER := 0;
  v_total_distributed NUMERIC(12,2) := 0;
BEGIN
  SELECT * INTO v_order FROM public.organo_orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Pedido não encontrado';
  END IF;

  -- Idempotência absoluta: nunca processa comissões duas vezes
  IF v_order.commissions_processed THEN
    RETURN jsonb_build_object('already_processed', true, 'order_id', p_order_id);
  END IF;

  SELECT * INTO v_settings FROM public.organo_mlm_settings WHERE id = 1;
  v_ref_month := TO_CHAR(COALESCE(v_order.paid_at, NOW()), 'YYYY-MM');

  -- =================================================================
  -- CASO A: PEDIDO DE ADESÃO (R$ 200 + 2 PRODUTOS -> R$ 80 IMEDIATO)
  -- =================================================================
  IF v_order.order_type = 'registration_kit' AND v_order.affiliate_id IS NOT NULL THEN
    SELECT * INTO v_aff FROM public.affiliates WHERE id = v_order.affiliate_id FOR UPDATE;

    -- 1. Posicionar na Matriz Ternária respeitando a perna escolhida pelo indicador direto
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

    -- 2. Creditar comissão de indicação (padrão 40% de R$200 = R$80) ao INDICADOR DIRETO (referred_by_id)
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

  -- =================================================================
  -- CASO B: COMPRA DE PRODUTOS POR PARTICIPANTE (NÍVEL 0 + N NÍVEIS)
  -- =================================================================
  ELSIF v_order.order_type = 'ecommerce' AND v_order.affiliate_id IS NOT NULL THEN
    SELECT * INTO v_aff FROM public.affiliates WHERE id = v_order.affiliate_id;

    IF v_aff.id IS NOT NULL THEN
      FOR v_item IN
        SELECT * FROM public.organo_order_items
        WHERE order_id = v_order.id AND commission_enabled = true
      LOOP
        -- 1. Nível 0 — Benefício da Compra Própria (padrão R$ 6,00 por unidade, bloqueado até mês seguinte)
        IF v_settings.self_purchase_bonus_value > 0 THEN
          v_comm_amount := ROUND(v_settings.self_purchase_bonus_value * v_item.quantity, 2);
          INSERT INTO public.organo_wallet_ledger (
            affiliate_id, entry_type, amount, status,
            source_order_id, source_product_id, source_product_name,
            source_affiliate_id, source_level, reference_month, description,
            created_at, updated_at
          ) VALUES (
            v_aff.id,
            'self_purchase_bonus',
            v_comm_amount,
            'blocked',
            v_order.id,
            v_item.product_id,
            v_item.product_name,
            v_aff.id,
            0,
            v_ref_month,
            'Benefício de compra própria (Nível 0) — ' || v_item.quantity || 'x ' || v_item.product_name,
            NOW(), NOW()
          );
          v_entries_created := v_entries_created + 1;
          v_total_distributed := v_total_distributed + v_comm_amount;
        END IF;

        -- 2. Distribuição dinâmica nos níveis 1..matrix_depth
        v_curr_upline := v_aff.sponsor_id;

        FOR v_lvl IN
          SELECT level, fixed_amount, reference_percentage, is_active
          FROM public.organo_commission_levels
          WHERE level >= 1 AND level <= v_settings.matrix_depth
          ORDER BY level ASC
        LOOP
          -- Calcular valor do nível conforme modo configurado no Admin
          IF NOT v_lvl.is_active THEN
            v_comm_amount := 0;
          ELSIF v_settings.commission_mode = 'fixed_per_unit' THEN
            v_comm_amount := ROUND(v_lvl.fixed_amount * v_item.quantity, 2);
          ELSE
            v_comm_amount := ROUND((v_item.line_total * v_lvl.reference_percentage) / 100.0, 2);
          END IF;

          -- Determinar destinatário (aplicando regra do último nível / Cabeça de Rede)
          v_recipient := v_curr_upline;
          IF v_lvl.level = v_settings.matrix_depth AND v_settings.last_level_to_network_head THEN
            IF v_settings.last_level_always_network_head OR v_recipient IS NULL THEN
              v_recipient := v_settings.network_head_affiliate_id;
            END IF;
          END IF;

          -- Só credita se valor > 0 (nível com 0 não paga!) e houver destinatário
          IF v_comm_amount > 0 AND v_recipient IS NOT NULL THEN
            INSERT INTO public.organo_wallet_ledger (
              affiliate_id, entry_type, amount, status,
              source_order_id, source_product_id, source_product_name,
              source_affiliate_id, source_level, reference_month, description,
              created_at, updated_at
            ) VALUES (
              v_recipient,
              'network_commission',
              v_comm_amount,
              'blocked',
              v_order.id,
              v_item.product_id,
              v_item.product_name,
              v_aff.id,
              v_lvl.level,
              v_ref_month,
              'Comissão ' || v_lvl.level || 'º nível — ' || v_item.quantity || 'x ' || v_item.product_name || ' (' || v_aff.full_name || ')',
              NOW(), NOW()
            );
            v_entries_created := v_entries_created + 1;
            v_total_distributed := v_total_distributed + v_comm_amount;
          END IF;

          -- Subir para o próximo nível na matriz
          IF v_curr_upline IS NOT NULL THEN
            SELECT sponsor_id INTO v_curr_upline FROM public.affiliates WHERE id = v_curr_upline;
          END IF;
        END LOOP;
      END LOOP;
    END IF;
  END IF;

  -- Marcar pedido como processado atomicamente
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

-- 8. ATUALIZAR organo_admin_update_order PARA DISPARAR O MOTOR AUTOMATICAMENTE AO APROVAR PAGAMENTO!
CREATE OR REPLACE FUNCTION public.organo_admin_update_order(
  p_session_token TEXT,
  p_order_id BIGINT,
  p_status TEXT DEFAULT NULL,
  p_payment_status TEXT DEFAULT NULL,
  p_tracking_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_row public.organo_orders;
  v_commission_result JSONB := NULL;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  UPDATE public.organo_orders
  SET
    status = COALESCE(NULLIF(TRIM(p_status), ''), status),
    payment_status = COALESCE(NULLIF(TRIM(p_payment_status), ''), payment_status),
    tracking_code = CASE WHEN p_tracking_code IS NOT NULL THEN NULLIF(TRIM(p_tracking_code), '') ELSE tracking_code END,
    paid_at = CASE
      WHEN COALESCE(NULLIF(TRIM(p_payment_status), ''), payment_status) = 'approved' AND paid_at IS NULL THEN NOW()
      ELSE paid_at
    END,
    updated_at = NOW()
  WHERE id = p_order_id
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Pedido não encontrado';
  END IF;

  -- Dispara automaticamente ativação + R$ 80 + comissões 10 níveis quando pagamento for aprovado!
  IF v_row.payment_status = 'approved' AND NOT v_row.commissions_processed THEN
    v_commission_result := public.organo_process_paid_order(v_row.id);
    SELECT * INTO v_row FROM public.organo_orders WHERE id = p_order_id;
  END IF;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (v_admin_id, 'UPDATE_ORGANO_ORDER', 'organo_orders', v_row.id, to_jsonb(v_row), NOW());

  RETURN to_jsonb(v_row) || jsonb_build_object('commission_result', v_commission_result);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_get_leg_preference(INTEGER) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_find_matrix_placement(INTEGER, INTEGER, INTEGER) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_resolve_referrer(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_register_participant(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT[], JSONB, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_process_paid_order(BIGINT) TO service_role;
