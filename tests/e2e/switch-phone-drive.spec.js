import { drive, expect, seedPrivate, section, status, storedDrivePrefs, test } from './drive-helpers.js';
import { openApp, openSettingsPage } from './fixtures.js';
import { addDays, seedPhotos, storedPhotos } from './photos-helpers.js';

// "Os dados não somem" no build com o backup no Google Drive ligado: a linha "Fotos e registro
// privado" do painel "Seus dados" e a troca de celular quando as fotos já estão no Drive.
// O vigia de rede de drive-helpers.js confere, em todo teste, que elas só vão para o Drive.

const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const panel = (page) => page.locator('[data-safety]');
const device = (page) => panel(page).locator('[data-safety-row="device"]');
const place = (page) => device(page).locator('[data-safety-place]');
const detail = (page) => device(page).locator('[data-safety-detail]');
const menuRow = (page) => page.locator('[data-settings-row="backup"]');
const sheet = (page) => page.getByRole('dialog', { name: 'Trocar de celular' });
const prepare = (page) => sheet(page).locator('[data-prepare-switch]');
const item = (page, id) => sheet(page).locator(`[data-prep-item="${id}"]`);
const verdict = (page) => sheet(page).locator('[data-prep-verdict]');
const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Um aparelho com duas fotos e um dia marcado no registro privado, na página Backup e fotos.
async function deviceWithData(page) {
  const today = todaySP();
  await seedPrivate(page, [addDays(today, -1)]);
  await openApp(page);
  await seedPhotos(page, [
    { date: today, pose: 'front' },
    { date: addDays(today, -1), pose: 'side' },
  ]);
  await openSettingsPage(page, 'backup');
  await expect(panel(page)).toBeVisible();
}
// Da página de volta para o menu de Ajustes.
const backToMenu = async (page) => {
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(menuRow(page)).toBeVisible();
};
const openSheet = async (page) => {
  await panel(page).locator('[data-switch-phone]').click();
  await expect(sheet(page)).toBeVisible();
};
// O Google deixa de aceitar o token: a próxima rodada pede um toque para reconectar.
async function loseToken(page) {
  await drive.expireTokens();
  await section(page).locator('[data-drive-sync]').click();
  await expect(status(page)).toHaveText('Toque para reconectar');
}

test('fotos sem cópia: "Conectar o Drive" resolve, e a troca de celular não pede arquivo', async ({ page }) => {
  await deviceWithData(page);
  await expect(place(page)).toHaveText('Só neste aparelho: sem cópia');
  await expect(device(page)).toHaveAttribute('data-tone', 'warn');
  await expect(device(page).getByRole('button')).toHaveText(['Fazer backup agora', 'Conectar o Drive']);
  // Os dois botões cabem numa tela de 320 px.
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 390, height: 664 });
  expect(await drive.log()).toEqual([]);

  await device(page).getByRole('button', { name: 'Conectar o Drive' }).click();
  await expect(place(page)).toHaveText('No Google Drive, atualizado agora');
  await expect(detail(page)).toHaveText('Lá agora: 2 fotos e o registro privado');
  await expect(device(page)).toHaveAttribute('data-tone', 'good');
  await expect(device(page).getByRole('button')).toHaveCount(0);
  // É o mesmo backup da seção logo abaixo.
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  expect((await drive.photoNames()).length).toBe(2);
  expect(await storedDrivePrefs(page)).toMatchObject({ connected: true });

  // A troca de celular: as fotos já estão no Drive, e nenhum arquivo é gerado.
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await openSheet(page);
  await expect(sheet(page).locator('[data-new-phone-steps] > li').nth(2)).toContainText(
    'Ajustes, Backup e fotos, Conectar ao Google Drive',
  );
  await prepare(page).click();
  await expect(item(page, 'cloud')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'device')).toContainText(
    'No seu Google Drive: 2 fotos e o registro privado. Não precisa de arquivo',
  );
  await expect(verdict(page)).toHaveText('Pronto. Pode trocar de celular.');
  expect(downloads).toBe(0);
  await sheet(page).getByRole('button', { name: 'Fechar' }).click();

  await backToMenu(page);
  await expect(menuRow(page)).toHaveAccessibleDescription('Na nuvem e no seu Google Drive');
  await expect(menuRow(page)).toHaveAttribute('data-tone', 'calm');
});

test('a tela do Google recusada: o painel explica e nada muda', async ({ page }) => {
  await deviceWithData(page);
  await drive.set({ consent: 'deny' });
  await device(page).getByRole('button', { name: 'Conectar o Drive' }).click();
  await expect(page.locator('[data-safety-error]')).toHaveText(
    'Sem a permissão do Google Drive não dá para fazer o backup.',
  );
  await expect(place(page)).toHaveText('Só neste aparelho: sem cópia');
  expect(await storedDrivePrefs(page)).toBeNull();
  expect(await drive.log()).toEqual([]);
});

