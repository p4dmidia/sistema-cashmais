// Vercel Serverless Function:
// - POST: cria PIX Transparente (/v1/payments) com QR Code instantâneo na tela
//         OU Preferência Cartão (/checkout/preferences sem boleto/PIX) para redirecionamento direto
// - GET ?payment_id=...: consulta status do pagamento PIX em tempo real e sincroniza pedido aprovado

async function syncApprovedPaymentToSupabase(payment) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const orderNumber = payment?.external_reference;
  if (!supabaseUrl || !serviceKey || !orderNumber || payment?.status !== 'approved') return;

  try {
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/organo_orders?order_number=eq.${encodeURIComponent(orderNumber)}&select=id,commissions_processed`,
      {
        method: 'PATCH',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          payment_external_id: String(payment.id),
          payment_status: 'approved',
          status: 'paid',
          paid_at: new Date().toISOString(),
          payment_payload: payment,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    const updatedOrders = await patchRes.json().catch(() => []);
    if (Array.isArray(updatedOrders) && updatedOrders[0]?.id && !updatedOrders[0]?.commissions_processed) {
      await fetch(`${supabaseUrl}/rest/v1/rpc/organo_process_paid_order`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_order_id: updatedOrders[0].id }),
      });
    }
  } catch {
    // webhook oficial também processa como redundância
  }
}

function splitName(fullName) {
  const parts = String(fullName || 'Cliente Organo').trim().split(/\s+/).filter(Boolean);
  return {
    first_name: parts[0] || 'Cliente',
    last_name: parts.slice(1).join(' ') || 'Organo',
  };
}

export default async function handler(req, res) {
  const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN || '';

  // GET: verificar status do pagamento PIX (polling em tempo real na tela do QR Code)
  if (req.method === 'GET') {
    const paymentId = req.query?.payment_id;
    if (!paymentId || !mpToken) {
      return res.status(400).json({ error: 'payment_id ou token ausente' });
    }
    try {
      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: `Bearer ${mpToken}` },
      });
      const payment = await mpRes.json();
      if (!mpRes.ok) {
        return res.status(502).json({ error: 'Erro ao consultar pagamento', details: payment });
      }
      if (payment.status === 'approved') {
        await syncApprovedPaymentToSupabase(payment);
      }
      return res.status(200).json({
        payment_id: payment.id,
        status: payment.status,
        status_detail: payment.status_detail,
        paid: payment.status === 'approved',
      });
    } catch (err) {
      return res.status(500).json({ error: String(err) });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    order_id,
    order_number,
    total_amount,
    customer_email,
    customer_name,
    customer_cpf,
    payment_method,
    origin,
    retry_nonce,
  } = req.body || {};

  if (!order_id || !order_number || !total_amount) {
    return res.status(400).json({ error: 'Dados do pedido incompletos' });
  }

  if (!mpToken) {
    return res.status(200).json({
      configured: false,
      mode: 'manual_confirmation',
      message: 'Pedido registrado! Aguardando configuração do token Mercado Pago ou confirmação pelo Admin.',
    });
  }

  const baseUrl = origin || 'https://www.cashmais.net.br';
  const isLocal = baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
  const cleanCpf = String(customer_cpf || '').replace(/\D/g, '');
  const method = payment_method === 'credit_card' ? 'credit_card' : 'pix';

  try {
    // 1. FLUXO PIX TRANSPARENTE — QR Code + Copia e Cola instantâneo na própria tela
    if (method === 'pix') {
      const { first_name, last_name } = splitName(customer_name);
      const pixPayer = {
        email: customer_email || 'cliente@organoconecta.com.br',
        first_name,
        last_name,
      };
      if (cleanCpf.length === 11) {
        pixPayer.identification = { type: 'CPF', number: cleanCpf };
      }

      const pixPayload = {
        transaction_amount: Number(Number(total_amount).toFixed(2)),
        description: `Pedido ${order_number} - Organo Conecta`,
        payment_method_id: 'pix',
        external_reference: String(order_number),
        payer: pixPayer,
      };
      if (!isLocal) {
        pixPayload.notification_url = `${baseUrl}/api/organo/mercadopago-webhook`;
      }

      const pixRes = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': retry_nonce
            ? `organo-pix-${order_number}-${order_id}-${retry_nonce}`
            : `organo-pix-${order_number}-${order_id}`,
        },
        body: JSON.stringify(pixPayload),
      });

      const pixData = await pixRes.json();
      const txData = pixData?.point_of_interaction?.transaction_data;

      if (pixRes.ok && txData?.qr_code) {
        return res.status(200).json({
          configured: true,
          mode: 'mercadopago_pix',
          payment_id: pixData.id,
          status: pixData.status,
          qr_code: txData.qr_code,
          qr_code_base64: txData.qr_code_base64 || null,
          ticket_url: txData.ticket_url || null,
          expires_at: pixData.date_of_expiration || null,
        });
      }
      // Se falhar (ex.: email do próprio vendedor em teste), cai no fallback Checkout Pro abaixo
      console.warn('[MP PIX fallback]', pixData?.message || pixData);
    }

    // 2. FLUXO CARTÃO (ou fallback) — Checkout Pro sem boleto (e sem PIX se escolheu cartão)
    const payer = {
      name: customer_name || undefined,
      email: customer_email || undefined,
    };
    if (cleanCpf.length === 11) {
      payer.identification = { type: 'CPF', number: cleanCpf };
    }

    const excludedTypes =
      method === 'credit_card'
        ? [{ id: 'ticket' }, { id: 'bank_transfer' }]
        : [{ id: 'ticket' }];

    const prefPayload = {
      external_reference: String(order_number),
      items: [
        {
          id: String(order_id),
          title: `Pedido ${order_number} - Organo Conecta`,
          quantity: 1,
          currency_id: 'BRL',
          unit_price: Number(Number(total_amount).toFixed(2)),
        },
      ],
      payer,
      payment_methods: {
        excluded_payment_types: excludedTypes,
      },
      back_urls: {
        success: `${baseUrl}/meus-pedidos?pedido=${order_number}&status=approved`,
        pending: `${baseUrl}/meus-pedidos?pedido=${order_number}&status=pending`,
        failure: `${baseUrl}/meus-pedidos?pedido=${order_number}&status=failure`,
      },
    };
    if (!isLocal) {
      prefPayload.auto_return = 'approved';
      prefPayload.notification_url = `${baseUrl}/api/organo/mercadopago-webhook`;
    }

    const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(prefPayload),
    });

    const prefData = await prefRes.json();
    if (!prefRes.ok) {
      return res.status(502).json({ error: 'Erro ao criar checkout Mercado Pago', details: prefData });
    }

    return res.status(200).json({
      configured: true,
      mode: method === 'credit_card' ? 'mercadopago_card' : 'mercadopago',
      preference_id: prefData.id,
      init_point: prefData.init_point,
      sandbox_init_point: prefData.sandbox_init_point,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro interno Mercado Pago', details: String(err) });
  }
}
