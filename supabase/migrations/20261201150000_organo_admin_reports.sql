-- ============================================================================
-- ORGANO CONECTA — RPC de Relatórios Gerenciais para o Painel Admin
-- Consolida faturamento, comissões, margem, séries diárias, top produtos e pedidos.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.organo_admin_get_reports(
  p_session_token TEXT,
  p_days INTEGER DEFAULT 30,
  p_order_type TEXT DEFAULT 'all'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_since TIMESTAMPTZ;
  v_gross_revenue NUMERIC(12,2) := 0;
  v_store_revenue NUMERIC(12,2) := 0;
  v_reg_revenue NUMERIC(12,2) := 0;
  v_orders_paid INTEGER := 0;
  v_orders_pending INTEGER := 0;
  v_ref_comm NUMERIC(12,2) := 0;
  v_net_comm NUMERIC(12,2) := 0;
  v_total_comm NUMERIC(12,2) := 0;
  v_new_affs INTEGER := 0;
  v_wd_paid NUMERIC(12,2) := 0;
  v_wd_pending NUMERIC(12,2) := 0;
  v_daily JSONB;
  v_top_products JSONB;
  v_orders JSONB;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);

  IF p_days IS NULL OR p_days <= 0 THEN
    v_since := '2020-01-01'::TIMESTAMPTZ;
  ELSE
    v_since := NOW() - (p_days || ' days')::INTERVAL;
  END IF;

  -- KPIs de Pedidos
  SELECT
    COALESCE(SUM(CASE WHEN payment_status = 'approved' THEN total_amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN payment_status = 'approved' AND order_type = 'store' THEN total_amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN payment_status = 'approved' AND order_type = 'registration_kit' THEN total_amount ELSE 0 END), 0),
    COUNT(*) FILTER (WHERE payment_status = 'approved'),
    COUNT(*) FILTER (WHERE payment_status <> 'approved' AND status <> 'cancelled')
  INTO v_gross_revenue, v_store_revenue, v_reg_revenue, v_orders_paid, v_orders_pending
  FROM public.organo_orders
  WHERE created_at >= v_since
    AND (p_order_type = 'all' OR order_type = p_order_type);

  -- KPIs de Comissões
  SELECT
    COALESCE(SUM(CASE WHEN entry_type = 'referral_bonus' AND status <> 'forfeited' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN entry_type IN ('network_commission', 'self_purchase_bonus') AND status <> 'forfeited' THEN amount ELSE 0 END), 0)
  INTO v_ref_comm, v_net_comm
  FROM public.organo_wallet_ledger
  WHERE created_at >= v_since;

  v_total_comm := v_ref_comm + v_net_comm;

  -- Novos participantes no período
  SELECT COUNT(*)
  INTO v_new_affs
  FROM public.affiliates
  WHERE created_at >= v_since;

  -- Saques PIX no período
  SELECT
    COALESCE(SUM(CASE WHEN status = 'paid' THEN net_amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status IN ('pending', 'approved') THEN net_amount ELSE 0 END), 0)
  INTO v_wd_paid, v_wd_pending
  FROM public.organo_withdrawals
  WHERE created_at >= v_since;

  -- Série diária (faturamento x comissões)
  WITH days AS (
    SELECT generate_series(
      DATE_TRUNC('day', GREATEST(v_since, NOW() - INTERVAL '90 days')),
      DATE_TRUNC('day', NOW()),
      INTERVAL '1 day'
    )::DATE AS d
  ),
  ord_day AS (
    SELECT
      DATE_TRUNC('day', created_at)::DATE AS d,
      COALESCE(SUM(CASE WHEN payment_status = 'approved' THEN total_amount ELSE 0 END), 0) AS rev,
      COUNT(*) FILTER (WHERE payment_status = 'approved') AS cnt
    FROM public.organo_orders
    WHERE created_at >= v_since
      AND (p_order_type = 'all' OR order_type = p_order_type)
    GROUP BY 1
  ),
  comm_day AS (
    SELECT
      DATE_TRUNC('day', created_at)::DATE AS d,
      COALESCE(SUM(CASE WHEN entry_type IN ('referral_bonus', 'network_commission', 'self_purchase_bonus') AND status <> 'forfeited' THEN amount ELSE 0 END), 0) AS comm
    FROM public.organo_wallet_ledger
    WHERE created_at >= v_since
    GROUP BY 1
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'date', TO_CHAR(days.d, 'YYYY-MM-DD'),
      'label', TO_CHAR(days.d, 'DD/MM'),
      'revenue', COALESCE(ord_day.rev, 0),
      'commissions', COALESCE(comm_day.comm, 0),
      'orders_count', COALESCE(ord_day.cnt, 0)
    ) ORDER BY days.d ASC
  ), '[]'::jsonb)
  INTO v_daily
  FROM days
  LEFT JOIN ord_day ON ord_day.d = days.d
  LEFT JOIN comm_day ON comm_day.d = days.d;

  -- Top 6 Produtos mais vendidos (pedidos pagos no período)
  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
  INTO v_top_products
  FROM (
    SELECT
      oi.product_name AS name,
      SUM(oi.quantity)::INTEGER AS quantity,
      ROUND(SUM(oi.line_total), 2) AS revenue
    FROM public.organo_order_items oi
    INNER JOIN public.organo_orders o ON o.id = oi.order_id
    WHERE o.created_at >= v_since
      AND o.payment_status = 'approved'
      AND (p_order_type = 'all' OR o.order_type = p_order_type)
    GROUP BY oi.product_name
    ORDER BY SUM(oi.line_total) DESC
    LIMIT 6
  ) t;

  -- Lista recente de pedidos no período (até 100)
  SELECT COALESCE(jsonb_agg(o_row), '[]'::jsonb)
  INTO v_orders
  FROM (
    SELECT
      o.id,
      o.order_number,
      o.order_type,
      o.customer_name,
      o.customer_email,
      o.total_amount,
      o.payment_method,
      o.payment_status,
      o.status,
      o.created_at
    FROM public.organo_orders o
    WHERE o.created_at >= v_since
      AND (p_order_type = 'all' OR o.order_type = p_order_type)
    ORDER BY o.created_at DESC
    LIMIT 100
  ) o_row;

  RETURN jsonb_build_object(
    'summary', jsonb_build_object(
      'gross_revenue', v_gross_revenue,
      'store_revenue', v_store_revenue,
      'registration_revenue', v_reg_revenue,
      'orders_paid', v_orders_paid,
      'orders_pending', v_orders_pending,
      'referral_commissions', v_ref_comm,
      'network_commissions', v_net_comm,
      'total_commissions', v_total_comm,
      'company_net_margin', GREATEST(0, v_gross_revenue - v_total_comm),
      'new_affiliates', v_new_affs,
      'withdrawals_paid', v_wd_paid,
      'withdrawals_pending', v_wd_pending
    ),
    'daily_series', v_daily,
    'top_products', v_top_products,
    'orders', v_orders
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_admin_get_reports(TEXT, INTEGER, TEXT) TO anon, authenticated, service_role;
