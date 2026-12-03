-- ============================================================================
-- ORGANO CONECTA — Ativação Mensal Automática na Adesão Paga (Kit R$ 200)
-- Ao confirmar o pagamento do Kit de Adesão (Mercado Pago ou aprovação manual),
-- o participante já fica ATIVO no mês da adesão em public.organo_monthly_activations.
-- Inclui também backfill retroativo para adesões já pagas.
-- ============================================================================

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
  v_kit_units INTEGER := 0;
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

  -- CASO A: KIT DE ADESÃO (ATIVAÇÃO NA MATRIZ + ATIVAÇÃO MENSAL + COMISSÃO DE INDICAÇÃO)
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

      -- Ativa automaticamente o participante no mês da adesão (pois já entrou pagando o kit)
      SELECT COALESCE(SUM(quantity), 0)::INTEGER INTO v_kit_units
      FROM public.organo_order_items
      WHERE order_id = v_order.id;

      v_kit_units := GREATEST(v_kit_units, COALESCE(v_settings.min_monthly_products_for_activation, 1), 1);

      INSERT INTO public.organo_monthly_activations (
        affiliate_id, reference_month, products_purchased_count, total_spent,
        is_active, activated_at, created_at, updated_at
      ) VALUES (
        v_aff.id, v_ref_month, v_kit_units, COALESCE(v_order.subtotal, v_order.total_amount),
        true, COALESCE(v_order.paid_at, NOW()), NOW(), NOW()
      )
      ON CONFLICT (affiliate_id, reference_month) DO UPDATE SET
        products_purchased_count = GREATEST(
          public.organo_monthly_activations.products_purchased_count,
          EXCLUDED.products_purchased_count
        ),
        total_spent = public.organo_monthly_activations.total_spent + EXCLUDED.total_spent,
        is_active = true,
        activated_at = COALESCE(public.organo_monthly_activations.activated_at, EXCLUDED.activated_at),
        updated_at = NOW();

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

-- Backfill retroativo: marca como ATIVO no mês da adesão quem já pagou o Kit de Adesão
INSERT INTO public.organo_monthly_activations (
  affiliate_id,
  reference_month,
  products_purchased_count,
  total_spent,
  is_active,
  activated_at,
  created_at,
  updated_at
)
SELECT
  o.affiliate_id,
  TO_CHAR(COALESCE(o.paid_at, o.created_at), 'YYYY-MM') AS reference_month,
  GREATEST(
    COALESCE((SELECT SUM(oi.quantity)::INTEGER FROM public.organo_order_items oi WHERE oi.order_id = o.id), 0),
    COALESCE((SELECT min_monthly_products_for_activation FROM public.organo_mlm_settings WHERE id = 1), 1),
    1
  ) AS products_purchased_count,
  COALESCE(o.subtotal, o.total_amount, 0) AS total_spent,
  true AS is_active,
  COALESCE(o.paid_at, o.created_at, NOW()) AS activated_at,
  NOW(),
  NOW()
FROM public.organo_orders o
WHERE o.order_type = 'registration_kit'
  AND o.affiliate_id IS NOT NULL
  AND o.payment_status = 'approved'
ON CONFLICT (affiliate_id, reference_month) DO UPDATE SET
  products_purchased_count = GREATEST(
    public.organo_monthly_activations.products_purchased_count,
    EXCLUDED.products_purchased_count
  ),
  is_active = true,
  activated_at = COALESCE(public.organo_monthly_activations.activated_at, EXCLUDED.activated_at),
  updated_at = NOW();
