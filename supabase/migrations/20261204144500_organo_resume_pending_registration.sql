-- ============================================================================
-- ORGANO CONECTA — Retomada Automática de Cadastro com Pagamento Pendente
-- 1) Se o cliente já iniciou o cadastro mas não pagou o PIX/Cartão, tentar se
--    cadastrar novamente atualiza o cadastro pendente (sem duplicar e sem
--    prender estoque) e gera um novo pagamento na hora.
-- 2) Se o cliente tentar fazer login com o cadastro ainda pendente, a RPC
--    organo_get_pending_registration_for_login valida a senha e devolve o
--    pedido pendente para gerar um novo QR Code PIX ou pagar no Cartão.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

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
  v_by_cpf RECORD;
  v_by_email RECORD;
  v_pending_aff RECORD;
  v_is_resumed BOOLEAN := false;
  v_referrer_id INTEGER;
  v_new_aff_id INTEGER;
  v_new_ref_code TEXT;
  v_order_id BIGINT;
  v_order_number TEXT;
  v_old_order RECORD;
  v_old_item RECORD;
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

  -- Verifica se CPF ou e-mail já existem
  SELECT id, is_active, registration_status, referral_code, registration_order_id, referred_by_id
  INTO v_by_cpf
  FROM public.affiliates
  WHERE cpf = v_clean_cpf
  LIMIT 1;

  SELECT id, is_active, registration_status, referral_code, registration_order_id, referred_by_id
  INTO v_by_email
  FROM public.affiliates
  WHERE LOWER(email) = v_clean_email
  LIMIT 1;

  IF v_by_cpf.id IS NOT NULL AND (v_by_cpf.is_active = true OR v_by_cpf.registration_status = 'active') THEN
    RAISE EXCEPTION 'CPF já cadastrado na plataforma. Faça login para acessar seu escritório.';
  END IF;

  IF v_by_email.id IS NOT NULL AND (v_by_email.is_active = true OR v_by_email.registration_status = 'active') THEN
    RAISE EXCEPTION 'E-mail já cadastrado na plataforma. Faça login para acessar seu escritório.';
  END IF;

  IF v_by_cpf.id IS NOT NULL AND v_by_email.id IS NOT NULL AND v_by_cpf.id <> v_by_email.id THEN
    RAISE EXCEPTION 'CPF e e-mail informados pertencem a cadastros pendentes distintos.';
  END IF;

  IF v_by_cpf.id IS NOT NULL THEN
    v_pending_aff := v_by_cpf;
    v_is_resumed := true;
  ELSIF v_by_email.id IS NOT NULL THEN
    v_pending_aff := v_by_email;
    v_is_resumed := true;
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
  ELSIF v_is_resumed AND v_pending_aff.referred_by_id IS NOT NULL THEN
    v_referrer_id := v_pending_aff.referred_by_id;
  ELSE
    v_referrer_id := COALESCE(
      v_settings.network_head_affiliate_id,
      (SELECT id FROM public.affiliates WHERE LOWER(email) = 'organoconecta@gmail.com' LIMIT 1)
    );
  END IF;

  v_ship_method := COALESCE(NULLIF(TRIM(p_shipping_method), ''), 'RETIRADA');
  v_ship_cost := CASE
    WHEN UPPER(v_ship_method) = 'RETIRADA' THEN 0.00
    ELSE GREATEST(0.00, ROUND(COALESCE(p_shipping_cost, 0.00), 2))
  END;
  v_total_amount := ROUND(v_settings.registration_fee + v_ship_cost, 2);

  IF v_is_resumed THEN
    -- Retoma o cadastro pendente sem duplicar registro
    v_new_aff_id := v_pending_aff.id;
    v_new_ref_code := v_pending_aff.referral_code;

    UPDATE public.affiliates
    SET
      full_name = TRIM(p_full_name),
      cpf = v_clean_cpf,
      email = v_clean_email,
      phone = NULLIF(TRIM(COALESCE(p_phone, '')), ''),
      password_hash = p_password_hash,
      referred_by_id = v_referrer_id,
      registration_status = 'pending_payment',
      updated_at = NOW()
    WHERE id = v_new_aff_id;

    -- Verifica se já existe um pedido de cadastro pendente para atualizar
    SELECT id, order_number, payment_status
    INTO v_old_order
    FROM public.organo_orders
    WHERE id = v_pending_aff.registration_order_id
       OR (affiliate_id = v_new_aff_id AND order_type = 'registration_kit' AND payment_status <> 'approved')
    ORDER BY id DESC
    LIMIT 1;

    IF v_old_order.id IS NOT NULL AND v_old_order.payment_status <> 'approved' THEN
      -- Devolve estoque dos itens anteriores antes de gravar os novos
      FOR v_old_item IN
        SELECT product_id, quantity FROM public.organo_order_items WHERE order_id = v_old_order.id
      LOOP
        IF v_old_item.product_id IS NOT NULL THEN
          UPDATE public.organo_products
          SET stock_quantity = stock_quantity + v_old_item.quantity, updated_at = NOW()
          WHERE id = v_old_item.product_id;
        END IF;
      END LOOP;

      DELETE FROM public.organo_order_items WHERE order_id = v_old_order.id;

      v_order_id := v_old_order.id;
      v_order_number := v_old_order.order_number;

      UPDATE public.organo_orders
      SET
        referred_by_code = UPPER(TRIM(COALESCE(p_referral_code, ''))),
        customer_name = TRIM(p_full_name),
        customer_email = v_clean_email,
        customer_cpf = v_clean_cpf,
        customer_phone = NULLIF(TRIM(COALESCE(p_phone, '')), ''),
        shipping_address = COALESCE(p_shipping_address, '{}'::jsonb),
        shipping_method = v_ship_method,
        shipping_cost = v_ship_cost,
        subtotal = v_settings.registration_fee,
        discount_amount = 0.00,
        total_amount = v_total_amount,
        payment_method = COALESCE(NULLIF(TRIM(p_payment_method), ''), 'pix'),
        payment_status = 'pending',
        status = 'awaiting_payment',
        payment_external_id = NULL,
        updated_at = NOW()
      WHERE id = v_order_id;
    ELSE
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

      UPDATE public.affiliates SET registration_order_id = v_order_id WHERE id = v_new_aff_id;
    END IF;
  ELSE
    -- Novo cadastro normal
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
  END IF;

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
    'total_amount', v_total_amount,
    'resumed', v_is_resumed
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_register_participant(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT[], JSONB, TEXT, TEXT, NUMERIC) TO anon, authenticated, service_role;

