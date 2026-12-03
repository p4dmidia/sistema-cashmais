-- ============================================================================
-- ORGANO CONECTA — RPCs Rápidas para Escritório Virtual (Minha Rede e Tutoriais)
-- Elimina o duplo salto (Vercel Proxy -> Edge Function) e o loop N+1 recursivo
-- de 30-50 queries, substituindo tudo por 1 única CTE WITH RECURSIVE no Postgres.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.organo_get_video_tutorials()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_tutorials JSONB;
BEGIN
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', vt.id,
        'title', vt.title,
        'description', vt.description,
        'video_url', vt.video_url,
        'thumbnail_url', vt.thumbnail_url,
        'order_index', vt.order_index,
        'created_at', vt.created_at
      )
      ORDER BY vt.order_index ASC, vt.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_tutorials
  FROM public.video_tutorials vt
  WHERE vt.is_active = true;

  RETURN jsonb_build_object('tutorials', v_tutorials);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_get_video_tutorials() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.organo_get_network_overview(
  p_affiliate_token TEXT,
  p_max_depth INTEGER DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_root RECORD;
  v_depth INTEGER := GREATEST(1, LEAST(10, COALESCE(p_max_depth, 5)));
  v_tree_nodes JSONB;
  v_members JSONB;
  v_stats JSONB;
  v_root_directs INTEGER := 0;
BEGIN
  IF p_affiliate_token IS NULL OR TRIM(p_affiliate_token) = '' THEN
    RAISE EXCEPTION 'Sessão expirada. Faça login novamente.';
  END IF;

  SELECT a.id, a.full_name, a.email, a.cpf, a.created_at, a.last_access_at, a.position_slot
  INTO v_root
  FROM public.affiliate_sessions s
  JOIN public.affiliates a ON a.id = s.affiliate_id
  WHERE s.session_token = TRIM(p_affiliate_token)
    AND s.expires_at > NOW()
    AND a.is_active = true
  LIMIT 1;

  IF v_root.id IS NULL THEN
    RAISE EXCEPTION 'Sessão expirada. Faça login novamente.';
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_root_directs
  FROM public.affiliates
  WHERE sponsor_id = v_root.id;

  WITH RECURSIVE net AS (
    SELECT
      a.id,
      a.sponsor_id,
      a.full_name,
      a.email,
      a.cpf,
      a.created_at,
      a.last_access_at,
      a.position_slot,
      a.is_active,
      1 AS level,
      ARRAY[v_root.id, a.id] AS path
    FROM public.affiliates a
    WHERE a.sponsor_id = v_root.id
      AND a.is_active = true

    UNION ALL

    SELECT
      c.id,
      c.sponsor_id,
      c.full_name,
      c.email,
      c.cpf,
      c.created_at,
      c.last_access_at,
      c.position_slot,
      c.is_active,
      n.level + 1 AS level,
      n.path || c.id AS path
    FROM public.affiliates c
    JOIN net n ON c.sponsor_id = n.id
    WHERE n.level < 10
      AND c.is_active = true
      AND NOT (c.id = ANY(n.path))
  ),
  direct_counts AS (
    SELECT sponsor_id, COUNT(*)::INTEGER AS cnt
    FROM public.affiliates
    WHERE sponsor_id IN (SELECT id FROM net)
    GROUP BY sponsor_id
  ),
  order_counts AS (
    SELECT affiliate_id, COUNT(*)::INTEGER AS cnt
    FROM public.organo_orders
    WHERE affiliate_id IN (SELECT id FROM net)
      AND payment_status = 'approved'
    GROUP BY affiliate_id
  ),
  enriched AS (
    SELECT
      n.id,
      n.sponsor_id,
      n.full_name,
      n.email,
      n.cpf,
      n.created_at,
      n.last_access_at,
      n.position_slot,
      n.level,
      COALESCE(dc.cnt, 0) AS direct_referrals,
      COALESCE(oc.cnt, 0) AS total_purchases,
      (
        (n.last_access_at IS NOT NULL AND n.last_access_at > NOW() - INTERVAL '30 days')
        OR COALESCE(oc.cnt, 0) > 0
      ) AS is_active_this_month
    FROM net n
    LEFT JOIN direct_counts dc ON dc.sponsor_id = n.id
    LEFT JOIN order_counts oc ON oc.affiliate_id = n.id
  )
  SELECT
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', e.id::TEXT,
            'sponsor_id', e.sponsor_id::TEXT,
            'name', COALESCE(NULLIF(TRIM(e.full_name), ''), e.cpf, 'Afiliado'),
            'email', e.email,
            'cpf', COALESCE(e.cpf, ''),
            'active', (e.is_active_this_month OR e.direct_referrals > 0),
            'level', e.level,
            'signup_date', e.created_at,
            'position_slot', e.position_slot,
            'direct_referrals', e.direct_referrals
          )
          ORDER BY e.level ASC, e.position_slot ASC NULLS LAST, e.created_at ASC
        )
        FROM enriched e
        WHERE e.level <= v_depth
      ),
      '[]'::jsonb
    ),
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', e.id,
            'email', e.email,
            'cpf', COALESCE(e.cpf, 'N/A'),
            'level', e.level,
            'is_active_this_month', e.is_active_this_month,
            'last_purchase_date', COALESCE(e.last_access_at, e.created_at),
            'total_purchases', e.total_purchases,
            'created_at', e.created_at
          )
          ORDER BY e.level ASC, e.created_at DESC
        )
        FROM enriched e
      ),
      '[]'::jsonb
    ),
    (
      SELECT jsonb_build_object(
        'level1', COUNT(*) FILTER (WHERE level = 1),
        'level2', COUNT(*) FILTER (WHERE level = 2),
        'level3', COUNT(*) FILTER (WHERE level = 3),
        'level4', COUNT(*) FILTER (WHERE level = 4),
        'level5', COUNT(*) FILTER (WHERE level = 5),
        'level6', COUNT(*) FILTER (WHERE level = 6),
        'level7', COUNT(*) FILTER (WHERE level = 7),
        'level8', COUNT(*) FILTER (WHERE level = 8),
        'level9', COUNT(*) FILTER (WHERE level = 9),
        'level10', COUNT(*) FILTER (WHERE level = 10),
        'total_active', COUNT(*) FILTER (WHERE is_active_this_month),
        'total_inactive', COUNT(*) FILTER (WHERE NOT is_active_this_month)
      )
      FROM enriched
    )
  INTO v_tree_nodes, v_members, v_stats;

  RETURN jsonb_build_object(
    'root', jsonb_build_object(
      'id', v_root.id::TEXT,
      'name', COALESCE(NULLIF(TRIM(v_root.full_name), ''), v_root.cpf, 'Afiliado'),
      'email', v_root.email,
      'cpf', COALESCE(v_root.cpf, ''),
      'active', true,
      'level', 0,
      'signup_date', v_root.created_at,
      'position_slot', v_root.position_slot,
      'direct_referrals', v_root_directs
    ),
    'tree_nodes', v_tree_nodes,
    'members', v_members,
    'stats', v_stats
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_get_network_overview(TEXT, INTEGER) TO anon, authenticated, service_role;
