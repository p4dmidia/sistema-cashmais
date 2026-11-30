-- ============================================================================
-- ORGANO CONECTA — Fix Login de Novos Afiliados (pgcrypto $2b$ -> $2a$)
-- O pgcrypto (crypt) do PostgreSQL só reconhece o prefixo bcrypt $2a$.
-- O bcryptjs do frontend gera $2b$, que é criptograficamente idêntico ao $2a$.
-- Esta migration:
--   1) Converte hashes $2b$ já existentes em affiliates para $2a$ (corrige joao/juliane!)
--   2) Garante que organo_register_participant sempre normalize $2b$ -> $2a$
-- ============================================================================

-- 1. Corrigir contas já cadastradas com prefixo $2b$
UPDATE public.affiliates
SET password_hash = '$2a$' || SUBSTRING(password_hash FROM 5),
    updated_at = NOW()
WHERE password_hash LIKE '$2b$%';

-- 2. Garantir normalização automática no cadastro (trigger BEFORE INSERT OR UPDATE)
CREATE OR REPLACE FUNCTION public.organo_normalize_affiliate_bcrypt_prefix()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.password_hash IS NOT NULL AND NEW.password_hash LIKE '$2b$%' THEN
    NEW.password_hash := '$2a$' || SUBSTRING(NEW.password_hash FROM 5);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_organo_normalize_affiliate_bcrypt ON public.affiliates;
CREATE TRIGGER trg_organo_normalize_affiliate_bcrypt
BEFORE INSERT OR UPDATE OF password_hash ON public.affiliates
FOR EACH ROW
EXECUTE FUNCTION public.organo_normalize_affiliate_bcrypt_prefix();
