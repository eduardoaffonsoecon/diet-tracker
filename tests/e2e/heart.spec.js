import { readFile } from 'node:fs/promises';
import { addDays, formatDayMonth } from '../../src/lib/dates.js';
import {
  expect,
  leaveSettings,
  mock,
  MOCK,
  openApp,
  openExport,
  openOtherExports,
  openReportTab,
  openSettingsPage,
  reloadSettled,
  test,
} from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Batimentos medidos pelo relógio (Samsung Health → Health Connect → app Android): a linha do Registrar,
// o cartão do relatório, os resumos, os Ajustes e a nuvem. O seed do mock não tem batimentos.

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const daysAgo = (n) => addDays(today, -n);
const beats = (avg, min = avg - 20, max = avg + 60) => ({ avg, min, max });
const ALL = { sleep: true, exercise: true, weight: true, heart: true };
// Hoje, ontem e, depois de um dia sem medida, três dias atrás; um dia fora dos 14 do relatório.
const WATCH = { [today]: beats(72), [daysAgo(1)]: beats(76), [daysAgo(3)]: beats(68), [daysAgo(20)]: beats(90) };
const PEAKS = { [today]: '18:42', [daysAgo(1)]: '07:10', [daysAgo(3)]: '19:05', [daysAgo(20)]: '20:30' };
const watch = (options = {}) => ({
  health: 'granted',
  permissions: ALL,
  heartDays: WATCH,
  heartPeaks: PEAKS,
  ...options,
});

const line = (page) => page.locator('[data-heart-line]');
const card = (page) => page.locator('[data-heart-card]');
const heartLog = async () => (await mock.log()).filter((entry) => entry.includes('/heart'));
const seedHeart = (days) =>
  fetch(`${MOCK}/users/teste/heart.json`, { method: 'PUT', body: JSON.stringify(days) }).then(() => undefined);
const tab = (page, name) => page.getByRole('navigation').getByRole('button', { name }).click();
// O cartão dos batimentos fica na aba Corpo do Relatório.
const body = (page) => openReportTab(page, 'Corpo');
const stripDay = (page, index) => page.getByRole('group', { name: 'Escolher dia' }).getByRole('button').nth(index);

const openSettings = (page) => openSettingsPage(page, 'passos');

test('com a permissão: a média no Registrar, no relatório e na nuvem, só com os dias que mudaram', async ({ page }) => {
  await fakeAndroid(page, watch());
  await openApp(page);
  await expect(line(page)).toHaveText('72 bpm em média hoje · pico de 132 às 18:42');
  await expect.poll(mock.heart).toMatchObject(WATCH);
  expect(Object.keys((await mock.heart())[today]).sort()).toEqual(['avg', 'max', 'maxAt', 'min', 'updatedAt']);
  const calls = (await nativeState(page)).calls.filter((call) => call.startsWith('readDailyHeartRate'));
  expect(new Set(calls)).toEqual(new Set([`readDailyHeartRate ${daysAgo(29)} ${today}`]));

  // O detalhe é pedido para os quatro dias de uma vez só.
  const detailCalls = (await nativeState(page)).calls.filter((call) => call.startsWith('readHeartDetails'));
  expect(detailCalls[0]).toBe(`readHeartDetails ${Object.keys(WATCH).join(',')}`);

  // Outros dias: a média sem o "hoje"; no dia sem medida, a linha some.
  await stripDay(page, 5).click();
  await expect(line(page)).toHaveText('76 bpm em média · pico de 136 às 07:10');
  await stripDay(page, 4).click();
  await expect(line(page)).toHaveCount(0);

  // De volta ao app com uma medida nova: só o dia que mudou sobe.
  const before = (await heartLog()).filter((entry) => entry.startsWith('PUT')).length;
  await page.evaluate((date) => {
    window.__native.heartDays[date] = { avg: 74, min: 50, max: 140 };
    window.__native.heartPeaks[date] = '20:15';
    window.__native.resume();
  }, today);
  await expect.poll(async () => (await mock.heart())[today].avg).toBe(74);
  const puts = (await heartLog()).filter((entry) => entry.startsWith('PUT')).slice(before);
  expect(puts).toHaveLength(1);
  expect(puts[0]).toContain(`/heart/${today}.json`);

  // Relatório → Corpo: 14 dias, sem o dia de fora; o gráfico tem a tabela com cada dia.
  await body(page);
  await expect(card(page).getByRole('heading', { name: 'Batimentos' })).toBeVisible();
  await expect(card(page)).toContainText('3 dias com medida');
  await expect(card(page)).toContainText('73bpm');
  await expect(card(page)).toContainText('Média medida pelo relógio');
  await expect(card(page).getByText('Menor média').locator('..')).toContainText(`68 bpm ${formatDayMonth(daysAgo(3))}`);
  await expect(card(page).getByText('Maior média').locator('..')).toContainText(`76 bpm ${formatDayMonth(daysAgo(1))}`);
  await expect(card(page).getByRole('img').first()).toHaveAccessibleName(/^Gráfico da média diária dos batimentos de/);
  await expect(card(page).locator('tbody tr')).toHaveCount(3);
  await expect(card(page).locator('tbody tr').last()).toContainText('74 bpm50 bpm140 bpm20:15');
  await expect(card(page).getByText('Maior pico').locator('..')).toContainText(
    `140 bpm ${formatDayMonth(today)} às 20:15`,
  );
  // Nada de classificar os valores.
  await expect(card(page)).not.toContainText(/normal|alt[ao]|baix[ao]|bom|boa|ruim|ideal/i);

  // Período maior: entra o dia de fora.
  await page.getByRole('button', { name: '30d', exact: true }).click();
  await expect(card(page)).toContainText('4 dias com medida');
  await expect(card(page).getByText('Maior pico').locator('..')).toContainText(
    `150 bpm ${formatDayMonth(daysAgo(20))} às 20:30`,
  );
});

