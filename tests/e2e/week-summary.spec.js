import { MOCK, expect, openApp, setWeekday, test } from './fixtures.js';

// Resumo da semana: aparece no Registrar, só no dia da pesagem (domingo, por padrão), com os 7
// dias anteriores e, ao lado, a semana antes deles.

const SUNDAY = 0;
const MONDAY = 1;

const card = (page) => page.locator('[data-week-summary]');
const row = (page, id) => card(page).locator(`[data-week-row="${id}"]`);
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const entry = (date, fields = {}) => ({
  id: `${date}-1`,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  cheatMealDesc: null,
  studied: false,
  studyHours: null,
  updatedAt: `${date}T22:00:00.000Z`,
  ...fields,
});
const putEntries = (entries) =>
  fetch(`${MOCK}/users/teste/entries.json`, {
    method: 'PUT',
    body: JSON.stringify(Object.fromEntries(entries.map((e) => [e.id, e]))),
  });

// Duas semanas antes de `today`: na última, 6 dias com registro; na anterior, os 7.
const twoWeeks = (today) => [
  ...Array.from({ length: 7 }, (_, i) => entry(addDays(today, i - 14), { diet: i < 4, cheatMeal: i < 3 })),
  ...Array.from({ length: 6 }, (_, i) =>
    entry(addDays(today, i - 7), {
      diet: i > 0,
      cheatMeal: i === 2,
      ...(i < 2 && { exercise: 'Musculação', exerciseMinutes: 45 }),
      ...(i === 0 && { weight: 83 }),
    }),
  ),
];

test('no domingo, mostra a semana que terminou ao lado da anterior', async ({ page }) => {
  const today = await setWeekday(page, SUNDAY);
  await putEntries([...twoWeeks(today), entry(today, { weight: 82.3 })]);
  await openApp(page);

  await expect(page.getByRole('region', { name: 'Resumo da semana' })).toBeVisible();
  // Recolhido: o essencial em uma linha, e o campo de peso continua à vista.
  await expect(card(page)).toContainText('Dieta: 5 de 6 dias');
  await expect(row(page, 'diet')).toBeHidden();
  await expect(page.locator('[data-weigh-in-card]').getByLabel('Peso (kg)')).toBeInViewport();
  const toggle = card(page).getByRole('button', { name: /^Resumo da semana/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, 'diet')).toBeVisible();
  await expect(card(page)).toContainText(
    `${dayMonth(addDays(today, -7))} a ${dayMonth(addDays(today, -1))} · 6/7 registrados`,
  );
  await expect(row(page, 'weight')).toContainText(`82,3 kg−0,7 kg desde ${dayMonth(addDays(today, -7))}`);
  await expect(row(page, 'diet')).toContainText('5 de 6 dias');
  await expect(row(page, 'diet')).toContainText('antes: 4 de 7 dias');
  await expect(row(page, 'exercise')).toContainText('2 dias · 90 min');
  await expect(row(page, 'cheat')).toContainText('Dentro da meta: 1');
  await expect(row(page, 'cheat')).toContainText('antes: 3');
});

test('dispensar tira o resumo desta semana, e ele continua fora ao reabrir o app', async ({ page }) => {
  const today = await setWeekday(page, SUNDAY);
  await putEntries(twoWeeks(today));
  await openApp(page);
  await card(page).getByRole('button', { name: 'Dispensar o resumo desta semana' }).click();
  await expect(card(page)).toHaveCount(0);
  await openApp(page);
  await expect(page.locator('form [data-page-title]')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('fora do dia da pesagem, não aparece', async ({ page }) => {
  const today = await setWeekday(page, MONDAY);
  await putEntries(twoWeeks(today));
  await openApp(page);
  await expect(page.locator('form [data-page-title]')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('com poucos registros na semana, o domingo segue sem resumo', async ({ page }) => {
  const today = await setWeekday(page, SUNDAY);
  await putEntries([entry(addDays(today, -1)), entry(addDays(today, -2))]);
  await openApp(page);
  await expect(page.locator('[data-weigh-in-card]')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
