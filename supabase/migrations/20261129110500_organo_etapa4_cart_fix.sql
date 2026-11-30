-- Fix: SELECT INTO sets variable to NULL when 0 rows match; use scalar subquery with COALESCE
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

  v_current_qty := COALESCE(
    (SELECT quantity FROM public.organo_cart_items WHERE cart_id = v_cart_id AND product_id = p_product_id),
    0
  );

  IF p_mode = 'set' THEN
    v_final_qty := COALESCE(p_quantity, 0);
  ELSE
    v_final_qty := v_current_qty + COALESCE(p_quantity, 0);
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
