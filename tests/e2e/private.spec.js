import { readFile } from 'node:fs/promises';
import {
  expect,
  MOCK,
  mock,
  openApp,
  openExport,
  openOtherExports,
  openReportTab,
  openSettingsPage,
  test,
} from './fixtures.js';

// Registro privado: dias marcados num registro que fica no aparelho, com o nome e o ícone que a
// pessoa escolhe. O relógio do navegador fica parado numa segunda-feira, 15 de junho de 2026, e os
// registros do mock são trocados por dias em volta dessa data, para os números serem sempre os mesmos.

const TODAY = '2026-06-15';
const YEAR = 2026;
// Um dia passado sem registro na nuvem: se a data aparecer numa requisição, veio do registro privado.
const QUIET_DAY = '2026-06-10';
const LOG_KEY = 'diet-private-log';
const PREFS_KEY = 'diet-private-prefs';
// Nome que não aparece em nenhum outro lugar do app: qualquer vazamento dele é fácil de achar.
const LABEL = 'Zarabatana';
// Hora das marcas já existentes no aparelho quando o teste começa, e a hora do formato antigo.
const SEED_AT = '2026-06-01T12:00:00.000Z';
const LEGACY_AT = '2000-01-01T00:00:00.000Z';

const shift = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Registros de 25 de maio a 14 de junho, menos o dia 10.
function cloudEntries() {
  const entries = {};
  for (let i = 21; i >= 1; i--) {
    const date = shift(TODAY, -i);
    if (date === QUIET_DAY) continue;
    entries[date] = {
      id: date,
      date,
      diet: i % 4 !== 0,
      exercise: i % 3 === 0 ? 'Caminhada' : null,
      exerciseMinutes: i % 3 === 0 ? 30 : 0,
      sleepCategory: '6-8h',
      sleepOk: true,
      cheatMeal: false,
      cheatMealDesc: null,
      studied: i % 2 === 0,
      studyHours: i % 2 === 0 ? '2-4h' : null,
      updatedAt: `${date}T22:00:00.000Z`,
    };
  }
  return entries;
}

// Um ano e meio de dias marcados, quase todos sábados (as contas esperadas estão nos testes).
const DAYS_2025 = ['2025-03-01', '2025-06-07', '2025-11-22', '2025-12-27'];
const DAYS_2026 = [
  '2026-01-03',
  '2026-01-10',
  '2026-01-17',
  '2026-02-14',
  '2026-02-15',
  '2026-03-07',
  '2026-04-18',
  '2026-05-02',
  '2026-05-09',
  '2026-05-30',
  '2026-06-06',
  '2026-06-13',
];
const HISTORY = [...DAYS_2025, ...DAYS_2026];

// Um registro por data, como o app guarda: { data: { on, at } }.
const records = (days, at = SEED_AT) => Object.fromEntries(days.map((date) => [date, { on: true, at }]));

// Grava o registro privado e as preferências no aparelho antes de o app abrir (uma vez só: ao
// recarregar a página, vale o que o app gravou). `days` é uma lista de dias marcados ou o mapa
// de registros; `raw` grava o texto como está (para o formato antigo).
const seedDevice = (page, { days, prefs, raw } = {}) =>
  page.addInitScript(
    ([logKey, prefsKey, log, seededPrefs]) => {
      if (sessionStorage.getItem('e2e-private-seeded')) return;
      sessionStorage.setItem('e2e-private-seeded', '1');
      if (log) localStorage.setItem(logKey, log);
      if (seededPrefs) localStorage.setItem(prefsKey, JSON.stringify(seededPrefs));
    },
    [
      LOG_KEY,
      PREFS_KEY,
      raw ?? (days ? JSON.stringify({ v: 2, days: Array.isArray(days) ? records(days) : days }) : null),
      prefs ?? null,
    ],
  );

const NAMED = { enabled: true, hideNumbers: false, label: 'Privado', icon: 'star', named: true };

async function openAt(page, device) {
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(cloudEntries()) });
  await page.clock.install({ time: new Date(`${TODAY}T12:00:00-03:00`) });
  if (device) await seedDevice(page, device);
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
}

// O que está guardado no aparelho: os registros por data, só os dias marcados e as preferências.
const storedRecords = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').days ?? {}, LOG_KEY);
const storedDays = async (page) => {
  const days = await storedRecords(page);
  return Object.keys(days)
    .filter((date) => days[date].on)
    .sort();
};
const storedPrefs = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), PREFS_KEY);
const markedIn = (section) => Object.keys(section.days).filter((date) => section.days[date].on);

const tab = (page, name) => page.getByRole('button', { name, exact: true });
const dayCard = (page) => page.locator('[data-private-card]');
const reportCard = (page) => page.locator('[data-private-report]');
const historyDialog = (page) => page.getByRole('dialog', { name: 'Histórico privado' });
const fact = (scope, name) => scope.locator(`[data-fact="${name}"]`);
const monthBar = (scope, month) => scope.locator(`[data-month-bars] [data-bar="${month}"] .sr-only`);
// Rótulo, número, unidade e linha de apoio de um fato, como aparecem no texto do elemento.
const parts = (...texts) => texts.join('');
// "12 dias marcados" (no cartão do relatório, seguido de " em 2026" para leitores de tela).
const total = (n, year) =>
  new RegExp(`^${n}\\s*${n === 1 ? 'dia marcado' : 'dias marcados'}${year ? ` em ${year}` : ''}$`);
const writes = (lines) => lines.filter((line) => !line.startsWith('GET'));

async function openReport(page) {
  await openReportTab(page, 'Longo prazo');
  await expect(reportCard(page)).toBeVisible();
  return reportCard(page);
}

async function openHistoryScreen(page) {
  const card = await openReport(page);
  await card.getByRole('button', { name: 'Ver histórico' }).click();
  const dialog = historyDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openCalendar(page) {
  await tab(page, 'Histórico').click();
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  await expect(page.locator(`[data-day="${TODAY}"]`)).toBeVisible();
}

async function openSettings(page) {
  await openSettingsPage(page, 'seguranca');
  return page.locator('[data-private-settings]');
}

// Escolhe um dia na faixa de dias do Registrar (os sete dias até hoje).
const pickDay = (page, name) => page.getByRole('group', { name: 'Escolher dia' }).getByRole('button', { name }).click();

const importFile = (page, name, content) =>
  page.getByLabel(/^Importar backup/).setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)),
  });

const countVibrations = (page) =>
  page.addInitScript(() => {
    window.__vibrations = 0;
    Navigator.prototype.vibrate = () => {
      window.__vibrations += 1;
      return true;
    };
  });

