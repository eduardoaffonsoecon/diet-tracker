import { MOCK, expect, openApp, test } from './fixtures.js';

// Registros que somem da nuvem (lib/storage.js): continuam no aparelho até a pessoa decidir.

const ENTRIES = `${MOCK}/users/teste/entries.json`;
const cloud = async () => Object.keys((await (await fetch(ENTRIES)).json()) ?? {}).length;
const banner = (page) => page.locator('[data-held-banner]');

async function wipeAndReopen(page) {
  await openApp(page);
  const total = await cloud();
  expect(total).toBeGreaterThan(5);
  await fetch(ENTRIES, { method: 'DELETE' });
  await page.reload();
  await expect(banner(page)).toContainText(`${total} registros sumiram da nuvem`);
  return total;
}

test('banco apagado: o app avisa, mantém os registros e os envia de novo', async ({ page }) => {
  const total = await wipeAndReopen(page);
  expect(await cloud()).toBe(0);
  await page.getByRole('button', { name: 'Histórico' }).click();
  await expect(page.getByText('Nenhum registro ainda')).toHaveCount(0);
  await banner(page).getByRole('button', { name: 'Enviar de novo' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Registros de volta na nuvem' })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  expect(await cloud()).toBe(total);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Histórico' })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});

test('exclusão de propósito: confirma e tira os registros deste aparelho também', async ({ page }) => {
  await wipeAndReopen(page);
  await banner(page).getByRole('button', { name: 'Fui eu que excluí' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('só um backup os traz de volta');
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(banner(page)).toBeVisible();
  await banner(page).getByRole('button', { name: 'Fui eu que excluí' }).click();
  await dialog.getByRole('button', { name: 'Excluir daqui também' }).click();
  await expect(banner(page)).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Histórico' }).click();
  await expect(page.getByText('Nenhum registro ainda')).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});
