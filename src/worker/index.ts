import { Hono } from 'hono';

export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  MELHOR_ENVIO_TOKEN?: string;
  MELHOR_ENVIO_ORIGIN_CEP?: string;
  MERCADOPAGO_ACCESS_TOKEN?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_EDGE_URL?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  DATABASE_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
}

const DEFAULT_ORIGIN_CEP = '98787328';
const ME_BASE_URL = 'https://melhorenvio.com.br';
const DEFAULT_SUPPORT_EMAIL = 'weider.p4d1@gmail.com';

const app = new Hono<{ Bindings: Env }>();

function getSupabaseUrl(env: Env): string {
  return (env.SUPABASE_EDGE_URL || env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
}

function getSupabaseAnonKey(env: Env): string {
  return env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '';
}

function getSupabaseServiceKey(env: Env): string {
  return env.SUPABASE_SERVICE_ROLE_KEY || '';
}

function splitName(fullName?: string) {
  const parts = String(fullName || 'Cliente Organo').trim().split(/\s+/).filter(Boolean);
  return {
    first_name: parts[0] || 'Cliente',
    last_name: parts.slice(1).join(' ') || 'Organo',
  };
}

function normalizeShippingProducts(items: any) {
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

async function syncApprovedPaymentToSupabase(env: Env, payment: any) {
  const supabaseUrl = getSupabaseUrl(env);
  const serviceKey = getSupabaseServiceKey(env);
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
    const updatedOrders: any = await patchRes.json().catch(() => []);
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

async function resolveDestinationEmail(env: Env): Promise<string> {
  const supabaseUrl = getSupabaseUrl(env);
  const serviceKey = getSupabaseServiceKey(env) || getSupabaseAnonKey(env);
  if (!supabaseUrl || !serviceKey) return DEFAULT_SUPPORT_EMAIL;

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/organo_mlm_settings?id=eq.1&select=support_email`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (res.ok) {
      const rows: any = await res.json();
      const email = String(rows?.[0]?.support_email || '').trim();
      if (email && email.includes('@')) return email;
    }
  } catch {
    // fallback padrão
  }
  return DEFAULT_SUPPORT_EMAIL;
}

// ======================= ROTAS DE DIAGNÓSTICO REMOVIDAS =======================
app.all('/api/debug-vars', (c) => c.json({ error: 'Not found' }, 404));
app.all('/api/admin/debug', (c) => c.json({ error: 'Not found' }, 404));

// ======================= 1. FRETE REAL MELHOR ENVIO =======================
app.all('/api/organo/shipping', async (c) => {
  if (c.req.method !== 'POST') {
    return c.json({ error: 'Method not allowed' }, 405);
  }

  const body: any = await c.req.json().catch(() => ({}));
  const { to_cep, items } = body || {};
  const cleanTo = String(to_cep || '').replace(/\D/g, '');
  if (cleanTo.length !== 8) {
    return c.json({ error: 'Informe um CEP válido com 8 dígitos.' }, 400);
  }

  const token = c.env.MELHOR_ENVIO_TOKEN || '';
  const originCep = String(c.env.MELHOR_ENVIO_ORIGIN_CEP || DEFAULT_ORIGIN_CEP).replace(/\D/g, '');

  if (!token) {
    return c.json({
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
        products: normalizeShippingProducts(items),
        options: {
          receipt: false,
          own_hand: false,
        },
      }),
    });

    const raw: any = await meRes.json().catch(() => []);
    if (!meRes.ok || !Array.isArray(raw)) {
      return c.json(
        {
          error: 'Não foi possível calcular o frete no Melhor Envio no momento.',
          details: raw,
        },
        502
      );
    }

    const validOptions = raw
      .filter((opt: any) => !opt.error && (opt.custom_price || opt.price))
      .map((opt: any) => {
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
      .filter((opt: any) => opt.price > 0)
      .sort((a: any, b: any) => a.price - b.price)
      .slice(0, 6);

    return c.json({
      provider: 'melhorenvio',
      origin_cep: originCep,
      to_cep: cleanTo,
      options: validOptions,
    });
  } catch (err) {
    return c.json({ error: 'Erro interno ao consultar Melhor Envio', details: String(err) }, 500);
  }
});

// ======================= 2. MERCADO PAGO (PIX + CARTÃO + STATUS) =======================
app.all('/api/organo/mercadopago', async (c) => {
  const mpToken = c.env.MERCADOPAGO_ACCESS_TOKEN || '';

  if (c.req.method === 'GET') {
    const paymentId = c.req.query('payment_id');
    if (!paymentId || !mpToken) {
      return c.json({ error: 'payment_id ou token ausente' }, 400);
    }
    try {
      const mpRes = await fetch(
        `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
        {
          headers: { Authorization: `Bearer ${mpToken}` },
        }
      );
      const payment: any = await mpRes.json();
      if (!mpRes.ok) {
        return c.json({ error: 'Erro ao consultar pagamento', details: payment }, 502);
      }
      if (payment.status === 'approved') {
        await syncApprovedPaymentToSupabase(c.env, payment);
      }
      return c.json({
        payment_id: payment.id,
        status: payment.status,
        status_detail: payment.status_detail,
        paid: payment.status === 'approved',
      });
    } catch (err) {
      return c.json({ error: String(err) }, 500);
    }
  }

  if (c.req.method !== 'POST') {
    return c.json({ error: 'Method not allowed' }, 405);
  }

  const body: any = await c.req.json().catch(() => ({}));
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
  } = body || {};

  if (!order_id || !order_number || !total_amount) {
    return c.json({ error: 'Dados do pedido incompletos' }, 400);
  }

  if (!mpToken) {
    return c.json({
      configured: false,
      mode: 'manual_confirmation',
      message:
        'Pedido registrado! Aguardando configuração do token Mercado Pago ou confirmação pelo Admin.',
    });
  }

  const baseUrl = origin || new URL(c.req.url).origin || 'https://www.organoconecta.com.br';
  const isLocal = baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
  const cleanCpf = String(customer_cpf || '').replace(/\D/g, '');
  const method = payment_method === 'credit_card' ? 'credit_card' : 'pix';

  try {
    if (method === 'pix') {
      const { first_name, last_name } = splitName(customer_name);
      const pixPayer: Record<string, any> = {
        email: customer_email || 'cliente@organoconecta.com.br',
        first_name,
        last_name,
      };
      if (cleanCpf.length === 11) {
        pixPayer.identification = { type: 'CPF', number: cleanCpf };
      }

      const pixPayload: Record<string, any> = {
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

      const pixData: any = await pixRes.json();
      const txData = pixData?.point_of_interaction?.transaction_data;

      if (pixRes.ok && txData?.qr_code) {
        return c.json({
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
      console.warn('[MP PIX fallback]', pixData?.message || pixData);
    }

    const payer: Record<string, any> = {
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

    const prefPayload: Record<string, any> = {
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

    const prefData: any = await prefRes.json();
    if (!prefRes.ok) {
      return c.json({ error: 'Erro ao criar checkout Mercado Pago', details: prefData }, 502);
    }

    return c.json({
      configured: true,
      mode: method === 'credit_card' ? 'mercadopago_card' : 'mercadopago',
      preference_id: prefData.id,
      init_point: prefData.init_point,
      sandbox_init_point: prefData.sandbox_init_point,
    });
  } catch (err) {
    return c.json({ error: String(err) }, 500);
  }
});

// ======================= 3. WEBHOOK MERCADO PAGO =======================
app.all('/api/organo/mercadopago-webhook', async (c) => {
  if (c.req.method !== 'POST') {
    return c.json({ ok: true });
  }

  const mpToken = c.env.MERCADOPAGO_ACCESS_TOKEN || '';
  const supabaseUrl = getSupabaseUrl(c.env);
  const serviceKey = getSupabaseServiceKey(c.env);

  if (!mpToken || !supabaseUrl || !serviceKey) {
    return c.json({ ok: false, reason: 'missing_env' });
  }

  try {
    const body: any = await c.req.json().catch(() => ({}));
    const paymentId = body?.data?.id || c.req.query('data.id') || body?.id;
    if (!paymentId) return c.json({ ok: true, ignored: true });

    const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(paymentId))}`, {
      headers: { Authorization: `Bearer ${mpToken}` },
    });
    if (!mpRes.ok) return c.json({ ok: false });

    const payment: any = await mpRes.json();
    const orderNumber = payment.external_reference;
    if (!orderNumber) return c.json({ ok: true, ignored: 'no_reference' });

    const mappedPaymentStatus =
      payment.status === 'approved'
        ? 'approved'
        : payment.status === 'rejected'
          ? 'rejected'
          : payment.status === 'cancelled'
            ? 'cancelled'
            : payment.status === 'refunded' || payment.status === 'charged_back'
              ? 'refunded'
              : 'pending';

    // Consulta o estado atual do pedido antes de atualizar para NUNCA sobrescrever
    // um pedido já aprovado com webhooks atrasados de PIX expirado ou tentativa recusada anterior
    const currentRes = await fetch(
      `${supabaseUrl}/rest/v1/organo_orders?order_number=eq.${encodeURIComponent(orderNumber)}&select=id,status,payment_status,payment_external_id,commissions_processed&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );
    const currentRows: any = await currentRes.json().catch(() => []);
    const currentOrder = Array.isArray(currentRows) ? currentRows[0] : null;
    if (!currentOrder) {
      return c.json({ ok: true, ignored: 'order_not_found' });
    }

    const alreadyPaid =
      currentOrder.payment_status === 'approved' ||
      currentOrder.commissions_processed === true ||
      ['paid', 'preparing', 'shipped', 'delivered'].includes(String(currentOrder.status || ''));

    if (alreadyPaid && mappedPaymentStatus !== 'approved') {
      const isExactRefund =
        mappedPaymentStatus === 'refunded' &&
        currentOrder.payment_external_id &&
        String(currentOrder.payment_external_id) === String(payment.id);

      if (!isExactRefund) {
        return c.json({
          ok: true,
          ignored: 'already_approved',
          order_number: orderNumber,
          incoming_status: mappedPaymentStatus,
        });
      }
    }

    const updatePayload: Record<string, any> = {
      payment_external_id: String(payment.id),
      payment_status: mappedPaymentStatus,
      payment_payload: payment,
      updated_at: new Date().toISOString(),
    };

    if (mappedPaymentStatus === 'approved') {
      if (!['preparing', 'shipped', 'delivered'].includes(String(currentOrder.status || ''))) {
        updatePayload.status = 'paid';
      }
      updatePayload.paid_at = new Date().toISOString();
    } else if (mappedPaymentStatus === 'cancelled' || mappedPaymentStatus === 'rejected' || mappedPaymentStatus === 'refunded') {
      // Sincroniza status do pedido para cancelled (evita ficar como "Aguardando Pagamento" com "Pagamento: Cancelado")
      if (!['preparing', 'shipped', 'delivered'].includes(String(currentOrder.status || ''))) {
        updatePayload.status = 'cancelled';
      }
    }

    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/organo_orders?id=eq.${currentOrder.id}&select=id,commissions_processed`,
      {
        method: 'PATCH',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(updatePayload),
      }
    );

    const updatedOrders: any = await patchRes.json().catch(() => []);
    if (
      mappedPaymentStatus === 'approved' &&
      Array.isArray(updatedOrders) &&
      updatedOrders[0]?.id &&
      !updatedOrders[0]?.commissions_processed
    ) {
      await fetch(`${supabaseUrl}/rest/v1/rpc/organo_process_paid_order`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_order_id: updatedOrders[0].id }),
      });
    } else if (mappedPaymentStatus === 'cancelled' || mappedPaymentStatus === 'rejected' || mappedPaymentStatus === 'refunded') {
      await fetch(`${supabaseUrl}/rest/v1/rpc/organo_sync_order_cancellation_stock`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_order_id: currentOrder.id }),
      });
    }

    return c.json({ ok: true, order_number: orderNumber, status: mappedPaymentStatus });
  } catch (err) {
    return c.json({ error: String(err) }, 500);
  }
});

// ======================= 4. E-MAIL DE CONTATO =======================
app.all('/api/organo/contact-email', async (c) => {
  if (c.req.method !== 'POST') {
    return c.json({ error: 'Method not allowed' }, 405);
  }

  const body: any = await c.req.json().catch(() => ({}));
  const { name, email, phone, subject, message } = body || {};
  if (!name || !email || !message) {
    return c.json({ error: 'Nome, e-mail e mensagem são obrigatórios.' }, 400);
  }

  const destEmail = await resolveDestinationEmail(c.env);
  const emailSubject = subject
    ? `[Grupo Organo - Contato] ${subject}`
    : `[Grupo Organo - Contato] Nova mensagem de ${name}`;

  const resendKey = c.env.RESEND_API_KEY || '';

  try {
    if (resendKey) {
      const resendFrom = c.env.RESEND_FROM_EMAIL || 'Grupo Organo <onboarding@resend.dev>';
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [destEmail],
          reply_to: email,
          subject: emailSubject,
          html: `
            <div style="font-family: Arial, sans-serif; color: #1A1A1A; max-width: 600px;">
              <h2 style="color: #1F361D; margin-bottom: 12px;">Nova mensagem de contato — Grupo Organo</h2>
              <p><strong>Nome:</strong> ${String(name)}</p>
              <p><strong>E-mail:</strong> ${String(email)}</p>
              <p><strong>Telefone / WhatsApp:</strong> ${String(phone || 'Não informado')}</p>
              <p><strong>Assunto:</strong> ${String(subject || 'Contato pelo site')}</p>
              <hr style="border: none; border-top: 1px solid #E5E5E5; margin: 16px 0;" />
              <p style="white-space: pre-line;">${String(message)}</p>
            </div>
          `,
        }),
      });
      const resendData: any = await resendRes.json().catch(() => ({}));
      if (resendRes.ok) {
        return c.json({ ok: true, provider: 'resend', to: destEmail, id: resendData.id });
      }
    }

    const originUrl = new URL(c.req.url).origin || 'https://www.organoconecta.com.br';
    const fsRes = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(destEmail)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: originUrl,
        Referer: `${originUrl}/contato`,
      },
      body: JSON.stringify({
        name: String(name),
        email: String(email),
        telefone: String(phone || 'Não informado'),
        assunto: String(subject || 'Contato pelo site'),
        message: String(message),
        _subject: emailSubject,
        _replyto: String(email),
        _template: 'table',
        _captcha: 'false',
      }),
    });

    const fsData = await fsRes.json().catch(() => ({}));
    return c.json({
      ok: fsRes.ok,
      provider: 'formsubmit',
      to: destEmail,
      details: fsData,
    });
  } catch (err) {
    return c.json({ ok: false, error: String(err) }, 500);
  }
});

// ======================= 5. ADMIN /api/admin/me =======================
app.get('/api/admin/me', async (c) => {
  const supabaseUrl = getSupabaseUrl(c.env);
  const serviceKey = getSupabaseServiceKey(c.env);
  if (!supabaseUrl || !serviceKey) {
    return c.json({ error: 'SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausente' }, 500);
  }

  const headerAdminToken = c.req.header('x-admin-token') || '';
  const xSessionToken = c.req.header('x-session-token') || '';
  const authHeader = c.req.header('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const cookie = c.req.header('cookie') || '';
  const cookieMatch = cookie.match(/(?:^|;\s*)admin_session=([^;]+)/);
  const cookieToken = cookieMatch ? cookieMatch[1] : '';
  const token = headerAdminToken || xSessionToken || bearer || cookieToken || '';

  if (!token) {
    return c.json({ error: 'Não autenticado' }, 401);
  }

  try {
    const nowIso = new Date().toISOString();
    const res = await fetch(
      `${supabaseUrl}/rest/v1/admin_sessions?select=admin_user_id,admin_users!inner(username,email,full_name,is_active)&session_token=eq.${encodeURIComponent(token)}&expires_at=gt.${encodeURIComponent(nowIso)}&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );

    if (!res.ok) {
      return c.json({ error: 'Sessão inválida' }, 401);
    }

    const rows: any = await res.json();
    const session = Array.isArray(rows) ? rows[0] : null;
    if (!session || !session.admin_users || session.admin_users.is_active === false) {
      return c.json({ error: 'Sessão inválida ou expirada' }, 401);
    }

    return c.json({
      admin: {
        id: session.admin_user_id,
        username: session.admin_users.username,
        email: session.admin_users.email,
        full_name: session.admin_users.full_name,
      },
    });
  } catch (err) {
    return c.json({ error: String(err) }, 500);
  }
});

