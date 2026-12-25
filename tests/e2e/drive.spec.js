import { createHash } from 'node:crypto';
import { devices } from '@playwright/test';
import { CLIENT_ID, DRIVE_SCOPE } from './drive-constants.js';
import {
  LABEL,
  NATIVE_TOKEN_URL,
  assertOnlyDriveCarriesData,
  connectDrive,
  drive,
  expect,
  expectNoStoredToken,
  openDriveSettings,
  privateDays,
  section,
  seedPrivate,
  status,
  storedDrivePrefs,
  test,
  watchRequests,
} from './drive-helpers.js';
import { openApp, openSettingsPage } from './fixtures.js';
import { mealThumbs, mealViewer, pickMeal, storedMeals } from './meals-helpers.js';
import { fakeAndroid, nativeState } from './native-fake.js';
import { addDays, denyCamera, longDate, seedPhotos, storedPhotos, storedTombstones } from './photos-helpers.js';

// Backup no Google Drive, no build com o backup ligado (um ID de cliente de teste), contra o
// Drive e o Google Identity Services falsos do servidor de testes. O vigia de rede de
// drive-helpers.js confere, em todo teste, que as fotos e o registro privado só vão para o Drive.

const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');
const keyOfName = (name) => name.replace('_frente.jpg', '|front').replace('_lado.jpg', '|side');

// O que o Drive guarda de cada foto: { 'AAAA-MM-DD|pose': sha }.
async function drivePhotos() {
  const files = (await drive.files()).filter((file) => file.name.endsWith('.jpg'));
  return Object.fromEntries(files.map((file) => [keyOfName(file.name), sha(file.content)]));
}
const shas = (stored) => Object.fromEntries(Object.entries(stored).map(([key, meta]) => [key, meta.sha]));
// Escritas que o Drive recebeu desde `from`.
const driveWrites = async (from = 0) => (await drive.log()).slice(from).filter((entry) => entry.method !== 'GET');

const privateSwitch = (page) => page.locator('[data-private-card]').getByRole('switch', { name: LABEL });
const goTo = (page, tab) => page.getByRole('button', { name: tab, exact: true }).click();
const syncRow = (page) => section(page).locator('[data-drive-sync]');
const disconnectRow = (page) => section(page).locator('[data-drive-disconnect]');
const connectButton = (page) => section(page).getByRole('button', { name: 'Conectar ao Google Drive' });
const failure = (page) => page.locator('[data-drive-error]');

// Um aparelho com duas fotos e um dia marcado no registro privado, já na tela de Ajustes.
async function deviceWithData(page) {
  const today = todaySP();
  const yesterday = addDays(today, -1);
  await seedPrivate(page, [yesterday]);
  await openApp(page);
  await seedPhotos(page, [
    { date: today, pose: 'front' },
    { date: yesterday, pose: 'side' },
  ]);
  return { today, yesterday };
}

