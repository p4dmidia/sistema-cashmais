-- =====================================================================
-- ORGANO CONECTA - ETAPA 1.2: REGRAS DINÂMICAS DE NEGÓCIO (FONTE ÚNICA)
-- Seguro para rodar múltiplas vezes (100% idempotente, não altera dados CashMais)
-- =====================================================================

-- 1. CONFIGURAÇÕES GLOBAIS DO MOTOR ORGANO CONECTA (Singleton id = 1)
CREATE TABLE IF NOT EXISTS public.organo_mlm_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_name TEXT NOT NULL DEFAULT 'Organo Conecta',
  whatsapp_number TEXT NOT NULL DEFAULT '',
  support_email TEXT NOT NULL DEFAULT '',

  -- Adesão e Indicação Direta
  registration_fee NUMERIC(10,2) NOT NULL DEFAULT 200.00 CHECK (registration_fee >= 0),
  registration_products_count INTEGER NOT NULL DEFAULT 2 CHECK (registration_products_count >= 0),
  referral_bonus_mode TEXT NOT NULL DEFAULT 'percentage' CHECK (referral_bonus_mode IN ('percentage', 'fixed')),
  referral_bonus_value NUMERIC(10,2) NOT NULL DEFAULT 40.00 CHECK (referral_bonus_value >= 0),
  referral_bonus_immediate BOOLEAN NOT NULL DEFAULT true,
  referral_withdrawal_daily BOOLEAN NOT NULL DEFAULT true,

  -- Matriz e Distribuição de Produtos
  matrix_depth INTEGER NOT NULL DEFAULT 10 CHECK (matrix_depth >= 1 AND matrix_depth <= 20),
  matrix_width INTEGER NOT NULL DEFAULT 3 CHECK (matrix_width >= 0 AND matrix_width <= 10),
  commission_mode TEXT NOT NULL DEFAULT 'fixed_per_unit' CHECK (commission_mode IN ('fixed_per_unit', 'percentage')),
  default_member_product_price NUMERIC(10,2) NOT NULL DEFAULT 65.00 CHECK (default_member_product_price >= 0),
  self_purchase_bonus_value NUMERIC(10,2) NOT NULL DEFAULT 6.00 CHECK (self_purchase_bonus_value >= 0),
  last_level_to_network_head BOOLEAN NOT NULL DEFAULT true,
  last_level_always_network_head BOOLEAN NOT NULL DEFAULT false,
  network_head_affiliate_id INTEGER NULL REFERENCES public.affiliates(id) ON DELETE SET NULL,

  -- Pontuação, Ativação Mensal e Calendário de Saques
  points_per_real NUMERIC(10,4) NOT NULL DEFAULT 1.0000 CHECK (points_per_real >= 0),
  min_monthly_products_for_activation INTEGER NOT NULL DEFAULT 1 CHECK (min_monthly_products_for_activation >= 0),
  monthly_release_day_start INTEGER NOT NULL DEFAULT 5 CHECK (monthly_release_day_start BETWEEN 1 AND 31),
  monthly_release_day_end INTEGER NOT NULL DEFAULT 10 CHECK (monthly_release_day_end BETWEEN 1 AND 31),
  monthly_withdrawal_day_start INTEGER NOT NULL DEFAULT 5 CHECK (monthly_withdrawal_day_start BETWEEN 1 AND 31),
  monthly_withdrawal_day_end INTEGER NOT NULL DEFAULT 10 CHECK (monthly_withdrawal_day_end BETWEEN 1 AND 31),
  min_withdrawal_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (min_withdrawal_amount >= 0),
  withdrawal_fee_percentage NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (withdrawal_fee_percentage >= 0 AND withdrawal_fee_percentage <= 100),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed padrão conforme especificação ORGANO CONECTA.txt
