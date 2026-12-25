import { readFile } from 'node:fs/promises';
import { editHistory, expect, MOCK, mock, openApp, test } from './fixtures.js';

// Nó do usuário de teste no Firebase falso (registros e ajustes).
const userNode = async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste;
const writes = async () => (await mock.log()).filter((line) => !line.startsWith('GET'));
const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Os avisos são anunciados por uma região role="status"; em Ajustes, os seletores numéricos (<output>) também são.
const toast = (page, text) => page.getByRole('status').filter({ hasText: text });

async function openSettings(page) {
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible();
}

async function openHistory(page) {
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Histórico' })).toBeVisible();
}

// Mesmo formato do aviso de exclusão: "19/12".
const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fullDate = (iso) => `${dayMonth(iso)}/${iso.slice(0, 4)}`;

test('a meta de refeições livres muda o relatório e fica salva na nuvem', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  // Sem ajustes salvos, vale o limite de sempre.
  await expect(page.getByText('limite: 2 por semana')).toBeVisible();
  expect((await userNode()).settings).toBeUndefined();

  await openSettings(page);
  const stepper = page.getByRole('group', { name: 'Refeições livres por semana' });
  await expect(stepper.locator('output')).toHaveText('2');
  const plus = page.getByRole('button', { name: 'Aumentar refeições livres por semana' });
  await plus.click();
  await plus.click();
  await expect(stepper.locator('output')).toHaveText('4');

  await expect.poll(async () => (await userNode()).settings?.cheatLimitPerWeek).toBe(4);
  // Só o campo alterado vai para a nuvem.
  expect((await userNode()).settings).toEqual({ cheatLimitPerWeek: 4, updatedAt: expect.any(String) });
  expect(new Set(await writes())).toEqual(new Set(['PATCH /users/teste/settings.json']));

  // "Voltar" leva de volta ao relatório, já com o novo limite.
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(page.getByText('limite: 4 por semana')).toBeVisible();
  // Com o limite de 4, todas as semanas do seed ficam dentro dele ("N de N semanas no limite").
  await expect(page.getByText(/^(\d+) de \1 semanas? no limite$/)).toBeVisible();

  // Sem a cópia local (outro aparelho), o ajuste vem da nuvem.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByText('limite: 4 por semana')).toBeVisible();
});

test('mudar uma meta não desfaz a outra, alterada em outro aparelho (também offline)', async ({ page }) => {
  // Outro aparelho grava direto na nuvem, depois que este já carregou os ajustes.
  const otherDevice = (settings) =>
    fetch(`${MOCK}/users/teste/settings.json`, { method: 'PUT', body: JSON.stringify(settings) });
  await openApp(page);
  await openSettings(page);
  await otherDevice({ cheatLimitPerWeek: 2, exerciseDaysPerWeek: 5 });

  const cheat = page.getByRole('group', { name: 'Refeições livres por semana' }).locator('output');
  const moreCheats = page.getByRole('button', { name: 'Aumentar refeições livres por semana' });
  await moreCheats.click();
  await expect.poll(async () => (await userNode()).settings?.cheatLimitPerWeek).toBe(3);
  expect((await userNode()).settings.exerciseDaysPerWeek).toBe(5);

  // Sem conexão, a alteração fica pendente; o outro aparelho muda a meta de exercício de novo.
  await mock.offline(true);
  await moreCheats.click();
  await expect(cheat).toHaveText('4');
  await expect(page.getByRole('button', { name: 'Envio pendente. Sincronizar agora' })).toBeVisible();
  await mock.offline(false);
  await otherDevice({ cheatLimitPerWeek: 3, exerciseDaysPerWeek: 6 });
  const before = (await mock.log()).length;

  await page.getByRole('button', { name: 'Envio pendente. Sincronizar agora' }).click();
  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();
  expect((await userNode()).settings).toMatchObject({ cheatLimitPerWeek: 4, exerciseDaysPerWeek: 6 });
  expect((await mock.log()).slice(before).filter((line) => line.includes('settings'))).toEqual([
    'PATCH /users/teste/settings.json',
    'GET /users/teste/settings.json',
  ]);
  // A tela também passa a mostrar a meta que veio do outro aparelho.
  await expect(cheat).toHaveText('4');
  await expect(page.getByRole('group', { name: 'Dias de exercício por semana' }).locator('output')).toHaveText('6');
});

