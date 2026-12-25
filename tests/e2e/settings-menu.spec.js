import { expect, leaveSettings, openApp, openSettingsPage, test } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';

// O menu de Ajustes e a ida e volta das páginas dele: botão, engrenagem e "voltar" do Android (que
// no app é o voltar do histórico do WebView), com o foco e a rolagem no lugar.

const PAGES = [
  ['conta', 'Conta'],
  ['metas', 'Metas e peso'],
  ['passos', 'Passos e lembretes'],
  ['aparencia', 'Aparência'],
  ['seguranca', 'Segurança e privacidade'],
  ['backup', 'Backup e fotos'],
  ['sobre', 'Sobre'],
];

const gear = (page) => page.getByRole('button', { name: 'Ajustes', exact: true });
const back = (page) => page.getByRole('button', { name: 'Voltar', exact: true });
const menu = (page) => page.locator('[data-settings-menu]');
const row = (page, id) => page.locator(`[data-settings-row="${id}"]`);
const title = (page, name) => page.getByRole('heading', { level: 2, name, exact: true });
const tab = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true });
const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('em um celular de 390 x 844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('o menu tem uma linha por assunto, com a situação atual, e cabe na tela sem rolar', async ({ page }) => {
    await openApp(page);
    await gear(page).click();
    await expect(title(page, 'Ajustes')).toBeFocused();
    const rows = menu(page).getByRole('listitem').getByRole('button');
    await expect(rows).toHaveCount(PAGES.length);
    for (const [i, [, name]] of PAGES.entries()) await expect(rows.nth(i)).toHaveAccessibleName(name);

    // A situação é a descrição da linha: quem usa leitor de tela a ouve depois do nome.
    await expect(row(page, 'conta')).toHaveAccessibleDescription('Proteção com login desligada');
    await expect(row(page, 'conta')).toHaveAttribute('data-tone', 'warn');
    await expect(row(page, 'metas')).toHaveAccessibleDescription('2 refeições livres · pesagem no domingo');
    await expect(row(page, 'passos')).toHaveAccessibleDescription('8.000 passos por dia · sem lembretes');
    await expect(row(page, 'aparencia')).toHaveAccessibleDescription('Tema escuro · vibração ligada');
    await expect(row(page, 'seguranca')).toHaveAccessibleDescription('Registro privado ligado');
    await expect(row(page, 'backup')).toHaveAccessibleDescription('Nenhum backup feito ainda');
    await expect(row(page, 'sobre')).toHaveAccessibleDescription(/^Tudo sincronizado · versão \d/);

    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(
      0,
    );
    for (const box of await rows.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(44);
    }
  });
});

test('cada linha abre a sua página, e "Voltar" leva o foco de volta para ela', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Histórico').click();
  await gear(page).click();
  for (const [id, name] of PAGES) {
    await row(page, id).focus();
    await page.keyboard.press('Enter');
    await expect(title(page, name)).toBeFocused();
    await expect(page).toHaveTitle(`${name} · Áureo`);
    await expect(menu(page)).toHaveCount(0);
    await back(page).click();
    await expect(row(page, id)).toBeFocused();
    await expect(page).toHaveTitle('Ajustes · Áureo');
  }
  // Do menu, "Voltar" leva à aba de origem, com o foco na engrenagem.
  await back(page).click();
  await expect(title(page, 'Histórico')).toBeVisible();
  await expect(gear(page)).toBeFocused();

  // A engrenagem, dentro de uma página, também volta um passo por vez.
  await openSettingsPage(page, 'sobre');
  await gear(page).click();
  await expect(row(page, 'sobre')).toBeFocused();
  await gear(page).click();
  await expect(title(page, 'Histórico')).toBeVisible();
});

