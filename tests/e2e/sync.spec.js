import { editHistory, expect, mock, openApp, test } from './fixtures.js';

// Sincronização: fila de envios, recargas no meio do caminho e respostas do servidor.

const writes = async () => (await mock.log()).filter((line) => !line.startsWith('GET'));
const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fullDate = (iso) => `${dayMonth(iso)}/${iso.slice(0, 4)}`;
// Botão de edição de um registro do histórico: o nome vem do conteúdo da linha,
// ex.: "Editar registro de Ontem 19 de dezembro: Dieta cumprida, …".
const editName = (iso) => {
  const month = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });
  return new RegExp(`^Editar registro de \\S+ ${Number(iso.slice(8))} de ${month}:`);
};
const pendingQueue = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('diet-pending') ?? '{}'));

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

test('recarregar com o envio em andamento não perde a alteração', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await mock.hold(true);
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('button', { name: 'Salvando…' })).toBeVisible();

  // Com o PUT ainda em andamento, a alteração já está na fila do aparelho.
  const pending = await page.evaluate(() => JSON.parse(localStorage.getItem('diet-pending') ?? '{}'));
  expect(Object.values(pending).map((op) => [op.type, op.entry.date, op.entry.diet])).toEqual([
    ['upsert', today, false],
  ]);

  // "Atualizar" no aviso de nova versão (ou o sistema fechando o app) recarrega a página no meio do envio.
  await page.reload();
  await expect.poll(async () => (await writes()).length).toBe(2); // a nova sessão reenvia a fila
  await mock.hold(false);

  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();
  expect(Object.values(await mock.entries()).find((e) => e.date === today)).toMatchObject({ diet: false });
  expect(await page.evaluate(() => localStorage.getItem('diet-pending'))).toBe('{}');
});

test('o servidor recusa a gravação: aviso de erro e nada fica preso na fila', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await mock.reject(400, `/entries/${today}`);

  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    `Não foi possível salvar o registro de ${dayMonth(today)}: o servidor recusou os dados`,
  );
  // A tela volta a mostrar o que está na nuvem, e a fila não guarda o envio recusado.
  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();
  await expect(page.locator('form').getByText('Novo registro')).toBeVisible();
  expect(await pendingQueue(page)).toEqual({});
  expect(Object.values(await mock.entries()).some((e) => e.date === today)).toBe(false);

  // Quando o servidor volta a aceitar, salvar funciona normalmente.
  await mock.reject(null);
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
});

test('na fila, um envio recusado não impede os seguintes', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const yesterday = byDate(await mock.entries()).at(-1);

  // Sem conexão: salva hoje e exclui ontem; os dois ficam na fila.
  await mock.offline(true);
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Sem conexão');
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await editHistory(page);
  await page.getByRole('button', { name: `Excluir registro de ${fullDate(yesterday.date)}` }).click();
  await expect(page.getByRole('button', { name: /2 envios pendentes/ })).toBeVisible();

  // A conexão volta, mas o servidor recusa o registro de hoje (o primeiro da fila).
  await mock.offline(false);
  await mock.reject(400, `/entries/${today}`);
  await page.getByRole('button', { name: /Sincronizar agora/ }).click();
  await expect(page.getByRole('alert')).toContainText(`Não foi possível salvar o registro de ${dayMonth(today)}`);
  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();

  expect(await writes()).toEqual([
    `PUT /users/teste/entries/${today}.json`,
    `DELETE /users/teste/entries/${yesterday.id}.json`,
  ]);
  expect((await mock.entries())[yesterday.id]).toBeUndefined();
  expect(await pendingQueue(page)).toEqual({});
});

test('excluir um dia enquanto outro está sendo salvo não traz o excluído de volta', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const entries = await mock.entries();
  const total = Object.keys(entries).length;
  const yesterday = byDate(entries).at(-1);

  // O envio de hoje fica em andamento enquanto a pessoa exclui ontem pelo histórico.
  await mock.hold(true);
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('button', { name: 'Salvando…' })).toBeVisible();
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await editHistory(page);
  await page.getByRole('button', { name: `Excluir registro de ${fullDate(yesterday.date)}` }).click();
  await expect(page.getByText(`${total - 1} dias registrados`)).toBeVisible();

  await mock.hold(false);
  await expect(page.getByRole('status').filter({ hasText: 'Registro salvo' })).toBeVisible();
  await expect(page.getByText(`${total} dias registrados`)).toBeVisible(); // hoje entrou, ontem saiu
  await expect(page.getByRole('button', { name: editName(yesterday.date) })).toHaveCount(0);
  await expect(page.getByRole('button', { name: editName(today) })).toBeVisible();
  const after = await mock.entries();
  expect(after[yesterday.id]).toBeUndefined();
  expect(after[today]).toMatchObject({ diet: false });
});
