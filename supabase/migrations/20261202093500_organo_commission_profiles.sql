-- ============================================================================
-- ORGANO CONECTA — Grupos / Perfis de Comissão Personalizados por Produto
-- Permite ao Admin criar grupos de comissão (Valor Fixo R$ ou Percentual %)
-- com tabela própria por nível (1º ao Nº) e vincular cada produto a um grupo
-- (ou deixar na Regra Padrão Global do Site).
-- ============================================================================

-- 1. Tabela de Grupos / Perfis de Comissão
CREATE TABLE IF NOT EXISTS public.organo_commission_profiles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  commission_mode TEXT NOT NULL DEFAULT 'percentage' CHECK (commission_mode IN ('fixed_per_unit', 'percentage')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Níveis de cada Grupo de Comissão
CREATE TABLE IF NOT EXISTS public.organo_commission_profile_levels (
  id BIGSERIAL PRIMARY KEY,
  profile_id BIGINT NOT NULL REFERENCES public.organo_commission_profiles(id) ON DELETE CASCADE,
  level INTEGER NOT NULL CHECK (level >= 1 AND level <= 20),
  fixed_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (fixed_amount >= 0),
  reference_percentage NUMERIC(7,4) NOT NULL DEFAULT 0.0000 CHECK (reference_percentage >= 0 AND reference_percentage <= 100),
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE(profile_id, level)
);

CREATE INDEX IF NOT EXISTS idx_organo_comm_profile_levels_profile
  ON public.organo_commission_profile_levels(profile_id, level);

-- 3. Vínculo opcional do produto ao Grupo de Comissão (NULL = usa Regra Padrão Global)
ALTER TABLE public.organo_products
  ADD COLUMN IF NOT EXISTS commission_profile_id BIGINT REFERENCES public.organo_commission_profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_organo_products_comm_profile
  ON public.organo_products(commission_profile_id);

-- RLS
ALTER TABLE public.organo_commission_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_commission_profile_levels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS organo_comm_profiles_read_all ON public.organo_commission_profiles;
CREATE POLICY organo_comm_profiles_read_all ON public.organo_commission_profiles
  FOR SELECT USING (true);

DROP POLICY IF EXISTS organo_comm_profile_levels_read_all ON public.organo_commission_profile_levels;
CREATE POLICY organo_comm_profile_levels_read_all ON public.organo_commission_profile_levels
  FOR SELECT USING (true);

-- 4. RPC ADMIN: LISTAR GRUPOS DE COMISSÃO (com níveis e contagem de produtos)
CREATE OR REPLACE FUNCTION public.organo_admin_list_commission_profiles(
  p_session_token TEXT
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

  SELECT COALESCE(jsonb_agg(row_obj ORDER BY row_obj->>'name' ASC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      to_jsonb(p) || jsonb_build_object(
        'products_count', (SELECT COUNT(*)::INTEGER FROM public.organo_products pr WHERE pr.commission_profile_id = p.id),
        'levels', COALESCE(
          (
            SELECT jsonb_agg(to_jsonb(l) ORDER BY l.level ASC)
            FROM public.organo_commission_profile_levels l
            WHERE l.profile_id = p.id
          ),
          '[]'::jsonb
        )
      ) AS row_obj
    FROM public.organo_commission_profiles p
  ) sub;

  RETURN v_result;
END;
$$;

-- 5. RPC ADMIN: CRIAR / EDITAR GRUPO DE COMISSÃO + SEUS NÍVEIS ATOMICAMENTE
CREATE OR REPLACE FUNCTION public.organo_admin_save_commission_profile(
  p_session_token TEXT,
  p_profile JSONB,
  p_levels JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_id BIGINT;
  v_name TEXT;
  v_mode TEXT;
  v_row public.organo_commission_profiles;
  v_lvl JSONB;
  v_levels_out JSONB;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  v_id := NULLIF(p_profile->>'id', '')::BIGINT;
  v_name := TRIM(COALESCE(p_profile->>'name', ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'Nome do grupo de comissão é obrigatório';
  END IF;

  v_mode := COALESCE(NULLIF(TRIM(p_profile->>'commission_mode'), ''), 'percentage');
  IF v_mode NOT IN ('fixed_per_unit', 'percentage') THEN
    RAISE EXCEPTION 'Modo de comissão inválido (use fixed_per_unit ou percentage)';
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.organo_commission_profiles (
      name, description, commission_mode, is_active, created_at, updated_at
    ) VALUES (
      v_name,
      NULLIF(TRIM(COALESCE(p_profile->>'description', '')), ''),
      v_mode,
      COALESCE((p_profile->>'is_active')::BOOLEAN, true),
      NOW(), NOW()
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.organo_commission_profiles
    SET
      name = v_name,
      description = NULLIF(TRIM(COALESCE(p_profile->>'description', '')), ''),
      commission_mode = v_mode,
      is_active = COALESCE((p_profile->>'is_active')::BOOLEAN, is_active),
      updated_at = NOW()
    WHERE id = v_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'Grupo de comissão não encontrado';
    END IF;
  END IF;

  -- Substituir níveis do grupo atomicamente
  DELETE FROM public.organo_commission_profile_levels WHERE profile_id = v_row.id;

  IF p_levels IS NOT NULL AND jsonb_typeof(p_levels) = 'array' THEN
    FOR v_lvl IN SELECT * FROM jsonb_array_elements(p_levels)
    LOOP
      INSERT INTO public.organo_commission_profile_levels (
        profile_id, level, fixed_amount, reference_percentage, is_active
      ) VALUES (
        v_row.id,
        GREATEST(1, LEAST(20, COALESCE((v_lvl->>'level')::INTEGER, 1))),
        GREATEST(0, COALESCE((v_lvl->>'fixed_amount')::NUMERIC, 0)),
        GREATEST(0, LEAST(100, COALESCE((v_lvl->>'reference_percentage')::NUMERIC, 0))),
        COALESCE((v_lvl->>'is_active')::BOOLEAN, true)
      );
    END LOOP;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.level ASC), '[]'::jsonb)
  INTO v_levels_out
  FROM public.organo_commission_profile_levels l
  WHERE l.profile_id = v_row.id;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (
    v_admin_id,
    CASE WHEN v_id IS NULL THEN 'CREATE_COMMISSION_PROFILE' ELSE 'UPDATE_COMMISSION_PROFILE' END,
    'organo_commission_profiles',
    v_row.id,
    to_jsonb(v_row) || jsonb_build_object('levels', v_levels_out),
    NOW()
  );

  RETURN to_jsonb(v_row) || jsonb_build_object(
    'products_count', (SELECT COUNT(*)::INTEGER FROM public.organo_products pr WHERE pr.commission_profile_id = v_row.id),
    'levels', v_levels_out
  );
END;
$$;

-- 6. RPC ADMIN: EXCLUIR GRUPO DE COMISSÃO (produtos voltam para Regra Padrão Global)
CREATE OR REPLACE FUNCTION public.organo_admin_delete_commission_profile(
  p_session_token TEXT,
  p_profile_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  DELETE FROM public.organo_commission_profiles WHERE id = p_profile_id;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, created_at)
  VALUES (v_admin_id, 'DELETE_COMMISSION_PROFILE', 'organo_commission_profiles', p_profile_id, NOW());

  RETURN jsonb_build_object('deleted', true, 'id', p_profile_id);
END;
$$;

-- 7. ATUALIZAR organo_admin_save_product PARA PERSISTIR commission_profile_id
CREATE OR REPLACE FUNCTION public.organo_admin_save_product(
  p_session_token TEXT,
  p_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_id BIGINT;
  v_name TEXT;
  v_slug TEXT;
  v_base_slug TEXT;
  v_suffix INTEGER := 1;
  v_comm_profile_id BIGINT;
  v_row public.organo_products;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  v_id := NULLIF(p_data->>'id', '')::BIGINT;
  v_name := TRIM(COALESCE(p_data->>'name', ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'Nome do produto é obrigatório';
  END IF;

  v_comm_profile_id := NULLIF(TRIM(COALESCE(p_data->>'commission_profile_id', '')), '')::BIGINT;

  v_base_slug := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NULLIF(p_data->>'slug', ''), v_name)), '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := TRIM(BOTH '-' FROM v_base_slug);
  IF v_base_slug = '' THEN
    v_base_slug := 'produto-' || EXTRACT(EPOCH FROM NOW())::BIGINT;
  END IF;

  v_slug := v_base_slug;
  WHILE EXISTS (
    SELECT 1 FROM public.organo_products
    WHERE slug = v_slug AND (v_id IS NULL OR id <> v_id)
  ) LOOP
    v_suffix := v_suffix + 1;
    v_slug := v_base_slug || '-' || v_suffix;
  END LOOP;

  IF v_id IS NULL THEN
    INSERT INTO public.organo_products (
      category_id, commission_profile_id, name, slug, sku, short_description, description,
      main_image_url, gallery_urls,
      retail_price, compare_at_price, member_price, installments_count,
      stock_quantity, weight_grams, width_cm, height_cm, length_cm,
      is_active, is_featured, is_launch, is_bestseller,
      is_starter_kit_eligible, commission_enabled, display_order,
      created_at, updated_at
    ) VALUES (
      NULLIF(p_data->>'category_id', '')::BIGINT,
      v_comm_profile_id,
      v_name,
      v_slug,
      NULLIF(TRIM(COALESCE(p_data->>'sku', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'short_description', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'description', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'main_image_url', '')), ''),
      COALESCE(p_data->'gallery_urls', '[]'::jsonb),
      GREATEST(0, COALESCE((p_data->>'retail_price')::NUMERIC, 0)),
      CASE WHEN NULLIF(p_data->>'compare_at_price', '') IS NULL THEN NULL ELSE GREATEST(0, (p_data->>'compare_at_price')::NUMERIC) END,
      GREATEST(0, COALESCE((p_data->>'member_price')::NUMERIC, 65)),
      GREATEST(1, LEAST(24, COALESCE((p_data->>'installments_count')::INTEGER, 9))),
      GREATEST(0, COALESCE((p_data->>'stock_quantity')::INTEGER, 0)),
      GREATEST(0, COALESCE((p_data->>'weight_grams')::INTEGER, 500)),
      COALESCE((p_data->>'width_cm')::NUMERIC, 10),
      COALESCE((p_data->>'height_cm')::NUMERIC, 20),
      COALESCE((p_data->>'length_cm')::NUMERIC, 10),
      COALESCE((p_data->>'is_active')::BOOLEAN, true),
      COALESCE((p_data->>'is_featured')::BOOLEAN, false),
      COALESCE((p_data->>'is_launch')::BOOLEAN, false),
      COALESCE((p_data->>'is_bestseller')::BOOLEAN, false),
      COALESCE((p_data->>'is_starter_kit_eligible')::BOOLEAN, true),
      COALESCE((p_data->>'commission_enabled')::BOOLEAN, true),
      COALESCE((p_data->>'display_order')::INTEGER, 0),
      NOW(),
      NOW()
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.organo_products
    SET
      category_id = NULLIF(p_data->>'category_id', '')::BIGINT,
      commission_profile_id = v_comm_profile_id,
      name = v_name,
      slug = v_slug,
      sku = NULLIF(TRIM(COALESCE(p_data->>'sku', '')), ''),
      short_description = NULLIF(TRIM(COALESCE(p_data->>'short_description', '')), ''),
      description = NULLIF(TRIM(COALESCE(p_data->>'description', '')), ''),
      main_image_url = NULLIF(TRIM(COALESCE(p_data->>'main_image_url', '')), ''),
      gallery_urls = COALESCE(p_data->'gallery_urls', gallery_urls),
      retail_price = GREATEST(0, COALESCE((p_data->>'retail_price')::NUMERIC, retail_price)),
      compare_at_price = CASE WHEN NULLIF(p_data->>'compare_at_price', '') IS NULL THEN NULL ELSE GREATEST(0, (p_data->>'compare_at_price')::NUMERIC) END,
      member_price = GREATEST(0, COALESCE((p_data->>'member_price')::NUMERIC, member_price)),
      installments_count = GREATEST(1, LEAST(24, COALESCE((p_data->>'installments_count')::INTEGER, installments_count))),
      stock_quantity = GREATEST(0, COALESCE((p_data->>'stock_quantity')::INTEGER, stock_quantity)),
      weight_grams = GREATEST(0, COALESCE((p_data->>'weight_grams')::INTEGER, weight_grams)),
      width_cm = COALESCE((p_data->>'width_cm')::NUMERIC, width_cm),
      height_cm = COALESCE((p_data->>'height_cm')::NUMERIC, height_cm),
      length_cm = COALESCE((p_data->>'length_cm')::NUMERIC, length_cm),
      is_active = COALESCE((p_data->>'is_active')::BOOLEAN, is_active),
      is_featured = COALESCE((p_data->>'is_featured')::BOOLEAN, is_featured),
      is_launch = COALESCE((p_data->>'is_launch')::BOOLEAN, is_launch),
      is_bestseller = COALESCE((p_data->>'is_bestseller')::BOOLEAN, is_bestseller),
      is_starter_kit_eligible = COALESCE((p_data->>'is_starter_kit_eligible')::BOOLEAN, is_starter_kit_eligible),
      commission_enabled = COALESCE((p_data->>'commission_enabled')::BOOLEAN, commission_enabled),
      display_order = COALESCE((p_data->>'display_order')::INTEGER, display_order),
      updated_at = NOW()
    WHERE id = v_id
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (
    v_admin_id,
    CASE WHEN v_id IS NULL THEN 'CREATE_ORGANO_PRODUCT' ELSE 'UPDATE_ORGANO_PRODUCT' END,
    'organo_products',
    v_row.id,
    to_jsonb(v_row),
    NOW()
  );

  RETURN to_jsonb(v_row);
END;
$$;

-- 8. ATUALIZAR organo_process_paid_order:
--    Usa o Grupo de Comissão do produto quando houver (commission_profile_id ativo),
--    ou a Regra Padrão Global do Site quando NULL.
CREATE OR REPLACE FUNCTION public.organo_process_paid_order(
  p_order_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_order public.organo_orders;
  v_settings public.organo_mlm_settings;
  v_aff public.affiliates;
  v_placement RECORD;
  v_ref_month TEXT;
  v_ref_bonus NUMERIC(12,2);
  v_item RECORD;
  v_lvl RECORD;
  v_curr_upline INTEGER;
  v_recipient INTEGER;
  v_comm_amount NUMERIC(12,2);
  v_points_amount NUMERIC(12,2);
  v_wallet_id BIGINT;
  v_entries_created INTEGER := 0;
  v_total_distributed NUMERIC(12,2) := 0;
  v_total_units_bought INTEGER := 0;
  v_prod_profile_id BIGINT;
  v_profile public.organo_commission_profiles;
  v_effective_mode TEXT;
  v_use_profile BOOLEAN;
BEGIN
  SELECT * INTO v_order FROM public.organo_orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Pedido % não encontrado', p_order_id;
  END IF;

  IF v_order.commissions_processed THEN
    RETURN jsonb_build_object('already_processed', true, 'order_id', v_order.id);
  END IF;

  SELECT * INTO v_settings FROM public.organo_mlm_settings WHERE id = 1;
  v_ref_month := TO_CHAR(COALESCE(v_order.paid_at, NOW()), 'YYYY-MM');

  -- CASO A: KIT DE ADESÃO (ATIVAÇÃO NA MATRIZ + COMISSÃO DE INDICAÇÃO)
  IF v_order.order_type = 'registration_kit' AND v_order.affiliate_id IS NOT NULL THEN
    SELECT * INTO v_aff FROM public.affiliates WHERE id = v_order.affiliate_id FOR UPDATE;

    IF v_aff.id IS NOT NULL THEN
      IF v_aff.sponsor_id IS NULL THEN
        IF v_aff.referred_by_id IS NOT NULL THEN
          SELECT * INTO v_placement
          FROM public.organo_find_matrix_placement(
            v_aff.referred_by_id,
            v_settings.matrix_width,
            v_settings.matrix_depth
          );
          UPDATE public.affiliates
          SET
            sponsor_id = COALESCE(v_placement.target_parent_id, v_aff.referred_by_id),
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
      ELSE
        UPDATE public.affiliates
        SET is_active = true, registration_status = 'active', updated_at = NOW()
        WHERE id = v_aff.id;
      END IF;

      IF v_settings.referral_bonus_mode = 'percentage' THEN
        v_ref_bonus := ROUND((COALESCE(v_order.subtotal, v_order.total_amount) * v_settings.referral_bonus_value) / 100.0, 2);
      ELSE
        v_ref_bonus := ROUND(v_settings.referral_bonus_value, 2);
      END IF;

      IF v_aff.referred_by_id IS NOT NULL AND v_ref_bonus > 0 THEN
        INSERT INTO public.organo_wallet_ledger (
          affiliate_id, entry_type, amount, status,
          source_order_id, source_affiliate_id, source_level,
          reference_month, description, released_at, created_at, updated_at
        ) VALUES (
          v_aff.referred_by_id,
          'referral_bonus',
          v_ref_bonus,
          CASE WHEN v_settings.referral_bonus_immediate THEN 'available' ELSE 'blocked' END,
          v_order.id,
          v_aff.id,
          1,
          v_ref_month,
          'Comissão de indicação direta — Cadastro de ' || v_aff.full_name,
          CASE WHEN v_settings.referral_bonus_immediate THEN NOW() ELSE NULL END,
          NOW(), NOW()
        );
        v_entries_created := v_entries_created + 1;
        v_total_distributed := v_total_distributed + v_ref_bonus;
      END IF;
    END IF;

  -- CASO B: COMPRA DE PRODUTOS POR PARTICIPANTE (REGRA POR GRUPO OU PADRÃO GLOBAL)
  ELSIF v_order.order_type IN ('ecommerce', 'store') AND v_order.affiliate_id IS NOT NULL THEN
    SELECT * INTO v_aff FROM public.affiliates WHERE id = v_order.affiliate_id;

    IF v_aff.id IS NOT NULL THEN
      FOR v_item IN
        SELECT * FROM public.organo_order_items
        WHERE order_id = v_order.id AND commission_enabled = true
      LOOP
        v_total_units_bought := v_total_units_bought + v_item.quantity;

        -- 1. Nível 0 (somente se configurado > 0)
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
            'Bônus — ' || v_item.quantity || 'x ' || v_item.product_name,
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
              'Pontos — ' || v_item.quantity || 'x ' || v_item.product_name,
              NOW()
            );
          END IF;

          v_entries_created := v_entries_created + 1;
          v_total_distributed := v_total_distributed + v_comm_amount;
        END IF;

        -- 2. Resolver se o produto pertence a um Grupo de Comissão personalizado ativo
        v_prod_profile_id := NULL;
        v_use_profile := false;
        v_effective_mode := v_settings.commission_mode;

        IF v_item.product_id IS NOT NULL THEN
          SELECT commission_profile_id INTO v_prod_profile_id
          FROM public.organo_products
          WHERE id = v_item.product_id;

          IF v_prod_profile_id IS NOT NULL THEN
            SELECT * INTO v_profile
            FROM public.organo_commission_profiles
            WHERE id = v_prod_profile_id AND is_active = true;

            IF v_profile.id IS NOT NULL THEN
              v_use_profile := true;
              v_effective_mode := v_profile.commission_mode;
            END IF;
          END IF;
        END IF;

        -- 3. Distribuição dinâmica nos níveis 1..matrix_depth (usando Grupo ou Regra Global)
        v_curr_upline := v_aff.sponsor_id;

        FOR v_lvl IN
          SELECT level, fixed_amount, reference_percentage, is_active
          FROM (
            SELECT level, fixed_amount, reference_percentage, is_active
            FROM public.organo_commission_profile_levels
            WHERE v_use_profile = true
              AND profile_id = v_profile.id
              AND level >= 1 AND level <= v_settings.matrix_depth
            UNION ALL
            SELECT level, fixed_amount, reference_percentage, is_active
            FROM public.organo_commission_levels
            WHERE v_use_profile = false
              AND level >= 1 AND level <= v_settings.matrix_depth
          ) lvl_src
          ORDER BY level ASC
        LOOP
          IF NOT v_lvl.is_active THEN
            v_comm_amount := 0;
          ELSIF v_effective_mode = 'fixed_per_unit' THEN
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
              'Comissão ' || v_lvl.level || 'º nível'
                || CASE WHEN v_use_profile THEN ' [' || v_profile.name || ']' ELSE '' END
                || ' — ' || v_item.quantity || 'x ' || v_item.product_name || ' (' || v_aff.full_name || ')',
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

      -- 4. Atualizar Ativação Mensal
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

GRANT EXECUTE ON FUNCTION public.organo_admin_list_commission_profiles(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_save_commission_profile(TEXT, JSONB, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_delete_commission_profile(TEXT, BIGINT) TO anon, authenticated, service_role;
