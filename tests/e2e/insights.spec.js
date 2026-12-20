import { CHART, HABITS, MISSED } from '../../src/components/theme.js';
import { addDays } from '../../src/lib/dates.js';
import { bestStreak, buildInsights, formatDayRange } from '../../src/lib/insights.js';
import { dietStreak, filterByRange } from '../../src/lib/stats.js';
import { normalizeSteps } from '../../src/lib/steps.js';
import { expect, MOCK, mock, openApp, test } from './fixtures.js';

// Os valores esperados saem do seed do mock (44 dias relativos a hoje), nunca de números fixos.

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const atNoon = (iso) => new Date(`${iso}T12:00:00`);
const monthTitle = (iso) => capitalize(atNoon(iso).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
const monthsBetween = (from, to) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

// Rótulo acessível esperado, montado à parte a partir do registro.
const SPOKEN = {
  '<6h': 'menos de 6h',
  '6-8h': '6–8h',
  '>8h': 'mais de 8h',
  '<2h': 'menos de 2h',
  '2-4h': '2–4h',
  '>4h': 'mais de 4h',
};
function expectedLabel(entry, today) {
  const date = atNoon(entry.date).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    ...(entry.date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
  });
  const parts = [entry.diet ? 'dieta cumprida' : 'dieta não cumprida'];
  if (entry.exerciseMinutes > 0) parts.push(`exercício ${entry.exerciseMinutes} min`);
  if (entry.sleepCategory) parts.push(`sono ${SPOKEN[entry.sleepCategory]}`);
  if (entry.studied) parts.push(`estudo ${SPOKEN[entry.studyHours]}`);
  if (entry.cheatMeal) parts.push(`refeição livre: ${entry.cheatMealDesc}`);
  return `${date}: ${parts.join(', ')}`;
}

// Cor de fundo calculada pelo navegador, convertida para RGBA (sRGB) por um canvas.
const backgroundRGBA = (locator) =>
  locator.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = getComputedStyle(el).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  });
const hexRGB = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function expectTone(rgba, hex) {
  const [r, g, b, a] = rgba;
  expect(a).toBeGreaterThan(0);
  hexRGB(hex).forEach((channel, i) => expect(Math.abs([r, g, b][i] - channel)).toBeLessThanOrEqual(6));
}
// Mesma verificação, esperando a transição de cor do botão terminar.
const toneDistance = async (locator, hex) => {
  const [r, g, b] = await backgroundRGBA(locator);
  return Math.max(...hexRGB(hex).map((channel, i) => Math.abs([r, g, b][i] - channel)));
};

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

async function seedEntries() {
  return Object.values(await mock.entries()).sort((a, b) => a.date.localeCompare(b.date));
}

async function openCalendar(page) {
  await openApp(page);
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  await expect(page.getByRole('grid')).toBeVisible();
}

const monthHeading = (page) => page.getByRole('heading', { level: 3 }).first();
const day = (page, iso) => page.locator(`[data-day="${iso}"]`);

// O botão "Hoje" só aparece fora do mês atual.
async function backToToday(page) {
  const button = page.getByRole('button', { name: 'Hoje', exact: true });
  if (await button.isVisible()) await button.click();
}

const previousMonthStart = (iso) => {
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 2, 1, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};

async function showMonthOf(page, iso, today) {
  for (let i = 0; i < monthsBetween(iso, today); i++) await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(monthHeading(page)).toHaveText(monthTitle(iso));
}

