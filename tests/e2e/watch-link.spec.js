import { addDays } from '../../src/lib/dates.js';
import { expect, openApp, openSettingsPage, test } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';

// Ligação com o relógio: o que chegou de cada tipo, onde o caminho parou, abrir o Samsung Health e a nova
// leitura na volta. As regras estão em src/lib/health-link.test.js.

const HOUR = 60 * 60 * 1000;
const dialog = (page) => page.getByRole('dialog', { name: 'Ligação com o relógio' });
const row = (page, type) => dialog(page).locator(`[data-link-row="${type}"]`);
const advice = (page) => dialog(page).locator('[data-link-advice]');
const todayOf = () => new Date().toLocaleDateString('sv');
const all = { sleep: true, exercise: true, weight: false, heart: true };
const minutesAgo = (n) => Date.now() - n * 60 * 1000;

async function openFromSettings(page) {
  await openSettingsPage(page, 'passos');
  await page.getByRole('button', { name: 'Conferir a ligação' }).click();
  await expect(advice(page)).toBeVisible();
}

test('sem os batimentos: diz o que falta, abre o Samsung Health e, na volta, lê sozinho', async ({ page }) => {
  const today = todayOf();
  await fakeAndroid(page, {
    health: 'granted',
    permissions: all,
    days: { [today]: 5200 },
    arrivals: { steps: minutesAgo(10), sleep: minutesAgo(300) },
  });
  await openApp(page);
  // O cartão de hoje avisa e leva direto à conferência.
  const doubt = page.locator('[data-steps-card] [data-link-doubt]');
  await expect(doubt).toContainText('Batimentos ainda não chegaram.');
  await doubt.click();
  await expect(advice(page)).toHaveAttribute('data-link-advice', 'heart');
  await expect(advice(page)).toContainText('Só faltam os batimentos');
  await expect(row(page, 'steps')).toHaveAttribute('data-state', 'ok');
  await expect(row(page, 'heart')).toContainText('Nada nos últimos 30 dias');
  await expect(row(page, 'weight')).toHaveCount(0);

  await dialog(page).getByRole('button', { name: 'Abrir o Samsung Health' }).click();
  await expect.poll(() => page.evaluate(() => window.__native.samsungOpened)).toBe(1);

  // Na volta ainda não chegou; alguns segundos depois, chega, sem nenhum toque.
  await page.evaluate(() => window.__native.resume());
  await expect(dialog(page)).toContainText('Procurando dados novos');
  await page.evaluate((date) => {
    window.__native.arrivals.heart = Date.now();
    window.__native.heartDays[date] = { avg: 74, min: 60, max: 118 };
    window.__native.heartPeaks[date] = '09:12';
  }, today);
  await expect(dialog(page)).toContainText('Chegou agora: batimentos', { timeout: 9000 });
  await expect(advice(page)).toHaveAttribute('data-link-advice', 'ok');
  await dialog(page).getByRole('button', { name: 'Fechar' }).click();
  await expect(page.locator('[data-heart-line]')).toHaveText('74 bpm em média hoje · pico de 118 às 09:12');
  await expect(doubt).toHaveCount(0);
});

test('nada do Samsung Health: leva às permissões dele', async ({ page }) => {
  await fakeAndroid(page, { health: 'granted', permissions: all });
  await openApp(page);

  await openFromSettings(page);
  await expect(advice(page)).toHaveAttribute('data-link-advice', 'silent');
  await dialog(page).getByRole('button', { name: 'Permissões do Samsung Health' }).click();
  await expect.poll(() => page.evaluate(() => window.__native.openedSettings)).toEqual(['samsung']);
});

test('sem permissão no Áureo: pede ali mesmo; recusado, abre as permissões', async ({ page }) => {
  await fakeAndroid(page, {
    health: 'granted',
    permissions: { ...all, heart: false, sleep: false },
    grantTypes: ['sleep'],
    days: { [todayOf()]: 900 },
    arrivals: { steps: minutesAgo(5) },
  });
  await openApp(page);
  await openFromSettings(page);
  await expect(advice(page)).toContainText('Falta permitir: batimentos e sono');
  await dialog(page).getByRole('button', { name: 'Permitir no Áureo' }).click();
  await expect(advice(page)).toContainText('Falta permitir: batimentos');
  await dialog(page).getByRole('button', { name: 'Abrir as permissões' }).click();
  await expect.poll(() => page.evaluate(() => window.__native.openedSettings)).toEqual(['aureo']);
});

test('sem o Samsung Health, e quando a conferência dá erro', async ({ page }) => {
  await fakeAndroid(page, { health: 'granted', permissions: all, samsungHealth: false });
  await openApp(page);
  await openFromSettings(page);
  await expect(advice(page)).toContainText('Falta o Samsung Health');
  await page.evaluate(() => (window.__native.linkFails = true));
  await page.evaluate(() => window.__native.resume());
  await expect(advice(page)).toContainText('Não deu para conferir agora');
  await page.evaluate(() => Object.assign(window.__native, { linkFails: false, samsungHealth: true }));
  await dialog(page).getByRole('button', { name: 'Conferir de novo' }).click();
  await expect(advice(page)).not.toContainText('Não deu para conferir agora');
});

test('tudo chegando: o cartão de hoje não pergunta nada', async ({ page }) => {
  const today = todayOf();
  await fakeAndroid(page, {
    health: 'granted',
    permissions: all,
    days: { [today]: 5200, [addDays(today, -1)]: 7000 },
    heartDays: { [addDays(today, -1)]: { avg: 70, min: 52, max: 120 } },
    arrivals: { steps: minutesAgo(3), heart: Date.now() - 5 * HOUR },
  });
  await openApp(page);
  await expect(page.locator('[data-steps-card]')).toContainText('5.200');
  await expect(page.locator('[data-link-doubt]')).toHaveCount(0);
  await openFromSettings(page);
  await expect(advice(page)).toHaveAttribute('data-link-advice', 'ok');
});

test('no site, a conferência não aparece', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('[data-link-doubt]')).toHaveCount(0);
  await openSettingsPage(page, 'passos');
  await expect(page.getByRole('button', { name: 'Conferir a ligação' })).toHaveCount(0);
});

for (const theme of ['dark', 'light']) {
  test.describe(`em 320 px, tema ${theme}`, () => {
    test.use({ viewport: { width: 320, height: 640 }, colorScheme: theme });
    test('cabe na tela, também com a letra no dobro do tamanho', async ({ page }) => {
      await fakeAndroid(page, { health: 'granted', permissions: all, arrivals: { steps: minutesAgo(10) } });
      await openApp(page);
      await openFromSettings(page);
      const extra = () => dialog(page).evaluate((node) => node.scrollWidth - node.clientWidth);
      expect(await extra()).toBeLessThanOrEqual(0);
      await page.addStyleTag({ content: 'html { font-size: 200% }' });
      expect(await extra()).toBeLessThanOrEqual(0);
    });
  });
}
