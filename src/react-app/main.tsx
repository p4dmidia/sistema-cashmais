import { createRoot } from "react-dom/client";
import "@/react-app/index.css";
import App from "@/react-app/App.tsx";
import { registerSW } from 'virtual:pwa-register';

// Recuperação automática caso o navegador esteja com um deploy antigo em cache
const CHUNK_RELOAD_KEY = 'organo_chunk_reload_at';
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
  if (Date.now() - lastReload > 15000) {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
    window.location.reload();
  }
});

// Registra o Service Worker para suporte PWA (atualização imediata)
registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <App />
);
