import {
  ACCOUNT,
  appIsOpen,
  authMock,
  dbRequests,
  expect,
  loginIsOpen,
  mock,
  openSettings,
  signIn,
  submitLogin,
  test,
} from './auth-fixtures.js';
import { leaveSettings, openSettingsPage } from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Os primeiros passos depois do login: a pergunta "Abrir com a digital?" e o cartão do Registrar
// que leva a fechar o banco, ligar a digital e o lembrete. Rodam no build com chave de API.

const offer = (page) => page.getByRole('dialog', { name: 'Abrir com a digital?' });
const steps = (page) => page.locator('[data-first-steps]');
const current = (page) => steps(page).locator('[aria-current="step"]');
const line = (page, text) => steps(page).getByRole('listitem').filter({ hasText: text });
const toast = (page, text) => page.getByRole('status').filter({ hasText: text });
const lockPrefs = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('diet-app-lock') ?? 'null'));
const stored = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const probes = async () => (await mock.log()).filter((entry) => entry === 'GET /users/teste.json').length;

const decline = async (page) => {
  await offer(page).getByRole('button', { name: 'Agora não' }).click();
  await expect(offer(page)).toHaveCount(0);
};

const signOut = async (page) => {
  await openSettings(page);
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sair' }).click();
  await loginIsOpen(page);
};

// --- "Abrir com a digital?" ---

test('app Android: logo depois de entrar, ativa a digital pelo mesmo caminho dos Ajustes', async ({ page }) => {
  await fakeAndroid(page, { auth: ['cancelled', { result: 'error', reason: 'lockout' }, 'success'] });
  await signIn(page);
  await expect(offer(page)).toContainText('Da próxima vez, o app abre com a sua digital, sem digitar a senha.');

  // Cancelar o aviso do Android não é erro: a pergunta continua ali, sem nada ligado.
  const enable = offer(page).getByRole('button', { name: 'Ativar digital' });
  await enable.click();
  await expect.poll(async () => (await nativeState(page)).authPrompts.length).toBe(1);
  await expect(offer(page)).toBeVisible();
  await expect(offer(page).getByRole('alert')).toHaveCount(0);

  // Um erro de verdade é explicado na própria folha.
  await enable.click();
  await expect(offer(page).getByRole('alert')).toContainText('Não foi possível ativar o bloqueio.');
  expect((await lockPrefs(page))?.enabled ?? false).toBe(false);

  await enable.click();
  await expect(offer(page)).toHaveCount(0);
  await expect(toast(page, 'Bloqueio ativado')).toBeVisible();
  expect((await lockPrefs(page)).enabled).toBe(true);
  await expect(page.locator('main [data-page-title]')).toBeFocused();

  // A senha não fica guardada em lugar nenhum do aparelho.
  const everything = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(everything).not.toContain(ACCOUNT.password);

  // Da próxima vez, o app abre pela confirmação do aparelho, sem login e sem perguntar de novo.
  // (O app simulado recomeça a fila de respostas: cancelada, erro e, enfim, certo.)
  await page.reload();
  const lockScreen = page.getByRole('dialog', { name: 'Áureo bloqueado' });
  await expect(lockScreen).toBeVisible();
  for (const answered of [1, 2]) {
    await expect.poll(async () => (await nativeState(page)).authPrompts.length).toBe(answered);
    await lockScreen.getByRole('button', { name: 'Desbloquear' }).click();
  }
  await appIsOpen(page);
  await expect(page.getByLabel('E-mail')).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);
});

test('app Android: "Agora não" vale para sempre, e reabrir com a sessão guardada não pergunta', async ({ page }) => {
  await fakeAndroid(page);
  await signIn(page);
  await expect(offer(page)).toBeVisible();
  await decline(page);
  await expect(page.locator('main [data-page-title]')).toBeFocused();
  expect(await lockPrefs(page)).toBeNull();
  expect((await nativeState(page)).authPrompts).toEqual([]);

  // Sair e entrar de novo: a pergunta já foi feita neste aparelho.
  await signOut(page);
  await submitLogin(page);
  await appIsOpen(page);
  await expect(steps(page)).toBeVisible(); // o app já sabe tudo de que a pergunta precisa
  await expect(offer(page)).toHaveCount(0);

  // Sem a marca, mas com a sessão restaurada (ninguém digitou a senha agora): não pergunta.
  await page.evaluate(() => localStorage.removeItem('diet-lock-offer'));
  await page.reload();
  await appIsOpen(page);
  await expect(steps(page)).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  expect(await stored(page, 'diet-lock-offer')).toBeNull();
});

