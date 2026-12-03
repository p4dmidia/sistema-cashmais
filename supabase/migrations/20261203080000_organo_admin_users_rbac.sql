-- ============================================================================
-- ORGANO CONECTA — Gestão de Usuários Administrativos & Permissões Granulares
-- Permite que o Super Admin (cashmais) crie, edite, ative/desative e exclua
-- usuários do painel Admin com controle de visibilidade por tela e opções.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS permissions JSONB;

-- Garante que o usuário principal (cashmais) seja sempre Super Admin
UPDATE public.admin_users
SET is_super_admin = true
WHERE LOWER(username) IN ('organo', 'cashmais')
   OR id = (SELECT MIN(id) FROM public.admin_users);

-- 1) Retorna perfil + permissões do admin autenticado (rápido e direto)
CREATE OR REPLACE FUNCTION public.organo_admin_get_my_permissions(
  p_session_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin RECORD;
BEGIN
  IF p_session_token IS NULL OR TRIM(p_session_token) = '' THEN
    RAISE EXCEPTION 'Sessão administrativa ausente.';
  END IF;

  SELECT
    au.id,
    au.username,
    au.email,
    au.full_name,
    au.is_active,
    au.is_super_admin,
    au.permissions
  INTO v_admin
  FROM public.admin_sessions s
  JOIN public.admin_users au ON au.id = s.admin_user_id
  WHERE s.session_token = TRIM(p_session_token)
    AND s.expires_at > NOW()
    AND au.is_active = true
  LIMIT 1;

  IF v_admin.id IS NULL THEN
    RAISE EXCEPTION 'Sessão administrativa inválida ou expirada.';
  END IF;

  RETURN jsonb_build_object(
    'id', v_admin.id,
    'username', v_admin.username,
    'email', v_admin.email,
    'full_name', v_admin.full_name,
    'is_active', v_admin.is_active,
    'is_super_admin', (v_admin.is_super_admin OR LOWER(v_admin.username) IN ('organo', 'cashmais')),
    'permissions', v_admin.permissions
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_admin_get_my_permissions(TEXT) TO anon, authenticated, service_role;

-- Helper interno: valida se o chamador pode gerenciar usuários admin
CREATE OR REPLACE FUNCTION public._organo_assert_can_manage_admins(
  p_session_token TEXT,
  p_require_write BOOLEAN DEFAULT false
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_caller RECORD;
  v_perm JSONB;
  v_can_view BOOLEAN;
  v_can_manage BOOLEAN;
BEGIN
  IF p_session_token IS NULL OR TRIM(p_session_token) = '' THEN
    RAISE EXCEPTION 'Sessão administrativa ausente.';
  END IF;

  SELECT au.id, au.username, au.is_active, au.is_super_admin, au.permissions
  INTO v_caller
  FROM public.admin_sessions s
  JOIN public.admin_users au ON au.id = s.admin_user_id
  WHERE s.session_token = TRIM(p_session_token)
    AND s.expires_at > NOW()
    AND au.is_active = true
  LIMIT 1;

  IF v_caller.id IS NULL THEN
    RAISE EXCEPTION 'Sessão administrativa inválida ou expirada.';
  END IF;

  IF v_caller.is_super_admin OR LOWER(v_caller.username) IN ('organo', 'cashmais') OR v_caller.permissions IS NULL THEN
    RETURN v_caller.id;
  END IF;

  v_perm := v_caller.permissions->'admin_users';
  v_can_view := COALESCE((v_perm->>'enabled')::BOOLEAN, false);
  v_can_manage := v_can_view AND COALESCE(v_perm->'options' ? 'manage', false);

  IF p_require_write AND NOT v_can_manage THEN
    RAISE EXCEPTION 'Sem permissão para alterar usuários administrativos.';
  END IF;
  IF NOT v_can_view THEN
    RAISE EXCEPTION 'Sem permissão para visualizar usuários administrativos.';
  END IF;

  RETURN v_caller.id;
END;
$$;

-- 2) Listar todos os usuários administrativos
CREATE OR REPLACE FUNCTION public.organo_admin_list_users(
  p_session_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_list JSONB;
BEGIN
  PERFORM public._organo_assert_can_manage_admins(p_session_token, false);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', au.id,
        'username', au.username,
        'email', au.email,
        'full_name', au.full_name,
        'is_active', au.is_active,
        'is_super_admin', (au.is_super_admin OR LOWER(au.username) IN ('organo', 'cashmais')),
        'is_primary_super_admin', (LOWER(au.username) IN ('organo', 'cashmais')),
        'permissions', au.permissions,
        'created_at', au.created_at,
        'updated_at', au.updated_at
      )
      ORDER BY (LOWER(au.username) IN ('organo', 'cashmais')) DESC, au.id ASC
    ),
    '[]'::jsonb
  )
  INTO v_list
  FROM public.admin_users au;

  RETURN jsonb_build_object('users', v_list);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_admin_list_users(TEXT) TO anon, authenticated, service_role;

