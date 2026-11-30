import path from "path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from 'vite-plugin-pwa';

function organoMercadoPagoDevPlugin(mpAccessToken: string): Plugin {
  return {
    name: 'organo-mercadopago-dev',
    configureServer(server) {
      server.middlewares.use('/api/organo/mercadopago', async (req, res, next) => {
        if (req.url && req.url.includes('webhook')) return next();
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const { order_id, order_number, total_amount, customer_email, customer_name, origin } = body;

          res.setHeader('Content-Type', 'application/json');
          if (!mpAccessToken) {
            res.statusCode = 200;
            res.end(JSON.stringify({ configured: false, mode: 'manual_confirmation' }));
            return;
          }

          const baseUrl = origin || 'http://localhost:5173';
          const isLocal = baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
          const payload: Record<string, any> = {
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
              mode: 'mercadopago',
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
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const supabaseUrl = env.VITE_SUPABASE_URL || "https://jxupizzwrnivhnaexrmb.supabase.co";
  const anonKey = env.VITE_SUPABASE_ANON_KEY || "";
  const mpToken = env.MERCADOPAGO_ACCESS_TOKEN || "";

  return {
    plugins: [
      react(),
      organoMercadoPagoDevPlugin(mpToken),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'maskable-icon.png'],
        workbox: {
          maximumFileSizeToCacheInBytes: 5000000,
        },
        devOptions: {
          enabled: false,
        },
        manifest: {
          name: 'Organo Conecta - Produtos Naturais e Rede de Negócios',
          short_name: 'Organo Conecta',
          description: 'Loja oficial Organo Conecta com produtos naturais, benefícios em compras e plano de carreira.',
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