// 24 horas medidas, com o pico às 18h, e uma caminhada nesse horário.
const hoursOf = (plus = 0) =>
  Array.from({ length: 24 }, (_, h) => {
    const avg = (h < 6 ? 54 : h === 18 ? 104 : 72) + plus;
    return `${avg}/${avg - 6}/${avg + (h === 18 ? 28 : 10)}`;
  }).join(',');
const walk = (max) => ({ type: 'walking', at: '18:20', minutes: 40, avg: 112, max, maxAt: '18:42' });
const DETAILS = Object.fromEntries(
  Object.entries(WATCH).map(([date, { max }]) => [date, { hours: hoursOf(), workouts: [walk(max)] }]),
);

test('o dia hora a hora: do Registrar e do relatório, com o pico de cada exercício e o dia típico', async ({
  page,
}) => {
  await fakeAndroid(page, watch({ heartDetails: DETAILS }));
  await openApp(page);
  await line(page).click();
  const dialog = page.getByRole('dialog', { name: 'Batimentos do dia' });
  const panel = dialog.locator('[data-heart-day]');
  await expect(panel).toHaveAttribute('data-heart-day', today);
  await expect(panel).toContainText('Hoje');
  await expect(panel.getByText('Pico', { exact: true }).first().locator('..')).toContainText('132 bpm às 18:42');
  await expect(panel.getByText('Mais calmo').locator('..')).toContainText('54 bpm das 0h às 1h');
  await expect(panel.locator('[data-workout="walking"]')).toContainText('Caminhada 18:20 às 19:00 · 40 min');
  await expect(panel.locator('[data-workout="walking"]')).toContainText('pico 132 às 18:42 média 112');
  await expect(panel.locator('tbody tr')).toHaveCount(24);
  // As setas pulam o dia sem medida.
  const previous = panel.getByRole('button', { name: 'Dia anterior com medida' });
  await previous.click();
  await expect(panel).toContainText('Ontem');
  await previous.click();
  await expect(panel).toHaveAttribute('data-heart-day', daysAgo(3));
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // O detalhe vai para a nuvem, para ficar guardado e aparecer em outro aparelho.
  await expect.poll(async () => (await mock.heart())[today].hours).toBe(hoursOf());
  expect((await mock.heart())[today].workouts).toEqual([walk(132)]);

  await body(page);
  const day = page.locator('[data-heart-day-card]');
  await expect(day.getByRole('heading', { name: 'Batimentos do dia' })).toBeVisible();
  await expect(day.locator('[data-heart-day]')).toHaveAttribute('data-heart-day', today);
  const pattern = page.locator('[data-heart-pattern]');
  await expect(pattern).toContainText('Costuma acelerar entre 18h e 19h (média de 104) e sossegar entre 0h e 1h');
  await expect(pattern).toContainText(`3 vezes · maior: 136 em ${formatDayMonth(daysAgo(1))}`);
  await expect(pattern).toContainText('132 bpm pico médio');
  for (const place of [day, pattern])
    await expect(place).not.toContainText(/normal|alt[ao]|baix[ao]|bom|boa|ruim|ideal/i);
});

for (const colorScheme of ['dark', 'light']) {
  test.describe(`o painel em 320 px, tema ${colorScheme}`, () => {
    test.use({ viewport: { width: 320, height: 640 }, colorScheme });
    test('cabe na tela, também com a letra no dobro do tamanho', async ({ page }) => {
      await fakeAndroid(page, watch({ heartDetails: DETAILS }));
      await openApp(page);
      await body(page);
      await expect(page.locator('[data-heart-pattern]')).toBeVisible();
      const extra = () =>
        page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(await extra()).toBeLessThanOrEqual(0);
      await page.addStyleTag({ content: 'html { font-size: 200% }' });
      expect(await extra()).toBeLessThanOrEqual(0);
    });
  });
}

