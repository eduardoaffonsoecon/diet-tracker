import { expect, MOCK, openApp, openReportTab, test } from './fixtures.js';

// Cartão Evolução, na aba Longo prazo do Relatório: mês a mês, ano contra ano e a retrospectiva do ano.

const card = (page) => page.getByRole('region', { name: 'Evolução' });
const pad = (n) => String(n).padStart(2, '0');

// Todos os dias de um mês até `until`; os primeiros `kept` com dieta, exercício, sono bom e estudo.
const month = (key, kept, { until = 31, weight = null } = {}) =>
  Array.from(
    { length: Math.min(until, new Date(Date.UTC(+key.slice(0, 4), +key.slice(5), 0)).getUTCDate()) },
    (_, i) => {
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
        ...(weight && i === 0 ? { weight } : {}),
        updatedAt: `${date}T22:00:00.000Z`,
      };
    },
  );

async function openReport(page, entries) {
  await page.clock.setFixedTime(new Date('2026-06-20T21:00:00-03:00'));
  await fetch(`${MOCK}/users/teste/steps.json`, { method: 'DELETE' });
  await fetch(`${MOCK}/users/teste/entries.json`, {
    method: 'PUT',
    body: JSON.stringify(Object.fromEntries(entries.map((e) => [e.id, e]))),
  });
  await openApp(page);
  if (entries.length) return openReportTab(page, 'Longo prazo');
  await page.getByRole('button', { name: 'Relatório' }).click();
  await expect(page.getByRole('heading', { name: 'Relatório', exact: true })).toBeVisible();
}

const HISTORY = [
  ...month('2025-05', 10, { weight: 86 }),
  ...month('2025-06', 15, { weight: 85.4 }),
  ...month('2026-04', 15, { weight: 84.1 }),
  ...month('2026-05', 31, { weight: 83 }),
  ...month('2026-06', 15, { until: 20, weight: 82.6 }),
];

test('mês a mês: troca a medida e mostra a variação sobre o mês anterior', async ({ page }) => {
  await openReport(page, HISTORY);
  await expect(card(page)).toContainText('Todo o seu histórico, desde maio de 2025');
  const row = (key) => card(page).locator(`[data-history-month="${key}"]`);
  await expect(row('2026-06')).toContainText('75%');
  await expect(row('2026-06')).toContainText('−25 p.p.');
  await expect(row('2026-05')).toContainText('+50 p.p.');
  // Os meses sem registro não somem: viram uma linha só.
  const gap = card(page).locator('[data-history-gap]');
  await expect(gap).toHaveText('Janeiro de 2026 a março de 2026: 3 meses sem registros');

  await expect(card(page).getByRole('combobox', { name: 'O que ver' }).locator('option')).toHaveText([
    'Dieta',
    'Exercício',
    'Sono',
    'Estudo',
    'Refeições livres',
    'Peso',
  ]);
  await card(page).getByRole('combobox', { name: 'O que ver' }).selectOption('Peso');
  await expect(row('2026-06')).toContainText('82,6 kg');
  await expect(row('2026-06')).toContainText('−0,4 kg');

  // 14 meses no total, 6 à vista (3 com registro e o intervalo vazio).
  const list = card(page).getByRole('list', { name: 'Peso, mês a mês' });
  await expect(list.getByRole('listitem')).toHaveCount(4);
  await card(page).getByRole('button', { name: 'Ver todos os 14 meses' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(6);
  await expect(gap).toHaveText('Julho de 2025 a março de 2026: 9 meses sem registros');
  await card(page).getByRole('button', { name: 'Ver só os últimos 6' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(4);
});

test('ano contra ano: o mesmo período dos dois anos, com a variação', async ({ page }) => {
  await openReport(page, HISTORY);
  await card(page).getByRole('button', { name: 'Anos' }).click();
  await expect(card(page)).toContainText('1º de janeiro a 20 de junho');
  await card(page).getByRole('button', { name: 'Mês', exact: true }).click();
  // Junho está em andamento: os dois anos param no dia 20.
  await expect(card(page)).toContainText('1 a 20 de junho');
  const diet = card(page).getByRole('row', { name: /^Dieta/ });
  await expect(diet.getByRole('cell')).toHaveText(['75%', '75%', '0 p.p.']);
  await card(page).getByRole('combobox', { name: 'Mês comparado' }).selectOption('Maio');
  await expect(diet.getByRole('cell')).toHaveText(['32%', '100%', '+68 p.p.']);
  await expect(
    card(page)
      .getByRole('row', { name: /^Peso médio/ })
      .getByRole('cell'),
  ).toHaveText(['86,0 kg', '83,0 kg', '−3,0 kg']);
});

test('retrospectiva: os totais do ano, a maior sequência e o melhor mês', async ({ page }) => {
  await openReport(page, HISTORY);
  await card(page).getByRole('button', { name: 'Retrospectiva' }).click();
  await expect(card(page)).toContainText('81 dias registrados de 171, até hoje');
  await expect(card(page)).toContainText('Maior sequência46 diasna dieta, 01/05 a 15/06');
  await expect(card(page)).toContainText('84,1 → 82,6 kg');
  await expect(card(page)).toContainText('Melhor mêsMaio');
  await expect(card(page)).toContainText('Mês mais difícilAbril');
  await card(page).getByRole('combobox', { name: 'Ano da retrospectiva' }).selectOption('2025');
  await expect(card(page)).toContainText('61 dias registrados de 365');
});

test('com um ano só, diz quando a comparação entre anos começa', async ({ page }) => {
  await openReport(page, month('2026-06', 5, { until: 20 }));
  await card(page).getByRole('button', { name: 'Anos' }).click();
  await expect(card(page)).toContainText('a partir de junho de 2027');
  await card(page).getByRole('button', { name: 'Retrospectiva' }).click();
  await expect(card(page)).toContainText('Ainda não dá para dizer');
});

test('sem registros, o cartão não aparece', async ({ page }) => {
  await openReport(page, []);
  await expect(card(page)).toHaveCount(0);
});