-- 2) RPC segura para a tela de Login detectar cadastro pendente (valida senha via bcrypt)
CREATE OR REPLACE FUNCTION public.organo_get_pending_registration_for_login(
  p_cpf TEXT,
  p_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_clean_cpf TEXT := REGEXP_REPLACE(COALESCE(p_cpf, ''), '\D', '', 'g');
  v_aff RECORD;
  v_order RECORD;
  v_hash TEXT;
BEGIN
  IF LENGTH(v_clean_cpf) <> 11 OR p_password IS NULL OR LENGTH(p_password) = 0 THEN
    RETURN jsonb_build_object('pending', false);
  END IF;

  SELECT id, full_name, email, cpf, password_hash, referral_code, is_active, registration_status, registration_order_id
  INTO v_aff
  FROM public.affiliates
  WHERE cpf = v_clean_cpf
  LIMIT 1;

  IF v_aff.id IS NULL THEN
    RETURN jsonb_build_object('pending', false);
  END IF;

  IF COALESCE(v_aff.is_active, false) = true OR v_aff.registration_status = 'active' THEN
    RETURN jsonb_build_object('pending', false);
  END IF;

  -- Normaliza prefixo $2b$ -> $2a$ para compatibilidade com pgcrypto
  v_hash := REGEXP_REPLACE(COALESCE(v_aff.password_hash, ''), '^\$2b\$', '$2a$');
  IF v_hash = '' OR crypt(p_password, v_hash) <> v_hash THEN
    RETURN jsonb_build_object('pending', false);
  END IF;

  SELECT id, order_number, total_amount, payment_method, payment_status, shipping_method, shipping_cost
  INTO v_order
  FROM public.organo_orders
  WHERE (id = v_aff.registration_order_id OR (affiliate_id = v_aff.id AND order_type = 'registration_kit'))
    AND payment_status <> 'approved'
  ORDER BY id DESC
  LIMIT 1;

  IF v_order.id IS NULL THEN
    RETURN jsonb_build_object('pending', false);
  END IF;

  RETURN jsonb_build_object(
    'pending', true,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'total_amount', v_order.total_amount,
    'shipping_method', v_order.shipping_method,
    'shipping_cost', v_order.shipping_cost,
    'payment_method', COALESCE(v_order.payment_method, 'pix'),
    'customer_name', v_aff.full_name,
    'customer_email', v_aff.email,
    'customer_cpf', v_aff.cpf,
    'referral_code', v_aff.referral_code
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_get_pending_registration_for_login(TEXT, TEXT) TO anon, authenticated, service_role;