test('conectar: a primeira cópia leva as fotos e o registro privado, e a tela diz que está tudo salvo', async ({
  page,
}) => {
  const { today, yesterday } = await deviceWithData(page);
  // Sem o backup no Drive, o que só existe no aparelho pede um backup em arquivo.
  await expect(page.locator('[data-backup-reminder]')).toBeVisible();
  await openDriveSettings(page);
  await expect(page.locator('[data-last-backup]')).toContainText('só existem neste aparelho');

  // Antes de conectar: o que é guardado, e nada saiu para o Drive.
  await expect(section(page)).toContainText(
    'Fotos (progresso e refeições) e registro privado, guardados sozinhos no seu Drive',
  );
  await expect(page.getByText('que só este app enxerga')).toBeVisible();
  await expect(page.locator('[data-drive-off]')).toHaveCount(0);
  expect(await drive.log()).toEqual([]);

  await connectButton(page).click();
  await expect(status(page)).toHaveText('Tudo salvo no Drive · agora');
  await expect(status(page)).toHaveAttribute('role', 'status');
  await expect(status(page)).toHaveAttribute('aria-live', 'polite');
  await expect(section(page)).toContainText('No Drive agora: 2 fotos e o registro privado.');

  // No Drive: um arquivo por foto, byte a byte igual ao do aparelho, e o manifesto.
  const stored = await storedPhotos(page);
  expect(Object.keys(stored).sort()).toEqual([`${yesterday}|side`, `${today}|front`]);
  expect(await drivePhotos()).toEqual(shas(stored));
  const manifest = await drive.manifest();
  expect(manifest).toMatchObject({ app: 'diet-tracker', kind: 'drive-backup', version: 1 });
  expect(manifest.photos.map((photo) => `${photo.date}|${photo.pose}`)).toEqual([
    `${yesterday}|side`,
    `${today}|front`,
  ]);
  expect(manifest.photos.map((photo) => photo.updatedAt)).toEqual([
    stored[`${yesterday}|side`].updatedAt,
    stored[`${today}|front`].updatedAt,
  ]);
  expect(Object.keys(manifest.privateLog.days)).toEqual([yesterday]);
  expect(manifest.privateLog.label.value).toBe(LABEL);
  expect(manifest.privateLog.icon.value).toBe('flame');
  for (const file of await drive.files()) {
    if (file.name.endsWith('.jpg')) expect(file.appProperties.updatedAt).toBe(stored[keyOfName(file.name)].updatedAt);
  }

  // O Google só recebeu o pedido do escopo da pasta oculta do app, e nenhum token ficou guardado.
  expect((await drive.state()).tokenRequests).toEqual([{ clientId: CLIENT_ID, scope: DRIVE_SCOPE }]);
  expect(await storedDrivePrefs(page)).toMatchObject({ connected: true });
  expect(Object.keys(await storedDrivePrefs(page)).sort()).toEqual(['connected', 'lastSyncAt']);
  await expectNoStoredToken(page);

  // As telas passam a dizer onde os dados ficam.
  await expect(page.locator('[data-photos-drive-hint]')).toContainText('Tudo salvo no Drive');
  await expect(page.getByText('As fotos ficam neste aparelho e no seu Google Drive.')).toBeVisible();
  await expect(page.locator('[data-last-backup]')).toContainText('já estão no seu Google Drive');
  await openSettingsPage(page, 'seguranca');
  await expect(page.getByText('Fica neste aparelho e na cópia do seu Google Drive.')).toBeVisible();
  await goTo(page, 'Registrar');
  // No Registrar, quem já tirou fotos não lê mais onde elas ficam (só nos Ajustes, conferido acima).
  await expect(page.locator('[data-photos-card]')).toBeVisible();
  await expect(page.locator('[data-photos-card]')).not.toContainText('Ficam neste aparelho');
  // Com tudo salvo no Drive, o lembrete de backup não aparece.
  await expect(page.locator('[data-backup-reminder]')).toHaveCount(0);

  // Outra rodada, sem nada novo, não grava nada.
  await openDriveSettings(page);
  const before = (await drive.log()).length;
  await syncRow(page).click();
  await expect.poll(async () => (await drive.log()).length).toBeGreaterThan(before);
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  expect(await driveWrites(before)).toEqual([]);
});