test('calendário navega entre o primeiro mês com registro e o mês atual', async ({ page }) => {
  await openCalendar(page);
  const today = await todayIn(page);
  const entries = await seedEntries();
  const steps = monthsBetween(entries[0].date, today);
  expect(steps).toBeGreaterThan(0); // o seed cobre 44 dias

  const previous = page.getByRole('button', { name: 'Mês anterior' });
  const next = page.getByRole('button', { name: 'Próximo mês' });
  // Nos limites as setas ficam aria-disabled (e continuam focáveis), não disabled.
  await expect(monthHeading(page)).toHaveText(monthTitle(today));
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('[aria-current="date"]')).toHaveAttribute('data-day', today);

  for (let i = 0; i < steps; i++) {
    await expect(previous).toHaveAttribute('aria-disabled', 'false');
    await previous.click();
  }
  await expect(monthHeading(page)).toHaveText(monthTitle(entries[0].date));
  await expect(previous).toHaveAttribute('aria-disabled', 'true');
  await expect(day(page, entries[0].date)).toHaveAttribute('data-status', entries[0].diet ? 'diet' : 'missed');

  // "Hoje" volta direto para o mês atual.
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(monthHeading(page)).toHaveText(monthTitle(today));
  await expect(next).toHaveAttribute('aria-disabled', 'true');

  // Teclado: as setas movem o foco entre os dias e Page Up troca de mês.
  await day(page, today).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(day(page, addDays(today, -1))).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight'); // amanhã ainda não pode ser escolhido: o foco fica em hoje
  await expect(day(page, today)).toBeFocused();
  await page.keyboard.press('PageUp');
  await expect(monthHeading(page)).toHaveText(monthTitle(previousMonthStart(today)));
  await expect(page.locator('[data-day]:focus')).toHaveCount(1);
});

test('calendário mostra as cores e o rótulo de cada dia do seed', async ({ page }) => {
  await openCalendar(page);
  const today = await todayIn(page);
  const entries = await seedEntries();

  // Dia com dieta cumprida e dia sem: os mais recentes de cada tipo.
  const kept = entries.findLast((e) => e.diet);
  const missed = entries.findLast((e) => !e.diet);
  for (const entry of [kept, missed]) {
    await backToToday(page);
    await showMonthOf(page, entry.date, today);
    const cell = page.getByRole('button', { name: expectedLabel(entry, today), exact: true });
    await expect(cell).toBeVisible();
    await expect(cell).toHaveAttribute('data-day', entry.date);
    await expect(cell).toHaveAttribute('data-status', entry.diet ? 'diet' : 'missed');
    expectTone(await backgroundRGBA(cell), entry.diet ? HABITS.diet.hex : MISSED.hex);
    await expect(cell.locator('[data-cheat]')).toHaveCount(entry.cheatMeal ? 1 : 0);
    // Marca que não depende de cor: só os dias não cumpridos têm o X.
    await expect(cell.locator('[data-missed-mark]')).toHaveCount(entry.diet ? 0 : 1);
  }

  // Refeição livre: ponto coral (a cor do hábito, diferente do dourado da dieta e do rosa de "não cumprida").
  const cheat = entries.findLast((e) => e.cheatMeal);
  await backToToday(page);
  await showMonthOf(page, cheat.date, today);
  expectTone(await backgroundRGBA(day(page, cheat.date).locator('[data-cheat]')), HABITS.cheat.hex);
  expect(HABITS.cheat.hex).not.toBe(HABITS.diet.hex);
  expect(HABITS.cheat.hex).not.toBe(MISSED.hex);

  // Hoje (ainda sem registro no seed) e dias futuros.
  await backToToday(page);
  await expect(day(page, today)).toHaveAttribute('data-status', 'empty');
  await expect(day(page, today)).toHaveAccessibleName(/, hoje: sem registro$/);
  const tomorrow = addDays(today, 1);
  if (tomorrow.slice(0, 7) === today.slice(0, 7)) await expect(day(page, tomorrow)).toBeDisabled();

  // Resumo do mês atual.
  const inMonth = entries.filter((e) => e.date.slice(0, 7) === today.slice(0, 7));
  if (inMonth.length > 0) {
    const kept = inMonth.filter((e) => e.diet).length;
    await expect(page.getByText(new RegExp(`^Dieta cumprida em ${kept} de ${inMonth.length} dias?$`))).toBeVisible();
  }
});

