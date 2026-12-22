import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // Versão do app exibida em Ajustes (components/SettingsView.jsx).
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Uma versão nova só entra quando a pessoa toca em "Atualizar" (components/UpdatePrompt.jsx).
      registerType: 'prompt',
      // O registro é feito pelo hook useRegisterSW, não por um script injetado no HTML.
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'Diet Tracker',
        short_name: 'Diet Tracker',
        description: 'Registro diário de dieta, exercício, sono e estudo.',
        lang: 'pt-BR',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#000000',
        theme_color: '#000000',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Os ícones PNG só servem para instalar o app; não precisam ficar no cache offline.
      includeManifestIcons: false,
      workbox: {
        // Pré-carrega o app inteiro (HTML, JS, CSS, fonte e favicon): ele abre mesmo sem internet.
        globPatterns: ['**/*.{html,js,css,woff2,svg}'],
        navigateFallback: 'index.html',
        // Controla a página já na primeira visita, para que o relatório (carregado sob demanda)
        // também venha do cache se a conexão cair.
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // As requisições ao Firebase (banco e login) não passam pelo cache do service worker: não há
        // rota para elas (nenhum runtimeCaching), então vão direto para a rede, e nenhuma resposta com
        // token (`?auth=`) fica guardada. Os dados offline ficam com o app (lib/storage.js).
      },
    }),
  ],
});