test('uma mudança no aparelho sobe sozinha: dia marcado, e foto excluída sai do Drive', async ({ page }) => {
  const { today, yesterday } = await deviceWithData(page);
  await connectDrive(page);

  // Marca hoje no registro privado: alguns segundos depois, o manifesto do Drive já tem o dia.
  await goTo(page, 'Registrar');
  await privateSwitch(page).click();
  await expect(privateSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await expect
    .poll(async () => Object.keys((await drive.manifest()).privateLog.days).sort(), { timeout: 15_000 })
    .toEqual([yesterday, today]);

  // Exclui a foto de hoje: o aviso diz que ela sai também do Drive, e ela sai.
  const alt = `Foto de frente de ${longDate(today, today)}`;
  await page.locator('[data-photo-slot="front"]').click();
  const viewer = page.getByRole('dialog', { name: alt });
  await viewer.getByRole('button', { name: 'Excluir' }).click();
  const confirm = page.getByRole('dialog', { name: 'Excluir esta foto?' });
  await expect(confirm).toContainText('será apagada deste aparelho e da cópia no seu Google Drive');
  await confirm.getByRole('button', { name: 'Excluir' }).click();
  await expect(viewer).toBeHidden();
  await expect.poll(() => drive.photoNames(), { timeout: 15_000 }).toEqual([`${yesterday}_lado.jpg`]);
  const manifest = await drive.manifest();
  expect(manifest.photos.find((photo) => photo.date === today)).toMatchObject({ pose: 'front', deleted: true });

  await openDriveSettings(page);
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  await expect(section(page)).toContainText('No Drive agora: 1 foto e o registro privado.');
});

test('celular novo: num navegador limpo, conectar traz tudo de volta; o que é excluído lá sai daqui', async ({
  page,
  browser,
  baseURL,
}) => {
  const { today, yesterday } = await deviceWithData(page);
  await connectDrive(page);
  const original = await storedPhotos(page);

  // O "celular novo": outro contexto, sem nada guardado.
  const device = { ...devices['iPhone 13'] };
  delete device.defaultBrowserType;
  const context = await browser.newContext({
    ...device,
    baseURL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    serviceWorkers: 'block',
  });
  const other = await context.newPage();
  const requests = watchRequests(other);
  try {
    // Os downloads demoram um pouco, para dar tempo de ver o progresso.
    await other.route(/\/google-drive\/drive\/v3\/files\/[^/?]+\?alt=media/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });
    await openApp(other);
    expect(await storedPhotos(other)).toEqual({});
    const before = (await drive.log()).length;
    await openDriveSettings(other);
    await connectButton(other).click();
    await expect(status(other)).toHaveText(/^Baixando [12] de 2 fotos$/);
    await expect(status(other)).toHaveText(/^Tudo salvo no Drive/, { timeout: 15_000 });

    // Tudo voltou: as mesmas fotos (byte a byte), o dia marcado, o nome e o ícone.
    const restored = await storedPhotos(other);
    expect(shas(restored)).toEqual(shas(original));
    for (const key of Object.keys(original)) {
      expect(restored[key].updatedAt).toBe(original[key].updatedAt);
      expect(restored[key].takenAt).toBe(original[key].takenAt);
      expect(restored[key].thumbStored).toBeGreaterThan(0);
    }
    expect(await privateDays(other)).toEqual([yesterday]);
    expect(await other.evaluate(() => JSON.parse(localStorage.getItem('diet-private-prefs')))).toMatchObject({
      label: LABEL,
      icon: 'flame',
    });
    // O aparelho novo só leu: nada foi enviado nem regravado.
    expect(await driveWrites(before)).toEqual([]);
    await goTo(other, 'Registrar');
    await expect(other.locator('[data-photo-slot="front"] img')).toBeVisible();
    await expectNoStoredToken(other);

    // No aparelho novo, exclui a foto de hoje e desmarca nada: a exclusão vai para o Drive…
    await other.locator('[data-photo-slot="front"]').click();
    const viewer = other.getByRole('dialog', { name: `Foto de frente de ${longDate(today, today)}` });
    await viewer.getByRole('button', { name: 'Excluir' }).click();
    await other.getByRole('dialog', { name: 'Excluir esta foto?' }).getByRole('button', { name: 'Excluir' }).click();
    await expect.poll(() => drive.photoNames(), { timeout: 15_000 }).toEqual([`${yesterday}_lado.jpg`]);

    // …e, na próxima sincronização, a foto sai do primeiro aparelho também.
    await syncRow(page).click();
    await expect.poll(async () => Object.keys(await storedPhotos(page))).toEqual([`${yesterday}|side`]);
    expect(Object.keys(await storedTombstones(page))).toEqual([`${today}|front`]);
    await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
    expect(await storedTombstones(other)).toEqual(await storedTombstones(page));
  } finally {
    assertOnlyDriveCarriesData(requests, new URL(baseURL).origin);
    await context.close();
  }
});