test('marca hoje e um dia passado; o relatório acompanha e continua depois de recarregar', async ({ page }) => {
  await countVibrations(page);
  await openAt(page);

  // Cartão do Registrar: uma linha, com o nome e um interruptor (onde fica, Ajustes explica).
  const card = dayCard(page);
  await expect(card.getByRole('heading', { name: 'Registro privado' })).toBeVisible();
  expect((await card.boundingBox()).height).toBeLessThanOrEqual(80);
  const toggle = card.getByRole('switch', { name: 'Privado' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  const requestsBefore = (await mock.log()).length;
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.__vibrations)).toBe(1); // uma vibração por toque
  expect(await storedDays(page)).toEqual([TODAY]); // gravou na hora, sem o Salvar
  // Não mexe no formulário do dia: hoje continua sendo um registro novo, ainda por salvar.
  await expect(page.getByRole('button', { name: 'Salvar registro' })).toBeVisible();
  await card.getByRole('button', { name: 'Agora não' }).click();

  // Um dia passado que já tem registro salvo: marcar não deixa alteração pendente.
  await pickDay(page, /^12 de junho/);
  await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeVisible();
  // E um dia passado sem registro nenhum.
  await pickDay(page, /^10 de junho/);
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(await storedDays(page)).toEqual([QUIET_DAY, '2026-06-12', TODAY]);
  // Nenhuma gravação foi para a nuvem.
  expect(writes((await mock.log()).slice(requestsBefore))).toEqual([]);

  // Relatório: total do ano, barras por mês (com texto) e os dois fatos.
  const report = await openReport(page);
  await expect(report.getByRole('heading', { name: `Privado em ${YEAR}` })).toBeVisible();
  await expect(report).toContainText('Dias marcados de janeiro a dezembro');
  await expect(report.locator('[data-year-total]')).toHaveText(total(3, YEAR));
  await expect(report.getByRole('list', { name: `Dias por mês em ${YEAR}` }).getByRole('listitem')).toHaveCount(12);
  await expect(monthBar(report, 5)).toHaveText('maio: nenhum dia');
  await expect(monthBar(report, 6)).toHaveText('junho: 3 dias até agora');
  await expect(monthBar(report, 7)).toHaveText('julho: mês futuro');
  await expect(report.locator('[data-bar="7"]')).toHaveAttribute('data-state', 'future');
  // Primeiro dia marcado em 10 de junho: 3 dias em 6 dias corridos (menos de um mês vale um mês).
  await expect(fact(report, 'per-month')).toHaveText(parts('Média por mês', '3', 'dias', 'desde 10 de junho'));
  await expect(fact(report, 'last')).toHaveText(parts('Último', 'hoje', '15 de junho'));
  // Um ano só com dados: sem seletor de ano.
  await expect(report.getByRole('button', { name: 'Ano anterior' })).toHaveCount(0);
  // O período do relatório não muda o cartão.
  await page.getByRole('tab', { name: 'Resumo' }).click();
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await openReport(page);
  await expect(report.locator('[data-year-total]')).toHaveText(total(3, YEAR));

  // Depois de recarregar, continua tudo lá.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await expect(dayCard(page).getByRole('switch', { name: 'Privado' })).toHaveAttribute('aria-checked', 'true');
  await openReport(page);
  await expect(reportCard(page).locator('[data-year-total]')).toHaveText(total(3, YEAR));

  // Desmarcar hoje e o dia 10: o total cai, o singular aparece e o último dia passa a ser o dia 12.
  await tab(page, 'Registrar').click();
  await dayCard(page).getByRole('switch', { name: 'Privado' }).click();
  await pickDay(page, /^10 de junho/);
  await dayCard(page).getByRole('switch', { name: 'Privado' }).click();
  await openReport(page);
  await expect(reportCard(page).locator('[data-year-total]')).toHaveText(total(1, YEAR));
  await expect(monthBar(reportCard(page), 6)).toHaveText('junho: 1 dia até agora');
  await expect(fact(reportCard(page), 'last')).toHaveText(parts('Último', 'há 3 dias', '12 de junho'));
});

test('dias futuros não têm o cartão; sem nenhum dia marcado, o relatório explica como marcar', async ({ page }) => {
  await openAt(page);
  await expect(dayCard(page)).toBeVisible();
  const report = await openReport(page);
  await expect(report).toContainText(
    'Nenhum dia marcado ainda. Para marcar, use o cartão Registro privado em Registrar.',
  );
  await expect(report.locator('[data-year-total]')).toHaveCount(0);
  await expect(report.locator('[data-month-bars]')).toHaveCount(0);
  await expect(report).toContainText('Fica neste aparelho, fora do banco de dados. O backup leva junto.');
  // Com o registro vazio, o histórico serve para marcar dias passados.
  await report.getByRole('button', { name: 'Marcar dias passados' }).click();
  const dialog = historyDialog(page);
  await expect(dialog.locator('[data-year-total]')).toHaveText(total(0));
  await dialog.getByRole('button', { name: '1 de junho, segunda-feira', exact: true }).click();
  await expect(dialog.locator('[data-year-total]')).toHaveText(total(1));
  await dialog.getByRole('button', { name: 'Voltar' }).click();
  await expect(report.locator('[data-year-total]')).toHaveText(total(1, YEAR));
});

test('primeiro uso: pergunta uma vez o nome e o ícone do registro', async ({ page }) => {
  await openAt(page);
  const card = dayCard(page);
  const prompt = card.locator('[data-private-naming]');
  await expect(prompt).toHaveCount(0); // só pergunta quando o cartão é usado

  await card.getByRole('switch', { name: 'Privado' }).click();
  await expect(prompt).toBeVisible();
  const field = prompt.getByRole('textbox', { name: 'Que nome você quer dar a este registro?' });
  await expect(field).toHaveAttribute('maxlength', '20');
  await expect(field).toHaveValue('');
  const icons = prompt.getByRole('group', { name: 'Ícone' });
  await expect(icons.getByRole('button')).toHaveCount(5);
  await expect(icons.getByRole('button', { name: 'Estrela' })).toHaveAttribute('aria-pressed', 'true');

  // O campo não aceita mais de 20 caracteres.
  await field.fill('Um nome comprido demais para caber');
  await expect(field).toHaveValue('Um nome comprido dem');
  await field.fill(`  ${LABEL}  `);
  await icons.getByRole('button', { name: 'Coração' }).click();
  await expect(icons.getByRole('button', { name: 'Coração' })).toHaveAttribute('aria-pressed', 'true');
  await expect(icons.getByRole('button', { name: 'Estrela' })).toHaveAttribute('aria-pressed', 'false');

  // Enter no campo salva o nome e não envia o formulário do dia.
  const requestsBefore = (await mock.log()).length;
  await field.press('Enter');
  await expect(prompt).toHaveCount(0);
  await expect(card.getByRole('switch', { name: LABEL })).toHaveAttribute('aria-checked', 'true');
  await expect(card.locator('[data-private-label]')).toHaveText(LABEL);
  await expect(page.getByRole('button', { name: 'Salvar registro' })).toBeVisible();
  expect(writes((await mock.log()).slice(requestsBefore))).toEqual([]);
  const prefs = await storedPrefs(page);
  expect(prefs).toMatchObject({ enabled: true, hideNumbers: false, label: LABEL, icon: 'heart', named: true });
  // O nome e o ícone levam a hora da escolha (para valer a mais nova entre dois aparelhos).
  expect(prefs.labelAt).toMatch(/^2026-06-15T15:0\d:\d\d\.\d{3}Z$/);
  expect(prefs.iconAt).toMatch(/^2026-06-15T15:0\d:\d\d\.\d{3}Z$/);

  // O nome vale em todas as telas e a pergunta não volta, nem depois de recarregar.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await expect(dayCard(page).getByRole('switch', { name: LABEL })).toHaveAttribute('aria-checked', 'true');
  await dayCard(page).getByRole('switch', { name: LABEL }).click();
  await dayCard(page).getByRole('switch', { name: LABEL }).click();
  await expect(dayCard(page).locator('[data-private-naming]')).toHaveCount(0);
  const report = await openReport(page);
  await expect(report.getByRole('heading', { name: `${LABEL} em ${YEAR}` })).toBeVisible();
  await openCalendar(page);
  await expect(page.locator(`[data-day="${TODAY}"]`)).toHaveAccessibleName(new RegExp(`^15 de junho.*, ${LABEL}$`));
});

