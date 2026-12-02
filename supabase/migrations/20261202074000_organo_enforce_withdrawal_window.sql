-- ============================================================================
-- ORGANO CONECTA — Bloquear solicitação de saque fora da janela configurada
-- (padrão dias 5 a 10 de cada mês, configurável no Admin) para ambas as carteiras.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.organo_request_withdrawal(
  p_affiliate_token TEXT,
  p_wallet_source TEXT,
  p_amount NUMERIC,
  p_pix_key TEXT DEFAULT NULL,
  p_day_override INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_aff_id INTEGER;
  v_settings public.organo_mlm_settings;
  v_dash JSONB;
  v_available NUMERIC(12,2);
  v_pix TEXT;
  v_day INTEGER;
  v_fee NUMERIC(12,2);
  v_net NUMERIC(12,2);
  v_row public.organo_withdrawals;
BEGIN
  v_aff_id := public.organo_verify_affiliate_session(p_affiliate_token);
  IF v_aff_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada';
  END IF;

  IF p_wallet_source NOT IN ('referral', 'monthly') THEN
    RAISE EXCEPTION 'Carteira inválida (use referral ou monthly)';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Informe um valor válido para saque';
  END IF;

  SELECT * INTO v_settings FROM public.organo_mlm_settings WHERE id = 1;

  -- Validar janela de saque (horário de Brasília) para ambas as carteiras
  v_day := COALESCE(
    p_day_override,
    EXTRACT(DAY FROM (NOW() AT TIME ZONE 'America/Sao_Paulo'))::INTEGER
  );
  IF v_day < v_settings.monthly_withdrawal_day_start OR v_day > v_settings.monthly_withdrawal_day_end THEN
    RAISE EXCEPTION 'Solicitações de saque são permitidas apenas entre os dias % e % de cada mês',
      v_settings.monthly_withdrawal_day_start, v_settings.monthly_withdrawal_day_end;
  END IF;

  IF p_amount < v_settings.min_withdrawal_amount THEN
    RAISE EXCEPTION 'Valor mínimo para saque é R$ %', v_settings.min_withdrawal_amount;
  END IF;

  v_dash := public.organo_get_participant_dashboard(p_affiliate_token);
  v_pix := NULLIF(TRIM(COALESCE(p_pix_key, v_dash->'affiliate'->>'pix_key', '')), '');
  IF v_pix IS NULL THEN
    RAISE EXCEPTION 'Configure sua chave PIX no Perfil antes de solicitar saque';
  END IF;

  v_available := CASE
    WHEN p_wallet_source = 'referral' THEN (v_dash->'wallet'->>'referral_available')::NUMERIC
    ELSE (v_dash->'wallet'->>'monthly_available')::NUMERIC
  END;

  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Saldo insuficiente nesta carteira. Disponível: R$ %', v_available;
  END IF;

  v_fee := ROUND((p_amount * v_settings.withdrawal_fee_percentage) / 100.0, 2);
  v_net := GREATEST(0, p_amount - v_fee);

  INSERT INTO public.organo_withdrawals (
    affiliate_id, wallet_source, amount_requested, fee_amount, net_amount,
    pix_key, status, created_at, updated_at
  ) VALUES (
    v_aff_id, p_wallet_source, p_amount, v_fee, v_net,
    v_pix, 'pending', NOW(), NOW()
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;