test('sem conexão: avisa, não perde nada e envia quando a conexão volta', async ({ page, context }) => {
  const { today, yesterday } = await deviceWithData(page);
  await connectDrive(page);

  await context.setOffline(true);
  await goTo(page, 'Registrar');
  await privateSwitch(page).click();
  await openDriveSettings(page);
  await expect(status(page)).toHaveText('Sem conexão: tento de novo depois', { timeout: 15_000 });
  await expect(page.locator('[data-photos-drive-hint]')).toContainText('Sem conexão');
  // O que mudou continua no aparelho, e o Drive segue como estava.
  expect(await privateDays(page)).toEqual([yesterday, today]);
  expect(Object.keys((await drive.manifest()).privateLog.days)).toEqual([yesterday]);
  expect(Object.keys(await storedPhotos(page)).length).toBe(2);

  // A conexão volta: a sincronização acontece sozinha.
  await context.setOffline(false);
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/, { timeout: 15_000 });
  expect(Object.keys((await drive.manifest()).privateLog.days).sort()).toEqual([yesterday, today]);
});

test('token recusado no navegador: pede um toque para reconectar, e o toque resolve', async ({ page }) => {
  await deviceWithData(page);
  await connectDrive(page);

  // O Google deixou de aceitar o token (401). No navegador só há outro com um toque da pessoa.
  await drive.expireTokens();
  const before = (await drive.log()).length;
  await syncRow(page).click();
  await expect(status(page)).toHaveText('Toque para reconectar');
  const log = (await drive.log()).slice(before);
  expect(log.map((entry) => entry.status)).toEqual([401]);
  // Os dados continuam no aparelho e a cópia do Drive, intacta.
  expect(Object.keys(await storedPhotos(page)).length).toBe(2);
  expect((await drive.photoNames()).length).toBe(2);

  await section(page).locator('[data-drive-reconnect]').click();
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  expect((await drive.state()).tokenRequests.length).toBe(2);

  // Abrir o app de novo: o token não foi guardado, então a tela pede o toque outra vez, sem
  // carregar nada do Google antes disso.
  await openApp(page);
  expect(await page.evaluate(() => typeof window.google)).toBe('undefined');
  await openDriveSettings(page);
  await expect(status(page)).toHaveText('Toque para reconectar');
  await section(page).locator('[data-drive-reconnect]').click();
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  await expectNoStoredToken(page);
});

test('app Android: o token vem do sistema, e um 401 é resolvido sem a pessoa ver', async ({ page }) => {
  const today = todaySP();
  const yesterday = addDays(today, -1);
  await fakeAndroid(page, { driveTokenUrl: NATIVE_TOKEN_URL });
  await seedPrivate(page, [yesterday]);
  await openApp(page);
  await connectDrive(page);
  expect((await nativeState(page)).driveCalls).toEqual(['interactive']);
  // No app, nada do Google Identity Services é carregado, e o canal do token não fica para trás.
  expect(await page.evaluate(() => typeof window.google)).toBe('undefined');
  expect(
    await page.evaluate(() => Object.getOwnPropertyNames(window).filter((name) => name.startsWith('__dietDrive'))),
  ).toEqual([]);
  expect(Object.keys((await drive.manifest()).privateLog.days)).toEqual([yesterday]);
  await expectNoStoredToken(page);

  // O token vence no Google: a próxima sincronização troca de token sozinha.
  await drive.expireTokens();
  const before = (await drive.log()).length;
  await goTo(page, 'Registrar');
  await privateSwitch(page).click();
  await expect
    .poll(async () => Object.keys((await drive.manifest()).privateLog.days).sort(), { timeout: 15_000 })
    .toEqual([yesterday, today]);
  const log = (await drive.log()).slice(before);
  expect(log.filter((entry) => entry.status === 401).length).toBe(1);
  expect((await nativeState(page)).driveCalls).toEqual(['interactive', 'clear', 'silent']);

  // Ao abrir o app de novo, sincroniza em silêncio, sem a tela do Google.
  await openApp(page);
  await openDriveSettings(page);
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  expect((await nativeState(page)).driveCalls).toEqual(['silent']);
});

