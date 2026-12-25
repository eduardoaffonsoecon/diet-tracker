import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { devices } from '@playwright/test';
import { openBackupFile } from '../../src/lib/full-backup.js';
import { bytesSource, openZip, zipSync } from '../../src/lib/zip.js';
import {
  MOCK,
  noteField,
  openApp,
  openExport,
  openOtherExports,
  openSettingsPage,
  reloadSettled,
  showNoteField,
  showWeightField,
} from './fixtures.js';
import { fakeAndroid } from './native-fake.js';
import {
  addDays,
  assertNoPhotoData,
  test as base,
  expect,
  fakeNativeFiles,
  longDate,
  makeJpeg,
  mock,
  nativeFiles,
  seedPhotos,
  storedPhotos,
  todayIn,
} from './photos-helpers.js';

// Backup completo: um .zip com os registros, os passos, as metas, o registro privado e as fotos
// (Ajustes > Backup e fotos), a restauração dele num aparelho limpo e o lembrete de backup no Registrar.
//
// Em todos os testes, a fixture `network` (photos-helpers.js) confere que nenhuma requisição levou
// dados de foto, e a fixture `privateWatch`, daqui, confere o mesmo para o registro privado: o
// backup é um arquivo local, que só sai do aparelho quando a pessoa o baixa ou compartilha.

const LOG_KEY = 'diet-private-log';
const PREFS_KEY = 'diet-private-prefs';
const REMINDER_KEY = 'diet-backup-reminder';
// Nome que não aparece em nenhum outro lugar do app: qualquer vazamento dele é fácil de achar.
const LABEL = 'Zarabatana';
const LEAK = new RegExp(`${LABEL}|privad|private`, 'i');
const DAY = 24 * 60 * 60 * 1000;

// Guarda o que cada requisição da página leva (endereço e corpo).
function watchPrivate(page) {
  const seen = [];
  page.on('request', (request) => {
    seen.push(`${request.method()} ${decodeURIComponent(request.url())}\n${request.postData() ?? ''}`);
  });
  return seen;
}

// Nenhuma requisição, e nada no banco (falso), fala do registro privado.
async function assertNoPrivateData(seen) {
  for (const text of seen) expect(text, text.split('\n')[0]).not.toMatch(LEAK);
  expect(await (await fetch(`${MOCK}/__db`)).text()).not.toMatch(LEAK);
  expect((await mock.log()).join('\n')).not.toMatch(LEAK);
}

const test = base.extend({
  privateWatch: [
    async ({ page }, use) => {
      const seen = watchPrivate(page);
      await use(seen);
      await assertNoPrivateData(seen);
    },
    { auto: true },
  ],
});

const stamp = (daysAgo, now = Date.now()) => new Date(now - daysAgo * DAY).toISOString();
// Um registro por data, como o app guarda: { data: { on, at } }.
const records = (dates, at) => Object.fromEntries(dates.map((date) => [date, { on: true, at }]));

// Grava o registro privado no aparelho antes de o app abrir (uma vez só: ao recarregar a página,
// vale o que o app gravou).
const seedPrivate = (page, days, { labelAt = null } = {}) =>
  page.addInitScript(
    ([logKey, prefsKey, log, prefs]) => {
      if (sessionStorage.getItem('e2e-backup-seeded')) return;
      sessionStorage.setItem('e2e-backup-seeded', '1');
      localStorage.setItem(logKey, log);
      localStorage.setItem(prefsKey, prefs);
    },
    [
      LOG_KEY,
      PREFS_KEY,
      JSON.stringify({ v: 2, days }),
      JSON.stringify({
        enabled: true,
        hideNumbers: false,
        label: LABEL,
        icon: 'heart',
        named: true,
        labelAt,
        iconAt: labelAt,
      }),
    ],
  );

const storedRecords = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').days ?? {}, LOG_KEY);
const storedPrefs = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), PREFS_KEY);
const storedReminder = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), REMINDER_KEY);
// Tudo o que o aparelho guarda fora das fotos.
const storedLocal = (page) => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));

const toast = (page, text) => page.getByRole('status').filter({ hasText: text });
const tab = (page, name) => page.getByRole('button', { name, exact: true });
const backupCard = (page) => page.locator('[data-backup-card]');
const lastBackup = (page) => page.locator('[data-last-backup]');
const reminder = (page) => page.locator('[data-backup-reminder]');
const importInput = (page) => page.locator('input[data-backup-import]');
const importDialog = (page) => page.getByRole('dialog', { name: 'Importar backup' });
const importError = (page) => page.locator('#import-error');
const fullBackupButton = (page) => backupCard(page).getByRole('button', { name: 'Fazer backup completo (.zip)' });
const writes = (lines) => lines.filter((line) => !line.startsWith('GET'));

async function openSettings(page) {
  await openSettingsPage(page, 'backup');
  await expect(backupCard(page)).toBeVisible();
}

const zipFile = (bytes, name = 'backup.zip') => ({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });

// Lê o .zip exportado como o app o lê ao importar (com a conferência completa).
const openExported = (bytes) => openBackupFile(bytesSource(new Uint8Array(bytes)));

