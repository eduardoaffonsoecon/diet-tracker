import { defineConfig, devices } from '@playwright/test';

// Testes de ponta a ponta contra um Firebase falso (tests/e2e/mock-firebase.js).
// O app é compilado em dist-e2e apontando para o mock; o banco real nunca é usado.
// As portas podem ser trocadas por variáveis de ambiente para rodar várias suítes em paralelo.
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 9400);
const APP_PORT = Number(process.env.E2E_APP_PORT || 4173);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1, // o mock é compartilhado entre os testes
  retries: process.env.CI ? 1 : 0,
  // No CI, além das anotações do GitHub, gera o relatório HTML enviado como artefato quando algo falha.
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    ...devices['iPhone 13'],
    browserName: 'chromium',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    // O service worker do PWA atenderia as requisições antes do Playwright; só o teste offline o libera.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `node tests/e2e/mock-firebase.js ${MOCK_PORT}`,
      url: `http://localhost:${MOCK_PORT}/__health`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `vite build --outDir dist-e2e-${APP_PORT} --emptyOutDir && vite preview --outDir dist-e2e-${APP_PORT} --port ${APP_PORT} --strictPort`,
      url: `http://localhost:${APP_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        VITE_FIREBASE_DATABASE_URL: `http://localhost:${MOCK_PORT}`,
        VITE_USER_ID: 'teste',
        // Aviso de atualização do app Android: nunca o GitHub real. O mock responde 404 ("sem
        // release") e os testes do aviso respondem neste endereço com page.route.
        VITE_UPDATE_API_URL: `http://localhost:${MOCK_PORT}/__update/releases/latest`,
      },
    },
  ],
});