test('app Android sem Google Play services, ou com a tela do Google fechada: avisa e nada muda', async ({ page }) => {
  await fakeAndroid(page, {
    driveTokenUrl: NATIVE_TOKEN_URL,
    driveAuth: { silent: 'unavailable', interactive: 'unavailable' },
  });
  await seedPrivate(page, [addDays(todaySP(), -1)]);
  await openApp(page);
  await openDriveSettings(page);
  await connectButton(page).click();
  await expect(failure(page)).toHaveText(
    'Este aparelho não tem o Google Play services, necessário para conectar ao Google Drive.',
  );
  await expect(failure(page)).toHaveAttribute('role', 'alert');
  await expect(connectButton(page)).toBeVisible();

  await page.evaluate(() => (window.__native.driveAuth = { silent: 'needs_consent', interactive: 'cancelled' }));
  await connectButton(page).click();
  await expect(failure(page)).toHaveText(
    'A tela do Google foi fechada antes do fim. Toque em Conectar para tentar de novo.',
  );
  await page.evaluate(() => (window.__native.driveAuth = { silent: 'needs_consent', interactive: 'misconfigured' }));
  await connectButton(page).click();
  await expect(failure(page)).toContainText('O Google não reconheceu este app');

  expect(await storedDrivePrefs(page)).toBeNull();
  expect(await drive.log()).toEqual([]);
  expect((await privateDays(page)).length).toBe(1);
});

