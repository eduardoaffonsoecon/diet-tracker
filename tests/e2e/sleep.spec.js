import { addDays, formatDayMonth } from '../../src/lib/dates.js';
import { expect, mock, MOCK, openApp, openReportTab, test } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';

// Sono medido pelo relógio: a leitura no app, a nuvem e o cartão do relatório (aba Dia a dia). As contas estão em
// src/lib/sleep.test.js.

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const daysAgo = (n) => addDays(today, -n);
const ALL = { sleep: true, exercise: true, weight: false, heart: true };
const card = (page) => page.locator('[data-sleep-card]');
// Oito noites: as ímpares curtas, com o coração 5 bpm acima no dia seguinte.
const DAYS = Array.from({ length: 8 }, (_, i) => daysAgo(i));
const night = (i) =>
  i % 2
    ? { minutes: 330, from: '00:40', to: '06:30', deep: 50, rem: 70, light: 210 }
    : { minutes: 432, from: '23:20', to: '06:50', deep: 80, rem: 95, light: 257, awake: 18 };
const NIGHTS = Object.fromEntries(DAYS.map((date, i) => [date, night(i)]));
const HOURS = Array.from({ length: 24 }, (_, h) => (h < 7 ? '54/48/60' : '78/70/99')).join(',');
const heartDays = Object.fromEntries(DAYS.map((date, i) => [date, { avg: i % 2 ? 78 : 73, min: 48, max: 120 }]));
const heartDetails = Object.fromEntries(DAYS.map((date) => [date, { hours: HOURS }]));

test('as noites do relógio vão para a nuvem e para o relatório, com as fases e o coração', async ({ page }) => {
  await fakeAndroid(page, { health: 'granted', permissions: ALL, nights: NIGHTS, heartDays, heartDetails });
  await openApp(page);
  await expect.poll(mock.sleep).toMatchObject(NIGHTS);
  await openReportTab(page, 'Dia a dia');
  await expect(card(page).getByRole('heading', { name: 'Sono medido pelo relógio' })).toBeVisible();
  await expect(card(page)).toContainText('8 noites');
  await expect(card(page).getByText('Por noite').locator('..')).toContainText('6 h 21');
  await expect(card(page).getByText('Dorme às').locator('..')).toContainText('00:00 varia 40 min');
  await expect(card(page).getByText('Acorda às').locator('..')).toContainText('06:40');
  const last = card(page).locator('[data-last-night]');
  await expect(last).toContainText('Esta noite 7 h 12 · 23:20 às 06:50');
  await expect(last).toContainText('Profundo 1 h 20');
  await expect(last.getByRole('img')).toHaveAccessibleName('Fases do sono: Profundo 1 h 20, REM 1 h 35, Leve 4 h 17');
  await expect(card(page).locator('[data-sleep-heart]')).toHaveText(
    'Dormindo, o coração fica em 54 bpm em média. Depois de uma noite com menos de 6 h, a média do dia fica 5 bpm acima da dos outros dias.',
  );
  await expect(card(page).locator('tbody tr')).toHaveCount(8);
});

test('no site, as noites que o celular gravou aparecem; sem nenhuma, nada aparece', async ({ page }) => {
  await openApp(page);
  await openReportTab(page, 'Dia a dia');
  await expect(card(page)).toHaveCount(0);
  await fetch(`${MOCK}/users/teste/sleep.json`, {
    method: 'PUT',
    body: JSON.stringify({ [daysAgo(1)]: { minutes: 400, from: '23:30', to: '06:30' } }),
  });
  await page.reload();
  await openReportTab(page, 'Dia a dia');
  await expect(card(page).locator('[data-last-night]')).toContainText(
    `Noite de ${formatDayMonth(daysAgo(1))} 6 h 40 · 23:30 às 06:30`,
  );
});

test.describe('em 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test('cabe na tela, também com a letra no dobro do tamanho', async ({ page }) => {
    await fakeAndroid(page, { health: 'granted', permissions: ALL, nights: NIGHTS, heartDays, heartDetails });
    await openApp(page);
    await openReportTab(page, 'Dia a dia');
    await expect(card(page)).toBeVisible();
    const extra = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await extra()).toBeLessThanOrEqual(0);
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    expect(await extra()).toBeLessThanOrEqual(0);
  });
});
