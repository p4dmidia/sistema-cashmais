-- ============================================================================
-- ORGANO CONECTA — Automação 100% dentro do Banco de Dados (pg_cron)
-- 1) Todo dia 01 às 00:05 (horário de Brasília / 03:05 UTC):
--    Fecha automaticamente o mês anterior (consolida ativos, expira inativos,
--    confirma pontos vitalícios e atualiza o Plano de Carreira 7 Estrelas).
-- 2) Todo dia 05 às 00:10 (horário de Brasília / 03:10 UTC):
--    Libera automaticamente os saldos aprovados para saque (dias 5 a 10).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 1. Função automática de Fechamento Mensal (idempotente)
CREATE OR REPLACE FUNCTION public.organo_cron_monthly_closing(
  p_reference_month TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_ref_month TEXT;
  v_active_count INTEGER := 0;
  v_inactive_count INTEGER := 0;
  v_comm_approved NUMERIC(12,2) := 0;
  v_comm_forfeited NUMERIC(12,2) := 0;
  v_self_approved NUMERIC(12,2) := 0;
  v_points_confirmed NUMERIC(12,2) := 0;
  v_points_forfeited NUMERIC(12,2) := 0;
  v_closing public.organo_monthly_closings;
  v_rec RECORD;
BEGIN
  -- Competência padrão: mês anterior no horário de Brasília
  v_ref_month := COALESCE(
    NULLIF(TRIM(p_reference_month), ''),
    TO_CHAR((NOW() AT TIME ZONE 'America/Sao_Paulo') - INTERVAL '1 month', 'YYYY-MM')
  );

  -- Idempotente: se já foi fechado (manual ou automaticamente), não faz nada
  IF EXISTS (SELECT 1 FROM public.organo_monthly_closings WHERE reference_month = v_ref_month) THEN
    RETURN jsonb_build_object('skipped', true, 'reason', 'already_closed', 'reference_month', v_ref_month);
  END IF;

  -- Contar ativos / inativos
  SELECT COUNT(*) INTO v_active_count
  FROM public.organo_monthly_activations
  WHERE reference_month = v_ref_month AND is_active = true;

  SELECT COUNT(*) INTO v_inactive_count
  FROM public.affiliates a
  WHERE a.is_active = true
    AND NOT EXISTS (
      SELECT 1 FROM public.organo_monthly_activations m
      WHERE m.affiliate_id = a.id AND m.reference_month = v_ref_month AND m.is_active = true
    );

  -- Calcular totais antes de atualizar status
  SELECT COALESCE(SUM(w.amount), 0) INTO v_self_approved
  FROM public.organo_wallet_ledger w
  WHERE w.reference_month = v_ref_month
    AND w.entry_type = 'self_purchase_bonus'
    AND w.status = 'blocked';

  SELECT COALESCE(SUM(w.amount), 0) INTO v_comm_approved
  FROM public.organo_wallet_ledger w
  INNER JOIN public.organo_monthly_activations m
    ON m.affiliate_id = w.affiliate_id AND m.reference_month = w.reference_month AND m.is_active = true
  WHERE w.reference_month = v_ref_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked';

  SELECT COALESCE(SUM(w.amount), 0) INTO v_comm_forfeited
  FROM public.organo_wallet_ledger w
  WHERE w.reference_month = v_ref_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked'
    AND NOT EXISTS (
      SELECT 1 FROM public.organo_monthly_activations m
      WHERE m.affiliate_id = w.affiliate_id AND m.reference_month = w.reference_month AND m.is_active = true
    );

  -- 1. Compra própria -> pending_release
  UPDATE public.organo_wallet_ledger
  SET status = 'pending_release', updated_at = NOW()
  WHERE reference_month = v_ref_month
    AND entry_type = 'self_purchase_bonus'
    AND status = 'blocked';

  -- 2. Comissões de rede de ATIVOS -> pending_release
  UPDATE public.organo_wallet_ledger w
  SET status = 'pending_release', updated_at = NOW()
  FROM public.organo_monthly_activations m
  WHERE w.affiliate_id = m.affiliate_id
    AND w.reference_month = m.reference_month
    AND m.is_active = true
    AND w.reference_month = v_ref_month
    AND w.entry_type = 'network_commission'
    AND w.status = 'blocked';

  -- 3. Comissões de rede de INATIVOS -> forfeited
  UPDATE public.organo_wallet_ledger
  SET status = 'forfeited', updated_at = NOW()
  WHERE reference_month = v_ref_month
    AND entry_type = 'network_commission'
    AND status = 'blocked';

  -- 4. Pontos de ATIVOS -> confirmed
  UPDATE public.organo_points_ledger p
  SET status = 'confirmed', confirmed_at = NOW()
  WHERE p.reference_month = v_ref_month
    AND p.status = 'pending'
    AND (
      p.source_type = 'self_purchase_bonus'
      OR EXISTS (
        SELECT 1 FROM public.organo_monthly_activations m
        WHERE m.affiliate_id = p.affiliate_id AND m.reference_month = p.reference_month AND m.is_active = true
      )
    );

  -- 5. Pontos de INATIVOS -> forfeited
  UPDATE public.organo_points_ledger
  SET status = 'forfeited'
  WHERE reference_month = v_ref_month
    AND status = 'pending';

  SELECT
    COALESCE(SUM(CASE WHEN status = 'confirmed' THEN points ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status = 'forfeited' THEN points ELSE 0 END), 0)
  INTO v_points_confirmed, v_points_forfeited
  FROM public.organo_points_ledger
  WHERE reference_month = v_ref_month;

  -- 6. Somar pontos confirmados no acumulado vitalício e sincronizar Plano 7 Estrelas
  FOR v_rec IN
    SELECT affiliate_id, SUM(points) AS pts
    FROM public.organo_points_ledger
    WHERE reference_month = v_ref_month AND status = 'confirmed'
    GROUP BY affiliate_id
  LOOP
    UPDATE public.affiliates
    SET total_points = COALESCE(total_points, 0) + v_rec.pts, updated_at = NOW()
    WHERE id = v_rec.affiliate_id;

    PERFORM public.organo_sync_affiliate_career(v_rec.affiliate_id);
  END LOOP;

  -- 7. Registrar fechamento mensal (closed_by_admin_id = NULL indica execução automática)
  INSERT INTO public.organo_monthly_closings (
    reference_month, status,
    active_affiliates_count, inactive_affiliates_count,
    total_commissions_approved, total_commissions_forfeited,
    total_self_bonus_approved, total_points_confirmed, total_points_forfeited,
    closed_by_admin_id, closed_at, created_at
  ) VALUES (
    v_ref_month, 'closed',
    v_active_count, v_inactive_count,
    v_comm_approved, v_comm_forfeited,
    v_self_approved, v_points_confirmed, v_points_forfeited,
    NULL, NOW(), NOW()
  )
  RETURNING * INTO v_closing;

  RETURN to_jsonb(v_closing);
END;
$$;

-- 2. Função automática de Liberação de Saldos no Dia 05 (idempotente)
CREATE OR REPLACE FUNCTION public.organo_cron_release_monthly_balances(
  p_reference_month TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_ref_month TEXT;
  v_closing public.organo_monthly_closings;
  v_released_count INTEGER := 0;
  v_released_total NUMERIC(12,2) := 0;
BEGIN
  v_ref_month := COALESCE(
    NULLIF(TRIM(p_reference_month), ''),
    TO_CHAR((NOW() AT TIME ZONE 'America/Sao_Paulo') - INTERVAL '1 month', 'YYYY-MM')
  );

  -- Garante que o fechamento já rodou antes de liberar
  IF NOT EXISTS (SELECT 1 FROM public.organo_monthly_closings WHERE reference_month = v_ref_month) THEN
    PERFORM public.organo_cron_monthly_closing(v_ref_month);
  END IF;

  SELECT * INTO v_closing
  FROM public.organo_monthly_closings
  WHERE reference_month = v_ref_month
  FOR UPDATE;

  IF v_closing.id IS NULL OR v_closing.status = 'released' THEN
    RETURN jsonb_build_object('skipped', true, 'reason', 'already_released', 'reference_month', v_ref_month);
  END IF;

  SELECT COUNT(*), COALESCE(SUM(amount), 0)
  INTO v_released_count, v_released_total
  FROM public.organo_wallet_ledger
  WHERE reference_month = v_ref_month AND status = 'pending_release';

  UPDATE public.organo_wallet_ledger
  SET status = 'available', released_at = NOW(), updated_at = NOW()
  WHERE reference_month = v_ref_month AND status = 'pending_release';

  UPDATE public.organo_monthly_closings
  SET status = 'released', released_by_admin_id = NULL, released_at = NOW()
  WHERE id = v_closing.id
  RETURNING * INTO v_closing;

  RETURN jsonb_build_object(
    'closing', to_jsonb(v_closing),
    'released_entries', v_released_count,
    'released_total', v_released_total
  );
END;
$$;

-- 3. Agendar jobs no pg_cron (remove se já existirem para evitar duplicação)
DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'organo_auto_monthly_closing';
  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;

  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'organo_auto_release_monthly_balances';
  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
END;
$$;

-- Todo dia 01 às 03:05 UTC (= 00:05 horário de Brasília)
SELECT cron.schedule(
  'organo_auto_monthly_closing',
  '5 3 1 * *',
  $$SELECT public.organo_cron_monthly_closing();$$
);

-- Todo dia 05 às 03:10 UTC (= 00:10 horário de Brasília)
SELECT cron.schedule(
  'organo_auto_release_monthly_balances',
  '10 3 5 * *',
  $$SELECT public.organo_cron_release_monthly_balances();$$
);