INSERT INTO public.organo_mlm_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 2. COMISSÕES POR NÍVEL DA MATRIZ (Permite configurar 1..20 níveis e valor 0 para não pagar)
CREATE TABLE IF NOT EXISTS public.organo_commission_levels (
  level INTEGER PRIMARY KEY CHECK (level >= 1 AND level <= 20),
  fixed_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (fixed_amount >= 0),
  reference_percentage NUMERIC(6,2) NOT NULL DEFAULT 0.00 CHECK (reference_percentage >= 0 AND reference_percentage <= 100),
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed padrão exato da especificação (Total = R$ 25,00 / 42,32%)
INSERT INTO public.organo_commission_levels (level, fixed_amount, reference_percentage, is_active) VALUES
  (1,  5.00, 8.47, true),
  (2,  4.00, 6.77, true),
  (3,  3.50, 5.93, true),
  (4,  3.00, 5.08, true),
  (5,  2.50, 4.23, true),
  (6,  2.00, 3.38, true),
  (7,  1.50, 2.54, true),
  (8,  1.30, 2.20, true),
  (9,  1.20, 2.03, true),
  (10, 1.00, 1.69, true)
ON CONFLICT (level) DO NOTHING;

-- 3. PLANO DE CARREIRA (7 ESTRELAS CONFIGURÁVEIS)
CREATE TABLE IF NOT EXISTS public.organo_career_ranks (
  rank_level INTEGER PRIMARY KEY CHECK (rank_level >= 1 AND rank_level <= 20),
  name TEXT NOT NULL,
  min_points NUMERIC(12,2) NOT NULL CHECK (min_points >= 0),
  reward_type TEXT NOT NULL CHECK (reward_type IN ('product_bonus', 'physical_prize')),
  reward_value NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (reward_value >= 0),
  reward_description TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed padrão exato das 7 Estrelas
INSERT INTO public.organo_career_ranks (rank_level, name, min_points, reward_type, reward_value, reward_description, is_active) VALUES
  (1, '1ª Estrela', 1000,   'product_bonus',  500.00,  'R$ 500,00 em bônus para comprar produtos', true),
  (2, '2ª Estrela', 5000,   'product_bonus',  1500.00, 'R$ 1.500,00 em bônus para comprar produtos', true),
  (3, '3ª Estrela', 10000,  'product_bonus',  3000.00, 'R$ 3.000,00 em bônus para comprar produtos', true),
  (4, '4ª Estrela', 20000,  'physical_prize', 0.00,    '1 notebook novo', true),
  (5, '5ª Estrela', 50000,  'physical_prize', 0.00,    '1 iPhone novo do ano', true),
  (6, '6ª Estrela', 70000,  'physical_prize', 0.00,    '1 moto zero quilômetro', true),
  (7, '7ª Estrela', 100000, 'physical_prize', 0.00,    '1 Toyota Corolla zero quilômetro', true)
ON CONFLICT (rank_level) DO NOTHING;

-- 4. RLS (Leitura pública segura das regras vigentes; escrita bloqueada diretamente e feita só via RPC autenticada de Admin)
ALTER TABLE public.organo_mlm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_commission_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_career_ranks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "organo_mlm_settings_public_read" ON public.organo_mlm_settings;
CREATE POLICY "organo_mlm_settings_public_read" ON public.organo_mlm_settings
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "organo_commission_levels_public_read" ON public.organo_commission_levels;
CREATE POLICY "organo_commission_levels_public_read" ON public.organo_commission_levels
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "organo_career_ranks_public_read" ON public.organo_career_ranks;
CREATE POLICY "organo_career_ranks_public_read" ON public.organo_career_ranks
  FOR SELECT USING (true);

-- 5. FUNÇÃO AUXILIAR DE VALIDAÇÃO DE SESSÃO ADMIN
CREATE OR REPLACE FUNCTION public.organo_verify_admin_session(p_session_token TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
BEGIN
  IF p_session_token IS NULL OR LENGTH(TRIM(p_session_token)) = 0 THEN
    RAISE EXCEPTION 'Sessão administrativa ausente';
  END IF;

  SELECT s.admin_user_id INTO v_admin_id
  FROM public.admin_sessions s
  INNER JOIN public.admin_users u ON u.id = s.admin_user_id
  WHERE s.session_token = p_session_token
    AND s.expires_at > NOW()
    AND u.is_active = true
  LIMIT 1;

  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Sessão administrativa inválida ou expirada';
  END IF;

  RETURN v_admin_id;
END;
$$;

-- 6. RPC: LEITURA COMPLETA DAS REGRAS VIGENTES (Usada por todo o sistema)
CREATE OR REPLACE FUNCTION public.organo_get_mlm_config()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_settings JSONB;
  v_levels JSONB;
  v_ranks JSONB;
  v_network_head JSONB;
  v_head_id INTEGER;
BEGIN
  SELECT to_jsonb(s) INTO v_settings
  FROM public.organo_mlm_settings s
  WHERE s.id = 1;

  v_head_id := (v_settings->>'network_head_affiliate_id')::INTEGER;
  IF v_head_id IS NOT NULL THEN
    SELECT jsonb_build_object('id', a.id, 'full_name', a.full_name, 'email', a.email, 'referral_code', a.referral_code)
    INTO v_network_head
    FROM public.affiliates a
    WHERE a.id = v_head_id;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.level ASC), '[]'::jsonb)
  INTO v_levels
  FROM public.organo_commission_levels l;

  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.rank_level ASC), '[]'::jsonb)
  INTO v_ranks
  FROM public.organo_career_ranks r;

  RETURN jsonb_build_object(
    'settings', v_settings,
    'levels', v_levels,
    'career_ranks', v_ranks,
    'network_head', v_network_head
  );