test('num celular sem bloqueio de tela, a digital não é oferecida', async ({ page }) => {
  await fakeAndroid(page, { deviceLock: { available: false, reason: 'no_screen_lock' } });
  await signIn(page);
  await expect(current(page)).toContainText('Lembrete diário');
  await expect(steps(page)).not.toContainText('Abrir com a digital');
  await expect(offer(page)).toHaveCount(0);
  expect(await stored(page, 'diet-lock-offer')).toBeNull();
});

test('no site, depois de entrar não aparece pergunta nem cartão', async ({ page }) => {
  await signIn(page);
  await expect.poll(probes).toBe(1); // o banco está protegido: nada a fazer
  await expect.poll(async () => JSON.parse((await stored(page, 'diet-bank-check')) ?? '{}').status).toBe('locked');
  await expect(offer(page)).toHaveCount(0);
  await expect(steps(page)).toHaveCount(0);
});

// --- Cartão "Primeiros passos" ---

test('app Android: do banco aberto ao lembrete, um passo por vez, até o cartão se despedir', async ({ page }) => {
  await fakeAndroid(page);
  await authMock.unlock();
  await signIn(page);
  await decline(page);

  // Passo 1, em destaque; os outros em linhas curtas. Tudo num cartão baixo.
  await expect(steps(page).getByRole('heading')).toContainText('Primeiros passos');
  await expect(steps(page).getByRole('heading')).toContainText('1 de 3');
  await expect(current(page)).toHaveCount(1);
  await expect(current(page)).toContainText('Fechar o banco');
  await expect(line(page, 'Abrir com a digital')).toHaveAttribute('data-done', 'false');
  await expect(line(page, 'Lembrete diário')).toHaveAttribute('data-done', 'false');
  await expect(steps(page).getByRole('button')).toHaveCount(2); // o do passo e "Dispensar"
  expect((await steps(page).boundingBox()).height).toBeLessThanOrEqual(170);

  // Leva a Ajustes → Conta, com os três botões. O Firebase abre no navegador do sistema.
  await current(page).getByRole('button', { name: 'Começar: Fechar o banco' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Conta' })).toBeFocused();
  const open = page.locator('[data-protection="open"]');
  await open.getByRole('link', { name: /Abrir o Firebase/ }).click();
  await expect
    .poll(() => page.evaluate(() => window.__native.openedUrls))
    .toEqual(['https://console.firebase.google.com/']);
  expect(page.context().pages()).toHaveLength(1);

  // Só tocar no botão não marca o passo: o banco continua aberto.
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(current(page)).toContainText('Fechar o banco');

  // Regras publicadas no Firebase: o passo é marcado pela resposta do banco.
  await current(page).getByRole('button').click();
  await authMock.lock();
  await page.evaluate(() => window.__native.resume());
  await expect(toast(page, 'Pronto: seus dados estão protegidos')).toBeVisible();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(steps(page).getByRole('heading')).toContainText('2 de 3');
  await expect(line(page, 'Fechar o banco')).toHaveAttribute('data-done', 'true');

  // Passo 2: a digital, ali mesmo.
  await expect(current(page)).toContainText('Abrir com a digital');
  await current(page).getByRole('button', { name: 'Ativar: Abrir com a digital' }).click();
  await expect(toast(page, 'Bloqueio ativado')).toBeVisible();
  expect((await lockPrefs(page)).enabled).toBe(true);
  await expect(steps(page).getByRole('heading')).toContainText('3 de 3');
  await expect(steps(page).getByRole('heading')).toBeFocused();

  // Passo 3: o lembrete, também ali. O Android pergunta das notificações, e o plano é agendado.
  await expect(current(page)).toContainText('Lembrete diário');
  await current(page).getByRole('button', { name: 'Ativar: Lembrete diário' }).click();
  await expect(toast(page, 'Lembrete ligado: todo dia às 21:00')).toBeVisible();
  await expect(steps(page)).toHaveCount(0);
  await expect.poll(async () => (await nativeState(page)).logPlans.at(-1)).toMatchObject({ enabled: true });
  await expect.poll(async () => (await mock.settings())?.logReminder?.enabled).toBe(true);
  await expect.poll(() => stored(page, 'diet-first-steps')).toBe('finished');
  await expect(page.locator('main [data-page-title]')).toBeFocused();

  // Terminado, não volta, nem com o lembrete desligado depois.
  await openSettingsPage(page, 'passos');
  await page.getByRole('switch', { name: 'Lembrar de registrar o dia' }).click();
  await expect.poll(async () => (await mock.settings())?.logReminder?.enabled).toBe(false);
  await leaveSettings(page);
  await expect(page.getByRole('button', { name: 'Salvar registro' })).toBeVisible();
  await expect(steps(page)).toHaveCount(0);
});

test('sem a permissão das notificações, ou cancelando a digital, o passo continua pendente', async ({ page }) => {
  await fakeAndroid(page, {
    grantNotifications: 'denied',
    auth: ['cancelled', { result: 'error', reason: 'lockout' }],
  });
  await signIn(page);
  await decline(page);
  await expect(steps(page).getByRole('heading')).toContainText('1 de 2'); // o banco já nasceu protegido

  const enable = current(page).getByRole('button', { name: 'Ativar: Abrir com a digital' });
  await enable.click();
  await expect.poll(async () => (await nativeState(page)).authPrompts.length).toBe(1);
  await expect(current(page)).toContainText('Abrir com a digital');
  await enable.click();
  await expect(page.getByRole('alert')).toContainText('Não foi possível ativar o bloqueio.');
  await expect(current(page)).toContainText('Abrir com a digital');
  await enable.click();

  await current(page).getByRole('button', { name: 'Ativar: Lembrete diário' }).click();
  await expect(toast(page, 'Permita as notificações')).toBeVisible();
  await expect(current(page)).toContainText('Lembrete diário');
  expect((await mock.settings())?.logReminder?.enabled ?? false).toBe(false);
});

test('"Dispensar" encerra o cartão de vez; o banco aberto continua avisado em Ajustes', async ({ page }) => {
  await fakeAndroid(page);
  await authMock.unlock();
  await signIn(page);
  await decline(page);
  await steps(page).getByRole('button', { name: 'Dispensar os primeiros passos' }).click();
  await expect(steps(page)).toHaveCount(0);
  await expect(toast(page, 'Tudo isso continua em Ajustes')).toBeVisible();
  await expect(page.locator('main [data-page-title]')).toBeFocused();

  // Reabrir o app não traz o cartão de volta nem consulta o banco para ele.
  const before = await probes();
  await page.reload();
  await appIsOpen(page);
  await expect(page.getByRole('button', { name: 'Salvar registro' })).toBeVisible();
  await expect(steps(page)).toHaveCount(0);
  expect(await probes()).toBe(before);

  await openSettings(page);
  await expect(page.locator('[data-protection="open"]')).toContainText('Seu banco ainda está aberto');
});

test('no site, o cartão tem só o passo do banco, e a conferência não se repete a cada abertura', async ({ page }) => {
  await authMock.unlock();
  await signIn(page);
  await expect(current(page)).toContainText('Fechar o banco');
  await expect(steps(page).getByRole('heading')).toHaveText('Primeiros passos');
  expect(await probes()).toBe(1);

  await page.reload();
  await expect(current(page)).toContainText('Fechar o banco');
  await page.reload();
  await expect(current(page)).toContainText('Fechar o banco');
  expect(await probes()).toBe(1);

  // Um dia depois, com o banco já fechado por outro caminho: confere uma vez, e o cartão não chega a
  // aparecer para sumir em seguida.
  await authMock.lock();
  await page.evaluate(() => {
    const check = JSON.parse(localStorage.getItem('diet-bank-check'));
    localStorage.setItem('diet-bank-check', JSON.stringify({ ...check, at: '2026-01-01T12:00:00.000Z' }));
  });
  await page.addInitScript(() => {
    window.__sawSteps = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-first-steps]')) window.__sawSteps = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await appIsOpen(page);
  await expect.poll(() => stored(page, 'diet-first-steps')).toBe('finished');
  expect(await page.evaluate(() => window.__sawSteps)).toBe(false);
  expect(await probes()).toBe(2);
  expect((await dbRequests()).filter((request) => request.token === 'none')).toHaveLength(1); // a recusada
});

test('320 px: o cartão e os passos do banco cabem, sem rolagem lateral, com alvos de 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await fakeAndroid(page);
  await authMock.unlock();
  await signIn(page);
  await decline(page);
  await expect(steps(page)).toBeVisible();
  expect((await steps(page).boundingBox()).height).toBeLessThanOrEqual(170);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await fits()).toBe(true);
  // Os botões são baixos, mas a área de toque (::before) vai até 44 px.
  for (const button of await steps(page).getByRole('button').all()) {
    const height = await button.evaluate(
      (el) => el.offsetHeight - 2 * parseFloat(getComputedStyle(el, '::before').top || '0'),
    );
    expect(height).toBeGreaterThanOrEqual(44);
  }
  await current(page).getByRole('button').click();
  await expect(page.locator('[data-protection="open"]')).toBeVisible();
  expect(await fits()).toBe(true);
});
