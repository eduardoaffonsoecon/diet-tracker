import { expect, mock, openApp, test } from './fixtures.js';

// Sincronização: fila de envios, recargas no meio do caminho e respostas do servidor.

const writes = async () => (await mock.log()).filter((line) => !line.startsWith('GET'));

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
