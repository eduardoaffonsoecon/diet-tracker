// Apoio dos testes de login (auth*.spec.js), que rodam no build com chave de API e com o banco
// do Firebase falso trancado: só a conta ACCOUNT lê e grava em /users/teste.
import { ACCOUNT, TOKEN_PATH } from './auth-constants.js';
import { MOCK, expect, mock, openSettingsPage, test as base } from './fixtures.js';

export { ACCOUNT, MOCK, expect, mock };
export const TOKEN_URL = `${MOCK}${TOKEN_PATH}`;

const post = (path) => fetch(`${MOCK}${path}`, { method: 'POST' });

export const authMock = {
  // Tranca o banco para a conta desse UID (padrão: ACCOUNT).
  lock: (uid = '') => post(`/__lock?uid=${encodeURIComponent(uid)}`),
  unlock: () => post('/__lock?v=0'),
  // Vence os ID tokens emitidos; com um código, a renovação também passa a ser recusada.
  expire: (refuseRefreshWith) =>
    post(`/__expire${refuseRefreshWith ? `?refresh=${encodeURIComponent(refuseRefreshWith)}` : ''}`),
  ttl: (seconds) => post(`/__ttl?seconds=${seconds}`),
  signups: (on) => post(`/__signups?v=${on ? 1 : 0}`),
  // { lock, accounts, resets, calls, requests }
  state: async () => (await fetch(`${MOCK}/__auth`)).json(),
};

// Todo teste de login: mock zerado (pela página base), banco trancado e nenhuma requisição aos
// serviços reais do Google (qualquer tentativa é bloqueada e faz o teste falhar).
export const test = base.extend({
  // "Seus dados voltaram": as boas-vindas de um aparelho novo cobririam a tela logo depois do
  // login. Ficam dispensadas (a marca do aparelho já gravada), a não ser nos testes delas, que
  // pedem test.use({ welcomeBack: true }).
  welcomeBack: [false, { option: true }],
  page: async ({ page, welcomeBack }, use) => {
    await authMock.lock();
    if (!welcomeBack) await page.addInitScript(() => localStorage.setItem('diet-welcome-back', 'seen'));
    const realGoogle = [];
    await page.route(/googleapis\.com|firebaseapp\.com|google\.com/, (route) => {
      realGoogle.push(route.request().url());
      return route.abort();
    });
    await use(page);
    expect(realGoogle, 'o app tentou acessar os serviços reais do Google').toEqual([]);
  },
});

export const loginForm = (page) => ({
  email: page.getByLabel('E-mail'),
  password: page.getByLabel('Senha', { exact: true }),
  confirm: page.getByLabel('Confirmar senha'),
  submit: page.locator('form button[type="submit"]'),
  alert: page.locator('form [role="alert"]:not([data-session-notice])'),
});

export const appIsOpen = (page) => expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
export const loginIsOpen = (page) => expect(page.getByRole('heading', { name: 'Entrar', level: 2 })).toBeVisible();

// Preenche e envia o formulário de login (sem esperar o resultado).
export async function submitLogin(page, { email = ACCOUNT.email, password = ACCOUNT.password } = {}) {
  const form = loginForm(page);
  await form.email.fill(email);
  await form.password.fill(password);
  await form.submit.click();
}

// Abre o app e entra com a conta de teste.
export async function signIn(page, credentials) {
  await page.goto('/');
  await submitLogin(page, credentials);
  await appIsOpen(page);
}

export async function openSettings(page) {
  await openSettingsPage(page, 'conta');
  await expect(page.locator('[data-account]')).toBeVisible();
}

// Só as requisições ao banco feitas com token (ou com o banco trancado), como o mock as viu.
export const dbRequests = async () => (await authMock.state()).requests;
