import { readFile } from 'node:fs/promises';
import {
  expect,
  MOCK,
  mock,
  noteField,
  openApp,
  openExport,
  openSettingsPage,
  showNoteField,
  showWeightField,
  test,
} from './fixtures.js';

// Integridade dos dados: registros malformados, duplicados e regras únicas entre as telas.

const formStatus = (page) => page.locator('form').getByText(/^(Novo registro|Alterações não salvas|Registro salvo)$/);
const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
// Botão de edição de um registro do histórico: o nome vem do conteúdo da linha,
// ex.: "Editar registro de Ontem 19 de dezembro: Dieta cumprida, …".
const editName = (iso) => {
  const month = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });
  return new RegExp(`^Editar registro de \\S+ ${Number(iso.slice(8))} de ${month}:`);
};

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
  await page.getByRole('button', { name: editName(last.date) }).click();
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await expect(noteField(page)).toHaveCount(0);
  await expect(await showNoteField(page)).toHaveValue('');
  await expect(await showWeightField(page)).toHaveValue('');
  await expect(page.getByLabel('O que você comeu')).toHaveValue('');

  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByText('Aderência às metas')).toBeVisible();
  await openHistory(page);
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  await expect(page.getByRole('grid')).toBeVisible();

  // Salvar o dia regrava o registro já com tipos seguros.
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await page.getByRole('button', { name: editName(last.date) }).click();
  await (await showNoteField(page)).fill('Agora sim');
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

test('dois registros no mesmo dia aparecem como um só, e salvar o dia exclui o antigo', async ({ page }) => {
  const entries = await mock.entries();
  const total = Object.keys(entries).length;
  const last = byDate(entries).at(-1);
  // Outra aba (ou o app antigo) criou um segundo registro para o mesmo dia, depois.
  const copy = {
    ...last,
    id: `${last.date}-1800000000000`,
    diet: !last.diet,
    updatedAt: `${last.date}T23:30:00.000Z`,
  };
  entries[copy.id] = copy;
  await putEntries(entries);
  const setupRequests = (await mock.log()).length;

  await openApp(page);
  await openHistory(page);
  await expect(page.getByText(`${total} dias registrados`)).toBeVisible();
  await expect(page.getByRole('button', { name: editName(last.date) })).toHaveCount(1);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('button', { name: 'Tudo', exact: true }).click();
  await expect(page.getByText(`${total} de ${total} registros`)).toBeVisible();
  expect(Object.keys(await mock.entries())).toHaveLength(total + 1); // carregar não exclui nada

  // O dia abre com o registro mais recente; ao salvar, a cópia antiga é excluída.
  await openHistory(page);
  await page.getByRole('button', { name: editName(last.date) }).click();
  await expect(page.getByRole('button', { name: 'Segui', exact: true })).toHaveAttribute(
    'aria-pressed',
    String(copy.diet),
  );
  await (await showNoteField(page)).fill('Revisado');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');

  const writes = (await mock.log()).slice(setupRequests).filter((line) => !line.startsWith('GET'));
  expect(writes).toEqual([`PUT /users/teste/entries/${copy.id}.json`, `DELETE /users/teste/entries/${last.id}.json`]);
  const sameDay = Object.values(await mock.entries()).filter((e) => e.date === last.date);
  expect(sameDay).toEqual([expect.objectContaining({ id: copy.id, diet: copy.diet, note: 'Revisado' })]);
});

