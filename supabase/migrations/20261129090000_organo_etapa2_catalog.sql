-- =====================================================================
-- ORGANO CONECTA - ETAPA 2: CATÁLOGO DE PRODUTOS, CATEGORIAS E BANNERS
-- 100% idempotente, isolado em tabelas organo_*, sem afetar dados CashMais
-- =====================================================================

-- 1. CATEGORIAS DE PRODUTOS
CREATE TABLE IF NOT EXISTS public.organo_categories (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.organo_categories (name, slug, description, display_order, is_active) VALUES
  ('Chás & Bebidas Naturais', 'chas-bebidas', 'Bebidas vegetais e compostos de ervas naturais Grupo Organo', 1, true),
  ('Suplementos', 'suplementos', 'Suplementação natural para saúde e bem-estar diário', 2, true),
  ('Bem-Estar', 'bem-estar', 'Produtos naturais para qualidade de vida', 3, true),
  ('Kits', 'kits', 'Combinações especiais Organo', 4, true)
ON CONFLICT (slug) DO NOTHING;

-- 2. PRODUTOS DO E-COMMERCE ORGANO CONECTA
CREATE TABLE IF NOT EXISTS public.organo_products (
  id BIGSERIAL PRIMARY KEY,
  category_id BIGINT NULL REFERENCES public.organo_categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  sku TEXT,
  short_description TEXT,
  description TEXT,
  main_image_url TEXT,
  gallery_urls JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Preços (Varejo p/ visitantes + Participante MMN)
  retail_price NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (retail_price >= 0),
  compare_at_price NUMERIC(10,2) NULL CHECK (compare_at_price IS NULL OR compare_at_price >= 0),
  member_price NUMERIC(10,2) NOT NULL DEFAULT 65.00 CHECK (member_price >= 0),
  installments_count INTEGER NOT NULL DEFAULT 9 CHECK (installments_count >= 1 AND installments_count <= 24),

  -- Estoque e Logística
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 500 CHECK (weight_grams >= 0),
  width_cm NUMERIC(6,2) NOT NULL DEFAULT 10,
  height_cm NUMERIC(6,2) NOT NULL DEFAULT 20,
  length_cm NUMERIC(6,2) NOT NULL DEFAULT 10,

  -- Vitrines e Regras MMN
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  is_launch BOOLEAN NOT NULL DEFAULT false,
  is_bestseller BOOLEAN NOT NULL DEFAULT false,
  is_starter_kit_eligible BOOLEAN NOT NULL DEFAULT true,
  commission_enabled BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organo_products_active_order ON public.organo_products(is_active, display_order, id DESC);
CREATE INDEX IF NOT EXISTS idx_organo_products_category ON public.organo_products(category_id);
CREATE INDEX IF NOT EXISTS idx_organo_products_featured ON public.organo_products(is_featured) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_organo_products_launch ON public.organo_products(is_launch) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_organo_products_bestseller ON public.organo_products(is_bestseller) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_organo_products_kit ON public.organo_products(is_starter_kit_eligible) WHERE is_active = true;

-- 3. BANNERS DO CARROSSEL DA HOME
CREATE TABLE IF NOT EXISTS public.organo_banners (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT,
  image_desktop_url TEXT NOT NULL,
  image_mobile_url TEXT,
  link_url TEXT,
  button_text TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organo_banners_active_order ON public.organo_banners(is_active, display_order, id ASC);

-- 4. RLS (Leitura pública rápida para o e-commerce; escrita protegida por RPC Admin)
ALTER TABLE public.organo_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organo_banners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "organo_categories_public_read" ON public.organo_categories;
CREATE POLICY "organo_categories_public_read" ON public.organo_categories
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "organo_products_public_read" ON public.organo_products;
CREATE POLICY "organo_products_public_read" ON public.organo_products
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "organo_banners_public_read" ON public.organo_banners;
CREATE POLICY "organo_banners_public_read" ON public.organo_banners
  FOR SELECT USING (true);

-- 5. BUCKET PÚBLICO DE MÍDIA NO SUPABASE STORAGE (Produtos e Banners)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'organo-media',
  'organo-media',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml'];

DROP POLICY IF EXISTS "organo_media_public_select" ON storage.objects;
CREATE POLICY "organo_media_public_select" ON storage.objects
  FOR SELECT USING (bucket_id = 'organo-media');

DROP POLICY IF EXISTS "organo_media_upload" ON storage.objects;
CREATE POLICY "organo_media_upload" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'organo-media');

DROP POLICY IF EXISTS "organo_media_update" ON storage.objects;
CREATE POLICY "organo_media_update" ON storage.objects
  FOR UPDATE USING (bucket_id = 'organo-media');

DROP POLICY IF EXISTS "organo_media_delete" ON storage.objects;
CREATE POLICY "organo_media_delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'organo-media');

-- 6. RPCs ADMIN (VALIDADAS POR admin_sessions + AUDITORIA)

-- 6.1 Upsert Categoria
CREATE OR REPLACE FUNCTION public.organo_admin_upsert_category(
  p_session_token TEXT,
  p_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_id BIGINT;
  v_name TEXT;
  v_slug TEXT;
  v_row public.organo_categories;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  v_id := NULLIF(p_data->>'id', '')::BIGINT;
  v_name := TRIM(COALESCE(p_data->>'name', ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'Nome da categoria é obrigatório';
  END IF;

  v_slug := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NULLIF(p_data->>'slug', ''), v_name)), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := TRIM(BOTH '-' FROM v_slug);

  IF v_id IS NULL THEN
    INSERT INTO public.organo_categories (name, slug, description, display_order, is_active, created_at, updated_at)
    VALUES (
      v_name,
      v_slug,
      NULLIF(TRIM(COALESCE(p_data->>'description', '')), ''),
      COALESCE((p_data->>'display_order')::INTEGER, 0),
      COALESCE((p_data->>'is_active')::BOOLEAN, true),
      NOW(),
      NOW()
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.organo_categories
    SET
      name = v_name,
      slug = v_slug,
      description = NULLIF(TRIM(COALESCE(p_data->>'description', '')), ''),
      display_order = COALESCE((p_data->>'display_order')::INTEGER, display_order),
      is_active = COALESCE((p_data->>'is_active')::BOOLEAN, is_active),
      updated_at = NOW()
    WHERE id = v_id
    RETURNING * INTO v_row;
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

-- 6.2 Delete Categoria
CREATE OR REPLACE FUNCTION public.organo_admin_delete_category(
  p_session_token TEXT,
  p_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  DELETE FROM public.organo_categories WHERE id = p_id;
  RETURN true;
END;
$$;

-- 6.3 Upsert Produto
CREATE OR REPLACE FUNCTION public.organo_admin_upsert_product(
  p_session_token TEXT,
  p_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_id BIGINT;
  v_name TEXT;
  v_slug TEXT;
  v_base_slug TEXT;
  v_suffix INTEGER := 1;
  v_row public.organo_products;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  v_id := NULLIF(p_data->>'id', '')::BIGINT;
  v_name := TRIM(COALESCE(p_data->>'name', ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'Nome do produto é obrigatório';
  END IF;

  v_base_slug := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NULLIF(p_data->>'slug', ''), v_name)), '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := TRIM(BOTH '-' FROM v_base_slug);
  IF v_base_slug = '' THEN
    v_base_slug := 'produto-' || EXTRACT(EPOCH FROM NOW())::BIGINT;
  END IF;

  v_slug := v_base_slug;
  WHILE EXISTS (
    SELECT 1 FROM public.organo_products
    WHERE slug = v_slug AND (v_id IS NULL OR id <> v_id)
  ) LOOP
    v_suffix := v_suffix + 1;
    v_slug := v_base_slug || '-' || v_suffix;
  END LOOP;

  IF v_id IS NULL THEN
    INSERT INTO public.organo_products (
      category_id, name, slug, sku, short_description, description,
      main_image_url, gallery_urls,
      retail_price, compare_at_price, member_price, installments_count,
      stock_quantity, weight_grams, width_cm, height_cm, length_cm,
      is_active, is_featured, is_launch, is_bestseller,
      is_starter_kit_eligible, commission_enabled, display_order,
      created_at, updated_at
    ) VALUES (
      NULLIF(p_data->>'category_id', '')::BIGINT,
      v_name,
      v_slug,
      NULLIF(TRIM(COALESCE(p_data->>'sku', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'short_description', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'description', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'main_image_url', '')), ''),
      COALESCE(p_data->'gallery_urls', '[]'::jsonb),
      GREATEST(0, COALESCE((p_data->>'retail_price')::NUMERIC, 0)),
      CASE WHEN NULLIF(p_data->>'compare_at_price', '') IS NULL THEN NULL ELSE GREATEST(0, (p_data->>'compare_at_price')::NUMERIC) END,
      GREATEST(0, COALESCE((p_data->>'member_price')::NUMERIC, 65)),
      GREATEST(1, LEAST(24, COALESCE((p_data->>'installments_count')::INTEGER, 9))),
      GREATEST(0, COALESCE((p_data->>'stock_quantity')::INTEGER, 0)),
      GREATEST(0, COALESCE((p_data->>'weight_grams')::INTEGER, 500)),
      COALESCE((p_data->>'width_cm')::NUMERIC, 10),
      COALESCE((p_data->>'height_cm')::NUMERIC, 20),
      COALESCE((p_data->>'length_cm')::NUMERIC, 10),
      COALESCE((p_data->>'is_active')::BOOLEAN, true),
      COALESCE((p_data->>'is_featured')::BOOLEAN, false),
      COALESCE((p_data->>'is_launch')::BOOLEAN, false),
      COALESCE((p_data->>'is_bestseller')::BOOLEAN, false),
      COALESCE((p_data->>'is_starter_kit_eligible')::BOOLEAN, true),
      COALESCE((p_data->>'commission_enabled')::BOOLEAN, true),
      COALESCE((p_data->>'display_order')::INTEGER, 0),
      NOW(),
      NOW()
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.organo_products
    SET
      category_id = NULLIF(p_data->>'category_id', '')::BIGINT,
      name = v_name,
      slug = v_slug,
      sku = NULLIF(TRIM(COALESCE(p_data->>'sku', '')), ''),
      short_description = NULLIF(TRIM(COALESCE(p_data->>'short_description', '')), ''),
      description = NULLIF(TRIM(COALESCE(p_data->>'description', '')), ''),
      main_image_url = NULLIF(TRIM(COALESCE(p_data->>'main_image_url', '')), ''),
      gallery_urls = COALESCE(p_data->'gallery_urls', gallery_urls),
      retail_price = GREATEST(0, COALESCE((p_data->>'retail_price')::NUMERIC, retail_price)),
      compare_at_price = CASE WHEN NULLIF(p_data->>'compare_at_price', '') IS NULL THEN NULL ELSE GREATEST(0, (p_data->>'compare_at_price')::NUMERIC) END,
      member_price = GREATEST(0, COALESCE((p_data->>'member_price')::NUMERIC, member_price)),
      installments_count = GREATEST(1, LEAST(24, COALESCE((p_data->>'installments_count')::INTEGER, installments_count))),
      stock_quantity = GREATEST(0, COALESCE((p_data->>'stock_quantity')::INTEGER, stock_quantity)),
      weight_grams = GREATEST(0, COALESCE((p_data->>'weight_grams')::INTEGER, weight_grams)),
      width_cm = COALESCE((p_data->>'width_cm')::NUMERIC, width_cm),
      height_cm = COALESCE((p_data->>'height_cm')::NUMERIC, height_cm),
      length_cm = COALESCE((p_data->>'length_cm')::NUMERIC, length_cm),
      is_active = COALESCE((p_data->>'is_active')::BOOLEAN, is_active),
      is_featured = COALESCE((p_data->>'is_featured')::BOOLEAN, is_featured),
      is_launch = COALESCE((p_data->>'is_launch')::BOOLEAN, is_launch),
      is_bestseller = COALESCE((p_data->>'is_bestseller')::BOOLEAN, is_bestseller),
      is_starter_kit_eligible = COALESCE((p_data->>'is_starter_kit_eligible')::BOOLEAN, is_starter_kit_eligible),
      commission_enabled = COALESCE((p_data->>'commission_enabled')::BOOLEAN, commission_enabled),
      display_order = COALESCE((p_data->>'display_order')::INTEGER, display_order),
      updated_at = NOW()
    WHERE id = v_id
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, new_data, created_at)
  VALUES (
    v_admin_id,
    CASE WHEN v_id IS NULL THEN 'CREATE_ORGANO_PRODUCT' ELSE 'UPDATE_ORGANO_PRODUCT' END,
    'organo_products',
    v_row.id,
    to_jsonb(v_row),
    NOW()
  );

  RETURN to_jsonb(v_row);
END;
$$;

-- 6.4 Toggle Status Produto
CREATE OR REPLACE FUNCTION public.organo_admin_toggle_product(
  p_session_token TEXT,
  p_id BIGINT,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_row public.organo_products;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  UPDATE public.organo_products
  SET is_active = p_is_active, updated_at = NOW()
  WHERE id = p_id
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$$;

-- 6.5 Delete Produto
CREATE OR REPLACE FUNCTION public.organo_admin_delete_product(
  p_session_token TEXT,
  p_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  DELETE FROM public.organo_products WHERE id = p_id;
  INSERT INTO public.admin_audit_logs (admin_user_id, action, entity_type, entity_id, created_at)
  VALUES (v_admin_id, 'DELETE_ORGANO_PRODUCT', 'organo_products', p_id, NOW());
  RETURN true;
END;
$$;

-- 6.6 Upsert Banner
CREATE OR REPLACE FUNCTION public.organo_admin_upsert_banner(
  p_session_token TEXT,
  p_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
  v_id BIGINT;
  v_title TEXT;
  v_img TEXT;
  v_row public.organo_banners;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  v_id := NULLIF(p_data->>'id', '')::BIGINT;
  v_title := TRIM(COALESCE(p_data->>'title', ''));
  v_img := TRIM(COALESCE(p_data->>'image_desktop_url', ''));

  IF v_title = '' THEN RAISE EXCEPTION 'Título do banner é obrigatório'; END IF;
  IF v_img = '' THEN RAISE EXCEPTION 'Imagem desktop do banner é obrigatória'; END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.organo_banners (
      title, subtitle, image_desktop_url, image_mobile_url, link_url, button_text, display_order, is_active, created_at, updated_at
    ) VALUES (
      v_title,
      NULLIF(TRIM(COALESCE(p_data->>'subtitle', '')), ''),
      v_img,
      NULLIF(TRIM(COALESCE(p_data->>'image_mobile_url', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'link_url', '')), ''),
      NULLIF(TRIM(COALESCE(p_data->>'button_text', '')), ''),
      COALESCE((p_data->>'display_order')::INTEGER, 0),
      COALESCE((p_data->>'is_active')::BOOLEAN, true),
      NOW(),
      NOW()
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.organo_banners
    SET
      title = v_title,
      subtitle = NULLIF(TRIM(COALESCE(p_data->>'subtitle', '')), ''),
      image_desktop_url = v_img,
      image_mobile_url = NULLIF(TRIM(COALESCE(p_data->>'image_mobile_url', '')), ''),
      link_url = NULLIF(TRIM(COALESCE(p_data->>'link_url', '')), ''),
      button_text = NULLIF(TRIM(COALESCE(p_data->>'button_text', '')), ''),
      display_order = COALESCE((p_data->>'display_order')::INTEGER, display_order),
      is_active = COALESCE((p_data->>'is_active')::BOOLEAN, is_active),
      updated_at = NOW()
    WHERE id = v_id
    RETURNING * INTO v_row;
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

-- 6.7 Delete Banner
CREATE OR REPLACE FUNCTION public.organo_admin_delete_banner(
  p_session_token TEXT,
  p_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id BIGINT;
BEGIN
  v_admin_id := public.organo_verify_admin_session(p_session_token);
  DELETE FROM public.organo_banners WHERE id = p_id;
  RETURN true;
END;
$$;

-- Permissões de execução das RPCs
GRANT EXECUTE ON FUNCTION public.organo_admin_upsert_category(TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_delete_category(TEXT, BIGINT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_upsert_product(TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_toggle_product(TEXT, BIGINT, BOOLEAN) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_delete_product(TEXT, BIGINT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_upsert_banner(TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.organo_admin_delete_banner(TEXT, BIGINT) TO anon, authenticated, service_role;
