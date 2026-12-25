import { MOCK, expect, mock, openApp, test } from './fixtures.js';

// Virada do dia com o app aberto (relógio do navegador controlado pelo Playwright).

const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
const shift = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// "Hoje" no fuso dos testes (o mesmo do mock).
const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

const putEntries = (entries) =>
  fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });

const formHeading = (page) => page.locator('form h2');
// Campo de data nativo da faixa da semana (o botão "Escolher data, …" abre o seletor dele).
const pickedDate = (page) => page.locator('input[type="date"]');
// Sequência no cabeçalho do dia: "N dias na dieta".
const headerStreak = (page) => page.locator('[data-day-header]').getByText(/^\d+ dias? na dieta$/);

// Abre o app às 23:58 de hoje, com ontem na dieta (sequência de pelo menos 1 dia no cabeçalho do dia).
async function openBeforeMidnight(page) {
  const today = todaySP();
  const entries = await mock.entries();
  byDate(entries).at(-1).diet = true;
  await putEntries(entries);
  await page.clock.install({ time: new Date(`${today}T23:58:00-03:00`) });
  await openApp(page);
  await expect(formHeading(page)).toHaveText('Hoje');
  await expect(pickedDate(page)).toHaveValue(today);
  await expect(headerStreak(page)).toBeVisible();
  return today;
}

test('na virada do dia, o formulário sem alterações passa para o novo dia', async ({ page }) => {
  const today = await openBeforeMidnight(page);

  await page.clock.fastForward('03:00'); // 00:01 do dia seguinte
  await expect(pickedDate(page)).toHaveValue(shift(today, 1));
  await expect(formHeading(page)).toHaveText('Hoje');
  await expect(page.locator('form').getByText('Novo registro')).toBeVisible();
  // A sequência do cabeçalho do dia também acompanha: o dia que acabou ficou sem registro.
  await expect(headerStreak(page)).toHaveCount(0);
  await expect(page.locator('[data-day-progress]')).toHaveText('1 de 4 hábitos hoje');
});

test('na virada do dia, alterações não salvas continuam no dia em que foram feitas', async ({ page }) => {
  const today = await openBeforeMidnight(page);
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();

  await page.clock.fastForward('03:00');
  // O formulário fica no mesmo dia, que agora é "Ontem"; a data máxima do seletor já é o novo dia.
  await expect(formHeading(page)).toHaveText('Ontem');
  await expect(pickedDate(page)).toHaveValue(today);
  await expect(pickedDate(page)).toHaveAttribute('max', shift(today, 1));
  await expect(page.getByRole('button', { name: 'Escapei', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Registro salvo' })).toBeVisible();
  expect((await mock.entries())[today]).toMatchObject({ date: today, diet: false });
  await expect(formHeading(page)).toHaveText('Ontem');
});
