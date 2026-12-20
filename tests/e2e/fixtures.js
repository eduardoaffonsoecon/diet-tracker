import { test as base, expect } from '@playwright/test';

export const MOCK = `http://localhost:${process.env.E2E_MOCK_PORT || 9400}`;

export const mock = {
  reset: () => fetch(`${MOCK}/__reset`, { method: 'POST' }),
  offline: (on) => fetch(`${MOCK}/__offline?v=${on ? 1 : 0}`, { method: 'POST' }),
  // Segura as gravações (requisição em andamento); ao soltar, processa as que seguem abertas.
  hold: (on) => fetch(`${MOCK}/__hold?v=${on ? 1 : 0}`, { method: 'POST' }),
  // Recusa (com o status) as gravações cujo caminho contém `match`; sem status, para de recusar.
  reject: (status, match = '') =>
    fetch(`${MOCK}/__reject?status=${status ?? ''}&match=${encodeURIComponent(match)}`, { method: 'POST' }),
  entries: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.entries ?? {},
  steps: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.steps ?? {},
  settings: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.settings,
  log: async () => (await fetch(`${MOCK}/__log`)).json(),
};

// Toda página de teste: mock zerado, nenhuma requisição ao Firebase real
// (qualquer tentativa é bloqueada e faz o teste falhar) e confirmações aceitas.
export const test = base.extend({
  page: async ({ page }, use) => {
    await mock.reset();
    const realFirebase = [];
    await page.route(/firebaseio\.com|firebasedatabase\.app/, (route) => {
      realFirebase.push(route.request().url());
      return route.abort();
    });
    page.on('dialog', (dialog) => dialog.accept());
    await use(page);
    expect(realFirebase, 'o app tentou acessar o Firebase real').toEqual([]);
  },
});

export { expect };

export async function openApp(page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
}