test('primeiro uso: "Agora não" mantém o nome Privado e não pergunta de novo', async ({ page }) => {
  await openAt(page);
  const card = dayCard(page);
  await card.getByRole('switch', { name: 'Privado' }).click();
  await card.getByRole('button', { name: 'Agora não' }).click();
  await expect(card.locator('[data-private-naming]')).toHaveCount(0);
  expect(await storedPrefs(page)).toMatchObject({ label: 'Privado', icon: 'star', named: true, labelAt: null });

  await page.reload();
  await expect(dayCard(page).getByRole('switch', { name: 'Privado' })).toHaveAttribute('aria-checked', 'true');
  await expect(dayCard(page).locator('[data-private-naming]')).toHaveCount(0);
});

test('Ajustes: muda o nome e o ícone do registro', async ({ page }) => {
  await openAt(page, { days: [QUIET_DAY, TODAY], prefs: NAMED });
  const settings = await openSettings(page);
  // O aviso de que ele se perde sem backup fica à vista; o detalhe, em "Saiba mais".
  const warning = page.getByText('Fica só neste aparelho e se perde sem backup.');
  await expect(warning).toBeVisible();
  const detail = page.getByText(/ficam fora do banco de dados e não entram no resumo compartilhado nem no CSV\./);
  await expect(detail).toBeHidden();
  await warning.click();
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('O backup completo leva junto.');

  const name = settings.getByLabel('Nome do registro');
  await expect(name).toHaveValue('Privado');
  await expect(name).toHaveAttribute('maxlength', '20');
  await name.fill(`   ${LABEL}   `);
  await name.press('Enter');
  await expect(settings.getByLabel('Nome do registro')).toHaveValue(LABEL); // aparado
  const icons = settings.getByRole('group', { name: 'Ícone do registro' });
  await icons.getByRole('button', { name: 'Chama' }).click();
  await expect(icons.getByRole('button', { name: 'Chama' })).toHaveAttribute('aria-pressed', 'true');
  expect(await storedPrefs(page)).toMatchObject({ label: LABEL, icon: 'flame', named: true });
  // Nada disso vai para os ajustes sincronizados.
  expect(JSON.stringify((await mock.settings()) ?? {})).not.toContain(LABEL);

  await tab(page, 'Registrar').click();
  await expect(dayCard(page).getByRole('switch', { name: LABEL })).toHaveAttribute('aria-checked', 'true');
  const report = await openReport(page);
  await expect(report.getByRole('heading', { name: `${LABEL} em ${YEAR}` })).toBeVisible();
  await openCalendar(page);
  await expect(page.locator(`[data-day="${QUIET_DAY}"]`)).toHaveAccessibleName(new RegExp(`^10 de junho.*, ${LABEL}$`));

  // Nome vazio volta para "Privado".
  await openSettings(page);
  await page.getByLabel('Nome do registro').fill('   ');
  await page.getByLabel('Nome do registro').blur();
  await expect(page.getByLabel('Nome do registro')).toHaveValue('Privado');
  await tab(page, 'Registrar').click();
  await expect(dayCard(page).getByRole('switch', { name: 'Privado' })).toBeVisible();
});

test('calendário: marca nos dias marcados, nome no dia e linha no detalhe', async ({ page }) => {
  await openAt(page, { days: [QUIET_DAY, '2026-06-12', TODAY], prefs: NAMED });
  await openCalendar(page);

  const marked = page.locator(`[data-day="2026-06-12"]`);
  const quiet = page.locator(`[data-day="${QUIET_DAY}"]`);
  const plain = page.locator('[data-day="2026-06-11"]');
  await expect(marked).toHaveAccessibleName(/^12 de junho.*, Privado$/);
  await expect(marked.locator('[data-private-mark]')).toHaveCount(1);
  await expect(quiet).toHaveAccessibleName(/^10 de junho.*, Privado$/);
  await expect(page.locator(`[data-day="${TODAY}"]`)).toHaveAccessibleName(/^15 de junho.*, Privado$/);
  // Os outros dias continuam como eram.
  await expect(plain).toHaveAccessibleName(/^11 de junho/);
  await expect(plain).not.toHaveAccessibleName(/Privado/);
  await expect(plain.locator('[data-private-mark]')).toHaveCount(0);
  await expect(page.locator('[data-private-mark]')).toHaveCount(3);
  // A legenda explica a marca sem mostrar o nome escolhido.
  const legend = page.getByRole('list', { name: 'Legenda' });
  await expect(legend.getByRole('listitem').filter({ hasText: 'Registro privado' })).toBeVisible();

  // Detalhe de um dia com registro: a linha entra na lista dos hábitos.
  await marked.click();
  await expect(page.locator('[data-private-detail]')).toHaveCount(1);
  await expect(page.locator('[data-private-detail]')).toContainText('Privado');
  await expect(page.locator('[data-private-detail]')).toContainText('Marcado');
  // Detalhe de um dia sem registro.
  await quiet.click();
  await expect(page.locator('[data-private-detail]')).toHaveCount(1);
  await expect(page.locator('[data-private-detail]')).toContainText('Marcado');
  // Um dia sem marca não tem a linha.
  await plain.click();
  await expect(page.locator('[data-private-detail]')).toHaveCount(0);
});