test('importa um backup com dois registros no mesmo dia: fica o mais recente', async ({ page }) => {
  await openApp(page);
  const first = byDate(await mock.entries())[0];
  const date = `${Number(first.date.slice(0, 4)) - 1}${first.date.slice(4)}`; // um ano antes: dia novo
  const older = { id: `${date}-1600000000000`, date, diet: false, updatedAt: `${date}T10:00:00.000Z` };
  const newer = { id: `${date}-1600000999999`, date, diet: true, updatedAt: `${date}T21:00:00.000Z` };
  const backup = { app: 'diet-tracker', version: 1, entries: [older, newer] };

  await openSettingsPage(page, 'backup');
  await page.getByLabel(/^Importar backup/).setInputFiles({
    name: 'duplicado.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog).toHaveAccessibleDescription('1 registro');
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' }).getByRole('listitem').first()).toHaveText(
    '1 novo',
  );
  await expect(dialog).toContainText('1 registro repetido no mesmo dia ficou de fora');
  await dialog.getByRole('button', { name: 'Importar' }).click();
  await expect(dialog).toBeHidden();

  const imported = Object.values(await mock.entries()).filter((e) => e.date === date);
  expect(imported).toEqual([newer]);
});

test('o CSV exportado protege o texto livre que a planilha leria como fórmula', async ({ page }) => {
  const entries = await mock.entries();
  const last = byDate(entries).at(-1);
  Object.assign(last, {
    cheatMeal: true,
    cheatMealDesc: '=HYPERLINK("http://exemplo.test","clique")',
    note: '+55 11 99999-9999 (nutri)',
    weight: 81.5,
    exerciseMinutes: 40,
  });
  await putEntries(entries);

  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await openExport(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  const row = csv.split('\n').find((line) => line.startsWith(`"${last.date}"`));
  expect(row).toContain(`"'=HYPERLINK(""http://exemplo.test"",""clique"")"`);
  expect(row).toContain(`"81,5","'+55 11 99999-9999 (nutri)"`);
  expect(row).toContain(`"40",`); // números seguem sem apóstrofo
  expect(csv).not.toMatch(/(^|,)"[=+\-@]/m);
});

test('o relatório conta inteira a semana cortada pelo início do período', async ({ page }) => {
  const shift = (iso, n) => {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const weekOf = (iso) => shift(iso, -new Date(`${iso}T12:00:00Z`).getUTCDay());
  const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

  await openApp(page);
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
  // Um período que começa no meio de uma semana (7 dias, ou 30 se o de 7 começar num domingo).
  const range = weekOf(shift(today, -6)) === shift(today, -6) ? 30 : 7;
  const from = shift(today, -(range - 1));
  const sunday = weekOf(from);

  // Refeição livre no domingo, antes do período; e um registro no primeiro dia do período.
  const entries = await mock.entries();
  const onDate = (date) => Object.values(entries).find((e) => e.date === date) ?? (entries[date] = { id: date, date });
  Object.assign(onDate(sunday), { diet: false, cheatMeal: true, cheatMealDesc: 'Antes do período' });
  Object.assign(onDate(from), { diet: true, cheatMeal: false, cheatMealDesc: null });
  await putEntries(entries);

  // Esperado: semanas com registro no período, cada uma contada com todos os registros dela.
  const all = Object.values(entries);
  const weeks = [...new Set(all.filter((e) => e.date >= from && e.date <= today).map((e) => weekOf(e.date)))];
  const cheatsIn = (week) => all.filter((e) => e.cheatMeal && weekOf(e.date) === week).length;
  const ok = weeks.filter((week) => cheatsIn(week) <= 2).length;

  await page.reload();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('button', { name: `${range}d`, exact: true }).click();
  await expect(
    page.getByText(`${ok} de ${weeks.length} ${weeks.length === 1 ? 'semana' : 'semanas'} no limite`),
  ).toBeVisible();
  await expect(page.getByText('limite: 2 por semana')).toBeVisible();
  const first = page.getByRole('listitem').filter({ hasText: `${dayMonth(sunday)} – ${dayMonth(shift(sunday, 6))}` });
  // "N/2" na tela; o leitor de tela ouve "N de 2" (e ", acima do limite" quando passa dele).
  await expect(first.getByText(/^\d+\/ de \d+/)).toHaveText(
    new RegExp(`^${cheatsIn(sunday)}/ de 2(, acima do limite)?$`),
  );
  await expect(first).toContainText('Antes do período');
});

test('exercício com minutos e sem tipo aparece em todo lugar e salvar não perde os minutos', async ({ page }) => {
  const entries = await mock.entries();
  const yesterday = byDate(entries).at(-1);
  Object.assign(yesterday, { exercise: '', exerciseMinutes: 45, diet: true });
  await putEntries(entries);

  await openApp(page);
  await openHistory(page);
  const row = page.getByRole('listitem').filter({
    has: page.getByRole('button', { name: editName(yesterday.date) }),
  });
  await expect(row).toContainText('45 min');

  await row.getByRole('button', { name: /^Editar registro de/ }).click();
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await expect(page.getByRole('button', { name: 'Outro', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // exact: os dias da faixa da semana também citam "exercício 45 min" no nome.
  await expect(page.getByRole('button', { name: '45 min', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('form')).toContainText('Exercício · 45 min');

  // Muda outro campo e salva: os minutos continuam no registro.
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Registro atualizado' })).toBeVisible();
  expect((await mock.entries())[yesterday.id]).toMatchObject({ diet: false, exerciseMinutes: 45, exercise: null });
});

test('importar não move um registro para outro dia quando o id do arquivo é de outro dia', async ({ page }) => {
  await openApp(page);
  const before = await mock.entries();
  const sorted = byDate(before);
  const yesterday = sorted.at(-1);
  const date = `${Number(sorted[0].date.slice(0, 4)) - 1}${sorted[0].date.slice(4)}`; // dia sem registro
  // No arquivo, o id do registro de ontem aparece num dia antigo.
  const fromFile = { ...yesterday, date, diet: !yesterday.diet, updatedAt: `${date}T21:00:00.000Z` };
  const backup = { app: 'diet-tracker', version: 1, entries: [fromFile] };

  await openSettingsPage(page, 'backup');
  await page.getByLabel(/^Importar backup/).setInputFiles({
    name: 'ids-trocados.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog).toHaveAccessibleDescription('1 registro');
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' }).getByRole('listitem').first()).toHaveText(
    '1 novo',
  );
  const start = (await mock.log()).length;
  await dialog.getByRole('button', { name: 'Importar' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Backup importado' })).toBeVisible();

  const after = await mock.entries();
  expect(after[yesterday.id]).toEqual(yesterday); // ontem continua igual, no mesmo dia
  expect(after[date]).toEqual({ ...fromFile, id: date }); // o novo dia usa a data como id
  expect(Object.keys(after)).toHaveLength(Object.keys(before).length + 1);
  expect((await mock.log()).slice(start).filter((line) => !line.startsWith('GET'))).toEqual([
    `PUT /users/teste/entries/${date}.json`,
  ]);
});