test('o voltar do Android sai da página para o menu, e do menu para a aba de origem', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Relatório').click();
  await openSettingsPage(page, 'metas');

  await page.goBack();
  await expect(row(page, 'metas')).toBeFocused();
  await page.goBack();
  await expect(menu(page)).toHaveCount(0);
  await expect(title(page, 'Relatório')).toBeVisible();
  await expect(gear(page)).toBeFocused();

  // Voltar pelo botão não deixa passos sobrando: a próxima volta do Android é a da tela aberta.
  await openSettingsPage(page, 'sobre');
  await leaveSettings(page);
  await openSettingsPage(page, 'conta');
  await page.goBack();
  await expect(row(page, 'conta')).toBeFocused();
  await page.goBack();
  await expect(title(page, 'Relatório')).toBeVisible();
});

test('com uma caixa aberta sobre a página, o voltar do Android fecha só a caixa', async ({ page }) => {
  await openApp(page);
  await openSettingsPage(page, 'metas');
  await page.getByRole('button', { name: /Meta de peso/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(title(page, 'Metas e peso')).toBeVisible();
  await page.goBack();
  await expect(row(page, 'metas')).toBeFocused();
});

test('sair pela barra de baixo fecha os Ajustes, e a engrenagem abre o menu de novo', async ({ page }) => {
  await openApp(page);
  await openSettingsPage(page, 'backup');
  await tab(page, 'Histórico').click();
  await expect(title(page, 'Histórico')).toBeFocused();
  await expect(page).toHaveTitle('Histórico · Áureo');
  await gear(page).click();
  await expect(title(page, 'Ajustes')).toBeFocused();
  await expect(menu(page)).toBeVisible();
});

test('as linhas acompanham o que muda nas páginas', async ({ page }) => {
  await fakeAndroid(page, { health: 'granted', notifications: 'granted' });
  await openApp(page);
  await openSettingsPage(page, 'aparencia');
  await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Claro' }).click();
  await page.getByRole('switch', { name: 'Vibração ao tocar' }).click();
  await back(page).click();
  await expect(row(page, 'aparencia')).toHaveAccessibleDescription('Tema claro · vibração desligada');

  await openPage(page, 'passos');
  await page.getByRole('button', { name: 'Aumentar meta de passos por dia' }).click();
  await page.getByRole('switch', { name: 'Lembrete de caminhada' }).click();
  await expect(page.getByRole('switch', { name: 'Lembrete de caminhada' })).toHaveAttribute('aria-checked', 'true');
  await back(page).click();
  await expect(row(page, 'passos')).toHaveAccessibleDescription('8.500 passos por dia · 1 lembrete');

  await openPage(page, 'seguranca');
  await page.getByRole('switch', { name: 'Bloquear o app' }).click();
  await expect(page.getByRole('switch', { name: 'Bloquear o app' })).toHaveAttribute('aria-checked', 'true');
  await back(page).click();
  await expect(row(page, 'seguranca')).toHaveAccessibleDescription('Bloqueio do app ligado');
});

test('no app Android, a linha de passos avisa quando falta permissão', async ({ page }) => {
  await fakeAndroid(page, { health: 'needs_permission', notifications: 'granted' });
  await openApp(page);
  await gear(page).click();
  await expect(row(page, 'passos')).toHaveAccessibleDescription('Samsung Health não conectado');
  await expect(row(page, 'passos')).toHaveAttribute('data-tone', 'warn');
});

test.describe('em uma tela pequena', () => {
  test.use({ viewport: { width: 320, height: 480 } });

  test('nada rola para o lado, e o menu volta na mesma rolagem', async ({ page }) => {
    await openApp(page);
    await gear(page).click();
    expect(await sideways(page)).toBe(0);
    for (const [id, name] of PAGES) {
      await row(page, id).click();
      await expect(title(page, name)).toBeFocused();
      expect(await sideways(page), id).toBe(0);
      expect(await page.evaluate(() => window.scrollY), id).toBe(0);
      await back(page).click();
      await expect(row(page, id)).toBeFocused();
      await expect(row(page, id)).toBeInViewport();
    }

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight }));
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await row(page, 'sobre').click();
    await expect(title(page, 'Sobre')).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.goBack();
    await expect(row(page, 'sobre')).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});

// Abre uma página com o menu já na tela.
async function openPage(page, id) {
  await row(page, id).click();
  await expect(page.locator(`[data-settings-page="${id}"]`)).toBeVisible();
}
