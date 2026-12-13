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
            : payment.status === 'refunded' || payment.status === 'charged_back'
              ? 'refunded'
              : 'pending';

    const currentRes = await fetch(
      `${supabaseUrl}/rest/v1/organo_orders?order_number=eq.${encodeURIComponent(orderNumber)}&select=id,status,payment_status,payment_external_id,commissions_processed&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );
    const currentRows = await currentRes.json().catch(() => []);
    const currentOrder = Array.isArray(currentRows) ? currentRows[0] : null;
    if (!currentOrder) {
      return res.status(200).json({ ok: true, ignored: 'order_not_found' });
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
        return res.status(200).json({
          ok: true,
          ignored: 'already_approved',
          order_number: orderNumber,
          incoming_status: mappedPaymentStatus,
        });
      }
    }

    const updatePayload = {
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

    const updatedOrders = await patchRes.json().catch(() => []);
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

    return res.status(200).json({ ok: true, order_number: orderNumber, status: mappedPaymentStatus });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}
