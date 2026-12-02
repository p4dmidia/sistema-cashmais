export interface OrganoShippingItemInput {
  id?: string | number;
  weight_grams?: number;
  width_cm?: number;
  height_cm?: number;
  length_cm?: number;
  quantity?: number;
  price?: number;
}

export interface OrganoShippingOption {
  id: string;
  name: string;
  company: string;
  company_picture?: string | null;
  price: number;
  delivery_time: number;
  delivery_label: string;
}

export const STORE_PICKUP_OPTION: OrganoShippingOption = {
  id: 'RETIRADA',
  name: 'Retirar na Loja / Unidade',
  company: 'Grupo Organo',
  price: 0,
  delivery_time: 0,
  delivery_label: 'Grátis • Santa Rosa/RS',
};

export async function calculateOrganoShipping(
  toCep: string,
  items: OrganoShippingItemInput[]
): Promise<{
  provider: string;
  options: OrganoShippingOption[];
}> {
  const digits = String(toCep || '').replace(/\D/g, '');
  if (digits.length !== 8) {
    throw new Error('Digite um CEP válido com 8 dígitos.');
  }

  const res = await fetch('/api/organo/shipping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to_cep: digits,
      items,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Não foi possível calcular o frete para este CEP.');
  }

  return {
    provider: data.provider || 'melhorenvio',
    options: Array.isArray(data.options) ? data.options : [],
  };
}