test('sem permissão e sem dado: nenhuma requisição ao abrir e nada na tela', async ({ page }) => {
  await fakeAndroid(page, watch({ permissions: { ...ALL, heart: false } }));
  await openApp(page);
  await expect(page.locator('[data-steps-card]')).toBeVisible();
  await expect.poll(async () => (await nativeState(page)).calls).toContain('getHealthPermissions');
  await page.evaluate(() => window.__native.resume());
  await page.getByRole('button', { name: /Sincronizar agora/ }).click();
  await expect(line(page)).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await heartLog()).toEqual([]);
  expect((await nativeState(page)).calls.some((call) => call.startsWith('readDailyHeartRate'))).toBe(false);

  // O relatório consulta a nuvem uma vez só e, sem nada nela, não mostra o cartão.
  await tab(page, 'Relatório');
  await expect(page.getByRole('heading', { name: 'Aderência às metas' })).toBeVisible();
  await expect.poll(async () => (await heartLog()).length).toBe(1);
  await tab(page, 'Registrar');
  await tab(page, 'Relatório');
  await expect(page.getByRole('heading', { name: 'Aderência às metas' })).toBeVisible();
  await body(page);
  await expect(card(page)).toHaveCount(0);
  expect((await heartLog()).length).toBe(1);
});

test('permissão negada só para os batimentos: o resto conecta, e eles não aparecem nem são lidos', async ({ page }) => {
  await fakeAndroid(
    page,
    watch({
      permissions: { sleep: false, exercise: false, weight: false, heart: false },
      grantTypes: ['sleep', 'exercise'],
    }),
  );
  await openApp(page);
  await openSettings(page);
  const row = page.locator('[data-status-row="health-data"]');
  await row.getByRole('button', { name: 'Conectar mais dados do Samsung Health' }).click();
  await expect(row.getByRole('listitem')).toHaveText([
    'Sono: conectado',
    'Exercício: conectado',
    'Peso · opcional: não conectado',
    'Batimentos: não conectado',
  ]);
  await expect(page.locator('[data-status-row="health"]')).toContainText('Conectado · passos, sono e exercício');
  await leaveSettings(page);
  await expect(page.locator('[data-steps-card]')).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  expect((await nativeState(page)).calls.some((call) => call.startsWith('readDailyHeartRate'))).toBe(false);
  expect(await mock.heart()).toEqual({});
});

test('conectar só os batimentos nos Ajustes: aparecem na hora, sem reabrir o app', async ({ page }) => {
  await fakeAndroid(page, watch({ permissions: { sleep: true, exercise: true, weight: false, heart: false } }));
  await openApp(page);
  await openSettings(page);
  const row = page.locator('[data-status-row="health-data"]');
  await expect(row).toContainText('Conecte o que falta');
  await row.getByRole('button', { name: 'Conectar mais dados do Samsung Health' }).click();
  await expect(page.locator('[data-status-row="health"]')).toContainText(
    'Conectado · passos, sono, exercício, peso e batimentos',
  );
  await expect(row.getByRole('button')).toHaveText(['Conferir a ligação']);
  await leaveSettings(page);
  await expect(line(page)).toHaveText('72 bpm em média hoje · pico de 132 às 18:42');
});

test('offline: a leitura aparece, fica pendente e sobe quando a conexão volta', async ({ page }) => {
  await fakeAndroid(page, watch({ heartDays: {} }));
  await openApp(page);
  await expect(page.locator('[data-steps-card]')).toBeVisible();
  // A conexão cai, e o relógio sincroniza com o celular enquanto o app está em segundo plano.
  await mock.offline(true);
  await page.evaluate((days) => {
    window.__native.heartDays = days;
    window.__native.resume();
  }, WATCH);
  await expect(line(page)).toHaveText('72 bpm em média hoje · pico de 132 às 18:42');
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('diet-heart-unsent') ?? '[]').length))
    .toBe(4);
  // Reaberto ainda sem conexão, continua tudo no aparelho.
  await page.reload();
  await expect(line(page)).toHaveText('72 bpm em média hoje · pico de 132 às 18:42');

  await mock.offline(false);
  expect(await mock.heart()).toEqual({});
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(mock.heart).toMatchObject(WATCH);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('diet-heart-unsent'))).toBeNull();
});

