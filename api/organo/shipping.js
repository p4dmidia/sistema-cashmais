// Vercel Serverless Function: Cálculo de Frete Real via API Melhor Envio (Produção)
// Origem padrão: 98787328 (Santa Rosa/RS - Grupo Organo)

const DEFAULT_ORIGIN_CEP = '98787328';
const ME_BASE_URL = 'https://melhorenvio.com.br';

function normalizeProducts(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return [
      {
        id: 'organo-default',
        width: 15,
        height: 15,
        length: 20,
        weight: 0.5,
        insurance_value: 100,
        quantity: 1,
      },
    ];
  }

  return items.map((item, idx) => {
    const qty = Math.max(1, Number(item.quantity || 1));
    const weightKg = Math.max(0.1, Number(item.weight_grams || 500) / 1000);
    return {
      id: String(item.id || `item-${idx + 1}`),
      width: Math.max(11, Math.round(Number(item.width_cm || 12))),
      height: Math.max(2, Math.round(Number(item.height_cm || 18))),
      length: Math.max(16, Math.round(Number(item.length_cm || 16))),
      weight: Number(weightKg.toFixed(3)),
      insurance_value: Math.max(1, Number(Number(item.price || 59).toFixed(2))),
      quantity: qty,
    };
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { to_cep, items } = req.body || {};
  const cleanTo = String(to_cep || '').replace(/\D/g, '');
  if (cleanTo.length !== 8) {
    return res.status(400).json({ error: 'Informe um CEP válido com 8 dígitos.' });
  }

  const token = process.env.MELHOR_ENVIO_TOKEN || '';
  const originCep = String(process.env.MELHOR_ENVIO_ORIGIN_CEP || DEFAULT_ORIGIN_CEP).replace(/\D/g, '');

  if (!token) {
    return res.status(200).json({
      provider: 'fallback',
      origin_cep: originCep,
      options: [
        {
          id: 'PAC',
          name: 'Correios PAC',
          company: 'Correios',
          price: 24.9,
          delivery_time: 8,
          delivery_label: 'Até 8 dias úteis',
        },
        {
          id: 'SEDEX',
          name: 'Correios SEDEX',
          company: 'Correios',
          price: 39.9,
          delivery_time: 4,
          delivery_label: 'Até 4 dias úteis',
        },
      ],
    });
  }

  try {
    const meRes = await fetch(`${ME_BASE_URL}/api/v2/me/shipment/calculate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'OrganoConecta (weider.p4d1@gmail.com)',
      },
      body: JSON.stringify({
        from: { postal_code: originCep },
        to: { postal_code: cleanTo },
        products: normalizeProducts(items),
        options: {
          receipt: false,
          own_hand: false,
        },
      }),
    });

    const raw = await meRes.json().catch(() => []);
    if (!meRes.ok || !Array.isArray(raw)) {
      return res.status(502).json({
        error: 'Não foi possível calcular o frete no Melhor Envio no momento.',
        details: raw,
      });
    }

    const validOptions = raw
      .filter((opt) => !opt.error && (opt.custom_price || opt.price))
      .map((opt) => {
        const price = Number(opt.custom_price || opt.price || 0);
        const days = Number(opt.custom_delivery_time || opt.delivery_time || 0);
        const companyName = opt.company?.name || '';
        const serviceName = opt.name || 'Envio';
        const fullName =
          companyName && !serviceName.toLowerCase().includes(companyName.toLowerCase())
            ? `${companyName} ${serviceName}`
            : serviceName;

        return {
          id: String(opt.id),
          name: fullName,
          company: companyName,
          company_picture: opt.company?.picture || null,
          price: Number(price.toFixed(2)),
          delivery_time: days,
          delivery_label:
            days > 0 ? `${days} ${days === 1 ? 'dia útil' : 'dias úteis'}` : 'Prazo sob consulta',
        };
      })
      .filter((opt) => opt.price > 0)
      .sort((a, b) => a.price - b.price)
      .slice(0, 6);

    return res.status(200).json({
      provider: 'melhorenvio',
      origin_cep: originCep,
      to_cep: cleanTo,
      options: validOptions,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro interno ao consultar Melhor Envio', details: String(err) });
  }
}