// ======================= 6. PROXY CATCH-ALL PARA SUPABASE EDGE FUNCTIONS =======================
async function proxyToSupabaseEdge(c: any) {
  try {
    const base = getSupabaseUrl(c.env);
    if (!base) {
      return c.json({ error: 'SUPABASE_EDGE_URL/SUPABASE_URL não definido' }, 500);
    }

    const reqUrl = new URL(c.req.url);
    const subPath = reqUrl.pathname.replace(/^\/api\/?/, '');
    const queryString = reqUrl.searchParams.toString();
    const targetUrl = `${base}/functions/v1/api${subPath ? '/' + subPath : ''}${queryString ? '?' + queryString : ''}`;

    const apikey = getSupabaseAnonKey(c.env);
    let clientX = c.req.header('x-session-token') || c.req.header('X-Session-Token') || '';
    if (!clientX) {
      const authHeader = c.req.header('authorization') || '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        const token = authHeader.slice(7).trim();
        if (token && !token.startsWith('eyJ')) {
          clientX = token;
        }
      }
    }
    const cookie = c.req.header('cookie') || '';

    const headers: Record<string, string> = {
      'Content-Type': c.req.header('content-type') || 'application/json',
      Accept: 'application/json',
    };
    if (apikey) {
      headers.apikey = apikey;
      headers.Authorization = `Bearer ${apikey}`;
    }
    if (clientX) headers['x-session-token'] = clientX;
    if (cookie) headers.Cookie = cookie;

    const method = c.req.method;
    const body = method === 'GET' || method === 'HEAD' ? undefined : await c.req.text();

    const upstream = await fetch(targetUrl, { method, headers, body });
    const resHeaders = new Headers();
    const contentType = upstream.headers.get('content-type');
    if (contentType) resHeaders.set('Content-Type', contentType);

    // Repassa Set-Cookie do backend se houver
    const setCookies =
      typeof (upstream.headers as any).getSetCookie === 'function'
        ? (upstream.headers as any).getSetCookie()
        : [];
    if (setCookies && setCookies.length > 0) {
      for (const sc of setCookies) {
        resHeaders.append('Set-Cookie', sc);
      }
    } else {
      const singleSetCookie = upstream.headers.get('set-cookie');
      if (singleSetCookie) resHeaders.set('Set-Cookie', singleSetCookie);
    }

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: resHeaders,
    });
  } catch (e) {
    return c.json({ error: 'Proxy error', details: String(e) }, 502);
  }
}

app.all('/api', proxyToSupabaseEdge);
app.all('/api/', proxyToSupabaseEdge);
app.all('/api/*', proxyToSupabaseEdge);

// ======================= 7. ASSETS ESTÁTICOS + SPA FALLBACK =======================
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
