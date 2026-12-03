-- ============================================================================
-- ORGANO CONECTA — Usuário Raiz Único da Empresa (Cabeça de Rede)
-- 1) Cria/atualiza a conta oficial "Organo Conecta" como único Cabeça de Rede.
-- 2) Define network_head_affiliate_id automaticamente em organo_mlm_settings.
-- 3) Blinda organo_register_participant para que todo cadastro sem código entre
--    silenciosamente abaixo dessa única raiz (primeira perna vazia da matriz).
-- 4) Protege a conta raiz contra exclusão ou desativação acidental.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  v_head_id INTEGER;
  v_ref_month TEXT := TO_CHAR(NOW() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
BEGIN
  -- Verifica se já existe por CPF ou e-mail
  SELECT id INTO v_head_id
  FROM public.affiliates
  WHERE cpf = '05950207718'
     OR LOWER(email) = 'organoconecta@gmail.com'
  ORDER BY id ASC
  LIMIT 1;

  IF v_head_id IS NULL THEN
    INSERT INTO public.affiliates (
      full_name,
      cpf,
      email,
      phone,
      password_hash,
      referred_by_id,
      sponsor_id,
      position_slot,
      referral_code,
      is_active,
      is_verified,
      registration_status,
      created_at,
      updated_at
    ) VALUES (
      'Organo Conecta',
      '05950207718',
      'organoconecta@gmail.com',
      NULL,
      crypt('organo.26', gen_salt('bf', 10)),
      NULL,
      NULL,
      NULL,
      'ORGANO01',
      true,
      true,
      'active',
      NOW(),
      NOW()
    )
    RETURNING id INTO v_head_id;
  ELSE
    UPDATE public.affiliates
    SET
      full_name = 'Organo Conecta',
      cpf = '05950207718',
      email = 'organoconecta@gmail.com',
      password_hash = crypt('organo.26', gen_salt('bf', 10)),
      sponsor_id = NULL,
      referred_by_id = NULL,
      position_slot = NULL,
      is_active = true,
      is_verified = true,
      registration_status = 'active',
      updated_at = NOW()
    WHERE id = v_head_id;
  END IF;

  -- Define oficialmente como o único Cabeça de Rede do sistema
  UPDATE public.organo_mlm_settings
  SET network_head_affiliate_id = v_head_id,
      updated_at = NOW()
  WHERE id = 1;

  -- Marca como ativo no mês atual
  INSERT INTO public.organo_monthly_activations (
    affiliate_id, reference_month, products_purchased_count, total_spent,
    is_active, activated_at, created_at, updated_at
  ) VALUES (
    v_head_id, v_ref_month, 1, 0, true, NOW(), NOW(), NOW()
  )
  ON CONFLICT (affiliate_id, reference_month) DO UPDATE SET
    is_active = true,
    activated_at = COALESCE(public.organo_monthly_activations.activated_at, NOW()),
    updated_at = NOW();
END $$;

-- Proteção contra exclusão ou desativação acidental da conta Cabeça de Rede
CREATE OR REPLACE FUNCTION public.organo_protect_network_head()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_head_id INTEGER;
BEGIN
  SELECT network_head_affiliate_id INTO v_head_id
  FROM public.organo_mlm_settings
  WHERE id = 1;

  IF v_head_id IS NOT NULL AND OLD.id = v_head_id THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'A conta raiz da empresa (Cabeça de Rede) não pode ser excluída.';
    END IF;
    IF TG_OP = 'UPDATE' AND COALESCE(NEW.is_active, false) = false THEN
      RAISE EXCEPTION 'A conta raiz da empresa (Cabeça de Rede) não pode ser desativada.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_organo_protect_network_head ON public.affiliates;
CREATE TRIGGER trg_organo_protect_network_head
BEFORE UPDATE OR DELETE ON public.affiliates
FOR EACH ROW
EXECUTE FUNCTION public.organo_protect_network_head();

-- Garante que organo_register_participant nunca deixe ninguém sem indicador raiz
CREATE OR REPLACE FUNCTION public.organo_register_participant(
  p_full_name TEXT,
  p_cpf TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_password_hash TEXT,
  p_referral_code TEXT,
  p_selected_product_ids BIGINT[],
  p_shipping_address JSONB,
  p_payment_method TEXT DEFAULT 'pix',
  p_shipping_method TEXT DEFAULT 'RETIRADA',
  p_shipping_cost NUMERIC DEFAULT 0.00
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
  v_ship_cost NUMERIC(10,2);
  v_ship_method TEXT;
  v_total_amount NUMERIC(10,2);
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

  v_selected_count := COALESCE(array_length(p_selected_product_ids, 1), 0);
  IF v_settings.registration_products_count > 0 AND v_selected_count <> v_settings.registration_products_count THEN
    RAISE EXCEPTION 'Escolha exatamente % produto(s) incluído(s) no cadastro', v_settings.registration_products_count;
  END IF;

  IF p_referral_code IS NOT NULL AND TRIM(p_referral_code) <> '' THEN
    SELECT id INTO v_referrer_id
    FROM public.affiliates
    WHERE UPPER(referral_code) = UPPER(TRIM(p_referral_code)) AND is_active = true
    LIMIT 1;
    IF v_referrer_id IS NULL THEN
      RAISE EXCEPTION 'Código de indicação inválido ou inativo';
    END IF;
  ELSE
    -- Sem código: entra silenciosamente abaixo da conta raiz única da empresa
    v_referrer_id := COALESCE(
      v_settings.network_head_affiliate_id,
      (SELECT id FROM public.affiliates WHERE LOWER(email) = 'organoconecta@gmail.com' LIMIT 1)
    );
  END IF;

  LOOP
    v_new_ref_code := UPPER(SUBSTRING(MD5(RANDOM()::TEXT || CLOCK_TIMESTAMP()::TEXT), 1, 8));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.affiliates WHERE referral_code = v_new_ref_code);
  END LOOP;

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

  v_ship_method := COALESCE(NULLIF(TRIM(p_shipping_method), ''), 'RETIRADA');
  v_ship_cost := CASE
    WHEN UPPER(v_ship_method) = 'RETIRADA' THEN 0.00
    ELSE GREATEST(0.00, ROUND(COALESCE(p_shipping_cost, 0.00), 2))
  END;
  v_total_amount := ROUND(v_settings.registration_fee + v_ship_cost, 2);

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
    COALESCE(p_shipping_address, '{}'::jsonb), v_ship_method, v_ship_cost,
    v_settings.registration_fee, 0.00, v_total_amount,
    COALESCE(NULLIF(TRIM(p_payment_method), ''), 'pix'),
    'mercadopago', 'pending', 'awaiting_payment',
    NOW(), NOW()
  )
  RETURNING id INTO v_order_id;

  UPDATE public.affiliates
  SET registration_order_id = v_order_id
  WHERE id = v_new_aff_id;

  v_unit_share := CASE
    WHEN v_selected_count > 0 THEN ROUND(v_settings.registration_fee / v_selected_count, 2)
    ELSE 0
  END;

  IF p_selected_product_ids IS NOT NULL THEN
    FOREACH v_pid IN ARRAY p_selected_product_ids
    LOOP
      SELECT id, name, main_image_url, stock_quantity, is_starter_kit_eligible, is_active
      INTO v_prod
      FROM public.organo_products
      WHERE id = v_pid
      FOR UPDATE;

      IF v_prod.id IS NULL OR NOT v_prod.is_active OR NOT v_prod.is_starter_kit_eligible THEN
        RAISE EXCEPTION 'Produto % não é elegível para o kit de cadastro', v_pid;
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
    'subtotal', v_settings.registration_fee,
    'shipping_method', v_ship_method,
    'shipping_cost', v_ship_cost,
    'total_amount', v_total_amount
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_register_participant(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT[], JSONB, TEXT, TEXT, NUMERIC) TO anon, authenticated, service_role;

-- Conferência final
SELECT a.id, a.full_name, a.email, a.cpf, a.referral_code, a.is_active, s.network_head_affiliate_id
FROM public.affiliates a
JOIN public.organo_mlm_settings s ON s.id = 1
WHERE a.id = s.network_head_affiliate_id;
