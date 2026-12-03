-- ============================================================================
-- ORGANO CONECTA — RPC Rápida para Gestão de Participantes (Admin)
-- Substitui o loop N+1 de 40+ queries sequenciais + duplo salto Proxy/Edge
-- por 1 única consulta SQL agregada (< 80ms) retornando stats + lista paginada.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.organo_admin_get_affiliates_overview(
  p_session_token TEXT,
  p_page INTEGER DEFAULT 1,
  p_limit INTEGER DEFAULT 20,
  p_search TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id INTEGER;
  v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
  v_limit INTEGER := GREATEST(1, LEAST(100, COALESCE(p_limit, 20)));
  v_offset INTEGER := (v_page - 1) * v_limit;
  v_search TEXT := TRIM(COALESCE(p_search, ''));
  v_clean_digits TEXT := REGEXP_REPLACE(v_search, '\D', '', 'g');
  v_total BIGINT := 0;
  v_affiliates JSONB := '[]'::jsonb;
  v_stats JSONB;
  v_month_start TIMESTAMPTZ := date_trunc('month', NOW());
BEGIN
  IF p_session_token IS NULL OR TRIM(p_session_token) = '' THEN
    RAISE EXCEPTION 'Sessão administrativa ausente.';
  END IF;

  SELECT s.admin_user_id INTO v_admin_id
  FROM public.admin_sessions s
  JOIN public.admin_users au ON au.id = s.admin_user_id
  WHERE s.session_token = TRIM(p_session_token)
    AND s.expires_at > NOW()
    AND au.is_active = true
  LIMIT 1;

  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Sessão administrativa inválida ou expirada.';
  END IF;

  -- 1) Estatísticas globais em 1 passada
  SELECT jsonb_build_object(
    'totalActive', COUNT(*) FILTER (WHERE is_active = true),
    'totalInactive', COUNT(*) FILTER (WHERE COALESCE(is_active, false) = false),
    'totalCashbackGenerated', COALESCE((
      SELECT SUM(amount) FROM public.organo_wallet_entries
      WHERE status IN ('available', 'released', 'paid')
    ), 0),
    'totalCommissionsPending', COALESCE((
      SELECT SUM(amount) FROM public.organo_wallet_entries
      WHERE status IN ('blocked', 'pending_release')
    ), 0),
    'newAffiliatesThisMonth', COUNT(*) FILTER (WHERE created_at >= v_month_start)
  )
  INTO v_stats
  FROM public.affiliates;

  -- 2) Contagem total filtrada
  SELECT COUNT(*)
  INTO v_total
  FROM public.affiliates a
  WHERE v_search = ''
     OR a.full_name ILIKE '%' || v_search || '%'
     OR a.email ILIKE '%' || v_search || '%'
     OR a.referral_code ILIKE '%' || v_search || '%'
     OR a.cpf ILIKE '%' || v_search || '%'
     OR (v_clean_digits <> '' AND a.cpf ILIKE '%' || v_clean_digits || '%');

  -- 3) Página de participantes já enriquecida com indicações e saldos em 1 única CTE
  WITH page_rows AS (
    SELECT
      a.id,
      a.full_name,
      a.email,
      a.cpf,
      a.phone,
      a.referral_code,
      a.sponsor_id,
      a.is_active,
      a.is_verified,
      a.created_at,
      a.last_access_at
    FROM public.affiliates a
    WHERE v_search = ''
       OR a.full_name ILIKE '%' || v_search || '%'
       OR a.email ILIKE '%' || v_search || '%'
       OR a.referral_code ILIKE '%' || v_search || '%'
       OR a.cpf ILIKE '%' || v_search || '%'
       OR (v_clean_digits <> '' AND a.cpf ILIKE '%' || v_clean_digits || '%')
    ORDER BY a.created_at DESC
    LIMIT v_limit OFFSET v_offset
  ),
  direct_counts AS (
    SELECT sponsor_id, COUNT(*)::INTEGER AS cnt
    FROM public.affiliates
    WHERE sponsor_id IN (SELECT id FROM page_rows)
    GROUP BY sponsor_id
  ),
  wallet_totals AS (
    SELECT
      affiliate_id,
      COALESCE(SUM(amount) FILTER (WHERE status IN ('available', 'released', 'paid')), 0)::NUMERIC(12,2) AS earned,
      COALESCE(SUM(amount) FILTER (WHERE status IN ('blocked', 'pending_release')), 0)::NUMERIC(12,2) AS pending
    FROM public.organo_wallet_entries
    WHERE affiliate_id IN (SELECT id FROM page_rows)
    GROUP BY affiliate_id
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pr.id,
        'full_name', pr.full_name,
        'email', pr.email,
        'cpf', pr.cpf,
        'whatsapp', pr.phone,
        'referral_code', pr.referral_code,
        'sponsor_id', pr.sponsor_id,
        'is_active', COALESCE(pr.is_active, false),
        'is_verified', COALESCE(pr.is_verified, false),
        'created_at', pr.created_at,
        'last_access_at', pr.last_access_at,
        'direct_referrals', COALESCE(dc.cnt, 0),
        'total_cashback', COALESCE(wt.earned, 0),
        'pending_commissions', COALESCE(wt.pending, 0)
      )
      ORDER BY pr.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_affiliates
  FROM page_rows pr
  LEFT JOIN direct_counts dc ON dc.sponsor_id = pr.id
  LEFT JOIN wallet_totals wt ON wt.affiliate_id = pr.id;

  RETURN jsonb_build_object(
    'stats', v_stats,
    'affiliates', v_affiliates,
    'pagination', jsonb_build_object(
      'page', v_page,
      'limit', v_limit,
      'total', v_total,
      'totalPages', GREATEST(1, CEIL(v_total::NUMERIC / v_limit)::INTEGER)
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_admin_get_affiliates_overview(TEXT, INTEGER, INTEGER, TEXT) TO anon, authenticated, service_role;
