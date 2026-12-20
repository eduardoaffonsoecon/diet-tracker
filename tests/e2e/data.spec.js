import { readFile } from 'node:fs/promises';
import { MOCK, expect, mock, openApp, test } from './fixtures.js';

// Integridade dos dados: registros malformados, duplicados e regras únicas entre as telas.

const formStatus = (page) => page.locator('form').getByText(/^(Novo registro|Alterações não salvas|Registro salvo)$/);
const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
const fullDate = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// Troca os registros do mock (depois do reset feito pela fixture).
const putEntries = (entries) =>
  fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });

async function openHistory(page) {
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Histórico' })).toBeVisible();
}

test('dados malformados na nuvem não derrubam o app', async ({ page }) => {
  const entries = await mock.entries();
  const total = Object.keys(entries).length;
  const [older, last] = byDate(entries).slice(-2);
  // Como se viessem de um backup antigo ou de outro app: tipos errados em vários campos.
  Object.assign(last, { note: 42, weight: 'abc', cheatMeal: true, cheatMealDesc: { nome: 'Pizza' } });
  Object.assign(older, { note: {}, sleepCategory: ['6-8h'], exercise: {}, studied: true, studyHours: 7 });
  await putEntries(entries);

  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await openHistory(page);
  await expect(page.getByText(`${total} dias registrados`)).toBeVisible();

  // O dia com a anotação e o peso inválidos abre normalmente, com os campos vazios.
  await page.getByRole('button', { name: `Editar registro de ${fullDate(last.date)}` }).click();
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await expect(page.getByLabel('Anotação do dia')).toHaveValue('');
  await expect(page.getByLabel('Peso (kg)')).toHaveValue('');
  await expect(page.getByLabel('O que você comeu')).toHaveValue('');

  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByText('Aderência às metas')).toBeVisible();
  await openHistory(page);
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  await expect(page.getByRole('grid')).toBeVisible();

  // Salvar o dia regrava o registro já com tipos seguros.
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await page.getByRole('button', { name: `Editar registro de ${fullDate(last.date)}` }).click();
  await page.getByLabel('Anotação do dia').fill('Agora sim');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');
  const saved = (await mock.entries())[last.id];
  expect(saved).toMatchObject({ note: 'Agora sim', cheatMeal: true, cheatMealDesc: null });
  expect(saved).not.toHaveProperty('weight');
});

test('um erro inesperado mostra a tela de erro, que exporta os dados e recarrega', async ({ page }) => {
  await openApp(page);
  const total = Object.keys(await mock.entries()).length;

  // Simula um erro ao desenhar: a próxima tela que formatar uma data quebra.
  await page.evaluate(() => {
    Date.prototype.toLocaleDateString = () => {
      throw new Error('falha simulada');
    };
  });
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Algo deu errado' })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar dados do aparelho' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^diet-tracker-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup).toMatchObject({ app: 'diet-tracker', version: 1, settings: { cheatLimitPerWeek: 2 } });
  expect(backup.entries).toHaveLength(total);
  await expect(page.getByText('Backup salvo')).toBeVisible();

  await page.getByRole('button', { name: 'Recarregar' }).click();
  await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
  await openHistory(page);
  await expect(page.getByText(`${total} dias registrados`)).toBeVisible();
});