test('falhas ao conectar no navegador e Drive cheio: mensagens claras, nada se perde', async ({ page }) => {
  await deviceWithData(page);
  await openDriveSettings(page);

  for (const [consent, message] of [
    ['close', 'A tela do Google foi fechada antes do fim. Toque em Conectar para tentar de novo.'],
    ['deny', 'Sem a permissão do Google Drive não dá para fazer o backup.'],
    ['blocked', 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente de novo.'],
  ]) {
    await drive.set({ consent });
    await connectButton(page).click();
    await expect(failure(page)).toHaveText(message);
    expect(await storedDrivePrefs(page)).toBeNull();
  }
  expect(await drive.log()).toEqual([]);

  // A pessoa aceita, mas o Drive está cheio: conecta, diz que está cheio e não perde nada.
  await drive.set({ consent: 'grant', quotaFull: true });
  await connectButton(page).click();
  await expect(status(page)).toHaveText('Seu Google Drive está cheio. Libere espaço lá e toque em Sincronizar agora.');
  await expect(failure(page)).toHaveCount(0);
  expect(await drive.files()).toEqual([]);
  expect(Object.keys(await storedPhotos(page)).length).toBe(2);
  expect((await privateDays(page)).length).toBe(1);

  // Com espaço de novo, "Sincronizar agora" termina o trabalho.
  await drive.set({ quotaFull: false });
  await syncRow(page).click();
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  expect((await drive.photoNames()).length).toBe(2);
});

test('cópia do Drive feita por uma versão mais nova do app: para e avisa, sem mexer em nada', async ({ page }) => {
  await deviceWithData(page);
  await drive.seed([
    {
      name: 'manifest.json',
      text: JSON.stringify({ app: 'diet-tracker', kind: 'drive-backup', version: 2, photos: [], futuro: true }),
    },
  ]);
  await openDriveSettings(page);
  await connectButton(page).click();
  await expect(status(page)).toHaveText(
    'A cópia no Drive foi feita por uma versão mais nova do app. Atualize o app para continuar.',
  );
  expect(await driveWrites()).toEqual([]);
  expect((await drive.files()).map((file) => file.name)).toEqual(['manifest.json']);
  expect(Object.keys(await storedPhotos(page)).length).toBe(2);
});

test('desconectar mantendo a cópia: o Drive fica como está e o aparelho para de enviar', async ({ page }) => {
  const { today } = await deviceWithData(page);
  await connectDrive(page);
  const filesBefore = (await drive.files()).map((file) => `${file.name} ${sha(file.content)}`).sort();

  await disconnectRow(page).click();
  const dialog = page.getByRole('dialog', { name: 'Desconectar do Google Drive' });
  await expect(dialog).toContainText('As fotos e o registro que estão aqui continuam aqui.');
  // O foco entra no diálogo, a opção de manter já vem marcada, e Esc devolve o foco à linha.
  await expect(dialog.getByRole('button', { name: 'Desconectar' })).toBeFocused();
  await expect(dialog.getByRole('radio', { name: /Manter a cópia no Drive/ })).toBeChecked();
  await expect(dialog.getByRole('group', { name: 'O que fazer com a cópia que está no Drive?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(disconnectRow(page)).toBeFocused();
  expect(await storedDrivePrefs(page)).toMatchObject({ connected: true });

  await disconnectRow(page).click();
  await dialog.getByRole('button', { name: 'Desconectar' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Backup no Drive desligado neste aparelho').first()).toBeVisible();
  await expect(connectButton(page)).toBeVisible();
  await expect(page.locator('[data-drive-status], [data-photos-drive-hint]')).toHaveCount(0);
  await expect(
    page.getByText('As fotos ficam só neste aparelho e se perdem sem backup.', { exact: true }),
  ).toBeVisible();

  // A cópia do Drive continua igual, e o aparelho não guarda mais nada do backup.
  expect((await drive.files()).map((file) => `${file.name} ${sha(file.content)}`).sort()).toEqual(filesBefore);
  expect(await storedDrivePrefs(page)).toBeNull();
  expect(Object.keys(await storedPhotos(page)).length).toBe(2);

  // Uma mudança nova não vai mais para o Drive.
  const before = (await drive.log()).length;
  await goTo(page, 'Registrar');
  await privateSwitch(page).click();
  await expect(privateSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(6000);
  expect((await drive.log()).length).toBe(before);
  expect(Object.keys((await drive.manifest()).privateLog.days)).not.toContain(today);
});

test('desconectar apagando a cópia: a confirmação diz o que some, e só o Drive é apagado', async ({ page }) => {
  const { yesterday } = await deviceWithData(page);
  await connectDrive(page);
  expect((await drive.files()).length).toBe(3);

  await disconnectRow(page).click();
  const dialog = page.getByRole('dialog', { name: 'Desconectar do Google Drive' });
  const erase = dialog.getByRole('radio', { name: /Apagar a cópia do Drive/ });
  await expect(dialog).toContainText('Apaga do Drive 2 fotos de progresso e o registro privado.');
  await erase.check();
  await dialog.getByRole('button', { name: 'Continuar' }).click();

  // A segunda confirmação diz exatamente o que será apagado; cancelar não apaga nada.
  const confirm = page.getByRole('dialog', { name: 'Apagar a cópia do Drive?' });
  await expect(confirm).toContainText(
    'Serão apagados do seu Google Drive: 2 fotos de progresso e o registro privado. Não dá para desfazer. Nada é apagado deste aparelho. Se outro aparelho também estiver conectado, desconecte-o antes: ele enviaria tudo de novo.',
  );
  await expect(confirm.getByRole('button', { name: 'Apagar e desconectar' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Cancelar' }).click();
  await expect(confirm).toBeHidden();
  expect((await drive.files()).length).toBe(3);
  expect(await storedDrivePrefs(page)).toMatchObject({ connected: true });

  await disconnectRow(page).click();
  await erase.check();
  await dialog.getByRole('button', { name: 'Continuar' }).click();
  await confirm.getByRole('button', { name: 'Apagar e desconectar' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('Backup desligado e cópia do Drive apagada').first()).toBeVisible();
  await expect(connectButton(page)).toBeVisible();

  // O Drive ficou vazio (o manifesto saiu por último); o aparelho não perdeu nada.
  expect(await drive.files()).toEqual([]);
  const deletes = (await drive.log()).filter((entry) => entry.method === 'DELETE');
  expect(deletes.length).toBe(3);
  expect(await storedDrivePrefs(page)).toBeNull();
  expect(Object.keys(await storedPhotos(page)).length).toBe(2);
  expect(await privateDays(page)).toEqual([yesterday]);
});

test('diário de refeições: a foto vai para o Drive com o tipo e a legenda, e um celular novo a baixa', async ({
  page,
  browser,
  baseURL,
}) => {
  const driveNames = async () => (await drive.files()).map((file) => file.name).sort();
  const mealsIndex = async () => {
    const file = (await drive.files()).find((item) => item.name === 'refeicoes.json');
    return file ? JSON.parse(file.content.toString()) : null;
  };
  await denyCamera(page);
  await openApp(page);
  await connectDrive(page);
  // Sem refeições, nada delas existe no Drive: nem o índice.
  expect((await driveNames()).filter((name) => name !== 'manifest.json')).toEqual([]);

  // Uma foto de refeição: alguns segundos depois, o arquivo e o índice estão no Drive.
  await goTo(page, 'Registrar');
  await pickMeal(page, { color: '#7a4b2a', label: 'jantar' });
  const [id] = Object.keys(await storedMeals(page));
  await expect.poll(driveNames, { timeout: 15_000 }).toEqual([`${id}.jpg`, 'manifest.json', 'refeicoes.json'].sort());
  const local = (await storedMeals(page))[id];
  expect(sha((await drive.files()).find((file) => file.name === `${id}.jpg`).content)).toBe(local.sha);
  expect(await mealsIndex()).toMatchObject({ kind: 'drive-meals', version: 1, meals: [{ id, date: local.date }] });

  // O tipo e a legenda escolhidos depois também sobem (só o índice muda; a foto não é reenviada).
  const before = (await drive.log()).length;
  await mealThumbs(page).first().click();
  await mealViewer(page)
    .getByRole('group', { name: 'Tipo da refeição' })
    .getByRole('button', { name: 'Jantar' })
    .click();
  await mealViewer(page).getByRole('textbox', { name: 'Legenda (opcional)' }).fill('Sopa de legumes');
  await mealViewer(page).getByRole('textbox', { name: 'Legenda (opcional)' }).press('Enter');
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await mealsIndex()).meals[0], { timeout: 15_000 })
    .toMatchObject({ id, kind: 'dinner', caption: 'Sopa de legumes' });
  // O conteúdo da foto não sobe de novo: nenhum envio de arquivo toca nela.
  const photoFile = (await drive.files()).find((file) => file.name === `${id}.jpg`);
  const resent = (await driveWrites(before)).filter(
    (entry) => entry.path.startsWith('/upload/') && entry.path.includes(photoFile.id),
  );
  expect(resent).toEqual([]);
  expect(sha(photoFile.content)).toBe(local.sha);
  await openDriveSettings(page);
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
  await expect(section(page)).toContainText(/No Drive agora: .*1 refeição/);
  const original = (await storedMeals(page))[id];

  // O "celular novo": outro contexto, sem nada guardado. Conectar traz a refeição de volta.
  const device = { ...devices['iPhone 13'] };
  delete device.defaultBrowserType;
  const context = await browser.newContext({
    ...device,
    baseURL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    serviceWorkers: 'block',
  });
  const other = await context.newPage();
  const requests = watchRequests(other);
  try {
    await openApp(other);
    expect(await storedMeals(other)).toEqual({});
    await openDriveSettings(other);
    await connectButton(other).click();
    await expect(status(other)).toHaveText(/^Tudo salvo no Drive/, { timeout: 15_000 });
    const restored = (await storedMeals(other))[id];
    expect(restored).toMatchObject({
      date: original.date,
      kind: 'dinner',
      caption: 'Sopa de legumes',
      sha: original.sha,
      takenAt: original.takenAt,
      updatedAt: original.updatedAt,
    });
    expect(restored.thumbStored).toBeGreaterThan(0);
    await goTo(other, 'Registrar');
    await expect(mealThumbs(other).first()).toHaveAccessibleName(
      /^Jantar às \d\d:\d\d: Sopa de legumes\. Toque para ampliar$/,
    );

    // Excluída lá, sai do Drive e, na próxima sincronização, daqui também.
    await mealThumbs(other).first().click();
    await mealViewer(other).getByRole('button', { name: 'Excluir' }).click();
    await expect(mealThumbs(other)).toHaveCount(0);
    await expect.poll(driveNames, { timeout: 20_000 }).toEqual(['manifest.json', 'refeicoes.json']);
    expect((await mealsIndex()).meals).toMatchObject([{ id, deleted: true }]);
    await syncRow(page).click();
    await expect.poll(() => storedMeals(page)).toEqual({});
    await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
    await expectNoStoredToken(other);
  } finally {
    assertOnlyDriveCarriesData(requests, new URL(baseURL).origin);
    await context.close();
  }
});
