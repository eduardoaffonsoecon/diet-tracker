// Acabamento do app Android (simulado por native-fake.js): os atalhos do ícone, o retorno tátil
// nativo e as barras do sistema acompanhando o tema.
import { expect, mock, openApp, openSettingsPage, test } from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';
import { addDays, fakeNativeFiles, seedPhotos, todayIn } from './photos-helpers.js';

const shortcut = (page, target) => page.evaluate((value) => window.__native.shortcut(value), target);
const formDay = (page) => page.locator('form h2');
const photosCard = (page) => page.locator('[data-photos-card]');
const report = (page) => page.getByRole('tabpanel', { name: 'Resumo', exact: true });
const haptics = async (page) => (await nativeState(page)).haptics;
const bars = async (page) => (await nativeState(page)).systemBars.at(-1);
const escaped = (page) => page.getByRole('button', { name: 'Escapei', exact: true });
const save = (page) => page.getByRole('button', { name: 'Salvar registro' });
const freeMeal = (page) => page.getByRole('switch', { name: 'Teve refeição livre' });

// Cada chamada ao navigator.vibrate, com o padrão pedido.
const recordVibrations = (page) =>
  page.addInitScript(() => {
    window.__vibrations = [];
    Navigator.prototype.vibrate = (pattern) => {
      window.__vibrations.push(pattern);
      return true;
    };
  });
const vibrations = (page) => page.evaluate(() => window.__vibrations);

test.describe('atalhos do ícone', () => {
  test('com o app fechado, o atalho Relatório abre direto no Relatório', async ({ page }) => {
    await fakeAndroid(page, { launchShortcut: 'report' });
    await page.goto('/');
    await expect(report(page)).toBeVisible();
    await expect(page.locator('form')).toHaveCount(0);
  });

  test('com o app fechado, Fotos de progresso abre o Registrar de hoje com as fotos à vista', async ({ page }) => {
    await fakeAndroid(page, { launchShortcut: 'photo' });
    await page.goto('/');
    await expect(formDay(page)).toHaveText('Hoje');
    await expect(photosCard(page)).toBeInViewport({ ratio: 0.9 });
  });

  test('com o app aberto, cada atalho leva à sua tela, de onde a pessoa estiver', async ({ page }) => {
    await fakeAndroid(page);
    await openApp(page);
    const yesterday = addDays(await todayIn(page), -1);

    // De uma página de Ajustes para o Relatório.
    await openSettingsPage(page, 'aparencia');
    await shortcut(page, 'report');
    await expect(report(page)).toBeVisible();
    await expect(page.locator('[data-settings-page]')).toHaveCount(0);

    // Do Registrar de outro dia para o de hoje.
    await page.evaluate((day) => window.__native.openRegister(day), yesterday);
    await expect(formDay(page)).toHaveText('Ontem');
    await shortcut(page, 'register');
    await expect(formDay(page)).toHaveText('Hoje');
    await expect(photosCard(page)).not.toBeInViewport();

    // Do Relatório para as fotos de hoje.
    await page.getByRole('button', { name: 'Relatório', exact: true }).click();
    await expect(report(page)).toBeVisible();
    await shortcut(page, 'photo');
    await expect(formDay(page)).toHaveText('Hoje');
    await expect(photosCard(page)).toBeInViewport({ ratio: 0.9 });

    // Um destino que o app não conhece não muda de tela.
    await shortcut(page, 'settings');
    await expect(formDay(page)).toHaveText('Hoje');
  });
});

