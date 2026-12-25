import { filterByRange, toChartData } from '../../src/lib/stats.js';
import { editHistory, expect, MOCK, mock, openApp, openExport, openReportTab, test } from './fixtures.js';

// Histórico em lista e relatório: nomes acessíveis, gráficos com alternativa em tabela,
// prévia do CSV pelo teclado e estado vazio. Valores esperados saem do seed do mock.

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
const putEntries = (entries) =>
  fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
const monthName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });

test('linha do histórico: nome vem do conteúdo, faixas faladas e sem lápis', async ({ page }) => {
  await openApp(page);
  const entries = byDate(await mock.entries());
  const latest = entries.at(-1); // ontem
  const shortSleep = entries.findLast((e) => e.sleepCategory === '<6h');
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByRole('button', { name: 'Lista', exact: true }).click();

  // "Editar registro de Ontem 19 de dezembro: Dieta cumprida, …", sem aria-label.
  const first = page.getByRole('button', { name: /^Editar registro de / }).first();
  await expect(first).not.toHaveAttribute('aria-label');
  await expect(first).toHaveAccessibleName(
    new RegExp(
      `^Editar registro de Ontem ${Number(latest.date.slice(8))} de ${monthName(latest.date)}: Dieta ${
        latest.diet ? 'cumprida' : 'não cumprida'
      }`,
    ),
  );

  // Faixa visível "< 6 h" e falada "sono menos de 6h".
  const row = page.getByRole('listitem').filter({
    has: page.getByRole('button', {
      name: new RegExp(
        `^Editar registro de \\S+ ${Number(shortSleep.date.slice(8))} de ${monthName(shortSleep.date)}:`,
      ),
    }),
  });
  await expect(row.getByText('< 6 h', { exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: /sono menos de 6h/ })).toHaveCount(1);

  // As lixeiras só aparecem depois de "Editar", com alvos de 44×44, e somem em "Concluir".
  const bins = page.getByRole('button', { name: /^Excluir registro de/ });
  await expect(bins).toHaveCount(0);
  await editHistory(page);
  await expect(bins).toHaveCount(entries.length);
  const trash = bins.first();
  const box = await trash.boundingBox();
  expect(Math.round(box.width)).toBe(44);
  expect(Math.round(box.height)).toBe(44);
  const done = page.getByRole('button', { name: 'Concluir a edição' });
  await expect(done).toBeFocused();
  await done.click();
  await expect(bins).toHaveCount(0);
});

test('seletor Lista | Calendário não perde o foco ao trocar de visualização', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  const list = page.getByRole('button', { name: 'Lista', exact: true });
  const calendar = page.getByRole('button', { name: 'Calendário', exact: true });

  await list.click();
  await calendar.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('grid')).toBeVisible();
  await expect(calendar).toBeFocused();
  await expect(calendar).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Shift+Tab');
  await expect(list).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('grid')).toHaveCount(0);
  await expect(list).toBeFocused();
});

test('gráficos por dia: figure com legenda, tabela para leitores de tela e dias sem registro', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const entries = byDate(await mock.entries());
  const expected = toChartData(filterByRange(entries, 14, today));
  const gap = expected.find((d) => !d.recorded);

  await openReportTab(page, 'Dia a dia');
  const sleep = page.getByRole('figure', { name: /^Sono por dia/ });
  const exercise = page.getByRole('figure', { name: /^Exercício por dia/ });
  await expect(sleep).toBeVisible();
  await expect(exercise).toBeVisible();

  // Um dia por linha, do primeiro ao último registro do período, inclusive os dias sem registro.
  for (const figure of [sleep, exercise]) {
    const table = figure.getByRole('table');
    await expect(table.locator('xpath=..')).toHaveClass(/sr-only/);
    await expect(table.getByRole('row')).toHaveCount(expected.length + 1);
    if (gap) {
      const [y, m, d] = gap.date.split('-');
      await expect(table.getByRole('row', { name: new RegExp(`${d}/${m}/${y}`) })).toContainText('Sem registro');
    }
  }
  // Uma barra (ou trilha) por dia no eixo, sem pular datas.
  await expect(sleep.locator('.recharts-bar-background-rectangle')).toHaveCount(expected.length);

  // Quantos dias em cada faixa de sono, no mesmo cartão: a barra é uma imagem com nome.
  await expect(
    sleep.getByRole('img', { name: /^Sono: < 6 h, \d+ dias?; 6–8 h, \d+ dias?; > 8 h, \d+ dias?$/ }),
  ).toBeVisible();

  // O Recharts não expõe mais um SVG "application" sem nome, focável pelo Tab.
  const application = page.locator('main svg[role="application"], main .recharts-wrapper [tabindex="0"]');
  await expect(application).toHaveCount(0);

  // Peso: imagem nomeada pela legenda da figure, com os valores numa tabela.
  await page.getByRole('tab', { name: 'Corpo' }).click();
  const weight = page.getByRole('region', { name: 'Peso', exact: true });
  const image = weight.getByRole('img', { name: /^Gráfico do peso de / });
  await expect(image).toBeVisible();
  const captionId = await image.getAttribute('aria-labelledby');
  await expect(weight.locator('figcaption')).toHaveAttribute('id', captionId);
  const weighed = filterByRange(entries, 14, today).filter((e) => typeof e.weight === 'number');
  await expect(weight.getByRole('table').getByRole('row')).toHaveCount(weighed.length + 1);
  await expect(application).toHaveCount(0);
});