-- 3) Criar ou atualizar usuário administrativo
CREATE OR REPLACE FUNCTION public.organo_admin_upsert_user(
  p_session_token TEXT,
  p_id BIGINT DEFAULT NULL,
  p_full_name TEXT DEFAULT NULL,
  p_username TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_password TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true,
  p_is_super_admin BOOLEAN DEFAULT false,
  p_permissions JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_clean_username TEXT := LOWER(TRIM(COALESCE(p_username, '')));
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_clean_name TEXT := TRIM(COALESCE(p_full_name, ''));
  v_existing RECORD;
  v_saved_id BIGINT;
BEGIN
  PERFORM public._organo_assert_can_manage_admins(p_session_token, true);

  IF LENGTH(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'Nome completo é obrigatório.';
  END IF;
  IF LENGTH(v_clean_username) < 3 THEN
    RAISE EXCEPTION 'Login (usuário) deve ter ao menos 3 caracteres.';
  END IF;
  IF v_clean_username ~ '\s' THEN
    RAISE EXCEPTION 'Login (usuário) não pode conter espaços.';
  END IF;
  IF v_clean_email = '' THEN
    v_clean_email := v_clean_username || '@organoconecta.local';
  END IF;

  IF p_id IS NULL THEN
    -- Criação
    IF p_password IS NULL OR LENGTH(TRIM(p_password)) < 6 THEN
      RAISE EXCEPTION 'A senha deve ter no mínimo 6 caracteres.';
    END IF;

    IF EXISTS (SELECT 1 FROM public.admin_users WHERE LOWER(username) = v_clean_username) THEN
      RAISE EXCEPTION 'Já existe um usuário administrativo com o login "%".', v_clean_username;
    END IF;

    INSERT INTO public.admin_users (
      username,
      email,
      full_name,
      password_hash,
      is_active,
      is_super_admin,
      permissions,
      created_at,
      updated_at
    ) VALUES (
      v_clean_username,
      v_clean_email,
      v_clean_name,
      crypt(p_password, gen_salt('bf', 10)),
      COALESCE(p_is_active, true),
      COALESCE(p_is_super_admin, false),
      COALESCE(p_permissions, '{}'::jsonb),
      NOW(),
      NOW()
    )
    RETURNING id INTO v_saved_id;
  ELSE
    -- Atualização
    SELECT * INTO v_existing FROM public.admin_users WHERE id = p_id;
    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'Usuário administrativo não encontrado.';
    END IF;

    IF LOWER(v_existing.username) IN ('organo', 'cashmais') THEN
      -- Protege o Super Admin principal contra desativação ou perda de privilégio
      IF NOT COALESCE(p_is_active, true) THEN
        RAISE EXCEPTION 'O Super Admin principal (cashmais) não pode ser desativado.';
      END IF;
      p_is_super_admin := true;
      v_clean_username := v_existing.username;
    ELSE
      IF EXISTS (
        SELECT 1 FROM public.admin_users
        WHERE LOWER(username) = v_clean_username AND id <> p_id
      ) THEN
        RAISE EXCEPTION 'Já existe outro usuário administrativo com o login "%".', v_clean_username;
      END IF;
    END IF;

    IF p_password IS NOT NULL AND LENGTH(TRIM(p_password)) > 0 AND LENGTH(TRIM(p_password)) < 6 THEN
      RAISE EXCEPTION 'A nova senha deve ter no mínimo 6 caracteres.';
    END IF;

    UPDATE public.admin_users
    SET
      username = v_clean_username,
      email = v_clean_email,
      full_name = v_clean_name,
      password_hash = CASE
        WHEN p_password IS NOT NULL AND LENGTH(TRIM(p_password)) >= 6
          THEN crypt(p_password, gen_salt('bf', 10))
        ELSE password_hash
      END,
      is_active = COALESCE(p_is_active, true),
      is_super_admin = COALESCE(p_is_super_admin, false),
      permissions = COALESCE(p_permissions, '{}'::jsonb),
      updated_at = NOW()
    WHERE id = p_id
    RETURNING id INTO v_saved_id;

    -- Se foi desativado, encerra sessões ativas do usuário imediatamente
    IF NOT COALESCE(p_is_active, true) THEN
      DELETE FROM public.admin_sessions WHERE admin_user_id = p_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('success', true, 'id', v_saved_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_admin_upsert_user(TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, JSONB) TO anon, authenticated, service_role;

-- 4) Excluir usuário administrativo
CREATE OR REPLACE FUNCTION public.organo_admin_delete_user(
  p_session_token TEXT,
  p_target_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_caller_id INTEGER;
  v_target RECORD;
BEGIN
  v_caller_id := public._organo_assert_can_manage_admins(p_session_token, true);

  SELECT * INTO v_target FROM public.admin_users WHERE id = p_target_id;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Usuário administrativo não encontrado.';
  END IF;
  IF LOWER(v_target.username) IN ('organo', 'cashmais') THEN
    RAISE EXCEPTION 'O Super Admin principal (cashmais) não pode ser excluído.';
  END IF;
  IF v_target.id = v_caller_id THEN
    RAISE EXCEPTION 'Você não pode excluir o próprio usuário logado.';
  END IF;

  DELETE FROM public.admin_sessions WHERE admin_user_id = p_target_id;
  DELETE FROM public.admin_users WHERE id = p_target_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.organo_admin_delete_user(TEXT, BIGINT) TO anon, authenticated, service_role;
