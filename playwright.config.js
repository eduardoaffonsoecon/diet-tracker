import { defineConfig, devices } from '@playwright/test';
import { API_KEY, AUTH_PATH, TOKEN_PATH } from './tests/e2e/auth-constants.js';

// Testes de ponta a ponta contra um Firebase falso (tests/e2e/mock-firebase.js).
// O app é compilado em dist-e2e apontando para o mock; o banco real nunca é usado.
// As portas podem ser trocadas por variáveis de ambiente para rodar várias suítes em paralelo.
//
// São dois builds: o de sempre, sem chave de API (login desligado), usado por quase todos os
// testes; e um com chave e os serviços de login apontando para o mock, em outra porta e outra
// pasta, usado só pelos testes de login (auth*.spec.js).
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 9400);
const APP_PORT = Number(process.env.E2E_APP_PORT || 4173);
const AUTH_PORT = Number(process.env.E2E_AUTH_PORT || 4174);

const MOCK = `http://localhost:${MOCK_PORT}`;
const AUTH_SPECS = /auth[^/]*\.spec\.js$/;

// Compila o app na pasta e o serve na porta. `previewFlags`: opções a mais do `vite preview`.
const appServer = (port, outDir, env, previewFlags = '') => ({
  command: `vite build --outDir ${outDir} --emptyOutDir && vite preview --outDir ${outDir} --port ${port} --strictPort ${previewFlags}`,
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
  timeout: 120_000,
  env: {
    VITE_FIREBASE_DATABASE_URL: MOCK,
    VITE_USER_ID: 'teste',
    // Aviso de atualização do app Android: nunca o GitHub real. O mock responde 404 ("sem
    // release") e os testes do aviso respondem neste endereço com page.route.
    VITE_UPDATE_API_URL: `${MOCK}/__update/releases/latest`,
    ...env,
  },
});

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
  projects: [
    { name: 'app', testIgnore: AUTH_SPECS },
    { name: 'login', testMatch: AUTH_SPECS, use: { baseURL: `http://localhost:${AUTH_PORT}` } },
  ],
  webServer: [
    {
      command: `node tests/e2e/mock-firebase.js ${MOCK_PORT}`,
      url: `${MOCK}/__health`,
      reuseExistingServer: !process.env.CI,
    },
    // Chave vazia: o login fica desligado mesmo que um .env local tenha uma chave.
    appServer(APP_PORT, `dist-e2e-${APP_PORT}`, { VITE_FIREBASE_API_KEY: '' }),
    // O Vite recusa um segundo `vite preview` do mesmo projeto; --bypass-lock libera este, de propósito.
    appServer(
      AUTH_PORT,
      `dist-e2e-auth-${AUTH_PORT}`,
      {
        VITE_FIREBASE_API_KEY: API_KEY,
        VITE_FIREBASE_AUTH_URL: `${MOCK}${AUTH_PATH}`,
        VITE_FIREBASE_TOKEN_URL: `${MOCK}${TOKEN_PATH}`,
      },
      '--bypass-lock',
    ),
  ],
});
