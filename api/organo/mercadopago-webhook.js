// Vercel Serverless Function: Webhook Mercado Pago -> atualiza pedido no Supabase
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true });
  }

  const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN || '';
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  if (!mpToken || !supabaseUrl || !serviceKey) {
    return res.status(200).json({ ok: false, reason: 'missing_env' });
  }

  try {
    const paymentId = req.body?.data?.id || req.query?.['data.id'] || req.body?.id;
    if (!paymentId) return res.status(200).json({ ok: true, ignored: true });

    const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${mpToken}` },
    });
    if (!mpRes.ok) return res.status(200).json({ ok: false });

    const payment = await mpRes.json();
    const orderNumber = payment.external_reference;
    if (!orderNumber) return res.status(200).json({ ok: true, ignored: 'no_reference' });

    const mappedPaymentStatus =
      payment.status === 'approved'
        ? 'approved'
        : payment.status === 'rejected'
          ? 'rejected'
          : payment.status === 'cancelled'
            ? 'cancelled'
            : payment.status === 'refunded'
              ? 'refunded'
              : 'pending';

    const updatePayload = {
      payment_external_id: String(payment.id),
      payment_status: mappedPaymentStatus,
      payment_payload: payment,
      updated_at: new Date().toISOString(),
    };

    if (mappedPaymentStatus === 'approved') {
      updatePayload.status = 'paid';
      updatePayload.paid_at = new Date().toISOString();
    }

    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/organo_orders?order_number=eq.${encodeURIComponent(orderNumber)}&select=id`,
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

    const updatedOrders = await patchRes.json().catch(() => []);
    if (mappedPaymentStatus === 'approved' && Array.isArray(updatedOrders) && updatedOrders[0]?.id) {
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

    return res.status(200).json({ ok: true, order_number: orderNumber, status: mappedPaymentStatus });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}