test('números do relatório: dias registrados, médias sem "~" e travessão sem dados', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const entries = byDate(await mock.entries());
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('button', { name: 'Tudo', exact: true }).click();

  const tile = (label) =>
    page
      .locator('dl > div')
      .filter({ has: page.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }) })
      .getByRole('definition');
  await expect(tile('Dias registrados')).toHaveText(
    `${entries.length}de ${daysBetween(entries[0].date, today)}no período`,
  );
  await expect(tile('Estudo médio')).toContainText('h');
  await expect(tile('Estudo médio')).not.toContainText('~');
  await expect(tile('Refeições livres')).toHaveText(/^[\d,]+\/sem\d+ de \d+ semanas? no limite$/);

  // Sem exercício no período: travessão e uma dica, nunca "0 min".
  const noExercise = Object.fromEntries(
    Object.entries(await mock.entries()).map(([id, e]) => [id, { ...e, exercise: null, exerciseMinutes: 0 }]),
  );
  await putEntries(noExercise);
  await page.reload();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(tile('Exercício médio')).toContainText('—');
  await expect(tile('Exercício médio')).toContainText('sem treino no período');
  await expect(tile('Exercício médio')).not.toContainText('0 min');
});

test('prévia do CSV é uma região rolável pelo teclado', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  const toggle = page.getByRole('button', { name: 'Exportar dados' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const region = page.getByRole('region', { name: 'Prévia do CSV' });
  await expect(region).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute('tabindex', '0');
  await expect(page.locator(`[id="${await toggle.getAttribute('aria-controls')}"]`).getByRole('region')).toBeVisible();

  await toggle.focus();
  await page.keyboard.press('Tab');
  await expect(region).toBeFocused();
  const scrollable = await region.evaluate((el) => el.scrollWidth > el.clientWidth);
  if (scrollable) {
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  }
});

test('relatório vazio mostra o convite sem período, e o subtítulo usa singular', async ({ page }) => {
  const entries = byDate(await mock.entries());
  await putEntries(null);
  await openApp(page);
  // Começa em outro dia, para conferir que "Registrar hoje" volta para hoje.
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Seu relatório começa no primeiro registro' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Período' })).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByText(/\d registros?/)).toHaveCount(0);
  // "Registrar hoje" leva ao formulário de hoje, como "Registrar este dia" no calendário.
  await page.getByRole('button', { name: 'Registrar hoje' }).click();
  await expect(page.getByRole('button', { name: 'Registrar', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeFocused();

  // Com um só registro: "1 de 1 registro".
  const only = entries.at(-1);
  await putEntries({ [only.id]: only });
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByText('1 de 1 registro', { exact: true })).toBeVisible();
});

test('anéis do relatório não animam com "reduzir movimento"', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  const card = page.locator('section').filter({ hasText: 'Aderência às metas' });
  const arcs = card.locator('svg circle[stroke^="url("]');
  await expect(arcs).toHaveCount(4);
  const transitions = await arcs.evaluateAll((els) => els.map((el) => getComputedStyle(el).transitionProperty));
  expect(transitions).toEqual(['none', 'none', 'none', 'none']);

  // Sem a preferência, entram desenhando (transição no stroke-dashoffset).
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(arcs).toHaveCount(4);
  const animated = await arcs.first().evaluate((el) => getComputedStyle(el).transitionProperty);
  expect(animated).toContain('stroke-dashoffset');
});

test.describe('na largura do iPhone SE (320 px)', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('histórico e relatório não rolam na horizontal', async ({ page }) => {
    // Em celular, conteúdo mais largo que a tela (ex.: uma tabela sr-only) alarga a página inteira.
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await openApp(page);
    await page.getByRole('button', { name: 'Histórico', exact: true }).click();
    await page.getByRole('button', { name: 'Lista', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Editar registro de / }).first()).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => innerWidth)).toBe(320);

    await page.getByRole('button', { name: 'Calendário', exact: true }).click();
    await page.locator('[data-status="diet"]').last().click();
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);

    for (const name of ['Dia a dia', 'Corpo']) {
      await openReportTab(page, name);
      for (const range of ['14d', 'Tudo']) {
        await page.getByRole('button', { name: range, exact: true }).click();
        await expect(page.getByRole('figure').first()).toBeVisible();
        expect(await overflow(), `${name}, ${range}`).toBeLessThanOrEqual(0);
      }
    }
    await openReportTab(page, 'Longo prazo');
    expect(await overflow()).toBeLessThanOrEqual(0);
    await openReportTab(page, 'Resumo');
    expect(await overflow()).toBeLessThanOrEqual(0);
    await openExport(page);
    await expect(page.getByRole('region', { name: 'Prévia do CSV' })).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => innerWidth)).toBe(320);
  });
});