test('Drive pedindo para reconectar: a linha avisa, "Reconectar" resolve e a troca reconecta sozinha', async ({
  page,
}) => {
  await deviceWithData(page);
  await device(page).getByRole('button', { name: 'Conectar o Drive' }).click();
  await expect(place(page)).toHaveText('No Google Drive, atualizado agora');

  await loseToken(page);
  await expect(place(page)).toHaveText('Google Drive desconectado');
  await expect(detail(page)).toHaveText('Reconecte para a cópia continuar');
  await expect(device(page)).toHaveAttribute('data-tone', 'warn');
  await backToMenu(page);
  await expect(menuRow(page)).toHaveAccessibleDescription('Reconecte o Google Drive');
  await expect(menuRow(page)).toHaveAttribute('data-tone', 'warn');
  await menuRow(page).click();

  await device(page).getByRole('button', { name: 'Reconectar' }).click();
  await expect(place(page)).toHaveText(/^No Google Drive, atualizado/);
  await expect(device(page)).toHaveAttribute('data-tone', 'good');

  // De novo sem token: "Preparar a troca" pede a rodada (com a tela do Google, se for preciso) e
  // só gera arquivo se ela não resolver.
  await loseToken(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await openSheet(page);
  await prepare(page).click();
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'device')).toContainText('No seu Google Drive: 2 fotos e o registro privado');
  await expect(verdict(page)).toHaveText('Pronto. Pode trocar de celular.');
  expect(downloads).toBe(0);
});

test('Drive cheio: a linha fica em erro, e a troca de celular guarda tudo num arquivo', async ({ page }) => {
  await deviceWithData(page);
  await drive.set({ quotaFull: true });
  await device(page).getByRole('button', { name: 'Conectar o Drive' }).click();
  await expect(place(page)).toHaveText('A cópia no Google Drive parou');
  await expect(detail(page)).toHaveText('Seu Google Drive está cheio. Libere espaço lá e toque em Sincronizar agora.');
  await expect(device(page)).toHaveAttribute('data-tone', 'error');
  await expect(device(page).getByRole('button')).toHaveText(['Sincronizar agora']);

  // O Drive não conta como cópia: a troca gera o backup completo.
  await openSheet(page);
  const [download] = await Promise.all([page.waitForEvent('download'), prepare(page).click()]);
  expect(download.suggestedFilename()).toContain('diet-tracker-backup');
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'device')).toContainText(/No backup completo que você guardou agora: 2 fotos/);
  await expect(verdict(page)).toHaveText('Pronto. Leve o arquivo do backup para o celular novo.');
  await sheet(page).getByRole('button', { name: 'Fechar' }).click();
  expect(await drive.files()).toEqual([]);
  expect(Object.keys(await storedPhotos(page)).length).toBe(2);

  // Com espaço de novo, "Sincronizar agora" termina o trabalho.
  await drive.set({ quotaFull: false });
  await device(page).getByRole('button', { name: 'Sincronizar agora' }).click();
  await expect(place(page)).toHaveText(/^No Google Drive, atualizado/);
  await expect(device(page)).toHaveAttribute('data-tone', 'good');
  expect((await drive.photoNames()).length).toBe(2);
});

// Como no celular novo depois do backup automático do Android: o que o app lembra (localStorage)
// volta, as fotos (IndexedDB) não.
const losePhotos = (page) =>
  page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('diet-photos');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const names = [...db.objectStoreNames];
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(names, 'readwrite');
      for (const name of names) transaction.objectStore(name).clear();
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  });
const photoMark = (page) => page.evaluate(() => localStorage.getItem('diet-photos-here'));

test('fotos que não vieram, com o Drive ligado: o app não avisa, e reconectar traz as fotos', async ({ page }) => {
  await deviceWithData(page);
  await device(page).getByRole('button', { name: 'Conectar o Drive' }).click();
  await expect(place(page)).toHaveText('No Google Drive, atualizado agora');
  await expect.poll(() => photoMark(page)).toBe('2');

  await losePhotos(page);
  await page.reload();
  await openSettingsPage(page, 'backup');
  await expect(place(page)).toHaveText('Google Drive desconectado');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await photoMark(page)).toBe('2'); // a lembrança espera o Drive

  await device(page).getByRole('button', { name: 'Reconectar' }).click();
  await expect(place(page)).toHaveText(/^No Google Drive, atualizado/);
  await expect.poll(async () => Object.keys(await storedPhotos(page)).length).toBe(2);
  expect(await photoMark(page)).toBe('2');
});