test('dia do calendário controla o detalhe: aria-expanded, Esc fecha e o foco volta', async ({ page }) => {
  await openCalendar(page);
  const today = await todayIn(page);
  const entries = await seedEntries();
  const yesterday = entries.at(-1);
  await showMonthOf(page, yesterday.date, today);

  const cell = day(page, yesterday.date);
  await expect(cell).toHaveAttribute('aria-expanded', 'false');
  const detailId = await cell.getAttribute('aria-controls');
  expect(detailId).toBeTruthy();
  await cell.click();
  await expect(cell).toHaveAttribute('aria-expanded', 'true');
  const detail = page.getByRole('region', { name: /^Detalhes de / });
  await expect(detail).toHaveAttribute('id', detailId);

  // Esc dentro do painel fecha o detalhe e devolve o foco ao dia.
  await detail.getByRole('button', { name: 'Fechar detalhes' }).focus();
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
  await expect(cell).toBeFocused();
  await expect(cell).toHaveAttribute('aria-expanded', 'false');

  // Dia sem registro selecionado: tile grafite neutro (zinc-700), não um bloco branco nem dourado.
  const dates = new Set(entries.map((e) => e.date));
  let gap = addDays(today, -2);
  while (dates.has(gap)) gap = addDays(gap, -1);
  await backToToday(page);
  await showMonthOf(page, gap, today);
  await day(page, gap).click();
  await expect.poll(() => toneDistance(day(page, gap), CHART.empty)).toBeLessThanOrEqual(6);
});

test('setas do mês e "Hoje" não perdem o foco', async ({ page }) => {
  await openCalendar(page);
  const today = await todayIn(page);
  const previous = page.getByRole('button', { name: 'Mês anterior' });
  const next = page.getByRole('button', { name: 'Próximo mês' });

  // No mês atual, "Próximo mês" está aria-disabled: Enter não faz nada e o foco fica nele.
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(next).toBeFocused();
  await expect(monthHeading(page)).toHaveText(monthTitle(today));

  // Voltar um mês mantém o foco na seta; "Hoje" aparece.
  await previous.focus();
  await page.keyboard.press('Enter');
  await expect(monthHeading(page)).toHaveText(monthTitle(previousMonthStart(today)));
  await expect(previous).toBeFocused();

  // "Hoje" some ao voltar ao mês atual: o foco vai para o dia de hoje na grade.
  const todayButton = page.getByRole('button', { name: 'Hoje', exact: true });
  await todayButton.focus();
  await page.keyboard.press('Enter');
  await expect(todayButton).toHaveCount(0);
  await expect(monthHeading(page)).toHaveText(monthTitle(today));
  await expect(day(page, today)).toBeFocused();
});

test('detalhe do dia leva à edição, e um dia vazio leva ao registro', async ({ page }) => {
  await openCalendar(page);
  const today = await todayIn(page);
  const entries = await seedEntries();
  const yesterday = entries.at(-1);
  expect(yesterday.date).toBe(addDays(today, -1));

  await showMonthOf(page, yesterday.date, today);
  await day(page, yesterday.date).click();
  const detail = page.getByRole('region', { name: /^Detalhes de / });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(yesterday.diet ? 'Cumprida' : 'Não cumprida');
  if (yesterday.cheatMeal) await expect(detail).toContainText(yesterday.cheatMealDesc);
  await detail.getByRole('button', { name: 'Editar', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Registrar', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Ontem' })).toBeVisible();
  await expect(page.locator('form').getByText('Registro salvo')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Segui', exact: true })).toHaveAttribute(
    'aria-pressed',
    String(yesterday.diet),
  );

  // Um dia do seed sem registro (buraco) oferece "Registrar este dia".
  const dates = new Set(entries.map((e) => e.date));
  let gap = addDays(today, -2);
  while (dates.has(gap)) gap = addDays(gap, -1);
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('grid')).toBeVisible(); // a escolha do calendário fica guardada
  await showMonthOf(page, gap, today);
  await day(page, gap).click();
  await page.getByRole('button', { name: 'Registrar este dia' }).click();
  await expect(page.locator('form').getByText('Novo registro')).toBeVisible();
  const gapLabel = atNoon(gap).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  await expect(page.locator('form').getByText(gapLabel, { exact: false })).toBeVisible();
});

