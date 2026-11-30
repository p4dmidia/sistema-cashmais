-- =====================================================================
-- ORGANO CONECTA - ETAPA 3: MENSAGENS DE CONTATO DA LOJA
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.organo_contact_messages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  subject TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'replied', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organo_contact_messages_created ON public.organo_contact_messages(created_at DESC);

ALTER TABLE public.organo_contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "organo_contact_public_insert" ON public.organo_contact_messages;
CREATE POLICY "organo_contact_public_insert" ON public.organo_contact_messages
  FOR INSERT WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.organo_admin_list_contact_messages(p_session_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_result JSONB;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY m.created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM (SELECT * FROM public.organo_contact_messages ORDER BY created_at DESC LIMIT 200) m;
  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_admin_list_contact_messages(TEXT) TO anon, authenticated, service_role;