END;
$$;

-- 7. RPC: BUSCAR AFILIADOS PARA SELETOR DO CABEÇA DE REDE (Admin autenticado)
CREATE OR REPLACE FUNCTION public.organo_admin_search_affiliates(p_session_token TEXT, p_query TEXT DEFAULT '')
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
    jsonb_build_object(
      'id', a.id,
      'full_name', a.full_name,
      'email', a.email,
      'referral_code', a.referral_code,
      'is_active', a.is_active
    ) ORDER BY a.id ASC
  ), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT id, full_name, email, referral_code, is_active
    FROM public.affiliates
    WHERE (
      p_query IS NULL OR TRIM(p_query) = ''
      OR full_name ILIKE '%' || TRIM(p_query) || '%'
      OR email ILIKE '%' || TRIM(p_query) || '%'
      OR referral_code ILIKE '%' || TRIM(p_query) || '%'
      OR CAST(id AS TEXT) = TRIM(p_query)
    )
    ORDER BY id ASC
    LIMIT 30
  ) a;

  RETURN v_result;
END;
$$;

-- 8. RPC: SALVAR TODAS AS REGRAS ATOMICAMENTE + AUDITORIA (Admin autenticado)
CREATE OR REPLACE FUNCTION public.organo_save_mlm_config(
  p_session_token TEXT,
  p_settings JSONB,
  p_levels JSONB,
  p_career_ranks JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_old_snapshot JSONB;
  v_new_depth INTEGER;
  v_item JSONB;
BEGIN
  -- 1. Autenticação obrigatória de Admin
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  -- 2. Snapshot anterior para auditoria
  v_old_snapshot := public.organo_get_mlm_config();

  -- 3. Validações de integridade
  v_new_depth := COALESCE((p_settings->>'matrix_depth')::INTEGER, 10);
  IF v_new_depth < 1 OR v_new_depth > 20 THEN
    RAISE EXCEPTION 'A profundidade da matriz deve estar entre 1 e 20 níveis';
  END IF;

  -- 4. Atualizar configurações globais
  UPDATE public.organo_mlm_settings
  SET
    site_name = COALESCE(NULLIF(TRIM(p_settings->>'site_name'), ''), site_name),
    whatsapp_number = COALESCE(p_settings->>'whatsapp_number', whatsapp_number),
    support_email = COALESCE(p_settings->>'support_email', support_email),
    registration_fee = COALESCE((p_settings->>'registration_fee')::NUMERIC, registration_fee),
    registration_products_count = COALESCE((p_settings->>'registration_products_count')::INTEGER, registration_products_count),
    referral_bonus_mode = COALESCE(p_settings->>'referral_bonus_mode', referral_bonus_mode),
    referral_bonus_value = COALESCE((p_settings->>'referral_bonus_value')::NUMERIC, referral_bonus_value),
    referral_bonus_immediate = COALESCE((p_settings->>'referral_bonus_immediate')::BOOLEAN, referral_bonus_immediate),
    referral_withdrawal_daily = COALESCE((p_settings->>'referral_withdrawal_daily')::BOOLEAN, referral_withdrawal_daily),
    matrix_depth = v_new_depth,
    matrix_width = COALESCE((p_settings->>'matrix_width')::INTEGER, matrix_width),
    commission_mode = COALESCE(p_settings->>'commission_mode', commission_mode),
    default_member_product_price = COALESCE((p_settings->>'default_member_product_price')::NUMERIC, default_member_product_price),
    self_purchase_bonus_value = COALESCE((p_settings->>'self_purchase_bonus_value')::NUMERIC, self_purchase_bonus_value),
    last_level_to_network_head = COALESCE((p_settings->>'last_level_to_network_head')::BOOLEAN, last_level_to_network_head),
    last_level_always_network_head = COALESCE((p_settings->>'last_level_always_network_head')::BOOLEAN, last_level_always_network_head),
    network_head_affiliate_id = CASE
      WHEN p_settings ? 'network_head_affiliate_id' AND NULLIF(p_settings->>'network_head_affiliate_id', '') IS NOT NULL
      THEN (p_settings->>'network_head_affiliate_id')::INTEGER
      WHEN p_settings ? 'network_head_affiliate_id'
      THEN NULL
      ELSE network_head_affiliate_id
    END,
    points_per_real = COALESCE((p_settings->>'points_per_real')::NUMERIC, points_per_real),
    min_monthly_products_for_activation = COALESCE((p_settings->>'min_monthly_products_for_activation')::INTEGER, min_monthly_products_for_activation),
    monthly_release_day_start = COALESCE((p_settings->>'monthly_release_day_start')::INTEGER, monthly_release_day_start),
    monthly_release_day_end = COALESCE((p_settings->>'monthly_release_day_end')::INTEGER, monthly_release_day_end),
    monthly_withdrawal_day_start = COALESCE((p_settings->>'monthly_withdrawal_day_start')::INTEGER, monthly_withdrawal_day_start),
    monthly_withdrawal_day_end = COALESCE((p_settings->>'monthly_withdrawal_day_end')::INTEGER, monthly_withdrawal_day_end),
    min_withdrawal_amount = COALESCE((p_settings->>'min_withdrawal_amount')::NUMERIC, min_withdrawal_amount),
    withdrawal_fee_percentage = COALESCE((p_settings->>'withdrawal_fee_percentage')::NUMERIC, withdrawal_fee_percentage),
    updated_at = NOW()
  WHERE id = 1;

  -- 5. Atualizar níveis de comissão (permite valor 0 para não pagar)
  IF p_levels IS NOT NULL AND jsonb_typeof(p_levels) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_levels) LOOP
      INSERT INTO public.organo_commission_levels (level, fixed_amount, reference_percentage, is_active, updated_at)
      VALUES (
        (v_item->>'level')::INTEGER,
        GREATEST(0, COALESCE((v_item->>'fixed_amount')::NUMERIC, 0)),
        GREATEST(0, COALESCE((v_item->>'reference_percentage')::NUMERIC, 0)),
        COALESCE((v_item->>'is_active')::BOOLEAN, true) AND ((v_item->>'level')::INTEGER <= v_new_depth),
        NOW()
      )
      ON CONFLICT (level) DO UPDATE SET
        fixed_amount = EXCLUDED.fixed_amount,
        reference_percentage = EXCLUDED.reference_percentage,
        is_active = EXCLUDED.is_active,
        updated_at = NOW();
    END LOOP;

    -- Desativar níveis acima da profundidade escolhida
    UPDATE public.organo_commission_levels
    SET is_active = false, updated_at = NOW()
    WHERE level > v_new_depth;
  END IF;

  -- 6. Atualizar Plano de Carreira (7 Estrelas ou N graduações)
  IF p_career_ranks IS NOT NULL AND jsonb_typeof(p_career_ranks) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_career_ranks) LOOP
      INSERT INTO public.organo_career_ranks (rank_level, name, min_points, reward_type, reward_value, reward_description, is_active, updated_at)
      VALUES (
        (v_item->>'rank_level')::INTEGER,
        COALESCE(NULLIF(TRIM(v_item->>'name'), ''), (v_item->>'rank_level') || 'ª Estrela'),
        GREATEST(0, COALESCE((v_item->>'min_points')::NUMERIC, 0)),
        COALESCE(v_item->>'reward_type', 'product_bonus'),
        GREATEST(0, COALESCE((v_item->>'reward_value')::NUMERIC, 0)),
        COALESCE(v_item->>'reward_description', ''),
        COALESCE((v_item->>'is_active')::BOOLEAN, true),
        NOW()
      )
      ON CONFLICT (rank_level) DO UPDATE SET
        name = EXCLUDED.name,
        min_points = EXCLUDED.min_points,
        reward_type = EXCLUDED.reward_type,
        reward_value = EXCLUDED.reward_value,
        reward_description = EXCLUDED.reward_description,
        is_active = EXCLUDED.is_active,
        updated_at = NOW();
    END LOOP;
  END IF;

  -- 7. Registrar log de auditoria administrativa
  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, old_data, new_data, created_at)
  VALUES (
    v_admin_id,
    'UPDATE_ORGANO_MLM_CONFIG',
    'organo_mlm_settings',
    1,
    v_old_snapshot,
    public.organo_get_mlm_config(),
    NOW()
  );

  RETURN public.organo_get_mlm_config();
END;
$$;

-- Permissões de execução das RPCs
GRANT EXECUTE ON FUNCTION public.organo_get_mlm_config() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_search_affiliates(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_save_mlm_config(TEXT, JSONB, JSONB, JSONB) TO anon, authenticated, service_role;
