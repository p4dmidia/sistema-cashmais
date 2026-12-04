import path from "path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from 'vite-plugin-pwa';

function organoMercadoPagoDevPlugin(
  mpAccessToken: string,
  melhorEnvioToken: string,
  melhorEnvioOriginCep: string
): Plugin {
  return {
    name: 'organo-mercadopago-dev',
    configureServer(server) {
      server.middlewares.use('/api/organo/mercadopago', async (req, res, next) => {
        if (req.url && req.url.includes('webhook')) return next();
        res.setHeader('Content-Type', 'application/json');

        // GET ?payment_id=... -> status PIX em tempo real
        if (req.method === 'GET') {
          try {
            const urlObj = new URL(req.url || '', 'http://localhost');
            const paymentId = urlObj.searchParams.get('payment_id');
            if (!paymentId || !mpAccessToken) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'payment_id ou token ausente' }));
              return;
            }
            const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
              headers: { Authorization: `Bearer ${mpAccessToken}` },
            });
            const payment = await mpRes.json();
            res.statusCode = mpRes.ok ? 200 : 502;
            res.end(
              JSON.stringify({
                payment_id: payment.id,
                status: payment.status,
                status_detail: payment.status_detail,
                paid: payment.status === 'approved',
              })
            );
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
          return;
        }

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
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
          } = body;

          if (!mpAccessToken) {
            res.statusCode = 200;
            res.end(JSON.stringify({ configured: false, mode: 'manual_confirmation' }));
            return;
          }

          const baseUrl = origin || 'http://localhost:5173';
          const isLocal = baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
          const cleanCpf = String(customer_cpf || '').replace(/\D/g, '');
          const method = payment_method === 'credit_card' ? 'credit_card' : 'pix';

          // 1. PIX Transparente (QR Code instantâneo na tela)
          if (method === 'pix') {
            const parts = String(customer_name || 'Cliente Organo').trim().split(/\s+/).filter(Boolean);
            const pixPayer: Record<string, any> = {
              email: customer_email || 'cliente@organoconecta.com.br',
              first_name: parts[0] || 'Cliente',
              last_name: parts.slice(1).join(' ') || 'Organo',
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
                Authorization: `Bearer ${mpAccessToken}`,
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
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  configured: true,
                  mode: 'mercadopago_pix',
                  payment_id: pixData.id,
                  status: pixData.status,
                  qr_code: txData.qr_code,
                  qr_code_base64: txData.qr_code_base64 || null,
                  ticket_url: txData.ticket_url || null,
                  expires_at: pixData.date_of_expiration || null,
                })
              );
              return;
            }
          }

          // 2. Cartão (Checkout Pro focado em cartão, sem boleto/PIX)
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

          const payload: Record<string, any> = {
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
            payload.auto_return = 'approved';
            payload.notification_url = `${baseUrl}/api/organo/mercadopago-webhook`;
          }

          const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${mpAccessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
          });
          const mpData = await mpRes.json();
          if (!mpRes.ok) {
            res.statusCode = 502;
            res.end(JSON.stringify({ error: 'Erro Mercado Pago', details: mpData }));
            return;
          }

          res.statusCode = 200;
          res.end(
            JSON.stringify({
              configured: true,
              mode: method === 'credit_card' ? 'mercadopago_card' : 'mercadopago',
              preference_id: mpData.id,
              init_point: mpData.init_point,
              sandbox_init_point: mpData.sandbox_init_point,
            })
          );
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
      });

      server.middlewares.use('/api/organo/contact-email', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const { name, email, phone, subject, message } = body;
          const destEmail = 'weider.p4d1@gmail.com';
          const emailSubject = subject
            ? `[Grupo Organo - Contato] ${subject}`
            : `[Grupo Organo - Contato] Nova mensagem de ${name || 'Visitante'}`;

          const fsRes = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(destEmail)}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Origin: 'https://www.cashmais.net.br',
              Referer: 'https://www.cashmais.net.br/contato',
            },
            body: JSON.stringify({
              name: String(name || ''),
              email: String(email || ''),
              telefone: String(phone || 'Não informado'),
              assunto: String(subject || 'Contato pelo site'),
              message: String(message || ''),
              _subject: emailSubject,
              _replyto: String(email || ''),
              _template: 'table',
              _captcha: 'false',
            }),
          });
          const fsData = await fsRes.json().catch(() => ({}));
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: fsRes.ok, provider: 'formsubmit', to: destEmail, details: fsData }));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(err) }));
        }
      });

      server.middlewares.use('/api/organo/shipping', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const cleanTo = String(body.to_cep || '').replace(/\D/g, '');
          if (cleanTo.length !== 8) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Informe um CEP válido com 8 dígitos.' }));
            return;
          }
          const originCep = String(melhorEnvioOriginCep || '98787328').replace(/\D/g, '');
          const items = Array.isArray(body.items) && body.items.length > 0 ? body.items : [{}];
          const products = items.map((item: any, idx: number) => ({
            id: String(item.id || `item-${idx + 1}`),
            width: Math.max(11, Math.round(Number(item.width_cm || 12))),
            height: Math.max(2, Math.round(Number(item.height_cm || 18))),
            length: Math.max(16, Math.round(Number(item.length_cm || 16))),
            weight: Number(Math.max(0.1, Number(item.weight_grams || 500) / 1000).toFixed(3)),
            insurance_value: Math.max(1, Number(Number(item.price || 59).toFixed(2))),
            quantity: Math.max(1, Number(item.quantity || 1)),
          }));

          const meRes = await fetch('https://melhorenvio.com.br/api/v2/me/shipment/calculate', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${melhorEnvioToken}`,
              Accept: 'application/json',
              'Content-Type': 'application/json',
              'User-Agent': 'OrganoConecta (weider.p4d1@gmail.com)',
            },
            body: JSON.stringify({
              from: { postal_code: originCep },
              to: { postal_code: cleanTo },
              products,
              options: { receipt: false, own_hand: false },
            }),
          });
          const raw = await meRes.json().catch(() => []);
          if (!meRes.ok || !Array.isArray(raw)) {
            res.statusCode = 502;
            res.end(JSON.stringify({ error: 'Erro ao calcular frete no Melhor Envio', details: raw }));
            return;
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

          res.statusCode = 200;
          res.end(JSON.stringify({ provider: 'melhorenvio', origin_cep: originCep, to_cep: cleanTo, options: validOptions }));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const supabaseUrl = env.VITE_SUPABASE_URL || "https://jxupizzwrnivhnaexrmb.supabase.co";
  const anonKey = env.VITE_SUPABASE_ANON_KEY || "";
  const mpToken = env.MERCADOPAGO_ACCESS_TOKEN || "";
  const meToken = env.MELHOR_ENVIO_TOKEN || "";
  const meOriginCep = env.MELHOR_ENVIO_ORIGIN_CEP || "98787328";

  return {
    plugins: [
      react(),
      organoMercadoPagoDevPlugin(mpToken, meToken, meOriginCep),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'maskable-icon.png', 'organo-logo.png', 'og-organo.png'],
        workbox: {
          maximumFileSizeToCacheInBytes: 5000000,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          navigateFallbackDenylist: [/^\/api\//, /^\/assets\//],
        },
        devOptions: {
          enabled: false,
        },
        manifest: {
          name: 'Grupo Organo — Organo Conecta',
          short_name: 'Grupo Organo',
          description: 'Loja oficial Grupo Organo — Organo Conecta com produtos naturais, comissões em rede e plano de carreira 7 Estrelas.',
          start_url: '/',
          theme_color: '#1F361D',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'portrait',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-icon.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
          ]
        }
      })
    ],
    server: {
      allowedHosts: true,
      proxy: {
        "/api": {
          target: `${supabaseUrl}/functions/v1`,
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path,
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
          },
        },
        "/affiliate": {
          target: `${supabaseUrl}/functions/v1/api`,
          changeOrigin: true,
          secure: false,
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
          },
        },
      },
      hmr: {
        overlay: false,
      },
    },
    base: "/",
    build: {
      outDir: "dist",
      chunkSizeWarningLimit: 1200,
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
