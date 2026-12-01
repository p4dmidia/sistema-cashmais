-- ============================================================================
-- ORGANO CONECTA — RPC pública segura para consultar status de pagamento
-- Permite detectar tanto confirmação via Gateway (Mercado Pago) quanto
-- confirmação manual pelo Admin, sem expor dados sensíveis do pedido.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.organo_check_order_payment_status(
  p_order_number TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_ord RECORD;
BEGIN
  IF p_order_number IS NULL OR TRIM(p_order_number) = '' THEN
    RETURN jsonb_build_object('found', false, 'paid', false);
  END IF;

  SELECT order_number, payment_status, status, paid_at
  INTO v_ord
  FROM public.organo_orders
  WHERE order_number = TRIM(p_order_number)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'paid', false);
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'order_number', v_ord.order_number,
    'payment_status', v_ord.payment_status,
    'status', v_ord.status,
    'paid', (v_ord.payment_status = 'approved' OR v_ord.status IN ('paid', 'preparing', 'shipped', 'delivered')),
    'paid_at', v_ord.paid_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_check_order_payment_status(TEXT) TO anon, authenticated, service_role;
