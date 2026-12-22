import { appIsOpen, expect, loginIsOpen, submitLogin, test } from './auth-fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Bloqueio do app junto com o login (build com chave de API): primeiro o bloqueio do aparelho,
// depois a conta. Os demais testes do bloqueio estão em app-lock.spec.js.

const lockScreen = (page) => page.getByRole('dialog', { name: 'Diet Tracker bloqueado' });

test('com o bloqueio ligado, a tela de login só aparece depois da confirmação do aparelho', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('diet-app-lock', JSON.stringify({ enabled: true, relock: '1m', hideInRecents: true })),
  );
  await fakeAndroid(page, { auth: ['hold', 'hold'] });
  await page.goto('/');

  // Bloqueado: nem o app nem o login existem na página, e a sessão ainda não foi passada ao Android.
  await expect(lockScreen(page)).toBeVisible();
  await expect(page.locator('#root')).toBeEmpty();
  await expect(page.getByLabel('E-mail')).toHaveCount(0);
  expect((await nativeState(page)).cloudAuth).toEqual([]);

  await page.evaluate(() => window.__native.answerAuth('success'));
  await expect(lockScreen(page)).toBeHidden();
  await loginIsOpen(page);
  await submitLogin(page);
  await appIsOpen(page);

  // Com a conta aberta, recarregar pede de novo só a confirmação do aparelho.
  await page.reload();
  await expect(lockScreen(page)).toBeVisible();
  await expect(page.locator('#root')).toBeEmpty();
  await page.evaluate(() => window.__native.answerAuth('success'));
  await appIsOpen(page);
});