test('a meta de dias de exercício aparece na faixa da semana', async ({ page }) => {
  await openApp(page);
  await expect(page.getByText('Exercício na semana')).toHaveCount(0);

  await openSettings(page);
  await expect(page.getByRole('group', { name: 'Dias de exercício por semana' }).locator('output')).toHaveText('0');
  const plus = page.getByRole('button', { name: 'Aumentar dias de exercício por semana' });
  for (let i = 0; i < 3; i++) await plus.click();
  await expect.poll(async () => (await userNode()).settings?.exerciseDaysPerWeek).toBe(3);

  // Dias com exercício na semana de hoje (domingo a sábado), pelos dados do mock.
  const week = await page.evaluate(() => {
    const pad = (n) => String(n).padStart(2, '0');
    const d = new Date();
    d.setDate(d.getDate() - d.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 12);
      return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    });
  });
  const done = Object.values(await mock.entries()).filter((e) => week.includes(e.date) && e.exerciseMinutes > 0);

  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await expect(page.getByText('Exercício na semana')).toContainText(`${done.length} de 3 dias`);
});

test('exporta o backup em JSON com registros e ajustes', async ({ page }) => {
  await openApp(page);
  await openSettings(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Exportar backup \(JSON\)/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^diet-tracker-backup-\d{4}-\d{2}-\d{2}\.json$/);

  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  const entries = await mock.entries();
  expect(backup).toMatchObject({
    app: 'diet-tracker',
    version: 1,
    settings: { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 0 },
  });
  expect(Number.isNaN(Date.parse(backup.exportedAt))).toBe(false);
  expect(Object.fromEntries(backup.entries.map((e) => [e.id, e]))).toEqual(entries);
  await expect(toast(page, 'Backup exportado')).toContainText(`${Object.keys(entries).length} registros`);
});

test('importa um backup: novos e alterados entram, nada é excluído', async ({ page }) => {
  await openApp(page);
  const before = await mock.entries();
  const [oldest, second] = byDate(before);
  const changed = { ...oldest, diet: !oldest.diet, cheatMeal: true, cheatMealDesc: 'Do backup' };
  const created = [addDays(oldest.date, -10), addDays(oldest.date, -9)].map((date, i) => ({
    id: `${date}-1600000000000`,
    date,
    diet: true,
    exercise: 'Caminhada',
    exerciseMinutes: 30,
    sleepCategory: '6-8h',
    sleepOk: true,
    cheatMeal: false,
    cheatMealDesc: null,
    studied: i === 0,
    studyHours: i === 0 ? '<2h' : null,
    updatedAt: `${date}T21:00:00.000Z`,
  }));
  const backup = {
    app: 'diet-tracker',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries: [changed, second, ...created],
    settings: { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 0 },
  };

  await openSettings(page);
  await page.getByLabel(/^Importar backup/).setInputFiles({
    name: 'meu-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });

  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog).toBeVisible();
  const exportedOn = await page.evaluate((iso) => new Date(iso).toLocaleDateString('pt-BR'), backup.exportedAt);
  await expect(dialog).toHaveAccessibleDescription(`4 registros · exportado em ${exportedOn}`);
  await expect(dialog).toContainText('meu-backup.json');
  // Os quadros usam os mesmos termos do aviso final.
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' }).getByRole('listitem')).toHaveText([
    '2 novos',
    '1 atualizado',
    '1 sem mudança',
  ]);
  await expect(dialog.getByRole('button', { name: 'Importar' })).toBeFocused();
  // As metas do backup só são aplicadas se a pessoa pedir.
  await dialog.getByRole('switch', { name: 'Usar também as metas do backup' }).click();
  await dialog.getByRole('button', { name: 'Importar' }).click();

  await expect(dialog).toBeHidden();
  await expect(toast(page, 'Backup importado')).toHaveText('Backup importado: 2 novos, 1 atualizado');

  const after = await mock.entries();
  expect(Object.keys(after)).toHaveLength(Object.keys(before).length + 2);
  expect(after[oldest.id]).toEqual(changed);
  expect(after[second.id]).toEqual(second);
  for (const entry of created) expect(after[entry.id]).toEqual(entry);
  for (const id of Object.keys(before)) expect(after[id]).toBeDefined();
  // Grava só o necessário, registro a registro, sem nenhuma exclusão.
  expect((await writes()).sort()).toEqual(
    [
      ...[oldest.id, ...created.map((e) => e.id)].map((id) => `PUT /users/teste/entries/${id}.json`),
      'PATCH /users/teste/settings.json',
    ].sort(),
  );
  expect((await userNode()).settings.cheatLimitPerWeek).toBe(3);

  // O histórico já mostra os registros importados.
  await page.getByRole('button', { name: 'Voltar' }).click();
  await openHistory(page);
  await expect(page.getByText(`${Object.keys(before).length + 2} dias registrados`)).toBeVisible();
});