test('detalhe do dia mostra o peso e a anotação quando existem', async ({ page }) => {
  await openCalendar(page);
  const today = await todayIn(page);
  const entries = await seedEntries();
  const withNote = entries.filter((e) => e.note && typeof e.weight === 'number').at(-1);
  expect(withNote).toBeTruthy();

  await showMonthOf(page, withNote.date, today);
  await day(page, withNote.date).click();
  const detail = page.getByRole('region', { name: /^Detalhes de / });
  const kg = withNote.weight.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  await expect(detail.getByRole('listitem').filter({ hasText: 'Peso' })).toContainText(`${kg} kg`);
  await expect(detail).toContainText(`Anotação: ${withNote.note}`);

  // Um dia sem peso nem anotação não mostra as linhas novas.
  const plain = entries.filter((e) => !e.note && typeof e.weight !== 'number').at(-1);
  if (plain) {
    await showMonthOf(page, plain.date, today);
    await day(page, plain.date).click();
    await expect(detail.getByRole('listitem').filter({ hasText: 'Peso' })).toHaveCount(0);
    await expect(detail).not.toContainText('Anotação');
  }
});

test('relatório mostra destaques com o recorde e os padrões do período', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const entries = await seedEntries();
  const record = bestStreak(entries);
  const current = dietStreak(entries, today);
  expect(record.length).toBeGreaterThan(0);
  // Os passos do seed entram nos padrões, com a meta padrão de 8.000.
  const steps = normalizeSteps(await mock.steps());

  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  const card = page.getByRole('region', { name: 'Destaques' });
  await expect(card).toBeVisible();
  await expect(card).toContainText(`Sequência atual: ${current} ${current === 1 ? 'dia' : 'dias'}.`);
  await expect(card).toContainText(
    `Recorde: ${record.length} dias — ${formatDayRange(record.start, record.end, today)}.`,
  );
  await expect(card.getByText('Você está no seu recorde!')).toHaveCount(current >= record.length ? 1 : 0);

  // Os padrões usam só o período escolhido; o recorde, todos os registros. Em "Tudo", o seed
  // mostra também o padrão dos passos.
  for (const [range, button] of [
    [14, '14d'],
    ['all', 'Tudo'],
  ]) {
    await page.getByRole('button', { name: button, exact: true }).click();
    const expected = buildInsights(filterByRange(entries, range, today), today, { steps, stepGoal: 8000 });
    if (range === 'all') expect(expected.map((insight) => insight.id)).toContain('steps');
    const list = card.getByRole('list', { name: 'Padrões do período' });
    if (expected.length === 0) {
      await expect(card.getByText(/Registre mais alguns dias/)).toBeVisible();
    } else {
      await expect(list.getByRole('listitem')).toHaveCount(expected.length);
      for (const insight of expected) await expect(list.getByText(insight.text, { exact: true })).toBeVisible();
    }
    await expect(card).toContainText(`Recorde: ${record.length} dias`);
  }
});

test('destaques comemoram quando a sequência atual iguala o recorde', async ({ page }) => {
  // Todos os dias desde o primeiro registro até ontem passam a ter a dieta cumprida.
  const entries = await seedEntries();
  const byDate = new Map(entries.map((e) => [e.date, e]));
  await openApp(page);
  const today = await todayIn(page);
  for (let date = entries[0].date; date < today; date = addDays(date, 1)) {
    const entry = { ...(byDate.get(date) ?? { ...entries[0], id: `${date}-1`, date }), diet: true };
    await fetch(`${MOCK}/users/teste/entries/${entry.id}.json`, { method: 'PUT', body: JSON.stringify(entry) });
  }
  await page.reload();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();

  const all = await seedEntries();
  const record = bestStreak(all);
  expect(dietStreak(all, today)).toBe(record.length);
  const card = page.getByRole('region', { name: 'Destaques' });
  await expect(card.getByText('Você está no seu recorde!', { exact: false })).toBeVisible();
  await expect(card).toContainText(
    `Recorde: ${record.length} dias — ${formatDayRange(record.start, record.end, today)}.`,
  );
});
