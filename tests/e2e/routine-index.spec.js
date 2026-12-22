import { MOCK, expect, openApp, test } from './fixtures.js';

// Índice de rotina no Relatório: base 100, leituras no mês, no ano e em 12 meses, e a metodologia.

const card = (page) => page.getByRole('region', { name: 'Índice de rotina' });
const pad = (n) => String(n).padStart(2, '0');

// Todos os dias de um mês; os primeiros `kept` com dieta, exercício, sono bom e estudo.
const month = (key, kept) =>
  Array.from({ length: new Date(Date.UTC(+key.slice(0, 4), +key.slice(5), 0)).getUTCDate() }, (_, i) => {
    const date = `${key}-${pad(i + 1)}`;
    const ok = i < kept;
    return {
      id: `${date}-1`,
      date,
      diet: ok,
      exercise: ok ? 'Musculação' : null,
      exerciseMinutes: ok ? 45 : 0,
      sleepCategory: ok ? '6-8h' : '<6h',
      sleepOk: ok,
      cheatMeal: false,
      cheatMealDesc: null,
      studied: ok,
      studyHours: ok ? '1-2h' : null,
      updatedAt: `${date}T22:00:00.000Z`,
    };
  });

async function openReport(page, entries) {
  await page.clock.setFixedTime(new Date('2026-06-30T23:00:00-03:00'));
  await fetch(`${MOCK}/users/teste/steps.json`, { method: 'DELETE' });
  await fetch(`${MOCK}/users/teste/entries.json`, {
    method: 'PUT',
    body: JSON.stringify(Object.fromEntries(entries.map((e) => [e.id, e]))),
  });
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório' }).click();
  await expect(page.getByRole('heading', { name: 'Relatório' })).toBeVisible();
}

test('mostra o índice, a base e as variações no mês, no ano e em 12 meses', async ({ page }) => {
  const history = [
    ['2025-04', 15],
    ['2025-06', 15],
    ['2025-09', 15],
    ['2025-12', 31],
    ['2026-05', 31],
    ['2026-06', 18],
  ];
  await openReport(
    page,
    history.flatMap(([key, kept]) => month(key, kept)),
  );
  await expect(card(page)).toContainText('junho de 2026 · prévia');
  await expect(card(page)).toContainText('120,0');
  await expect(card(page)).toContainText('Base 100 = média de abr/25 a set/25');
  await expect(card(page)).toContainText('No mês−40,0%');
  await expect(card(page)).toContainText('No ano−40,0%');
  await expect(card(page)).toContainText('12 meses+20,0%');
  await expect(
    card(page).getByRole('img', { name: /^Índice por mês: abr\/25, 100,0;.*jun\/26, 120,0$/ }),
  ).toBeVisible();

  await card(page).getByText('Como é calculado').click();
  await expect(card(page).getByText('dias com a dieta cumprida')).toBeVisible();
  await expect(card(page).getByText('o peso corporal não entra')).toBeVisible();
});

test('com um mês só, diz a partir de quando cada leitura existe', async ({ page }) => {
  await openReport(page, month('2026-05', 20));
  await expect(card(page)).toContainText('100,0');
  await expect(card(page)).toContainText('Base 100 = mai/26 (provisória)');
  await expect(card(page)).toContainText('No mêsa partir de jun/26');
  await expect(card(page)).toContainText('12 mesesa partir de mai/27');
});

test('com poucos registros, o cartão não aparece', async ({ page }) => {
  await openReport(page, month('2026-06', 5).slice(0, 8));
  await expect(card(page)).toHaveCount(0);
});
