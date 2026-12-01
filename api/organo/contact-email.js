// Vercel Serverless Function: Envia e-mail do formulário de Contato
// Destinatário dinâmico: organo_mlm_settings.support_email (fallback: weider.p4d1@gmail.com)
// Provedores: Resend (se RESEND_API_KEY estiver configurada) ou FormSubmit (zero-config).

const DEFAULT_SUPPORT_EMAIL = 'weider.p4d1@gmail.com';

async function resolveDestinationEmail() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !serviceKey) return DEFAULT_SUPPORT_EMAIL;

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/organo_mlm_settings?id=eq.1&select=support_email`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (res.ok) {
      const rows = await res.json();
      const email = String(rows?.[0]?.support_email || '').trim();
      if (email && email.includes('@')) return email;
    }
  } catch {
    // usa fallback padrão
  }
  return DEFAULT_SUPPORT_EMAIL;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { name, email, phone, subject, message } = req.body || {};
  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Nome, e-mail e mensagem são obrigatórios.' });
  }

  const destEmail = await resolveDestinationEmail();
  const emailSubject = subject
    ? `[Grupo Organo - Contato] ${subject}`
    : `[Grupo Organo - Contato] Nova mensagem de ${name}`;

  const resendKey = process.env.RESEND_API_KEY || '';

  try {
    // 1. Se RESEND_API_KEY estiver configurada, envia via Resend
    if (resendKey) {
      const resendFrom = process.env.RESEND_FROM_EMAIL || 'Grupo Organo <onboarding@resend.dev>';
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
      const resendData = await resendRes.json().catch(() => ({}));
      if (resendRes.ok) {
        return res.status(200).json({ ok: true, provider: 'resend', to: destEmail, id: resendData.id });
      }
    }

    // 2. Envio via FormSubmit AJAX (funciona imediatamente sem credenciais SMTP)
    const fsRes = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(destEmail)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: 'https://www.cashmais.net.br',
        Referer: 'https://www.cashmais.net.br/contato',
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
    return res.status(200).json({
      ok: fsRes.ok,
      provider: 'formsubmit',
      to: destEmail,
      details: fsData,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err) });
  }
}
