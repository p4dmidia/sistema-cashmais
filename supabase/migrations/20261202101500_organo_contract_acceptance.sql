-- ============================================================================
-- ORGANO CONECTA — Registro de Aceite Eletrônico do Contrato (Cláusula 16.5)
-- Armazena versão do contrato, data/hora do aceite e user_agent na tabela
-- public.affiliates automaticamente ao cadastrar.
-- ============================================================================

ALTER TABLE public.affiliates
  ADD COLUMN IF NOT EXISTS contract_version TEXT,
  ADD COLUMN IF NOT EXISTS contract_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS contract_user_agent TEXT;

CREATE OR REPLACE FUNCTION public.organo_sync_contract_acceptance_from_order()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_acc JSONB;
BEGIN
  IF NEW.order_type = 'registration_kit' AND NEW.affiliate_id IS NOT NULL THEN
    v_acc := NEW.shipping_address->'contract_acceptance';
    IF v_acc IS NOT NULL THEN
      UPDATE public.affiliates
      SET
        contract_version = COALESCE(NULLIF(v_acc->>'version', ''), 'v1.0-2026'),
        contract_accepted_at = COALESCE((v_acc->>'accepted_at')::TIMESTAMPTZ, NOW()),
        contract_user_agent = NULLIF(v_acc->>'user_agent', '')
      WHERE id = NEW.affiliate_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_organo_sync_contract_acceptance ON public.organo_orders;
CREATE TRIGGER trg_organo_sync_contract_acceptance
AFTER INSERT ON public.organo_orders
FOR EACH ROW
EXECUTE FUNCTION public.organo_sync_contract_acceptance_from_order();