test.describe('vibração ao tocar', () => {
  test('no app, o retorno tátil nativo diz o que aconteceu; desligada nos Ajustes, não pede nada', async ({ page }) => {
    await recordVibrations(page);
    await fakeAndroid(page);
    await openApp(page);
    const today = await todayIn(page);

    // Escolher uma opção liga; tocar na que já está escolhida é só um toque leve.
    await escaped(page).click();
    await expect.poll(() => haptics(page)).toEqual(['toggleOn']);
    await escaped(page).click();
    await expect.poll(() => haptics(page)).toEqual(['toggleOn', 'tap']);
    // Um interruptor liga e desliga.
    await freeMeal(page).click();
    await freeMeal(page).click();
    const toggles = ['toggleOn', 'tap', 'toggleOn', 'toggleOff'];
    await expect.poll(() => haptics(page)).toEqual(toggles);

    // O servidor recusa o registro: o toque de erro.
    await mock.reject(400, `/entries/${today}`);
    await save(page).click();
    await expect(page.getByRole('alert')).toContainText('o servidor recusou os dados');
    await expect.poll(() => haptics(page)).toEqual([...toggles, 'reject']);

    // Salvo: o toque de confirmação.
    await mock.reject(null);
    await escaped(page).click();
    await save(page).click();
    await expect(page.getByRole('status')).toContainText('Registro salvo');
    await expect.poll(() => haptics(page)).toEqual([...toggles, 'reject', 'toggleOn', 'confirm']);

    // Ajustes diz o que o aparelho faz, e desligar ali vale na hora (o próprio toque já não vibra).
    const appearance = await openSettingsPage(page, 'aparencia');
    await expect(appearance.getByText('Segue o ajuste de vibração do celular')).toBeVisible();
    const before = await haptics(page);
    await appearance.getByRole('switch', { name: 'Vibração ao tocar' }).click();
    await appearance.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Claro' }).click();
    await page.getByRole('button', { name: 'Registrar', exact: true }).click();
    await freeMeal(page).click();
    await page.getByRole('button', { name: 'Atualizar registro' }).click();
    await expect(page.getByRole('status')).toContainText('Registro atualizado');
    expect(await haptics(page)).toEqual(before);

    // Ligar de novo vibra no próprio toque.
    await openSettingsPage(page, 'aparencia');
    await page.getByRole('switch', { name: 'Vibração ao tocar' }).click();
    await expect.poll(() => haptics(page)).toEqual([...before, 'toggleOn']);

    // No app, o navigator.vibrate fica de fora: sem a permissão VIBRATE ele não faz nada.
    expect(await vibrations(page)).toEqual([]);
  });

  test('no site, continua o navigator.vibrate, com um padrão para cada caso', async ({ page }) => {
    await recordVibrations(page);
    await openApp(page);
    const today = await todayIn(page);

    await escaped(page).click();
    await mock.reject(400, `/entries/${today}`);
    await save(page).click();
    await expect(page.getByRole('alert')).toContainText('o servidor recusou os dados');
    await mock.reject(null);
    await escaped(page).click();
    await save(page).click();
    await expect(page.getByRole('status')).toContainText('Registro salvo');
    expect(await vibrations(page)).toEqual([10, [25, 50, 25], 10, 20]);

    const appearance = await openSettingsPage(page, 'aparencia');
    await expect(appearance.getByText('Ao salvar, excluir e alternar opções', { exact: true })).toBeVisible();
  });
});

test('barras do sistema: ícones escuros no tema claro e claros sob a foto em tela cheia', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('diet-theme', 'light'));
  await fakeAndroid(page);
  await fakeNativeFiles(page);
  await openApp(page);
  // Tema claro: fundo claro, ícones escuros ('LIGHT', no nome que o Android dá ao estilo).
  await expect.poll(() => bars(page)).toBe('LIGHT');

  const today = await todayIn(page);
  await seedPhotos(page, [{ date: today, pose: 'front' }]);
  await page.locator('[data-photo-slot="front"]').click();
  const viewer = page.getByRole('dialog', { name: /^Foto de frente/ });
  await expect(viewer.getByRole('img')).toBeVisible();
  // A foto em tela cheia tem fundo preto, com qualquer tema: os ícones ficam claros.
  await expect.poll(() => bars(page)).toBe('DARK');

  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect.poll(() => bars(page)).toBe('LIGHT');
});