test('com a permissão e sem nenhuma medida: nada é mostrado nem gravado', async ({ page }) => {
  await fakeAndroid(page, watch({ heartDays: {} }));
  await openApp(page);
  await expect
    .poll(async () => (await nativeState(page)).calls)
    .toContain(`readDailyHeartRate ${daysAgo(29)} ${today}`);
  await expect(line(page)).toHaveCount(0);
  await tab(page, 'Relatório');
  await expect(page.getByRole('heading', { name: 'Aderência às metas' })).toBeVisible();
  await body(page);
  await expect(card(page)).toHaveCount(0);
  expect(await mock.heart()).toEqual({});
});

test.describe('no site', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('os batimentos que o celular gravou aparecem no relatório e nos resumos, e depois no Registrar', async ({
    page,
  }) => {
    await seedHeart(Object.fromEntries(Object.entries(WATCH).map(([date, d]) => [date, { ...d, maxAt: PEAKS[date] }])));
    const seeded = (await heartLog()).length;
    await openApp(page);
    await expect(page.locator('[data-steps-card]')).toBeVisible();
    expect((await heartLog()).length).toBe(seeded); // ainda não se sabe que há algo: nenhuma requisição
    await body(page);
    await expect(card(page)).toContainText('72bpm');

    // Resumo para o médico, no fim da aba Resumo.
    await openReportTab(page, 'Resumo');
    const doctor = page.locator('[data-doctor-summary]');
    await doctor.getByRole('button', { name: 'Resumo para o médico' }).click();
    await expect(doctor).toContainText('Média de 77 bpm, medida pelo relógio (4 dias com dado)');

    // Texto e PDF.
    await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
    await page.getByRole('button', { name: 'Copiar texto' }).last().click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('Batimentos: média de 72 bpm em 3 dias, medida pelo relógio');
    await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
    await page.getByRole('button', { name: 'PDF com gráficos' }).click();
    const pdf = page.locator('[data-nutrition-pdf]');
    await expect(pdf).toContainText('Medidos pelo relógio em 3 dias.');
    await expect(pdf).toContainText('Maior pico');
    await page.keyboard.press('Escape');

    // Daí em diante, com a cópia no aparelho, o Registrar também mostra.
    await reloadSettled(page);
    await expect(line(page)).toHaveText('72 bpm em média hoje · pico de 132 às 18:42');
  });
});

test('backup: o JSON leva os batimentos, e a importação não volta um dia mais novo', async ({ page }) => {
  const old = { ...beats(60), updatedAt: '2026-01-01T10:00:00.000Z' };
  const recent = { ...beats(72), updatedAt: new Date().toISOString() };
  await seedHeart({ [daysAgo(1)]: recent });
  await openApp(page);
  await openSettingsPage(page, 'backup');
  await openOtherExports(page);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Exportar backup \(JSON\)/ }).click(),
  ]);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.heart).toEqual({ [daysAgo(1)]: recent });
  await expect(page.getByText(/^Backup exportado com .* e batimentos de 1 dia$/).first()).toBeVisible();

  // Outro celular gravou mais um dia depois que a tela abriu: o do arquivo é mais velho e não entra.
  const cloudOnly = { ...beats(80), updatedAt: new Date().toISOString() };
  await seedHeart({ [daysAgo(1)]: recent, [daysAgo(2)]: cloudOnly });
  const file = { ...backup, heart: { [daysAgo(1)]: old, [daysAgo(2)]: old, [daysAgo(40)]: old } };
  await page.locator('[data-backup-import]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('batimentos de 3 dias');
  await dialog.getByRole('button', { name: /^Importar/ }).click();
  await expect.poll(async () => Object.keys(await mock.heart()).length).toBe(3);
  expect(await mock.heart()).toEqual({ [daysAgo(1)]: recent, [daysAgo(2)]: cloudOnly, [daysAgo(40)]: old });
});

test('CSV do relatório: as colunas dos batimentos vêm por último, só quando há dado', async ({ page }) => {
  const header = async () => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Baixar CSV' }).click(),
    ]);
    return (await readFile(await download.path(), 'utf8')).split('\n')[0];
  };
  await openApp(page);
  await tab(page, 'Relatório');
  await openExport(page);
  expect(await header()).toMatch(/"Passos"$/);
  await seedHeart(WATCH);
  await page.reload();
  await body(page);
  await expect(card(page)).toBeVisible();
  await openReportTab(page, 'Resumo');
  await openExport(page);
  expect(await header()).toMatch(/"Passos","Batimentos \(média\)","Batimentos \(pico\)","Hora do pico"$/);
});

test.describe('em 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('Registrar, relatório e Ajustes sem rolagem horizontal', async ({ page }) => {
    await fakeAndroid(page, watch({ permissions: { ...ALL, heart: true, weight: false } }));
    await openApp(page);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await expect(line(page)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await body(page);
    await expect(card(page)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await openSettings(page);
    await expect(page.locator('[data-status-row="health-data"]')).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
});