// Outro aparelho: um contexto novo do navegador, sem nada guardado, com as mesmas travas das
// fixtures (nada de Firebase ou GitHub de verdade, nenhuma requisição com foto ou registro privado).
async function cleanDevice(browser, baseURL) {
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    baseURL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const outside = [];
  await page.route(/firebaseio\.com|firebasedatabase\.app|^https?:\/\/([^/]*\.)?github\.com\//, (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  const requests = [];
  page.on('request', (request) => {
    requests.push({ url: request.url(), method: request.method(), body: request.postDataBuffer() });
  });
  const seen = watchPrivate(page);
  return {
    page,
    async close() {
      expect(outside, 'o app tentou acessar um serviço de verdade').toEqual([]);
      assertNoPhotoData(requests, new URL(baseURL).origin);
      await assertNoPrivateData(seen);
      await context.close();
    },
  };
}

test('Ajustes > Backup e fotos: o backup completo baixa um .zip com registros, passos, fotos e registro privado', async ({
  page,
}) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const marked = [addDays(today, -9), addDays(today, -2)];
  await seedPrivate(page, records(marked, stamp(1)), { labelAt: stamp(1) });
  await openApp(page);
  expect(await todayIn(page)).toBe(today);
  const old = addDays(today, -7);
  await seedPhotos(page, [
    { date: old, pose: 'front', color: '#705030' },
    { date: today, pose: 'front', color: '#305070' },
    { date: today, pose: 'side', color: '#507030' },
  ]);
  const photos = await storedPhotos(page);

  await openSettings(page);
  // O backup completo é a ação principal da seção; as outras exportações ficam abaixo.
  const card = backupCard(page);
  await expect(card.getByRole('heading', { name: 'Backup completo' })).toBeVisible();
  await expect(card).toContainText('Tudo em um arquivo .zip: registros, passos, metas, fotos e registro privado.');
  await expect(lastBackup(page)).toContainText('Nenhum backup completo feito neste aparelho');
  await expect(lastBackup(page)).toContainText('As fotos e o registro privado só existem neste aparelho.');
  await expect(page.getByLabel(/^Importar backup/)).toHaveAttribute('accept', /\.zip.*\.json/);
  await expect(page.locator('[data-other-exports]').getByRole('button')).toHaveCount(0); // recolhidas
  await expect((await openOtherExports(page)).getByRole('button')).toHaveText([
    /^Exportar backup \(JSON\)/,
    /^Exportar fotos \(\.zip\)/,
    /^Exportar CSV/,
  ]);
  expect(await storedReminder(page)).toBeNull();

  const entries = await mock.entries();
  const [download] = await Promise.all([page.waitForEvent('download'), fullBackupButton(page).click()]);
  expect(download.suggestedFilename()).toBe(`diet-tracker-backup-${today}.zip`);
  await expect(toast(page, 'Backup completo exportado')).toHaveText(
    new RegExp(
      `^Backup completo exportado: ${Object.keys(entries).length} registros e 3 fotos \\(\\d+(,\\d)? (kB|MB)\\)$`,
    ),
  );

  // O arquivo: o backup em JSON, as fotos na pasta fotos/ com o manifesto e um leia-me.
  const zipPath = await download.path();
  const bytes = readFileSync(zipPath);
  const zip = await openZip(bytesSource(new Uint8Array(bytes)));
  expect(zip.entries.map((entry) => entry.name)).toEqual([
    'backup.json',
    `fotos/${old}_frente.jpg`,
    `fotos/${today}_frente.jpg`,
    `fotos/${today}_lado.jpg`,
    'fotos/manifest.json',
    'LEIA-ME.txt',
  ]);
  expect(execFileSync('unzip', ['-t', zipPath]).toString()).toMatch(/No errors detected/);
  const readme = new TextDecoder().decode(await zip.read(zip.entries[5]));
  expect(readme).toContain('Ajustes > Backup e fotos > Importar backup');

  const backup = JSON.parse(new TextDecoder().decode(await zip.read(zip.entries[0])));
  expect(backup).toMatchObject({ app: 'diet-tracker', version: 1 });
  expect(Object.fromEntries(backup.entries.map((entry) => [entry.id, entry]))).toEqual(entries);
  expect(backup.steps).toEqual(await mock.steps());
  expect(backup.settings).toMatchObject({ cheatLimitPerWeek: 2 });
  expect(Object.keys(backup.privateLog.days).sort()).toEqual(marked);
  expect(backup.privateLog.label.value).toBe(LABEL);
  // Fora da seção dele, o registro privado não aparece no arquivo; e o JSON não fala de fotos.
  expect(JSON.stringify({ ...backup, privateLog: undefined })).not.toMatch(LEAK);
  expect(JSON.stringify(backup)).not.toMatch(/photo|foto|\/9j\//i);

  // As fotos do arquivo são, byte a byte, as do aparelho (a conferência do app também passa).
  const opened = await openExported(bytes);
  expect(opened.kind).toBe('full');
  expect(Object.fromEntries(opened.photos.photos.map((photo) => [`${photo.date}|${photo.pose}`, photo.bytes]))).toEqual(
    Object.fromEntries(Object.entries(photos).map(([key, meta]) => [key, meta.bytes])),
  );
  expect(opened.photos.photos.map((photo) => photo.updatedAt)).toEqual(
    Object.keys(photos)
      .sort()
      .map((key) => photos[key].updatedAt),
  );

  // O aparelho lembra quando o backup foi feito, e só isso.
  await expect(lastBackup(page)).toContainText('Último backup completo: hoje');
  await expect(lastBackup(page)).toContainText('Tudo o que fica só neste aparelho está nele.');
  const stored = await storedReminder(page);
  expect(Object.keys(stored)).toEqual(['lastBackupAt', 'interval', 'snoozedUntil']);
  expect(Date.now() - Date.parse(stored.lastBackupAt)).toBeLessThan(60_000);
  expect(stored).toMatchObject({ interval: 'weekly', snoozedUntil: null });
  // Exportar não grava nada na nuvem.
  expect(writes(await mock.log())).toEqual([]);
});

test('app Android: o backup completo vai para o cache do app e para a folha de compartilhamento', async ({ page }) => {
  await fakeAndroid(page);
  await fakeNativeFiles(page);
  await seedPrivate(page, records(['2026-01-10'], stamp(1)), { labelAt: stamp(1) });
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [
    { date: addDays(today, -3), pose: 'side' },
    { date: today, pose: 'front' },
  ]);
  const entries = await mock.entries();

  await openSettings(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));

  // A pessoa abre a folha de compartilhamento e fecha sem escolher: não é erro, e o backup não
  // conta como feito.
  await page.evaluate(() => {
    window.__nativeFiles.cancelShare = true;
  });
  await fullBackupButton(page).click();
  await expect.poll(async () => (await nativeFiles(page)).shares.length).toBe(1);
  await expect(fullBackupButton(page)).toBeVisible();
  await expect(lastBackup(page)).toContainText('Nenhum backup completo feito neste aparelho');
  await expect(toast(page, 'Backup completo exportado')).toHaveCount(0);
  await expect(page.getByText(/Não foi possível fazer o backup/)).toHaveCount(0);
  expect(await storedReminder(page)).toBeNull();

  // Agora ela escolhe um destino (por exemplo, "Salvar no Drive").
  await page.evaluate(() => {
    window.__nativeFiles.cancelShare = false;
  });
  await fullBackupButton(page).click();
  await expect(toast(page, 'Backup completo exportado')).toContainText(
    `Backup completo exportado: ${Object.keys(entries).length} registros e 2 fotos`,
  );
  await expect(lastBackup(page)).toContainText('Último backup completo: hoje');

  // Um arquivo só, na pasta de cache (a exportação anterior foi apagada antes), entregue à folha
  // de compartilhamento do sistema; nenhum download.
  const path = `fotos-exportadas/diet-tracker-backup-${today}.zip`;
  const native = await nativeFiles(page);
  expect(Object.keys(native.files)).toEqual([path]);
  expect(native.calls.filter((call) => call.startsWith('Filesystem.writeFile'))).toEqual([
    `Filesystem.writeFile CACHE:${path}`,
    `Filesystem.writeFile CACHE:${path}`,
  ]);
  const share = {
    title: 'Backup do Áureo',
    dialogTitle: 'Salvar ou compartilhar',
    files: [`file:///cache/${path}`],
  };
  expect(native.shares).toEqual([share, share]);
  expect(downloads).toBe(0);

  // O arquivo gravado aos poucos é um backup completo válido.
  const opened = await openExported(native.files[path]);
  expect(opened.kind).toBe('full');
  expect(opened.backup.entries).toHaveLength(Object.keys(entries).length);
  expect(Object.keys(opened.backup.privateLog.records)).toEqual(['2026-01-10']);
  const stored = await storedPhotos(page);
  expect(Object.fromEntries(opened.photos.photos.map((photo) => [`${photo.date}|${photo.pose}`, photo.bytes]))).toEqual(
    Object.fromEntries(Object.entries(stored).map(([key, meta]) => [key, meta.bytes])),
  );
});

