import { expect, mock, openApp, test } from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Sem chave de API, o login fica desligado: o app abre direto, como sempre, e Ajustes só conta
// o que falta para ligar a proteção.

test('sem chave de API: não há tela de login, e Ajustes mostra o cartão "Proteção com login"', async ({ page }) => {
  await openApp(page);
  await expect(page.getByLabel('Senha', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('diet-auth'))).toBeNull();

  await page.getByRole('button', { name: 'Ajustes' }).click();
  const card = page.locator('[data-login-off]');
  await expect(card).toContainText('Proteção com login');
  await expect(card).toContainText('o login está desligado: falta a chave de API do Firebase');
  await expect(card.getByRole('link', { name: /Ver o passo a passo/ })).toHaveAttribute(
    'href',
    /github\.com\/.+#login-e-prote/,
  );
  // Nada de conta, "Sair" ou conferência do banco.
  await expect(page.locator('[data-account], [data-protection], [data-access-banner]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0);

  // As requisições saem sem token, e ninguém sonda o nó do usuário.
  const log = await mock.log();
  expect(log).not.toContain('GET /users/teste.json');
});

test('sem chave de API: um 401 do banco continua sendo uma recusa comum, como antes', async ({ page }) => {
  await openApp(page);
  await mock.reject(401, '/entries/');
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  // Sem login, não há token para renovar: uma tentativa só, e nenhum aviso de acesso negado.
  await expect.poll(async () => (await mock.log()).filter((line) => line.startsWith('PUT')).length).toBe(1);
  await expect(page.locator('[data-access-banner]')).toHaveCount(0);
});

test('sem chave de API: o app Android não recebe sessão nenhuma', async ({ page }) => {
  await fakeAndroid(page);
  await openApp(page);
  const { calls, cloudAuth } = await nativeState(page);
  expect(cloudAuth).toEqual([]);
  expect(calls).not.toContain('setCloudAuth');
});
