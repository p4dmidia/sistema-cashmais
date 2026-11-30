-- =====================================================================
-- ORGANO CONECTA - ETAPA 4: CARRINHO PERSISTIDO, CHECKOUT E PEDIDOS
-- 100% persistido no Supabase, cálculos server-side, baixa atômica de estoque
-- =====================================================================

-- 1. CARRINHOS NO SUPABASE (zero localStorage para itens do carrinho)
CREATE TABLE IF NOT EXISTS public.organo_carts (
  id BIGSERIAL PRIMARY KEY,
  cart_token TEXT NOT NULL UNIQUE,
  affiliate_id INTEGER NULL REFERENCES public.affiliates(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.organo_cart_items (
  id BIGSERIAL PRIMARY KEY,
  cart_id BIGINT NOT NULL REFERENCES public.organo_carts(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES public.organo_products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(cart_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_organo_carts_token ON public.organo_carts(cart_token);
CREATE INDEX IF NOT EXISTS idx_organo_cart_items_cart ON public.organo_cart_items(cart_id);

-- 2. PEDIDOS ORGANO CONECTA (E-commerce + Kit de Cadastro R$ 200)
CREATE TABLE IF NOT EXISTS public.organo_orders (
  id BIGSERIAL PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  order_type TEXT NOT NULL DEFAULT 'ecommerce' CHECK (order_type IN ('ecommerce', 'registration_kit')),
  affiliate_id INTEGER NULL REFERENCES public.affiliates(id) ON DELETE SET NULL,
  referred_by_code TEXT NULL,

  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_cpf TEXT,
  customer_phone TEXT,

  shipping_address JSONB NOT NULL DEFAULT '{}'::jsonb,
  shipping_method TEXT NOT NULL DEFAULT 'PAC',
  shipping_cost NUMERIC(10,2) NOT NULL DEFAULT 0.00,

  subtotal NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00,

  payment_method TEXT NOT NULL DEFAULT 'pix',
  payment_provider TEXT NOT NULL DEFAULT 'mercadopago',
  payment_external_id TEXT,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'approved', 'rejected', 'cancelled', 'refunded')),
  payment_payload JSONB,

  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled')),
  tracking_code TEXT,
  paid_at TIMESTAMPTZ,
  commissions_processed BOOLEAN NOT NULL DEFAULT false,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.organo_order_items (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES public.organo_orders(id) ON DELETE CASCADE,
  product_id BIGINT NULL REFERENCES public.organo_products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  product_image_url TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10,2) NOT NULL,
  line_total NUMERIC(10,2) NOT NULL,
  commission_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organo_orders_affiliate ON public.organo_orders(affiliate_id);
CREATE INDEX IF NOT EXISTS idx_organo_orders_status ON public.organo_orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organo_orders_number ON public.organo_orders(order_number);
CREATE INDEX IF NOT EXISTS idx_organo_order_items_order ON public.organo_order_items(order_id);

-- RLS habilitada (acesso via RPCs SECURITY DEFINER validadas por token)
ALTER TABLE public.organo_carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_order_items ENABLE ROW LEVEL SECURITY;

-- 3. HELPER: VALIDAR SESSÃO DE AFILIADO
CREATE OR REPLACE FUNCTION public.organo_verify_affiliate_session(p_session_token TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_affiliate_id INTEGER;
BEGIN
  IF p_session_token IS NULL OR LENGTH(TRIM(p_session_token)) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT s.affiliate_id INTO v_affiliate_id
  FROM public.affiliate_sessions s
  INNER JOIN public.affiliates a ON a.id = s.affiliate_id
  WHERE s.session_token = p_session_token
    AND s.expires_at > NOW()
    AND a.is_active = true
  LIMIT 1;

  RETURN v_affiliate_id;
END;
$$;

-- 4. RPC: OBTER CARRINHO COMPLETO (Com preço dinâmico Varejo vs Participante)
CREATE OR REPLACE FUNCTION public.organo_cart_get(
  p_cart_token TEXT,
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
  v_items JSONB;
  v_total_count INTEGER := 0;
  v_subtotal NUMERIC(10,2) := 0;
BEGIN
  IF p_cart_token IS NULL OR LENGTH(TRIM(p_cart_token)) = 0 THEN
    RETURN jsonb_build_object('items', '[]'::jsonb, 'total_count', 0, 'subtotal', 0, 'is_member_pricing', false);
  END IF;

  v_affiliate_id := public.organo_verify_affiliate_session(p_affiliate_token);
  v_is_member := v_affiliate_id IS NOT NULL;

  SELECT id INTO v_cart_id FROM public.organo_carts WHERE cart_token = p_cart_token;
  IF v_cart_id IS NULL THEN
    RETURN jsonb_build_object('items', '[]'::jsonb, 'total_count', 0, 'subtotal', 0, 'is_member_pricing', v_is_member);
  END IF;

  IF v_affiliate_id IS NOT NULL THEN
    UPDATE public.organo_carts SET affiliate_id = v_affiliate_id, updated_at = NOW() WHERE id = v_cart_id AND affiliate_id IS DISTINCT FROM v_affiliate_id;
  END IF;

  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'item_id', ci.id,
        'product_id', p.id,
        'name', p.name,
        'slug', p.slug,
        'main_image_url', p.main_image_url,
        'quantity', ci.quantity,
        'stock_quantity', p.stock_quantity,
        'retail_price', p.retail_price,
        'member_price', p.member_price,
        'unit_price', CASE WHEN v_is_member THEN p.member_price ELSE p.retail_price END,
        'line_total', ci.quantity * (CASE WHEN v_is_member THEN p.member_price ELSE p.retail_price END),
        'commission_enabled', p.commission_enabled
      ) ORDER BY ci.id ASC
    ), '[]'::jsonb),
    COALESCE(SUM(ci.quantity), 0),
    COALESCE(SUM(ci.quantity * (CASE WHEN v_is_member THEN p.member_price ELSE p.retail_price END)), 0)
  INTO v_items, v_total_count, v_subtotal
  FROM public.organo_cart_items ci
  INNER JOIN public.organo_products p ON p.id = ci.product_id AND p.is_active = true
  WHERE ci.cart_id = v_cart_id;

  RETURN jsonb_build_object(
    'cart_id', v_cart_id,
    'items', v_items,
    'total_count', v_total_count,
    'subtotal', v_subtotal,
    'is_member_pricing', v_is_member
  );
END;
$$;

-- 5. RPC: ADICIONAR / ATUALIZAR / REMOVER ITEM NO CARRINHO (Supabase real)
CREATE OR REPLACE FUNCTION public.organo_cart_upsert_item(
  p_cart_token TEXT,
  p_product_id BIGINT,
  p_quantity INTEGER,
  p_mode TEXT DEFAULT 'add',
  p_affiliate_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cart_id BIGINT;
  v_affiliate_id INTEGER;
  v_stock INTEGER;
  v_current_qty INTEGER := 0;
  v_final_qty INTEGER;
BEGIN
  IF p_cart_token IS NULL OR LENGTH(TRIM(p_cart_token)) = 0 THEN
    RAISE EXCEPTION 'Token do carrinho obrigatório';
  END IF;

  v_affiliate_id := public.organo_verify_affiliate_session(p_affiliate_token);

  SELECT stock_quantity INTO v_stock
  FROM public.organo_products
  WHERE id = p_product_id AND is_active = true;

  IF v_stock IS NULL THEN
    RAISE EXCEPTION 'Produto indisponível';
  END IF;

  INSERT INTO public.organo_carts (cart_token, affiliate_id, created_at, updated_at)
  VALUES (p_cart_token, v_affiliate_id, NOW(), NOW())
  ON CONFLICT (cart_token) DO UPDATE SET
    affiliate_id = COALESCE(EXCLUDED.affiliate_id, public.organo_carts.affiliate_id),
    updated_at = NOW()
  RETURNING id INTO v_cart_id;

  SELECT COALESCE(quantity, 0) INTO v_current_qty
  FROM public.organo_cart_items
  WHERE cart_id = v_cart_id AND product_id = p_product_id;

  IF p_mode = 'set' THEN
    v_final_qty := p_quantity;
  ELSE
    v_final_qty := v_current_qty + p_quantity;
  END IF;

  IF v_final_qty <= 0 THEN
    DELETE FROM public.organo_cart_items WHERE cart_id = v_cart_id AND product_id = p_product_id;
  ELSE
    IF v_final_qty > v_stock THEN
      RAISE EXCEPTION 'Quantidade solicitada excede o estoque disponível (% unidades)', v_stock;
    END IF;

    INSERT INTO public.organo_cart_items (cart_id, product_id, quantity, created_at, updated_at)
    VALUES (v_cart_id, p_product_id, v_final_qty, NOW(), NOW())
    ON CONFLICT (cart_id, product_id) DO UPDATE SET
      quantity = EXCLUDED.quantity,
      updated_at = NOW();
  END IF;

  RETURN public.organo_cart_get(p_cart_token, p_affiliate_token);
END;
$$;

-- 6. RPC: LIMPAR CARRINHO
CREATE OR REPLACE FUNCTION public.organo_cart_clear(p_cart_token TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cart_id BIGINT;
BEGIN
  SELECT id INTO v_cart_id FROM public.organo_carts WHERE cart_token = p_cart_token;
  IF v_cart_id IS NOT NULL THEN
    DELETE FROM public.organo_cart_items WHERE cart_id = v_cart_id;
  END IF;
  RETURN true;
END;
$$;

-- 7. RPC ATÔMICA: CRIAR PEDIDO A PARTIR DO CARRINHO (Valida e baixa estoque server-side!)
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

  -- Trava linhas de produtos envolvidos e calcula subtotal real server-side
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
    created_at, updated_at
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
    NOW(), NOW()
  )
  RETURNING id INTO v_order_id;

  -- Inserir itens e baixar estoque atomicamente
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

    UPDATE public.organo_products
    SET stock_quantity = GREATEST(0, stock_quantity - v_rec.quantity), updated_at = NOW()
    WHERE id = v_rec.product_id;
  END LOOP;

  -- Limpar carrinho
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

-- 8. RPC: MEUS PEDIDOS (Participante autenticado)
CREATE OR REPLACE FUNCTION public.organo_list_my_orders(p_affiliate_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_affiliate_id INTEGER;
  v_result JSONB;
BEGIN
  v_affiliate_id := public.organo_verify_affiliate_session(p_affiliate_token);
  IF v_affiliate_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada';
  END IF;

  SELECT COALESCE(jsonb_agg(
    to_jsonb(o) || jsonb_build_object(
      'items', COALESCE((
        SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id ASC)
        FROM public.organo_order_items i
        WHERE i.order_id = o.id
      ), '[]'::jsonb)
    ) ORDER BY o.created_at DESC
  ), '[]'::jsonb)
  INTO v_result
  FROM public.organo_orders o
  WHERE o.affiliate_id = v_affiliate_id;

  RETURN v_result;
END;
$$;

-- 9. RPC ADMIN: LISTAR PEDIDOS
CREATE OR REPLACE FUNCTION public.organo_admin_list_orders(
  p_session_token TEXT,
  p_status TEXT DEFAULT NULL,
  p_search TEXT DEFAULT NULL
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
    to_jsonb(o) || jsonb_build_object(
      'items', COALESCE((
        SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id ASC)
        FROM public.organo_order_items i
        WHERE i.order_id = o.id
      ), '[]'::jsonb)
    ) ORDER BY o.created_at DESC
  ), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT *
    FROM public.organo_orders
    WHERE (p_status IS NULL OR p_status = '' OR p_status = 'all' OR status = p_status)
      AND (
        p_search IS NULL OR TRIM(p_search) = ''
        OR order_number ILIKE '%' || TRIM(p_search) || '%'
        OR customer_name ILIKE '%' || TRIM(p_search) || '%'
        OR customer_email ILIKE '%' || TRIM(p_search) || '%'
      )
    ORDER BY created_at DESC
    LIMIT 200
  ) o;

  RETURN v_result;
END;
$$;

-- 10. RPC ADMIN: ATUALIZAR PEDIDO (Confirmar pagamento, status, rastreio)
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

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (v_admin_id, 'UPDATE_ORGANO_ORDER', 'organo_orders', v_row.id, to_jsonb(v_row), NOW());

  RETURN to_jsonb(v_row);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_verify_affiliate_session(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_cart_get(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_cart_upsert_item(TEXT, BIGINT, INTEGER, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_cart_clear(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_create_order(TEXT, JSONB, JSONB, TEXT, NUMERIC, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_list_my_orders(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_list_orders(TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_update_order(TEXT, BIGINT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
