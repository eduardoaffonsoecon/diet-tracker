import { DRIVE_PATH, GSI_PATH, GSI_TOKEN_PATH } from './drive-constants.js';
import { MOCK, expect, openApp, openSettingsPage, test } from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Sem ID de cliente do Google (o build de sempre), o backup no Drive não existe: o app funciona
// como antes, nada fala com o Google (nem com o Drive e o Google Identity Services falsos) e os
// Ajustes só contam o que falta configurar.

const googleRequests = (page) => {
  const seen = [];
  page.on('request', (request) => {
    const url = request.url();
    if ([DRIVE_PATH, GSI_PATH, GSI_TOKEN_PATH].some((path) => url.startsWith(`${MOCK}${path}`))) seen.push(url);
    if (/googleapis\.com|accounts\.google\.com/.test(url)) seen.push(url);
  });
  return seen;
};

test('sem ID de cliente: Ajustes explica o que falta, e nada fala com o Google', async ({ page }) => {
  const requests = googleRequests(page);
  await openApp(page);
  await openSettingsPage(page, 'backup');

  const card = page.locator('[data-drive-off]');
  await expect(card).toContainText('Backup automático desligado');
  await expect(card).toContainText('Falta configurar o projeto no Google Cloud e pôr o ID de cliente no app');
  await expect(card).toContainText('nada é enviado ao Google');
  await expect(card.getByRole('link', { name: /Ver o passo a passo/ })).toHaveAttribute(
    'href',
    /github\.com\/.+#backup-no-google-drive/,
  );
  // Nada de conectar, situação ou linha do backup na seção das fotos.
  await expect(page.locator('[data-drive-backup], [data-drive-status], [data-photos-drive-hint]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Conectar ao Google Drive/ })).toHaveCount(0);
  // Os textos continuam dizendo onde os dados ficam de verdade.
  await expect(
    page.getByText('As fotos ficam só neste aparelho e se perdem sem backup.', { exact: true }),
  ).toBeVisible();

  expect(requests).toEqual([]);
  expect(await page.evaluate(() => typeof window.google)).toBe('undefined');
  expect(await page.evaluate(() => localStorage.getItem('diet-drive'))).toBeNull();
  expect(await (await fetch(`${MOCK}/__drive`)).json()).toMatchObject({ files: [], log: [], tokenRequests: [] });
});

test('sem ID de cliente: um aparelho que tinha o backup ligado volta a dizer que os dados ficam só nele', async ({
  page,
}) => {
  const requests = googleRequests(page);
  await page.addInitScript(() => {
    localStorage.setItem('diet-drive', JSON.stringify({ connected: true, lastSyncAt: '2026-12-20T10:00:00.000Z' }));
  });
  await openApp(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('diet-drive'))).toBeNull();
  await expect(page.locator('[data-photos-card]')).toContainText('Ficam neste aparelho.');
  await openSettingsPage(page, 'backup');
  await expect(page.locator('[data-drive-off]')).toBeVisible();
  await expect(
    page.getByText('As fotos ficam só neste aparelho e se perdem sem backup.', { exact: true }),
  ).toBeVisible();
  expect(requests).toEqual([]);
});

test('sem ID de cliente: o app Android não é chamado para autorizar o Drive', async ({ page }) => {
  const requests = googleRequests(page);
  await fakeAndroid(page);
  await openApp(page);
  await openSettingsPage(page, 'backup');
  await expect(page.locator('[data-drive-off]')).toBeVisible();
  const { calls, driveCalls } = await nativeState(page);
  expect(driveCalls).toEqual([]);
  expect(calls.filter((call) => /drive/i.test(call))).toEqual([]);
  expect(requests).toEqual([]);
});