test('app Android: o backup em JSON e o CSV saem pela folha de compartilhamento, sem download', async ({ page }) => {
  // A WebView do Android não baixa blobs: no app, estes arquivos vão para o cache e para a folha de
  // compartilhamento, como o backup completo.
  await fakeAndroid(page);
  await fakeNativeFiles(page);
  await seedPrivate(page, records(['2026-01-10'], stamp(1)), { labelAt: stamp(1) });
  await openApp(page);
  const today = await todayIn(page);
  const entries = await mock.entries();
  const count = Object.keys(entries).length;
  const stepDays = Object.keys(await mock.steps()).length;
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  const others = page.locator('[data-other-exports]');
  const sharing = (path, title) => ({
    title,
    dialogTitle: 'Salvar ou compartilhar',
    files: [`file:///cache/${path}`],
  });

  // ---- Ajustes > Backup e fotos > Outras exportações > Exportar backup (JSON) ----
  await openSettings(page);
  await openOtherExports(page);
  // A pessoa fecha a folha sem escolher: não é erro, e nada é avisado.
  await page.evaluate(() => {
    window.__nativeFiles.cancelShare = true;
  });
  await others.getByRole('button', { name: /^Exportar backup \(JSON\)/ }).click();
  await expect.poll(async () => (await nativeFiles(page)).shares.length).toBe(1);
  await expect(toast(page, 'Backup exportado')).toHaveCount(0);
  await expect(page.getByText(/Não foi possível exportar/)).toHaveCount(0);
  // Agora ela escolhe um destino.
  await page.evaluate(() => {
    window.__nativeFiles.cancelShare = false;
  });
  await others.getByRole('button', { name: /^Exportar backup \(JSON\)/ }).click();
  await expect(toast(page, 'Backup exportado')).toHaveText(
    `Backup exportado com ${count} registros e passos de ${stepDays} dias`,
  );
  const jsonPath = `fotos-exportadas/diet-tracker-backup-${today}.json`;
  let native = await nativeFiles(page);
  expect(Object.keys(native.files)).toEqual([jsonPath]);
  expect(native.shares).toEqual([sharing(jsonPath, 'Backup do Áureo'), sharing(jsonPath, 'Backup do Áureo')]);
  // O arquivo é o backup em JSON de sempre: o próprio app o abre como backup.
  const opened = await openExported(native.files[jsonPath]);
  expect(opened.kind).toBe('json');
  expect(Object.fromEntries(opened.backup.entries.map((entry) => [entry.id, entry]))).toEqual(entries);
  expect(Object.keys(opened.backup.privateLog.records)).toEqual(['2026-01-10']);

  // ---- Ajustes > Backup e fotos > Outras exportações > Exportar CSV ----
  await others.getByRole('button', { name: /^Exportar CSV/ }).click();
  const csvPath = `fotos-exportadas/dieta_teste_${today}.csv`;
  await expect.poll(async () => (await nativeFiles(page)).shares.length).toBe(3);
  native = await nativeFiles(page);
  // Um arquivo exportado por vez no cache: o JSON de antes saiu.
  expect(Object.keys(native.files)).toEqual([csvPath]);
  expect(native.shares[2]).toEqual(sharing(csvPath, 'Histórico do Áureo'));
  const csv = native.files[csvPath];
  expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM, para o Excel
  const lines = csv.subarray(3).toString('utf8').split('\n');
  expect(lines[0]).toMatch(/^"Data","Dieta","Exercício"/);
  expect(lines.filter((line) => /^"\d{4}-\d{2}-\d{2}",/.test(line))).toHaveLength(count);
  // O CSV nunca leva o registro privado.
  expect(csv.toString('utf8')).not.toMatch(LEAK);

  // ---- Relatório > Exportar CSV (o período escolhido) ----
  await tab(page, 'Relatório').click();
  await page.getByRole('button', { name: 'Tudo', exact: true }).click();
  await expect(page.getByText(`${count} de ${count} registros`)).toBeVisible();
  await openExport(page);
  await expect(page.getByRole('button', { name: 'Baixar CSV' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  await expect.poll(async () => (await nativeFiles(page)).shares.length).toBe(4);
  native = await nativeFiles(page);
  expect(Object.keys(native.files)).toEqual([csvPath]);
  expect(native.shares[3]).toEqual(sharing(csvPath, 'Histórico do Áureo'));
  expect(Buffer.compare(native.files[csvPath], csv)).toBe(0);

  await expect(page.getByText(/Não foi possível exportar/)).toHaveCount(0);
  expect(downloads).toBe(0);
  // Exportar não grava nada na nuvem.
  expect(writes(await mock.log())).toEqual([]);
});

test('app Android: a tela de erro entrega os dados do aparelho pela folha de compartilhamento', async ({ page }) => {
  await fakeAndroid(page);
  await fakeNativeFiles(page);
  await openApp(page);
  const today = await todayIn(page);
  const count = Object.keys(await mock.entries()).length;
  let downloads = 0;
  page.on('download', () => (downloads += 1));

  // Simula um erro ao desenhar: a próxima tela que formatar uma data quebra.
  await page.evaluate(() => {
    Date.prototype.toLocaleDateString = () => {
      throw new Error('falha simulada');
    };
  });
  await tab(page, 'Histórico').click();
  await expect(page.getByRole('heading', { name: 'Algo deu errado' })).toBeVisible();

  await page.getByRole('button', { name: 'Exportar dados do aparelho' }).click();
  await expect(page.getByText('Backup salvo. Ele pode ser importado em Ajustes.')).toBeVisible();
  const path = `fotos-exportadas/diet-tracker-backup-${today}.json`;
  const native = await nativeFiles(page);
  expect(Object.keys(native.files)).toEqual([path]);
  expect(native.shares).toEqual([
    { title: 'Backup do Áureo', dialogTitle: 'Salvar ou compartilhar', files: [`file:///cache/${path}`] },
  ]);
  const backup = JSON.parse(native.files[path].toString('utf8'));
  expect(backup).toMatchObject({ app: 'diet-tracker', version: 1, settings: { cheatLimitPerWeek: 2 } });
  expect(backup.entries).toHaveLength(count);
  expect(downloads).toBe(0);
});

test('trocar de celular: o backup completo devolve registros, fotos e registro privado a um navegador limpo', async ({
  page,
  browser,
  baseURL,
}) => {
  // ---- O celular antigo ----
  const now = Date.now();
  const privateDays = {
    '2026-01-10': { on: true, at: stamp(30, now) },
    '2026-02-14': { on: true, at: stamp(20, now) },
    '2026-03-07': { on: false, at: stamp(10, now) }, // um dia desmarcado também vai no backup
    '2026-04-18': { on: true, at: stamp(5, now) },
  };
  await seedPrivate(page, privateDays, { labelAt: stamp(30, now) });
  await openApp(page);
  const today = await todayIn(page);
  const old = addDays(today, -7);

  // Um registro de hoje, com peso e anotação, para reconhecer depois.
  const note = 'Último dia com o celular antigo';
  await (await showWeightField(page)).fill('81,3');
  await (await showNoteField(page)).fill(note);
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(toast(page, 'Registro salvo')).toBeVisible();

  await seedPhotos(page, [
    { date: old, pose: 'front', color: '#705030' },
    { date: today, pose: 'front', color: '#305070' },
    { date: today, pose: 'side', color: '#507030' },
  ]);
  const photos = await storedPhotos(page);
  const entries = await mock.entries();
  const steps = await mock.steps();
  expect(Object.values(entries).find((entry) => entry.date === today)).toMatchObject({ weight: 81.3, note });

  await openSettings(page);
  const [download] = await Promise.all([page.waitForEvent('download'), fullBackupButton(page).click()]);
  const zipPath = await download.path();
  const exported = await openExported(readFileSync(zipPath));

  // ---- O celular novo: nada no aparelho, e a nuvem vazia (para ver os registros voltarem do arquivo) ----
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: '{}' });
  await fetch(`${MOCK}/users/teste/steps.json`, { method: 'PUT', body: '{}' });
  const phone = await cleanDevice(browser, baseURL);
  const other = phone.page;
  await openApp(other);
  expect(await storedPhotos(other)).toEqual({});
  expect(await storedRecords(other)).toEqual({});
  await expect(other.locator('[data-photo-slot="front"]').getByRole('img')).toHaveCount(0);
  await tab(other, 'Histórico').click();
  await expect(other.getByRole('button', { name: /^Editar registro de/ })).toHaveCount(0);

  // Um arquivo só, uma importação só: a prévia mostra tudo o que vai mudar.
  await openSettings(other);
  await expect(lastBackup(other)).toContainText('Nenhum backup completo feito neste aparelho');
  // (O Playwright guarda o download com outro nome; o arquivo vai com o nome que o app deu.)
  const backupFile = zipFile(readFileSync(zipPath), download.suggestedFilename());
  await importInput(other).setInputFiles(backupFile);
  const dialog = importDialog(other);
  await expect(dialog).toBeVisible();
  const count = exported.backup.entries.length;
  const stepDays = Object.keys(steps).length;
  const exportedOn = await other.evaluate((iso) => new Date(iso).toLocaleDateString('pt-BR'), exported.exportedAt);
  await expect(dialog).toHaveAccessibleDescription(
    `${count} registros · passos de ${stepDays} dias · 3 fotos · exportado em ${exportedOn}`,
  );
  await expect(dialog).toContainText(`diet-tracker-backup-${today}.zip`);
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' }).getByRole('listitem')).toHaveText([
    `${count} novos`,
    '0 atualizados',
    '0 sem mudança',
  ]);
  const photoList = dialog.getByRole('list', { name: 'Fotos do arquivo' }).getByRole('listitem');
  await expect(photoList).toHaveText([
    'Fotos novas, que serão adicionadas3',
    'Fotos que já estão no aparelho (ficam como estão)0',
  ]);
  await expect(dialog.getByText('Nenhuma foto do aparelho é apagada ou substituída.')).toBeVisible();
  await expect(dialog.locator('[data-private-import]')).toHaveText(
    `Registro privado: 3 dias novos entram neste aparelho. O nome "${LABEL}" e o ícone vêm junto.`,
  );
  await expect(dialog.getByRole('button', { name: 'Importar', exact: true })).toBeFocused();
  // Só a prévia: nada foi gravado ainda.
  expect(await storedPhotos(other)).toEqual({});
  expect(await mock.entries()).toEqual({});

  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(other, 'Backup importado')).toHaveText(
    `Backup importado: ${count} novos, passos de ${stepDays} dias, 3 fotos, registro privado atualizado`,
  );

  // Registros e passos: de volta na nuvem, iguais aos de antes.
  expect(await mock.entries()).toEqual(entries);
  expect(await mock.steps()).toEqual(steps);
  // Fotos: as mesmas imagens, com a hora e o carimbo de mudança do celular antigo.
  const restored = await storedPhotos(other);
  expect(Object.keys(restored).sort()).toEqual(Object.keys(photos).sort());
  for (const [key, meta] of Object.entries(photos)) {
    expect(restored[key]).toMatchObject({
      sha: meta.sha,
      bytes: meta.bytes,
      takenAt: meta.takenAt,
      updatedAt: meta.updatedAt,
    });
    expect(restored[key].orphan).toBeUndefined();
  }
  // Registro privado: os mesmos dias, com as mesmas horas, o nome e o ícone.
  expect(await storedRecords(other)).toEqual(privateDays);
  expect(await storedPrefs(other)).toMatchObject({ label: LABEL, icon: 'heart', named: true });

  // Restaurado num aparelho que não tinha nada só dele: aquele arquivo é o último backup daqui.
  await expect(lastBackup(other)).toContainText('Último backup completo: hoje');
  await expect(lastBackup(other)).toContainText('Tudo o que fica só neste aparelho está nele.');
  expect((await storedReminder(other)).lastBackupAt).toBe(exported.exportedAt);
  await expect(other.locator('[data-photos-settings]').getByText(/^3 fotos em 2 dias · /)).toBeVisible();

  // E tudo aparece no app: o registro de hoje, as fotos e o registro privado.
  await tab(other, 'Registrar').click();
  await expect(reminder(other)).toHaveCount(0);
  await expect(other.getByLabel('Peso (kg)')).toHaveValue('81,3');
  await expect(noteField(other)).toHaveValue(note);
  await expect(other.locator('[data-photo-slot="front"]').getByRole('img')).toBeVisible();
  await expect(other.locator('[data-photo-slot="side"]').getByRole('img')).toBeVisible();
  await expect(other.locator('[data-private-card]').getByRole('switch', { name: LABEL })).toBeVisible();
  await tab(other, 'Histórico').click();
  await expect(other.getByRole('button', { name: /^Editar registro de/ }).first()).toBeVisible();
  await other.getByRole('button', { name: 'Fotos', exact: true }).click();
  await expect(other.locator('[data-photo-day]')).toHaveCount(2);
  await expect(
    other.getByRole('button', { name: `Foto de frente de ${longDate(old, today)}`, exact: true }),
  ).toBeVisible();

  // Importar o mesmo arquivo de novo: nada a fazer, e nada muda.
  const requestsBefore = (await mock.log()).length;
  await openSettings(other);
  await importInput(other).setInputFiles(backupFile);
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' }).getByRole('listitem')).toHaveText([
    '0 novos',
    '0 atualizados',
    `${count} sem mudança`,
  ]);
  await expect(dialog.getByRole('list', { name: 'Fotos do arquivo' }).getByRole('listitem').first()).toContainText('0');
  await expect(dialog.locator('[data-private-import]')).toHaveText(
    'Registro privado: 3 dias no arquivo; nada muda neste aparelho.',
  );
  await expect(dialog.getByRole('button', { name: 'Nada a importar' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  expect(writes((await mock.log()).slice(requestsBefore))).toEqual([]);

  // Depois de recarregar, continua tudo no aparelho novo (a página Backup segue aberta: profundidade 2).
  await reloadSettled(other, 2);
  await expect(other.locator('[data-photo-slot="front"]').getByRole('img')).toBeVisible();
  expect(Object.keys(await storedPhotos(other)).sort()).toEqual(Object.keys(photos).sort());
  expect(await storedRecords(other)).toEqual(privateDays);
  await phone.close();
});

test('lembrete de backup: aparece no Registrar, "Depois" adia por 3 dias e um backup o faz sumir', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  const start = Date.now();
  // Há dez dias existe algo só neste aparelho, e nunca houve backup.
  await seedPrivate(page, records(['2026-01-10', '2026-02-14'], stamp(10, start)));
  await openApp(page);

  const card = reminder(page);
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Hora de fazer um backup' })).toBeVisible();
  await expect(card).toContainText('Parte dos seus dados fica só neste aparelho e ainda não está em um backup.');
  await expect(card).toContainText('Nenhum backup completo feito neste aparelho');
  await expect(card.getByRole('button')).toHaveText(['Fazer backup agora', 'Depois']);
  // O aviso fica na primeira tela do app: não diz o que é que só existe no aparelho.
  await expect(card).not.toContainText(LEAK);
  // Só no Registrar; nos Ajustes, a situação aparece na página Backup e fotos.
  await tab(page, 'Histórico').click();
  await expect(card).toHaveCount(0);
  await openSettings(page);
  await expect(card).toHaveCount(0);
  await expect(lastBackup(page)).toContainText('Nenhum backup completo feito neste aparelho');
  const interval = page.getByRole('combobox', { name: 'Lembrete de backup' });
  await expect(interval).toHaveValue('weekly');
  await expect(interval.getByRole('option')).toHaveText(['Toda semana', 'A cada 15 dias', 'Todo mês', 'Nunca']);
  await tab(page, 'Registrar').click();
  await expect(card).toBeVisible();

  // "Depois": some na hora, o foco vai para o título da tela e o aviso fica quieto por 3 dias.
  await card.getByRole('button', { name: 'Depois' }).focus();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(page.locator('main [data-page-title]')).toBeFocused();
  const snoozed = await storedReminder(page);
  expect(snoozed.lastBackupAt).toBeNull();
  expect(Date.parse(snoozed.snoozedUntil) - start).toBeGreaterThan(3 * DAY - 60_000);
  expect(Date.parse(snoozed.snoozedUntil) - start).toBeLessThan(3 * DAY + 60_000);
  await page.reload();
  await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
  await expect(page.locator('[data-photos-card]')).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.clock.fastForward(2 * DAY);
  await expect(card).toHaveCount(0);
  // Passados os 3 dias, volta sozinho, com o app aberto.
  await page.clock.fastForward(DAY + 2 * 60_000);
  await expect(card).toBeVisible();

  // "Fazer backup agora" exporta ali mesmo; o aviso some e o foco não se perde.
  const entries = await mock.entries();
  await card.getByRole('button', { name: 'Fazer backup agora' }).focus();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  expect(download.suggestedFilename()).toMatch(/^diet-tracker-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  await expect(toast(page, 'Backup completo exportado')).toHaveText(
    `Backup completo exportado: ${Object.keys(entries).length} registros e 0 fotos`,
  );
  await expect(card).toHaveCount(0);
  await expect(page.locator('main [data-page-title]')).toBeFocused();
  const opened = await openExported(readFileSync(await download.path()));
  expect(opened.kind).toBe('full');
  expect(Object.keys(opened.backup.privateLog.records)).toEqual(['2026-01-10', '2026-02-14']);
  const done = await storedReminder(page);
  expect(done.snoozedUntil).toBeNull();
  expect(Date.parse(done.lastBackupAt)).toBeGreaterThan(start + 3 * DAY);

  // Uma semana depois, sem nada novo no aparelho, o aviso continua quieto.
  await page.clock.fastForward(8 * DAY);
  await expect(card).toHaveCount(0);
  await openSettings(page);
  await expect(lastBackup(page)).toContainText('Último backup completo: há 8 dias');
  await expect(lastBackup(page)).toContainText('Tudo o que fica só neste aparelho está nele.');

  // Com algo novo só no aparelho (um dia marcado agora), o aviso volta, e os Ajustes dizem por quê.
  await tab(page, 'Registrar').click();
  await page.locator('[data-private-card]').getByRole('switch', { name: LABEL }).click();
  await expect(card).toBeVisible();
  await expect(card).toContainText('Último backup completo: há 8 dias');
  await openSettings(page);
  await expect(lastBackup(page)).toContainText('Último backup completo: há 8 dias');
  await expect(lastBackup(page)).toContainText(
    'Há fotos ou registro privado mais novos do que ele, só neste aparelho.',
  );

  // O intervalo é da pessoa: com "A cada 15 dias" ainda não é hora (passaram 8); uma semana depois, é.
  await interval.selectOption({ label: 'A cada 15 dias' });
  await expect(page.getByText('No Registrar, quando houver algo novo só neste aparelho')).toBeVisible();
  await tab(page, 'Registrar').click();
  await expect(page.locator('[data-private-card]')).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.clock.fastForward(7 * DAY);
  await expect(card).toBeVisible();
  await expect(card).toContainText('Último backup completo: há 15 dias');
  // Com "Nunca", o aviso não aparece mais, e a escolha fica guardada no aparelho.
  await openSettings(page);
  await interval.selectOption({ label: 'Nunca' });
  await expect(page.getByText('Sem aviso no Registrar')).toBeVisible();
  await tab(page, 'Registrar').click();
  await expect(page.locator('[data-private-card]')).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(await storedReminder(page)).toMatchObject({ interval: 'never', snoozedUntil: null });
  await openSettings(page);
  await expect(interval).toHaveValue('never');
  await interval.selectOption({ label: 'Toda semana' });
  await tab(page, 'Registrar').click();
  await expect(card).toBeVisible();
  // O lembrete não grava nada na nuvem (o dia marcado também não).
  expect(writes(await mock.log())).toEqual([]);
});

test('arquivo quebrado ou adulterado: o app mostra o erro e não muda nada', async ({ page }) => {
  await seedPrivate(page, records(['2026-01-10'], stamp(1)), { labelAt: stamp(1) });
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [{ date: today, pose: 'front', color: '#305070' }]);

  // Um backup completo montado à mão, com um registro novo, um dia novo no registro privado e duas
  // fotos novas. `second` é a segunda foto: boa, ou um arquivo que tem cara de JPEG e não abre.
  const d1 = addDays(today, -400);
  const d2 = addDays(today, -401);
  const good = new Uint8Array(await makeJpeg(page, { color: '#806020', label: 'boa' }));
  const fake = new Uint8Array(3000).fill(0x55);
  fake.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x20, 0x02, 0x58]); // "JPEG" de 600 × 800, sem imagem
  const backupJson = JSON.stringify({
    app: 'diet-tracker',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries: [{ id: `${d1}-importado`, date: d1, diet: true, updatedAt: `${d1}T21:00:00.000Z` }],
    settings: { cheatLimitPerWeek: 5 },
    privateLog: {
      days: { '2026-05-05': { on: true, at: stamp(0) } },
      label: { value: 'Outro nome', at: stamp(0) },
    },
  });
  const build = (second, extra = []) =>
    zipSync([
      { name: 'backup.json', data: backupJson },
      { name: `fotos/${d1}_frente.jpg`, data: good },
      { name: `fotos/${d2}_frente.jpg`, data: second },
      ...extra,
      { name: 'LEIA-ME.txt', data: 'teste' },
    ]);
  const valid = build(good);
  const inside = await openZip(bytesSource(valid));

  await openSettings(page);
  const before = {
    photos: await storedPhotos(page),
    local: await storedLocal(page),
    entries: await mock.entries(),
    settings: await mock.settings(),
    requests: (await mock.log()).length,
  };
  const dialog = importDialog(page);
  const expectUntouched = async () => {
    expect(await storedPhotos(page)).toEqual(before.photos);
    expect(await storedLocal(page)).toBe(before.local);
    expect(await mock.entries()).toEqual(before.entries);
    expect(await mock.settings()).toEqual(before.settings);
    expect(writes((await mock.log()).slice(before.requests))).toEqual([]);
    await expect(page.locator('[data-photos-settings]').getByText(/^1 foto em 1 dia · /)).toBeVisible();
  };
  // Cada arquivo recusado na conferência: o aviso diz o motivo, a prévia nem abre e nada muda.
  const refused = async (bytes, message, name) => {
    await importInput(page).setInputFiles(zipFile(bytes, name));
    await expect(importError(page)).toContainText('Não foi possível importar.');
    await expect(importError(page)).toContainText(message);
    await expect(importError(page)).toContainText('Nada foi alterado no aparelho.');
    await expect(importError(page)).toHaveAttribute('role', 'alert');
    await expect(dialog).toHaveCount(0);
    await expectUntouched();
  };

  // Um byte trocado dentro de uma foto: o CRC denuncia.
  const flipped = valid.slice();
  flipped[inside.entries[2].offset + 30 + inside.entries[2].name.length + 200] ^= 0xff;
  await refused(flipped, `"fotos/${d2}_frente.jpg" está corrompido dentro do .zip.`);
  // O arquivo cortado no meio (um download que não terminou).
  await refused(valid.subarray(0, valid.length - 60), 'O arquivo não é um .zip válido.');
  await refused(valid.subarray(0, 900), 'O arquivo não é um .zip válido.');
  // Nomes que tentam sair da pasta, e arquivos que o app não escreve.
  await refused(
    build(good, [{ name: '../../fotos/x.jpg', data: good }]),
    'um caminho que o app não aceita ("../../fotos/x.jpg")',
  );
  await refused(build(good, [{ name: '/data/backup.json', data: '{}' }]), 'um caminho que o app não aceita');
  await refused(
    build(good, [{ name: 'fotos/virus.exe', data: 'MZ' }]),
    'um item que o app não reconhece ("fotos/virus.exe")',
  );
  // Uma "foto" que não é imagem, e um índice de fotos que não é o do app.
  await refused(build(new TextEncoder().encode('<html></html>')), `"fotos/${d2}_frente.jpg" não é uma foto JPEG.`);
  await refused(
    build(good, [{ name: 'fotos/manifest.json', data: '{"app":"outro"}' }]),
    'O índice das fotos (manifest.json)',
  );
  // Arquivos que não são backup nenhum.
  await refused(new TextEncoder().encode('não sou um backup'), 'O arquivo não é um JSON válido.', 'backup.json');
  await refused(
    zipSync([{ name: 'documento.pdf', data: '%PDF' }]),
    'um item que o app não reconhece ("documento.pdf")',
  );
  await refused(zipSync([{ name: 'LEIA-ME.txt', data: 'oi' }]), 'Não há fotos do Áureo neste arquivo');

  // Um arquivo que passa na conferência, mas tem uma foto que o aparelho não consegue abrir: a
  // prévia abre, a importação começa pelas fotos, falha na segunda e desfaz a primeira. Os
  // registros e o registro privado do arquivo nem chegam a entrar.
  await importInput(page).setInputFiles(zipFile(build(fake)));
  await expect(importError(page)).toHaveCount(0);
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' }).getByRole('listitem').first()).toHaveText(
    '1 novo',
  );
  await expect(dialog.getByRole('list', { name: 'Fotos do arquivo' }).getByRole('listitem').first()).toContainText('2');
  await expect(dialog.locator('[data-private-import]')).toContainText('1 dia novo entra');
  await dialog.getByRole('switch', { name: 'Usar também as metas do backup' }).click();
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(importError(page)).toContainText(
    `Não foi possível importar. A foto "fotos/${d2}_frente.jpg" não abre: o arquivo pode estar corrompido. Nada foi alterado no aparelho.`,
  );
  await expect(toast(page, 'Backup importado')).toHaveCount(0);
  await expectUntouched();

  // O mesmo arquivo com a foto boa entra inteiro: o que barrava era só a foto.
  await importInput(page).setInputFiles(zipFile(valid));
  await expect(importError(page)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, 'Backup importado')).toHaveText(
    'Backup importado: 1 novo, 2 fotos, registro privado atualizado',
  );
  expect(Object.keys(await storedPhotos(page)).sort()).toEqual([`${d2}|front`, `${d1}|front`, `${today}|front`].sort());
  expect(Object.keys(await storedRecords(page)).sort()).toEqual(['2026-01-10', '2026-05-05']);
  expect(Object.values(await mock.entries()).some((entry) => entry.id === `${d1}-importado`)).toBe(true);
  // O aparelho já tinha coisas só dele: importar não conta como um backup feito aqui.
  expect((await storedReminder(page))?.lastBackupAt ?? null).toBeNull();
});