test('rejeita arquivo inválido e o diálogo fecha com Esc sem gravar nada', async ({ page }) => {
  await openApp(page);
  await openSettings(page);
  const input = page.getByLabel(/^Importar backup/);

  await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"outro"}') });
  await expect(page.getByRole('alert')).toContainText('Este arquivo não é um backup do Áureo.');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nada') });
  await expect(page.getByRole('alert')).toContainText('O arquivo não é um JSON válido.');

  const entries = byDate(await mock.entries()).slice(0, 2);
  const backup = { app: 'diet-tracker', version: 1, entries };
  await input.setInputFiles({
    name: 'ok.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(page.getByRole('alert')).toHaveCount(0);
  // Backup sem data de exportação: a descrição traz só o total; os quadros, o resto.
  await expect(dialog).toHaveAccessibleDescription('2 registros');
  await expect(dialog.getByRole('listitem')).toHaveText(['0 novos', '0 atualizados', '2 sem mudança']);
  // Nada a gravar: o botão principal fica desativado e o foco começa no próprio diálogo.
  await expect(dialog.getByRole('button', { name: 'Nada a importar' })).toBeDisabled();

  // O foco fica preso no diálogo.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await writes()).toEqual([]);
});

test('exclui e desfaz: o registro volta igual, com o mesmo id', async ({ page }) => {
  await openApp(page);
  const before = await mock.entries();
  const total = Object.keys(before).length;
  const latest = byDate(before).at(-1);
  await openHistory(page);

  await editHistory(page);
  await page
    .getByRole('button', { name: /^Excluir registro de/ })
    .first()
    .click();
  const deleted = toast(page, 'excluído');
  await expect(deleted).toHaveText(`Registro de ${dayMonth(latest.date)} excluído. Desfazer disponível`);
  await expect(page.getByText(`${total - 1} dias registrados`)).toBeVisible();
  await expect.poll(async () => (await mock.entries())[latest.id]).toBeUndefined();

  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(toast(page, 'Registro restaurado')).toBeVisible();
  // O foco volta para o registro restaurado, em vez de cair no <body>.
  await expect(page.getByRole('button', { name: `Excluir registro de ${fullDate(latest.date)}` })).toBeFocused();
  await expect(page.getByText(`${total} dias registrados`)).toBeVisible();
  await expect.poll(async () => (await mock.entries())[latest.id]).toEqual(latest);
  expect(await mock.entries()).toEqual(before);
  expect(await writes()).toEqual([
    `DELETE /users/teste/entries/${latest.id}.json`,
    `PUT /users/teste/entries/${latest.id}.json`,
  ]);
});

test('exclui sem desfazer: o aviso some e o registro não volta', async ({ page }) => {
  await openApp(page);
  const before = await mock.entries();
  const total = Object.keys(before).length;
  const latest = byDate(before).at(-1);
  await openHistory(page);

  await editHistory(page);
  await page
    .getByRole('button', { name: /^Excluir registro de/ })
    .first()
    .click();
  const undo = page.getByRole('button', { name: 'Desfazer' });
  await expect(undo).toBeVisible();
  // O aviso com "Desfazer" fica cerca de 9 segundos.
  await expect(undo).toBeHidden({ timeout: 14_000 });

  expect((await mock.entries())[latest.id]).toBeUndefined();
  expect(Object.keys(await mock.entries())).toHaveLength(total - 1);
  await page.reload();
  await openHistory(page);
  await expect(page.getByText(`${total - 1} dias registrados`)).toBeVisible();
});

test('duas exclusões seguidas: desfazer restaura só a última', async ({ page }) => {
  await openApp(page);
  const before = await mock.entries();
  const total = Object.keys(before).length;
  const [second, first] = byDate(before).slice(-2);
  await openHistory(page);

  await editHistory(page);
  const deleteButtons = page.getByRole('button', { name: /^Excluir registro de/ });
  await deleteButtons.first().click();
  await deleteButtons.first().click();
  await expect(page.getByText(`${total - 2} dias registrados`)).toBeVisible();
  await expect(toast(page, 'excluído')).toContainText(`Registro de ${dayMonth(second.date)} excluído`);

  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(toast(page, 'Registro restaurado')).toBeVisible();
  await expect(page.getByText(`${total - 1} dias registrados`)).toBeVisible();
  await expect.poll(async () => (await mock.entries())[second.id]).toEqual(second);
  expect((await mock.entries())[first.id]).toBeUndefined();
});

test('sem conexão, excluir e desfazer deixa a nuvem como estava', async ({ page }) => {
  await openApp(page);
  const before = await mock.entries();
  const latest = byDate(before).at(-1);
  await openHistory(page);

  await mock.offline(true);
  await editHistory(page);
  await page
    .getByRole('button', { name: /^Excluir registro de/ })
    .first()
    .click();
  await expect(toast(page, 'excluído')).toContainText('Sem conexão');
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(toast(page, 'restaurado no aparelho')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Envio pendente. Sincronizar agora' })).toBeVisible();

  await mock.offline(false);
  await page.getByRole('button', { name: /Sincronizar agora/ }).click();
  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();
  expect(await mock.entries()).toEqual(before);
  // Na fila, a restauração substituiu a exclusão: só um PUT chega à nuvem.
  expect(await writes()).toEqual([`PUT /users/teste/entries/${latest.id}.json`]);
});