test('Ajustes: desligar o registro esconde tudo e mantém os dias', async ({ page }) => {
  await openAt(page, { days: [QUIET_DAY, '2026-06-12', TODAY], prefs: NAMED });
  const settings = await openSettings(page);
  const enabled = settings.getByRole('switch', { name: 'Registro privado' });
  await expect(enabled).toHaveAttribute('aria-checked', 'true');
  await expect(settings.getByRole('switch', { name: 'Ocultar números no relatório' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await enabled.click();
  await expect(enabled).toHaveAttribute('aria-checked', 'false');
  // Desligado, só a linha que liga continua, e ela diz que nada foi apagado.
  await expect(settings).toContainText('Os dias marcados continuam guardados');
  await expect(settings.getByRole('switch')).toHaveCount(1);
  await expect(settings.getByLabel('Nome do registro')).toHaveCount(0);

  await tab(page, 'Registrar').click();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await expect(dayCard(page)).toHaveCount(0);
  await openReportTab(page, 'Longo prazo');
  await expect(page.getByRole('region', { name: 'Evolução' })).toBeVisible();
  await expect(reportCard(page)).toHaveCount(0);
  await openCalendar(page);
  await expect(page.locator('[data-private-mark]')).toHaveCount(0);
  await expect(page.locator('[data-private-legend]')).toHaveCount(0);
  await expect(page.locator(`[data-day="${QUIET_DAY}"]`)).not.toHaveAccessibleName(/Privado/);
  await page.locator(`[data-day="${QUIET_DAY}"]`).click();
  await expect(page.locator('[data-private-detail]')).toHaveCount(0);

  // Os dias continuam guardados; a preferência também, depois de recarregar.
  expect(await storedDays(page)).toEqual([QUIET_DAY, '2026-06-12', TODAY]);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await expect(dayCard(page)).toHaveCount(0);
  // Nada foi para os ajustes da nuvem.
  expect(JSON.stringify((await mock.settings()) ?? {})).not.toMatch(/privad|private|hideNumbers/i);

  // Ligar de novo traz tudo de volta, com os mesmos números.
  await (await openSettings(page)).getByRole('switch', { name: 'Registro privado' }).click();
  await tab(page, 'Registrar').click();
  await expect(dayCard(page).getByRole('switch', { name: 'Privado' })).toHaveAttribute('aria-checked', 'true');
  await openReport(page);
  await expect(reportCard(page).locator('[data-year-total]')).toHaveText(total(3, YEAR));
  await openCalendar(page);
  await expect(page.locator('[data-private-mark]')).toHaveCount(3);
});

test('"Ocultar números": o relatório abre fechado e o histórico só abre depois de "Mostrar"', async ({ page }) => {
  await openAt(page, { days: HISTORY, prefs: NAMED });
  const settings = await openSettings(page);
  await settings.getByRole('switch', { name: 'Ocultar números no relatório' }).click();
  expect(await storedPrefs(page)).toMatchObject({ hideNumbers: true });

  const report = await openReport(page);
  await expect(report.getByRole('heading', { name: `Privado em ${YEAR}` })).toBeVisible();
  await expect(report).toContainText('Números ocultos');
  await expect(report.locator('[data-private-numbers]')).toHaveCount(0);
  await expect(report.locator('[data-year-total]')).toHaveCount(0);
  await expect(report.locator('[data-month-bars]')).toHaveCount(0);
  await expect(report.getByRole('button', { name: 'Ver histórico' })).toHaveCount(0);
  await expect(report.getByRole('button', { name: 'Ano anterior' })).toHaveCount(0);
  await expect(report).not.toContainText('12');

  const reveal = report.getByRole('button', { name: 'Mostrar' });
  await expect(reveal).toHaveAttribute('aria-expanded', 'false');
  await reveal.click();
  await expect(report.locator('[data-year-total]')).toHaveText(total(12, YEAR));
  const hide = report.getByRole('button', { name: 'Ocultar' });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(hide).toBeFocused(); // o mesmo botão, que não perde o foco
  // Agora o histórico abre.
  await report.getByRole('button', { name: 'Ver histórico' }).click();
  await expect(historyDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(historyDialog(page)).toHaveCount(0);

  await hide.click();
  await expect(report.locator('[data-year-total]')).toHaveCount(0);
  await expect(report.getByRole('button', { name: 'Ver histórico' })).toHaveCount(0);

  // "Mostrar" vale só para aquela visita: ao voltar ao relatório, os números estão ocultos de novo.
  await report.getByRole('button', { name: 'Mostrar' }).click();
  await expect(report.locator('[data-year-total]')).toHaveCount(1);
  await tab(page, 'Registrar').click();
  await openReport(page);
  await expect(reportCard(page).locator('[data-year-total]')).toHaveCount(0);
  await expect(reportCard(page).getByRole('button', { name: 'Mostrar' })).toBeVisible();
});

test('relatório: com dados em mais de um ano, dá para trocar de ano', async ({ page }) => {
  await openAt(page, { days: HISTORY, prefs: NAMED });
  const report = await openReport(page);
  await expect(report.locator('[data-year-total]')).toHaveText(total(12, 2026));
  await expect(monthBar(report, 1)).toHaveText('janeiro: 3 dias');
  await expect(monthBar(report, 6)).toHaveText('junho: 2 dias até agora');
  // 12 dias em 166 dias corridos (1º de janeiro a 15 de junho): 2,2 por mês.
  await expect(fact(report, 'per-month')).toHaveText(parts('Média por mês', '2,2', 'dias', 'de janeiro até hoje'));
  await expect(fact(report, 'last')).toHaveText(parts('Último', 'há 2 dias', '13 de junho'));
  await expect(report.getByRole('button', { name: 'Próximo ano' })).toHaveAttribute('aria-disabled', 'true');

  await report.getByRole('button', { name: 'Ano anterior' }).click();
  await expect(report.getByRole('heading', { name: 'Privado em 2025' })).toBeVisible();
  await expect(report.locator('[data-year-total]')).toHaveText(total(4, 2025));
  await expect(monthBar(report, 3)).toHaveText('março: 1 dia');
  await expect(monthBar(report, 12)).toHaveText('dezembro: 1 dia');
  await expect(report.locator('[data-bar][data-state="future"]')).toHaveCount(0);
  // 4 dias de 1º de março (o primeiro dia marcado) a 31 de dezembro: 306 dias, 0,4 por mês.
  await expect(fact(report, 'per-month')).toHaveText(parts('Média por mês', '0,4', 'dias', 'desde 1 de março'));
  await expect(fact(report, 'last')).toHaveText(parts('Último de 2025', '27 dez', '27 de dezembro de 2025'));
  await expect(report.getByRole('button', { name: 'Ano anterior' })).toHaveAttribute('aria-disabled', 'true');

  // O histórico abre no ano que estava à mostra.
  await report.getByRole('button', { name: 'Ver histórico' }).click();
  await expect(historyDialog(page).locator('[data-year-total]')).toHaveText(total(4));
  await expect(historyDialog(page).getByRole('heading', { name: 'Privado em 2025' })).toBeVisible();
});

test('histórico: números do ano, por mês, por dia da semana, ritmo, ano a ano e desde o início', async ({ page }) => {
  await openAt(page, { days: HISTORY, prefs: NAMED });
  const dialog = await openHistoryScreen(page);
  await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
  await expect(dialog.getByRole('heading', { name: 'Privado em 2026' })).toBeVisible();
  await expect(dialog.locator('[data-year-total]')).toHaveText(total(12));

  // Grade do ano: um botão por dia, marcados com aria-pressed, hoje e futuros identificados.
  const grid = dialog.locator('[data-year-grid]');
  await expect(grid.getByRole('group')).toHaveCount(12);
  await expect(grid.getByRole('group', { name: 'janeiro: 3 dias' }).getByRole('button')).toHaveCount(31);
  await expect(grid.getByRole('group', { name: 'fevereiro: 2 dias' }).getByRole('button')).toHaveCount(28);
  await expect(grid.getByRole('group', { name: 'junho: 2 dias até agora' })).toBeVisible();
  await expect(grid.getByRole('group', { name: 'julho: mês futuro' })).toBeVisible();
  await expect(grid.locator('button')).toHaveCount(365);
  await expect(grid.locator('button[aria-pressed="true"]')).toHaveCount(12);
  await expect(grid.getByRole('button', { name: '13 de junho, sábado', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(grid.getByRole('button', { name: '15 de junho, segunda-feira (hoje)' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(grid.locator('[data-today]')).toHaveCount(1);
  await expect(grid.getByRole('button', { name: '16 de junho, terça-feira (dia futuro)' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(grid.locator('button[aria-disabled="true"]')).toHaveCount(365 - 166);
  // Alvos de toque de pelo menos 24 × 24 px.
  const box = await grid.getByRole('button', { name: '13 de junho, sábado', exact: true }).boundingBox();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);

  // Por mês: barras e a lista com as datas.
  const months = dialog.locator('[data-history-section="months"]');
  await expect(monthBar(months, 5)).toHaveText('maio: 3 dias');
  await expect(months.locator('[data-month-list] li')).toHaveCount(6); // de janeiro a junho
  await expect(months.locator('[data-month-list] [data-month="1"]')).toHaveText(
    parts('janeiro', '3 dias', 'Dias 3, 10 e 17'),
  );
  await expect(months.locator('[data-month-list] [data-month="2"]')).toHaveText(
    parts('fevereiro', '2 dias', 'Dias 14 e 15'),
  );
  await expect(months.locator('[data-month-list] [data-month="3"]')).toHaveText(parts('março', '1 dia', 'Dia 7'));
  await expect(months.locator('[data-month-list] [data-month="6"]')).toHaveText(
    parts('junho', '2 dias', 'Dias 6 e 13'),
  );

  // Por dia da semana: 11 sábados e 1 domingo.
  const weekdays = dialog.locator('[data-history-section="weekdays"]');
  await expect(weekdays).toContainText('Mais comum: sábado.');
  const weekdayBars = weekdays.getByRole('list', { name: 'Dias marcados por dia da semana em 2026' });
  await expect(weekdayBars.locator('.sr-only')).toHaveText([
    'domingo: 1 dia',
    'segunda-feira: nenhum dia',
    'terça-feira: nenhum dia',
    'quarta-feira: nenhum dia',
    'quinta-feira: nenhum dia',
    'sexta-feira: nenhum dia',
    'sábado: 11 dias',
  ]);

  // Ritmo: 12 dias em 166 dias corridos; semanas de domingo a sábado.
  const rhythm = dialog.locator('[data-history-section="rhythm"]');
  await expect(fact(rhythm, 'per-week')).toHaveText(parts('Média por semana', '0,5', 'dias'));
  await expect(fact(rhythm, 'per-month')).toHaveText(parts('Média por mês', '2,2', 'dias'));
  // Três semanas seguidas duas vezes (janeiro e maio/junho): vale a mais recente.
  await expect(fact(rhythm, 'week-streak')).toHaveText(
    parts('Maior sequência', '3', 'semanas seguidas', '24 de maio a 13 de junho'),
  );
  await expect(fact(rhythm, 'longest-gap')).toHaveText(
    parts('Maior intervalo', '42', 'dias', '7 de março a 18 de abril'),
  );
  await expect(fact(rhythm, 'current-streak')).toHaveText(
    parts('Sequência atual', '3', 'semanas', 'desde a semana de 24 de maio'),
  );
  await expect(fact(rhythm, 'current-gap')).toHaveText(parts('Intervalo atual', '2', 'dias', 'desde 13 de junho'));
  await expect(rhythm).toContainText('Médias de 1º de janeiro até hoje.');

  // Ano a ano: o mesmo período (1º de janeiro a 15 de junho) de 2025 teve 2 dias.
  const comparison = dialog.locator('[data-history-section="year-over-year"]');
  await expect(comparison.locator('[data-year-over-year]')).toHaveText('10 dias a mais que no mesmo período de 2025.');
  await expect(fact(comparison, 'this-year')).toHaveText(parts('2026', '12', 'dias', '1 de janeiro a 15 de junho'));
  await expect(fact(comparison, 'previous-year')).toHaveText(parts('2025', '2', 'dias', '1 de janeiro a 15 de junho'));

  // Desde o início.
  const allTime = dialog.locator('[data-history-section="all-time"]');
  await expect(fact(allTime, 'total')).toHaveText(parts('Total', '16', 'dias marcados', 'em 2 anos'));
  await expect(fact(allTime, 'first')).toHaveText(
    parts('Primeiro dia marcado', '1 mar 2025', '1 de março de 2025, sábado'),
  );

  // Esc fecha e devolve o foco ao botão que abriu.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(reportCard(page).getByRole('button', { name: 'Ver histórico' })).toBeFocused();
});

test('histórico: tocar num dia marca ou desmarca, com Desfazer, e os números acompanham', async ({ page }) => {
  await countVibrations(page);
  await openAt(page, { days: HISTORY, prefs: NAMED });
  const dialog = await openHistoryScreen(page);
  const grid = dialog.locator('[data-year-grid]');
  const yearTotal = dialog.locator('[data-year-total]');
  const june = dialog.locator('[data-month-list] [data-month="6"]');
  const undo = dialog.locator('[data-private-undo]');
  const wednesday = grid.getByRole('button', { name: '10 de junho, quarta-feira', exact: true });
  const requestsBefore = (await mock.log()).length;

  // Marca um dia passado.
  await wednesday.click();
  await expect(wednesday).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__vibrations)).toBe(1);
  await expect(yearTotal).toHaveText(total(13));
  await expect(june).toHaveText(parts('junho', '3 dias', 'Dias 6, 10 e 13'));
  await expect(grid.getByRole('group', { name: 'junho: 3 dias até agora' })).toBeVisible();
  await expect(dialog.locator('[data-weekday-bars] .sr-only').nth(3)).toHaveText('quarta-feira: 1 dia');
  await expect(fact(dialog, 'current-gap')).toHaveText(parts('Intervalo atual', '2', 'dias', 'desde 13 de junho'));
  await expect(fact(dialog, 'this-year')).toContainText('13');
  await expect(fact(dialog, 'total')).toContainText('17');
  await expect(undo).toContainText('10 de junho marcado');
  await expect(dialog.getByRole('status')).toHaveText('10 de junho marcado. Desfazer disponível.');
  expect(await storedDays(page)).toContain(QUIET_DAY);

  // Desfazer devolve o dia ao que era e o foco volta para ele.
  await undo.getByRole('button', { name: 'Desfazer' }).click();
  await expect(wednesday).toHaveAttribute('aria-pressed', 'false');
  await expect(wednesday).toBeFocused();
  await expect(undo).toHaveCount(0);
  await expect(yearTotal).toHaveText(total(12));
  await expect(june).toHaveText(parts('junho', '2 dias', 'Dias 6 e 13'));
  await expect(dialog.getByRole('status')).toHaveText('Desfeito: 10 de junho desmarcado.');
  expect(await storedDays(page)).toEqual(HISTORY);

  // Desmarcar um dia marcado também se desfaz.
  const saturday = grid.getByRole('button', { name: '13 de junho, sábado', exact: true });
  await saturday.click();
  await expect(saturday).toHaveAttribute('aria-pressed', 'false');
  await expect(yearTotal).toHaveText(total(11));
  await expect(fact(dialog, 'current-gap')).toHaveText(parts('Intervalo atual', '9', 'dias', 'desde 6 de junho'));
  await expect(fact(dialog, 'week-streak')).toHaveText(
    parts('Maior sequência', '3', 'semanas seguidas', '28 de dezembro de 2025 a 17 de janeiro de 2026'),
  );
  await expect(undo).toContainText('13 de junho desmarcado');
  await undo.getByRole('button', { name: 'Desfazer' }).click();
  await expect(saturday).toHaveAttribute('aria-pressed', 'true');
  await expect(yearTotal).toHaveText(total(12));

  // Hoje pode ser marcado; um dia futuro, nunca.
  const today = grid.getByRole('button', { name: '15 de junho, segunda-feira (hoje)' });
  await today.click();
  await expect(today).toHaveAttribute('aria-pressed', 'true');
  await expect(fact(dialog, 'current-gap')).toHaveText(parts('Intervalo atual', '0', 'dias', 'marcado hoje'));
  await undo.getByRole('button', { name: 'Fechar aviso' }).click();
  await expect(undo).toHaveCount(0);
  await expect(today).toHaveAttribute('aria-pressed', 'true'); // fechar o aviso não desfaz
  const tomorrow = grid.getByRole('button', { name: '16 de junho, terça-feira (dia futuro)' });
  await tomorrow.click({ force: true });
  await expect(tomorrow).toHaveAttribute('aria-pressed', 'false');
  await expect(undo).toHaveCount(0);
  await expect(yearTotal).toHaveText(total(13));
  expect(await storedDays(page)).toEqual([...HISTORY, TODAY]);

  // Nada disso passou pela rede.
  expect(writes((await mock.log()).slice(requestsBefore))).toEqual([]);

  // Ao voltar, o cartão do relatório já mostra o novo total.
  await dialog.getByRole('button', { name: 'Voltar' }).click();
  await expect(reportCard(page).locator('[data-year-total]')).toHaveText(total(13, 2026));
});

test('histórico: pelo teclado, as setas percorrem os dias e Enter marca', async ({ page }) => {
  await openAt(page, { days: HISTORY, prefs: NAMED });
  const dialog = await openHistoryScreen(page);
  const focused = () => page.evaluate(() => document.activeElement?.dataset?.date ?? null);

  // Só um dia da grade entra na ordem do Tab: hoje.
  await page.keyboard.press('Tab'); // ano anterior
  await page.keyboard.press('Tab'); // próximo ano
  await page.keyboard.press('Tab');
  expect(await focused()).toBe(TODAY);
  await page.keyboard.press('Tab'); // depois da grade não há mais nada: o foco dá a volta
  await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await focused()).toBe(TODAY);

  await page.keyboard.press('ArrowDown'); // amanhã é futuro: o foco não sai de hoje
  expect(await focused()).toBe(TODAY);
  await page.keyboard.press('ArrowUp');
  expect(await focused()).toBe('2026-06-14');
  await page.keyboard.press('ArrowLeft'); // mesmo dia do mês anterior
  expect(await focused()).toBe('2026-05-14');
  await page.keyboard.press('End');
  expect(await focused()).toBe('2026-05-31');
  await page.keyboard.press('ArrowDown'); // o dia seguinte, já no outro mês
  expect(await focused()).toBe('2026-06-01');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  expect(await focused()).toBe('2026-02-01');
  await page.keyboard.press('End');
  expect(await focused()).toBe('2026-02-28');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  expect(await focused()).toBe(TODAY); // 28 de junho é futuro: para em hoje
  await page.keyboard.press('Home');
  expect(await focused()).toBe('2026-06-01');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  expect(await focused()).toBe('2026-05-01');

  // Enter marca; o Tab seguinte leva ao "Desfazer".
  await page.keyboard.press('Enter');
  await expect(dialog.locator('[data-date="2026-05-01"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('[data-year-total]')).toHaveText(total(13));
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Desfazer' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.locator('[data-date="2026-05-01"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await focused()).toBe('2026-05-01');
  // Espaço também marca.
  await page.keyboard.press('Space');
  await expect(dialog.locator('[data-date="2026-05-01"]')).toHaveAttribute('aria-pressed', 'true');
});

test('histórico: troca de ano, inclusive um ano vazio para marcar dias antigos', async ({ page }) => {
  await openAt(page, { days: HISTORY, prefs: NAMED });
  const dialog = await openHistoryScreen(page);
  const previous = dialog.getByRole('button', { name: 'Ano anterior' });
  const next = dialog.getByRole('button', { name: 'Próximo ano' });
  const yearTotal = dialog.locator('[data-year-total]');
  await expect(next).toHaveAttribute('aria-disabled', 'true');

  // 2025: ano fechado, com os doze meses, sem sequência em curso nem comparação (nada em 2024).
  await previous.click();
  await expect(dialog.getByRole('heading', { name: 'Privado em 2025' })).toBeVisible();
  await expect(yearTotal).toHaveText(total(4));
  await expect(dialog.getByRole('status')).toHaveText('2025: 4 dias marcados');
  const grid = dialog.locator('[data-year-grid]');
  await expect(grid.locator('button')).toHaveCount(365);
  await expect(grid.locator('button[aria-disabled="true"]')).toHaveCount(0);
  await expect(grid.locator('[data-today]')).toHaveCount(0);
  await expect(dialog.locator('[data-month-list] li')).toHaveCount(12);
  await expect(dialog.locator('[data-month-list] [data-month="12"]')).toHaveText(parts('dezembro', '1 dia', 'Dia 27'));
  await expect(dialog.locator('[data-month-list] [data-month="1"]')).toHaveText(parts('janeiro', 'nenhum dia'));
  // De 1º de março a 31 de dezembro: 306 dias.
  await expect(fact(dialog, 'per-week')).toHaveText(parts('Média por semana', '0,1', 'dias'));
  await expect(fact(dialog, 'week-streak')).toHaveText(parts('Maior sequência', '1', 'semana', '21 a 27 de dezembro'));
  await expect(fact(dialog, 'longest-gap')).toHaveText(
    parts('Maior intervalo', '168', 'dias', '7 de junho a 22 de novembro'),
  );
  await expect(fact(dialog, 'current-streak')).toHaveCount(0);
  await expect(fact(dialog, 'current-gap')).toHaveCount(0);
  await expect(dialog.locator('[data-history-section="rhythm"]')).toContainText(
    'Médias desde o primeiro dia marcado (1 de março) até o fim do ano.',
  );
  await expect(dialog.locator('[data-history-section="year-over-year"]')).toHaveCount(0);
  await expect(fact(dialog, 'total')).toContainText('16');

  // 2024: um ano a mais para trás, vazio, para marcar dias antigos (é bissexto: 366 dias).
  await previous.click();
  await expect(yearTotal).toHaveText(total(0));
  await expect(dialog.getByRole('status')).toHaveText('2024: nenhum dia marcado');
  await expect(dialog).toContainText('Nenhum dia marcado em 2024. Para marcar, toque nos dias da grade acima.');
  await expect(grid.locator('button')).toHaveCount(366);
  await expect(dialog.locator('[data-history-section="months"]')).toHaveCount(0);
  await expect(previous).toHaveAttribute('aria-disabled', 'true');

  const leapDay = grid.getByRole('button', { name: '29 de fevereiro, quinta-feira', exact: true });
  await leapDay.click();
  await expect(leapDay).toHaveAttribute('aria-pressed', 'true');
  await expect(yearTotal).toHaveText(total(1));
  await expect(dialog.locator('[data-month-list] [data-month="2"]')).toHaveText(parts('fevereiro', '1 dia', 'Dia 29'));
  await expect(fact(dialog, 'first')).toContainText('29 de fevereiro de 2024, quinta-feira');
  await expect(previous).toHaveAttribute('aria-disabled', 'false'); // agora dá para ir a 2023

  // Com um dia em 2024, 2025 passa a ter comparação com o ano anterior inteiro.
  await next.click();
  await expect(dialog.locator('[data-year-over-year]')).toHaveText('3 dias a mais que em 2024.');
  await expect(dialog.locator('[data-private-undo]')).toHaveCount(0); // o aviso é do ano em que se mexeu
  await next.click();
  await expect(yearTotal).toHaveText(total(12));
  await expect(dialog.getByRole('status')).toHaveText('2026: 12 dias marcados');
});

test('backup: exporta o registro numa seção própria e restaura num aparelho limpo', async ({ page }) => {
  await openAt(page, { days: HISTORY, prefs: { ...NAMED, label: LABEL, icon: 'heart' } });
  await openSettingsPage(page, 'backup');
  await openOtherExports(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Exportar backup/ }).click(),
  ]);
  const text = await readFile(await download.path(), 'utf8');
  const backup = JSON.parse(text);
  // Um registro por data, com a hora da mudança; o nome e o ícone, com a hora da escolha.
  expect(backup.privateLog).toEqual({
    days: records(HISTORY),
    label: { value: LABEL, at: LEGACY_AT }, // preferência gravada sem hora: vale como antiga
    icon: { value: 'heart', at: LEGACY_AT },
  });
  // Fora da seção, o arquivo é o de sempre: nenhum registro leva o dado privado.
  expect(JSON.stringify({ ...backup, privateLog: undefined })).not.toMatch(new RegExp(`${LABEL}|privad|private`, 'i'));
  expect(backup.entries).toHaveLength(Object.keys(cloudEntries()).length);

  // Aparelho limpo: sem o registro e sem as preferências.
  await page.evaluate(
    ([logKey, prefsKey]) => {
      localStorage.removeItem(logKey);
      localStorage.removeItem(prefsKey);
    },
    [LOG_KEY, PREFS_KEY],
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await expect(dayCard(page).getByRole('switch', { name: 'Privado' })).toHaveAttribute('aria-checked', 'false');
  expect(await storedDays(page)).toEqual([]);

  // Importar: a prévia diz o que entra; nada vai para a nuvem (os registros são os mesmos).
  await openSettingsPage(page, 'backup');
  const requestsBefore = (await mock.log()).length;
  await importFile(page, 'backup.json', text);
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog.locator('[data-private-import]')).toHaveText(
    `Registro privado: 16 dias novos entram neste aparelho. O nome "${LABEL}" e o ícone vêm junto.`,
  );
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Backup importado' })).toContainText(
    'Backup importado: registro privado atualizado',
  );
  expect(await storedDays(page)).toEqual(HISTORY);
  expect(await storedRecords(page)).toEqual(records(HISTORY)); // com as horas do aparelho de origem
  expect(await storedPrefs(page)).toMatchObject({ label: LABEL, icon: 'heart', named: true });
  expect(writes((await mock.log()).slice(requestsBefore))).toEqual([]);

  await openSettings(page);
  await expect(page.getByLabel('Nome do registro')).toHaveValue(LABEL);
  const report = await openReport(page);
  await expect(report.getByRole('heading', { name: `${LABEL} em ${YEAR}` })).toBeVisible();
  await expect(report.locator('[data-year-total]')).toHaveText(total(12, YEAR));

  // Importar o mesmo arquivo de novo: nada a importar, nada apagado.
  await openSettingsPage(page, 'backup');
  await importFile(page, 'backup.json', text);
  await expect(dialog.locator('[data-private-import]')).toHaveText(
    'Registro privado: 16 dias no arquivo; nada muda neste aparelho.',
  );
  await expect(dialog.getByRole('button', { name: 'Nada a importar' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  expect(await storedDays(page)).toEqual(HISTORY);
});

test('desmarcar guarda a hora, e o backup leva a desmarcação para outro aparelho', async ({ page }) => {
  await openAt(page, { days: [QUIET_DAY, '2026-06-12'], prefs: NAMED });
  await pickDay(page, /^12 de junho/);
  const toggle = dayCard(page).getByRole('switch', { name: 'Privado' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  // O dia continua guardado, como desmarcado e com a hora da mudança; as contas não o contam.
  const stored = await storedRecords(page);
  expect(stored[QUIET_DAY]).toEqual({ on: true, at: SEED_AT });
  expect(stored['2026-06-12'].on).toBe(false);
  expect(stored['2026-06-12'].at).toMatch(/^2026-06-15T15:0\d:\d\d\.\d{3}Z$/);
  expect(await storedDays(page)).toEqual([QUIET_DAY]);
  await openReport(page);
  await expect(reportCard(page).locator('[data-year-total]')).toHaveText(total(1, YEAR));

  // O backup leva o dia desmarcado.
  await openSettingsPage(page, 'backup');
  await openOtherExports(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Exportar backup/ }).click(),
  ]);
  const text = await readFile(await download.path(), 'utf8');
  const section = JSON.parse(text).privateLog;
  expect(section.days).toEqual(stored);
  expect(markedIn(section)).toEqual([QUIET_DAY]);

  // "Outro aparelho": ainda tem o dia 12 marcado (com a hora antiga) e um dia a mais, marcado depois.
  const later = '2026-06-15T18:00:00.000Z';
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [
      LOG_KEY,
      JSON.stringify({
        v: 2,
        days: { '2026-06-12': { on: true, at: SEED_AT }, '2026-06-13': { on: true, at: later } },
      }),
    ],
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  expect(await storedDays(page)).toEqual(['2026-06-12', '2026-06-13']);

  // Ao importar, vale o mais novo de cada dia: o dia 10 entra, o 12 é desmarcado e o 13 fica.
  await openSettingsPage(page, 'backup');
  await importFile(page, 'backup.json', text);
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog.locator('[data-private-import]')).toHaveText(
    'Registro privado: 1 dia novo entra e 1 dia é desmarcado neste aparelho.',
  );
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await storedDays(page)).toEqual([QUIET_DAY, '2026-06-13']);
  expect(await storedRecords(page)).toEqual({ ...stored, '2026-06-13': { on: true, at: later } });

  // No sentido contrário, uma marca mais velha que a desmarcação daqui não volta.
  await importFile(page, 'antigo.json', {
    app: 'diet-tracker',
    version: 1,
    entries: [],
    privateLog: { days: { '2026-06-12': { on: true, at: SEED_AT } } },
  });
  await expect(dialog.locator('[data-private-import]')).toHaveText(
    'Registro privado: 1 dia no arquivo; nada muda neste aparelho.',
  );
  await expect(dialog.getByRole('button', { name: 'Nada a importar' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  expect(await storedDays(page)).toEqual([QUIET_DAY, '2026-06-13']);
});

test('formato antigo no aparelho (lista de datas) continua valendo e é regravado ao mudar', async ({ page }) => {
  await openAt(page, {
    raw: JSON.stringify({ v: 1, days: ['2026-06-12', QUIET_DAY, '2026-02-30', 'lixo'] }),
    prefs: NAMED,
  });
  const report = await openReport(page);
  await expect(report.locator('[data-year-total]')).toHaveText(total(2, YEAR));

  await tab(page, 'Registrar').click();
  await dayCard(page).getByRole('switch', { name: 'Privado' }).click();
  await expect(dayCard(page).getByRole('switch', { name: 'Privado' })).toHaveAttribute('aria-checked', 'true');
  const stored = await storedRecords(page);
  // Os dias antigos ganham uma hora fixa e antiga: qualquer mudança feita depois ganha deles.
  expect(stored[QUIET_DAY]).toEqual({ on: true, at: LEGACY_AT });
  expect(stored['2026-06-12']).toEqual({ on: true, at: LEGACY_AT });
  expect(stored[TODAY].on).toBe(true);
  expect(Object.keys(stored).sort()).toEqual([QUIET_DAY, '2026-06-12', TODAY]);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).v, LOG_KEY)).toBe(2);
});

test('backup: junta com o que já está no aparelho e aceita arquivos antigos', async ({ page }) => {
  await openAt(page, {
    days: ['2026-06-01', '2026-06-13'],
    prefs: { ...NAMED, label: 'Daqui', icon: 'flame' },
  });
  await openSettingsPage(page, 'backup');
  const newEntry = { id: '2025-01-05', date: '2025-01-05', diet: true, updatedAt: '2025-01-05T21:00:00.000Z' };

  // Arquivo com um registro novo e o registro privado no formato antigo (lista de datas e nome como
  // texto), de outro aparelho, com outro nome.
  await importFile(page, 'outro-aparelho.json', {
    app: 'diet-tracker',
    version: 1,
    entries: [newEntry],
    privateLog: { days: ['2026-06-13', '2026-04-30', '2026-02-30', 'lixo'], label: LABEL, icon: 'heart' },
  });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  // O dia repetido não conta, a data que não existe é ignorada e o nome daqui fica.
  await expect(dialog.locator('[data-private-import]')).toHaveText(
    'Registro privado: 1 dia novo entra neste aparelho.',
  );
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Backup importado' })).toContainText('1 novo');
  expect(await storedDays(page)).toEqual(['2026-04-30', '2026-06-01', '2026-06-13']);
  expect(await storedPrefs(page)).toMatchObject({ label: 'Daqui', icon: 'flame' });
  // Na nuvem entrou só o registro do dia: nada do registro privado.
  expect((await mock.entries())['2025-01-05']).toMatchObject({ date: '2025-01-05', diet: true });
  expect(JSON.stringify(await (await fetch(`${MOCK}/__db`)).json())).not.toMatch(
    new RegExp(`${LABEL}|Daqui|privad|private|2026-04-30`, 'i'),
  );

  // Arquivo de antes do registro privado, sem a seção: importa como sempre e não mexe nele.
  const older = { id: '2025-01-06', date: '2025-01-06', diet: false, updatedAt: '2025-01-06T21:00:00.000Z' };
  await importFile(page, 'antigo.json', { app: 'diet-tracker', version: 1, entries: [older] });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-private-import]')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await mock.entries())['2025-01-06']?.date).toBe('2025-01-06');
  expect(await storedDays(page)).toEqual(['2026-04-30', '2026-06-01', '2026-06-13']);

  // Seção malformada: o arquivo é recusado e nada muda.
  await importFile(page, 'quebrado.json', {
    app: 'diet-tracker',
    version: 1,
    entries: [],
    privateLog: ['2026-01-01'],
  });
  await expect(page.getByText('A seção privada do backup não está no formato esperado.')).toBeVisible();
  expect(await storedDays(page)).toEqual(['2026-04-30', '2026-06-01', '2026-06-13']);
});

test.describe('nada vai para a rede', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('usar o app com dias marcados não envia o registro privado, nem o nome, em nenhuma requisição', async ({
    page,
  }) => {
    const requests = [];
    page.on('request', (request) =>
      requests.push({ method: request.method(), url: request.url(), body: request.postData() ?? '' }),
    );
    await page.addInitScript(() => {
      delete Navigator.prototype.share;
      delete Navigator.prototype.canShare;
    });
    await openAt(page);
    const appOrigin = new URL(page.url()).origin;

    // Dá nome ao registro e marca hoje e um dia passado que não tem registro na nuvem.
    const card = dayCard(page);
    await card.getByRole('switch', { name: 'Privado' }).click();
    await card.getByRole('textbox', { name: 'Que nome você quer dar a este registro?' }).fill(LABEL);
    await card.getByRole('group', { name: 'Ícone' }).getByRole('button', { name: 'Chama' }).click();
    await card.getByRole('button', { name: 'Salvar nome' }).click();
    await expect(card.getByRole('switch', { name: LABEL })).toHaveAttribute('aria-checked', 'true');
    await pickDay(page, /^10 de junho/);
    await expect(card.getByRole('switch', { name: LABEL })).toHaveAttribute('aria-checked', 'false');
    await card.getByRole('switch', { name: LABEL }).click();
    await expect(card.getByRole('switch', { name: LABEL })).toHaveAttribute('aria-checked', 'true');
    await pickDay(page, /^15 de junho/);
    await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();

    // Usa o app: salva o registro de hoje, muda uma meta, abre o histórico privado e marca mais um dia.
    await page.getByRole('button', { name: 'Salvar registro' }).click();
    await expect.poll(async () => Object.keys(await mock.entries())).toContain(TODAY);
    await openSettingsPage(page, 'metas');
    await page.getByRole('button', { name: 'Aumentar refeições livres por semana' }).click();
    await expect.poll(async () => JSON.stringify((await mock.settings()) ?? null)).not.toBe('null');
    const settings = await openSettings(page);
    await settings.getByRole('switch', { name: 'Ocultar números no relatório' }).click();
    await settings.getByRole('switch', { name: 'Ocultar números no relatório' }).click();
    const history = await openHistoryScreen(page);
    await history.getByRole('button', { name: '9 de junho, terça-feira', exact: true }).click();
    await history.getByRole('button', { name: 'Desfazer' }).click();
    await history.getByRole('button', { name: 'Voltar' }).click();

    // Relatório e resumo compartilhado: o texto, a descrição da imagem e o PDF.
    await expect(reportCard(page).locator('[data-year-total]')).toHaveText(total(2, YEAR));
    await page.getByRole('tab', { name: 'Resumo' }).click();
    await expect(reportCard(page)).toHaveCount(0);
    const leak = new RegExp(`${LABEL}|privad|private`, 'i');
    await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Compartilhar resumo' });
    const preview = sheet.getByRole('img');
    await expect(preview).toBeVisible();
    expect(await preview.getAttribute('alt')).toBeTruthy();
    expect(await preview.getAttribute('alt')).not.toMatch(leak);
    expect(await sheet.innerText()).not.toMatch(leak);
    await sheet.getByRole('button', { name: 'Copiar texto' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Dieta');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).not.toMatch(leak);

    if (!(await sheet.isVisible())) await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
    await sheet.getByRole('button', { name: 'PDF com gráficos' }).click();
    const pdf = page.locator('[data-nutrition-pdf]');
    await expect(pdf.getByRole('img').first()).toBeVisible();
    const inPdf = await pdf.evaluate((node) => node.textContent);
    expect(inPdf.length).toBeGreaterThan(300);
    expect(inPdf).not.toMatch(leak);
    await page.keyboard.press('Escape');
    await expect(pdf).toHaveCount(0);

    // CSV do relatório: a prévia na tela e o arquivo.
    await openExport(page);
    expect(await page.getByRole('region', { name: 'Prévia do CSV' }).innerText()).not.toMatch(leak);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Baixar CSV' }).click(),
    ]);
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv).toContain(TODAY);
    expect(csv).not.toMatch(leak);
    expect(csv).not.toContain(QUIET_DAY);
    expect(csv.split('\n')[0]).not.toMatch(/marcad/i);

    // Sincronização manual, para garantir que nada ficou na fila.
    await page.getByRole('button', { name: /Sincronizar agora/ }).click();
    await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();

    // O aparelho tem os dois dias; a rede não viu nenhum deles como dado privado.
    expect(await storedDays(page)).toEqual([QUIET_DAY, TODAY]);
    const outside = requests.filter((request) => !request.url.startsWith(appOrigin));
    const saves = outside.filter((request) => request.method !== 'GET');
    // Controle: o gravador viu as gravações de verdade (o registro de hoje e a meta).
    expect(saves.some((request) => request.url.includes(`/entries/${TODAY}.json`))).toBe(true);
    expect(saves.some((request) => request.url.includes('/settings'))).toBe(true);
    expect(requests.length).toBeGreaterThan(5);
    for (const request of requests) {
      const sent = `${decodeURIComponent(request.url)}\n${request.body}`;
      expect(sent.toLowerCase(), request.url).not.toContain(LABEL.toLowerCase());
      expect(sent, request.url).not.toContain(QUIET_DAY);
      expect(sent, request.url).not.toContain('2026-06-09');
    }
    for (const request of outside) {
      expect(`${decodeURIComponent(request.url)}\n${request.body}`, request.url).not.toMatch(/privad|private/i);
    }
    // No endereço do app só saem leituras de arquivos estáticos.
    for (const request of requests.filter((r) => r.url.startsWith(appOrigin))) {
      expect(request.method, request.url).toBe('GET');
      expect(request.body, request.url).toBe('');
    }

    // O registro de hoje foi gravado só com os campos de sempre.
    const todaySave = saves.find((request) => request.url.includes(`/entries/${TODAY}.json`));
    const known = Object.keys(cloudEntries()['2026-06-14']);
    const extra = Object.keys(JSON.parse(todaySave.body)).filter((key) => !known.includes(key));
    expect(extra.filter((key) => !['weight', 'note'].includes(key))).toEqual([]);

    // O que o mock recebeu e guardou.
    const log = (await mock.log()).join('\n');
    expect(log).not.toMatch(leak);
    expect(log).not.toContain(QUIET_DAY);
    const db = JSON.stringify(await (await fetch(`${MOCK}/__db`)).json());
    expect(db).not.toMatch(leak);
    expect(db).not.toContain(QUIET_DAY);
    expect(db).toContain(TODAY);

    // No aparelho, o dado privado está só nas duas chaves dele (nada na fila de envio nem nos caches).
    const others = await page.evaluate(
      ([logKey, prefsKey]) =>
        Object.entries(localStorage)
          .filter(([key]) => key !== logKey && key !== prefsKey)
          .map(([key, value]) => `${key}=${value}`)
          .join('\n'),
      [LOG_KEY, PREFS_KEY],
    );
    expect(others).not.toMatch(leak);
    expect(others).not.toContain(QUIET_DAY);
  });
});
