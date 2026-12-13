-- ============================================================================
-- ORGANO CONECTA — Estoque Somente na Aprovação do Pagamento, Sincronização
-- de Cancelamento e Trava Inteligente de Cadastro Pendente no Checkout
-- ============================================================================

-- 1. Controle idempotente de baixa de estoque por pedido
ALTER TABLE public.organo_orders
  ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN;

-- Pedidos criados antes desta migration já tiveram estoque baixado na criação:
UPDATE public.organo_orders
SET stock_deducted = true
WHERE stock_deducted IS NULL;

ALTER TABLE public.organo_orders
  ALTER COLUMN stock_deducted SET DEFAULT false;

ALTER TABLE public.organo_orders
  ALTER COLUMN stock_deducted SET NOT NULL;

-- 2. Helper atômico para baixar ou estornar estoque de um pedido (nunca duplica)
CREATE OR REPLACE FUNCTION public._organo_sync_order_stock(
  p_order_id BIGINT,
  p_action TEXT -- 'deduct' | 'restore'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_order public.organo_orders;
  v_item RECORD;
BEGIN
  SELECT * INTO v_order FROM public.organo_orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN
    RETURN false;
  END IF;

  IF p_action = 'deduct' THEN
    IF v_order.stock_deducted THEN
      RETURN false;
    END IF;

    FOR v_item IN
      SELECT product_id, quantity
      FROM public.organo_order_items
      WHERE order_id = v_order.id AND product_id IS NOT NULL
    LOOP
      UPDATE public.organo_products
      SET stock_quantity = GREATEST(0, stock_quantity - v_item.quantity),
          updated_at = NOW()
      WHERE id = v_item.product_id;
    END LOOP;

    UPDATE public.organo_orders
    SET stock_deducted = true, updated_at = NOW()
    WHERE id = v_order.id;
    RETURN true;

  ELSIF p_action = 'restore' THEN
    IF NOT v_order.stock_deducted THEN
      RETURN false;
    END IF;

    FOR v_item IN
      SELECT product_id, quantity
      FROM public.organo_order_items
      WHERE order_id = v_order.id AND product_id IS NOT NULL
    LOOP
      UPDATE public.organo_products
      SET stock_quantity = stock_quantity + v_item.quantity,
          updated_at = NOW()
      WHERE id = v_item.product_id;
    END LOOP;

    UPDATE public.organo_orders
    SET stock_deducted = false, updated_at = NOW()
    WHERE id = v_order.id;
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- Backfill imediato: pedidos já cancelados/recusados que estavam com status
-- 'awaiting_payment' são movidos para 'cancelled' e têm o estoque devolvido.
DO $$
DECLARE
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT id
    FROM public.organo_orders
    WHERE payment_status IN ('cancelled', 'rejected', 'refunded')
      AND COALESCE(commissions_processed, false) = false
      AND status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
  LOOP
    PERFORM public._organo_sync_order_stock(v_rec.id, 'restore');
    UPDATE public.organo_orders
    SET status = 'cancelled', updated_at = NOW()
    WHERE id = v_rec.id;
  END LOOP;
END $$;

-- 3. Atualiza organo_create_order: valida estoque disponível, mas SÓ dá baixa quando o pagamento for aprovado
CREATE OR REPLACE FUNCTION public.organo_create_order(
  p_cart_token TEXT,
  p_customer JSONB,
  p_shipping_address JSONB,
  p_shipping_method TEXT,
  p_shipping_cost NUMERIC,
  p_payment_method TEXT DEFAULT 'pix',
  p_referred_by_code TEXT DEFAULT NULL,
  p_affiliate_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cart_id BIGINT;
  v_affiliate_id INTEGER;
  v_is_member BOOLEAN := false;
  v_order_id BIGINT;
  v_order_number TEXT;
  v_subtotal NUMERIC(10,2) := 0;
  v_shipping NUMERIC(10,2) := GREATEST(0, COALESCE(p_shipping_cost, 0));
  v_total NUMERIC(10,2);
  v_rec RECORD;
  v_unit_price NUMERIC(10,2);
  v_item_count INTEGER := 0;
  v_cust_name TEXT;
  v_cust_email TEXT;
BEGIN
  v_cust_name := TRIM(COALESCE(p_customer->>'name', ''));
  v_cust_email := TRIM(COALESCE(p_customer->>'email', ''));
  IF v_cust_name = '' OR v_cust_email = '' THEN
    RAISE EXCEPTION 'Nome e e-mail do cliente são obrigatórios';
  END IF;

  v_affiliate_id := public.organo_verify_affiliate_session(p_affiliate_token);
  v_is_member := v_affiliate_id IS NOT NULL;

  SELECT id INTO v_cart_id FROM public.organo_carts WHERE cart_token = p_cart_token;
  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'Carrinho vazio ou não encontrado';
  END IF;

  FOR v_rec IN
    SELECT ci.product_id, ci.quantity, p.name, p.main_image_url, p.retail_price, p.member_price, p.stock_quantity, p.commission_enabled
    FROM public.organo_cart_items ci
    INNER JOIN public.organo_products p ON p.id = ci.product_id AND p.is_active = true
    WHERE ci.cart_id = v_cart_id
    FOR UPDATE OF p
  LOOP
    IF v_rec.stock_quantity < v_rec.quantity THEN
      RAISE EXCEPTION 'Estoque insuficiente para o produto "%". Disponível: %', v_rec.name, v_rec.stock_quantity;
    END IF;
    v_unit_price := CASE WHEN v_is_member THEN v_rec.member_price ELSE v_rec.retail_price END;
    v_subtotal := v_subtotal + (v_unit_price * v_rec.quantity);
    v_item_count := v_item_count + 1;
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Seu carrinho está vazio';
  END IF;

  v_total := v_subtotal + v_shipping;
  v_order_number := 'ORG-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(MD5(RANDOM()::TEXT || CLOCK_TIMESTAMP()::TEXT), 1, 6));

  INSERT INTO public.organo_orders (
    order_number, order_type, affiliate_id, referred_by_code,
    customer_name, customer_email, customer_cpf, customer_phone,
    shipping_address, shipping_method, shipping_cost,
    subtotal, discount_amount, total_amount,
    payment_method, payment_provider, payment_status, status,
    stock_deducted, created_at, updated_at
  ) VALUES (
    v_order_number, 'ecommerce', v_affiliate_id, NULLIF(TRIM(COALESCE(p_referred_by_code, '')), ''),
    v_cust_name, v_cust_email,
    NULLIF(TRIM(COALESCE(p_customer->>'cpf', '')), ''),
    NULLIF(TRIM(COALESCE(p_customer->>'phone', '')), ''),
    COALESCE(p_shipping_address, '{}'::jsonb),
    COALESCE(NULLIF(TRIM(p_shipping_method), ''), 'PAC'),
    v_shipping,
    v_subtotal, 0, v_total,
    COALESCE(NULLIF(TRIM(p_payment_method), ''), 'pix'),
    'mercadopago', 'pending', 'awaiting_payment',
    false, NOW(), NOW()
  )
  RETURNING id INTO v_order_id;

  FOR v_rec IN
    SELECT ci.product_id, ci.quantity, p.name, p.main_image_url, p.retail_price, p.member_price, p.commission_enabled
    FROM public.organo_cart_items ci
    INNER JOIN public.organo_products p ON p.id = ci.product_id AND p.is_active = true
    WHERE ci.cart_id = v_cart_id
  LOOP
    v_unit_price := CASE WHEN v_is_member THEN v_rec.member_price ELSE v_rec.retail_price END;

    INSERT INTO public.organo_order_items (
      order_id, product_id, product_name, product_image_url,
      quantity, unit_price, line_total, commission_enabled, created_at
    ) VALUES (
      v_order_id, v_rec.product_id, v_rec.name, v_rec.main_image_url,
      v_rec.quantity, v_unit_price, v_unit_price * v_rec.quantity, v_rec.commission_enabled, NOW()
    );
  END LOOP;

  DELETE FROM public.organo_cart_items WHERE cart_id = v_cart_id;

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number,
    'subtotal', v_subtotal,
    'shipping_cost', v_shipping,
    'total_amount', v_total,
    'status', 'awaiting_payment',
    'payment_status', 'pending'
  );
END;
$$;

-- 4. Atualiza organo_register_participant: valida estoque, NÃO baixa antes de pagar,
--    e se retomar pedido antigo com stock_deducted=true, devolve antes de atualizar.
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

    SELECT id, order_number, payment_status, stock_deducted
    INTO v_old_order
    FROM public.organo_orders
    WHERE id = v_pending_aff.registration_order_id
       OR (affiliate_id = v_new_aff_id AND order_type = 'registration_kit' AND payment_status <> 'approved')
    ORDER BY id DESC
    LIMIT 1;

    IF v_old_order.id IS NOT NULL AND v_old_order.payment_status <> 'approved' THEN
      IF v_old_order.stock_deducted THEN
        PERFORM public._organo_sync_order_stock(v_old_order.id, 'restore');
      END IF;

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
        stock_deducted = false,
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
        stock_deducted, created_at, updated_at
      ) VALUES (
        v_order_number, 'registration_kit', v_new_aff_id, UPPER(TRIM(COALESCE(p_referral_code, ''))),
        TRIM(p_full_name), v_clean_email, v_clean_cpf, NULLIF(TRIM(COALESCE(p_phone, '')), ''),
        COALESCE(p_shipping_address, '{}'::jsonb), v_ship_method, v_ship_cost,
        v_settings.registration_fee, 0.00, v_total_amount,
        COALESCE(NULLIF(TRIM(p_payment_method), ''), 'pix'),
        'mercadopago', 'pending', 'awaiting_payment',
        false, NOW(), NOW()
      )
      RETURNING id INTO v_order_id;

      UPDATE public.affiliates SET registration_order_id = v_order_id WHERE id = v_new_aff_id;
    END IF;
  ELSE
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
      stock_deducted, created_at, updated_at
    ) VALUES (
      v_order_number, 'registration_kit', v_new_aff_id, UPPER(TRIM(COALESCE(p_referral_code, ''))),
      TRIM(p_full_name), v_clean_email, v_clean_cpf, NULLIF(TRIM(COALESCE(p_phone, '')), ''),
      COALESCE(p_shipping_address, '{}'::jsonb), v_ship_method, v_ship_cost,
      v_settings.registration_fee, 0.00, v_total_amount,
      COALESCE(NULLIF(TRIM(p_payment_method), ''), 'pix'),
      'mercadopago', 'pending', 'awaiting_payment',
      false, NOW(), NOW()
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

-- 5. Atualiza organo_process_paid_order: baixa estoque SOMENTE na aprovação do pagamento!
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

  -- Baixa definitiva de estoque (idempotente via stock_deducted)
  PERFORM public._organo_sync_order_stock(v_order.id, 'deduct');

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

-- 6. Atualiza organo_admin_update_order: trava entrega sem pagamento, sincroniza status e estorna estoque ao cancelar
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
  v_before public.organo_orders;
  v_row public.organo_orders;
  v_next_status TEXT;
  v_next_payment TEXT;
  v_commission_result JSONB := NULL;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  SELECT * INTO v_before FROM public.organo_orders WHERE id = p_order_id FOR UPDATE;
  IF v_before.id IS NULL THEN
    RAISE EXCEPTION 'Pedido não encontrado';
  END IF;

  v_next_payment := COALESCE(NULLIF(TRIM(p_payment_status), ''), v_before.payment_status);
  v_next_status := COALESCE(NULLIF(TRIM(p_status), ''), v_before.status);

  -- Ao cancelar ou recusar pagamento sem passar status explícito, sincroniza status do pedido para cancelled
  IF NULLIF(TRIM(p_status), '') IS NULL AND v_next_payment IN ('cancelled', 'rejected', 'refunded') THEN
    v_next_status := 'cancelled';
  END IF;

  -- Ao cancelar pedido cujo pagamento ainda estava pendente, marca payment_status como cancelled também
  IF v_next_status = 'cancelled' AND NULLIF(TRIM(p_payment_status), '') IS NULL AND v_next_payment = 'pending' THEN
    v_next_payment := 'cancelled';
  END IF;

  -- Trava de segurança: nunca permite marcar como entregue se o pagamento não estiver aprovado
  IF v_next_status = 'delivered' AND v_next_payment <> 'approved' THEN
    RAISE EXCEPTION 'Não é possível marcar como entregue um pedido que não está com pagamento aprovado.';
  END IF;

  UPDATE public.organo_orders
  SET
    status = v_next_status,
    payment_status = v_next_payment,
    tracking_code = CASE WHEN p_tracking_code IS NOT NULL THEN NULLIF(TRIM(p_tracking_code), '') ELSE tracking_code END,
    paid_at = CASE
      WHEN v_next_payment = 'approved' AND paid_at IS NULL THEN NOW()
      ELSE paid_at
    END,
    updated_at = NOW()
  WHERE id = p_order_id
  RETURNING * INTO v_row;

  IF v_row.payment_status = 'approved' THEN
    IF NOT v_row.commissions_processed THEN
      v_commission_result := public.organo_process_paid_order(v_row.id);
    ELSE
      PERFORM public._organo_sync_order_stock(v_row.id, 'deduct');
    END IF;
    SELECT * INTO v_row FROM public.organo_orders WHERE id = p_order_id;
  ELSIF v_row.status = 'cancelled' OR v_row.payment_status IN ('cancelled', 'rejected', 'refunded') THEN
    PERFORM public._organo_sync_order_stock(v_row.id, 'restore');
    SELECT * INTO v_row FROM public.organo_orders WHERE id = p_order_id;
  END IF;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (v_admin_id, 'UPDATE_ORGANO_ORDER', 'organo_orders', v_row.id, to_jsonb(v_row), NOW());

  RETURN to_jsonb(v_row) || jsonb_build_object('commission_result', v_commission_result);
END;
$$;

-- 7. RPC para o Webhook Mercado Pago devolver estoque caso um pedido seja cancelado/estornado
CREATE OR REPLACE FUNCTION public.organo_sync_order_cancellation_stock(
  p_order_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_restored BOOLEAN := false;
  v_order public.organo_orders;
BEGIN
  SELECT * INTO v_order FROM public.organo_orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  IF v_order.status = 'cancelled' OR v_order.payment_status IN ('cancelled', 'rejected', 'refunded') THEN
    v_restored := public._organo_sync_order_stock(v_order.id, 'restore');
  END IF;

  RETURN jsonb_build_object('ok', true, 'restored', v_restored);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_sync_order_cancellation_stock(BIGINT) TO service_role;

-- 8. RPC pública leve para o Checkout detectar cadastro pendente (Kit R$ 200) ou participante ativo
CREATE OR REPLACE FUNCTION public.organo_check_checkout_identity(
  p_cpf TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_clean_cpf TEXT := REGEXP_REPLACE(COALESCE(p_cpf, ''), '\D', '', 'g');
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_aff RECORD;
  v_order RECORD;
BEGIN
  IF LENGTH(v_clean_cpf) <> 11 AND (v_clean_email = '' OR POSITION('@' IN v_clean_email) = 0) THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  SELECT id, full_name, is_active, registration_status, registration_order_id
  INTO v_aff
  FROM public.affiliates
  WHERE (LENGTH(v_clean_cpf) = 11 AND cpf = v_clean_cpf)
     OR (v_clean_email <> '' AND LOWER(email) = v_clean_email)
  ORDER BY is_active DESC, id DESC
  LIMIT 1;

  IF v_aff.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  IF COALESCE(v_aff.is_active, false) = true OR v_aff.registration_status = 'active' THEN
    RETURN jsonb_build_object(
      'status', 'active_affiliate',
      'first_name', SPLIT_PART(TRIM(COALESCE(v_aff.full_name, '')), ' ', 1)
    );
  END IF;

  -- Se o usuário já havia desistido explicitamente para comprar só avulso, não reexibe o bloqueio
  IF v_aff.registration_status = 'retail_only' THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  SELECT id, order_number, total_amount, subtotal, shipping_cost, shipping_method, payment_method, payment_status, status
  INTO v_order
  FROM public.organo_orders
  WHERE (id = v_aff.registration_order_id OR (affiliate_id = v_aff.id AND order_type = 'registration_kit'))
    AND payment_status <> 'approved'
  ORDER BY id DESC
  LIMIT 1;

  IF v_order.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  RETURN jsonb_build_object(
    'status', 'pending_registration',
    'first_name', SPLIT_PART(TRIM(COALESCE(v_aff.full_name, '')), ' ', 1),
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'total_amount', v_order.total_amount,
    'subtotal', v_order.subtotal,
    'shipping_cost', v_order.shipping_cost,
    'shipping_method', v_order.shipping_method,
    'payment_method', COALESCE(v_order.payment_method, 'pix')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_check_checkout_identity(TEXT, TEXT) TO anon, authenticated, service_role;

-- 9. RPC para o cliente confirmar no Checkout que desistiu do Kit por enquanto
--    e quer comprar apenas avulso para testar (cancela reserva do kit e libera compra avulsa)
CREATE OR REPLACE FUNCTION public.organo_cancel_pending_registration(
  p_cpf TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_clean_cpf TEXT := REGEXP_REPLACE(COALESCE(p_cpf, ''), '\D', '', 'g');
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_aff RECORD;
  v_ord RECORD;
BEGIN
  IF LENGTH(v_clean_cpf) <> 11 AND (v_clean_email = '' OR POSITION('@' IN v_clean_email) = 0) THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  SELECT id, is_active, registration_status
  INTO v_aff
  FROM public.affiliates
  WHERE COALESCE(is_active, false) = false
    AND registration_status <> 'active'
    AND (
      (LENGTH(v_clean_cpf) = 11 AND cpf = v_clean_cpf)
      OR (v_clean_email <> '' AND LOWER(email) = v_clean_email)
    )
  ORDER BY id DESC
  LIMIT 1;

  IF v_aff.id IS NULL THEN
    RETURN jsonb_build_object('ok', true);
  END IF;

  FOR v_ord IN
    SELECT id
    FROM public.organo_orders
    WHERE affiliate_id = v_aff.id
      AND order_type = 'registration_kit'
      AND payment_status <> 'approved'
      AND status <> 'cancelled'
  LOOP
    PERFORM public._organo_sync_order_stock(v_ord.id, 'restore');
    UPDATE public.organo_orders
    SET status = 'cancelled',
        payment_status = CASE WHEN payment_status = 'pending' THEN 'cancelled' ELSE payment_status END,
        updated_at = NOW()
    WHERE id = v_ord.id;
  END LOOP;

  -- Marca como retail_only para não incomodar na compra avulsa atual, mas mantendo
  -- o direito de retomar o cadastro de participante em /cadastro no futuro!
  UPDATE public.affiliates
  SET registration_status = 'retail_only',
      updated_at = NOW()
  WHERE id = v_aff.id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_cancel_pending_registration(TEXT, TEXT) TO anon, authenticated, service_role;
