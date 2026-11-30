// Vercel Serverless Function: Criar preferência de pagamento Mercado Pago (PIX + Cartão)
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN || '';
  const { order_id, order_number, total_amount, customer_email, customer_name, origin } = req.body || {};

  if (!order_id || !order_number || !total_amount) {
    return res.status(400).json({ error: 'Dados do pedido incompletos' });
  }

  // Se o token do Mercado Pago ainda não foi configurado no ambiente, retorna modo manual controlado
  if (!mpToken) {
    return res.status(200).json({
      configured: false,
      mode: 'manual_confirmation',
      message: 'Pedido registrado! Aguardando configuração do token Mercado Pago ou confirmação pelo Admin.',
    });
  }

  try {
    const baseUrl = origin || 'https://organoconecta.com.br';
    const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        external_reference: String(order_number),
        items: [
          {
            id: String(order_id),
            title: `Pedido ${order_number} - Organo Conecta`,
            quantity: 1,
            currency_id: 'BRL',
            unit_price: Number(total_amount),
          },
        ],
        payer: {
          name: customer_name || undefined,
          email: customer_email || undefined,
        },
        back_urls: {
          success: `${baseUrl}/meus-pedidos?pedido=${order_number}&status=approved`,
          pending: `${baseUrl}/meus-pedidos?pedido=${order_number}&status=pending`,
          failure: `${baseUrl}/meus-pedidos?pedido=${order_number}&status=failure`,
        },
        auto_return: 'approved',
        notification_url: `${baseUrl}/api/organo/mercadopago-webhook`,
      }),
    });

    const prefData = await prefRes.json();
    if (!prefRes.ok) {
      return res.status(502).json({ error: 'Erro ao criar checkout Mercado Pago', details: prefData });
    }

    return res.status(200).json({
      configured: true,
      mode: 'mercadopago',
      preference_id: prefData.id,
      init_point: prefData.init_point,
      sandbox_init_point: prefData.sandbox_init_point,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro interno Mercado Pago', details: String(err) });
  }
}
