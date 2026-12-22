// Apoio aos testes do backup no Google Drive (drive.spec.js), contra o Drive falso do servidor de
// testes. Nenhum teste fala com o Google de verdade.
import { CLIENT_ID, DRIVE_PATH, DRIVE_SCOPE, GSI_PATH, GSI_TOKEN_PATH } from './drive-constants.js';
import { MOCK, test as base, expect, mock } from './fixtures.js';

export { expect, mock };

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
// Nome dado ao registro privado nos testes: uma palavra que não aparece em nenhum outro lugar.
export const LABEL = 'Zarabatana';

const post = (path, data) =>
  fetch(`${MOCK}${path}`, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) });

// O Drive falso: estado e controles.
export const drive = {
  state: async () => (await fetch(`${MOCK}/__drive`)).json(),
  // Arquivos da pasta do app: [{ id, name, size, appProperties, content (Buffer) }].
  async files() {
    const { files } = await drive.state();
    return files.map(({ base64, ...file }) => ({ ...file, content: Buffer.from(base64, 'base64') }));
  },
  photoNames: async () =>
    (await drive.files())
      .map((file) => file.name)
      .filter((name) => name.endsWith('.jpg'))
      .sort(),
  // O manifesto (o único), já interpretado; null se não há.
  async manifest() {
    const manifests = (await drive.files()).filter((file) => file.name === 'manifest.json');
    expect(manifests.length, 'no máximo um manifesto').toBeLessThanOrEqual(1);
    return manifests.length ? JSON.parse(manifests[0].content.toString()) : null;
  },
  log: async () => (await drive.state()).log,
  // files: [{ name, content (Buffer) | text, appProperties }]
  seed: (files) =>
    post('/__drive/seed', {
      files: files.map(({ content, ...file }) => ({ ...file, ...(content && { base64: content.toString('base64') }) })),
    }),
  set: (patch) => post('/__drive/set', patch),
  expireTokens: () => post('/__drive/expire'),
};

// O endereço que o app Android simulado usa para pedir o token (native-fake.js, driveTokenUrl).
export const NATIVE_TOKEN_URL = `${MOCK}${GSI_TOKEN_PATH}?client_id=${encodeURIComponent(CLIENT_ID)}&scope=${encodeURIComponent(DRIVE_SCOPE)}`;

const isDriveUrl = (url) => url.startsWith(`${MOCK}${DRIVE_PATH}/`);
const isGoogleSignIn = (url) => url.startsWith(`${MOCK}${GSI_PATH}`) || url.startsWith(`${MOCK}${GSI_TOKEN_PATH}`);

// Guarda as requisições de uma página, para a trava de privacidade.
export function watchRequests(page, requests = []) {
  page.on('request', (request) => {
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postDataBuffer(),
      authorization: request.headers().authorization ?? null,
    });
  });
  return requests;
}

// Trava de privacidade com o backup ligado: as fotos e o registro privado só vão para o Drive
// (falso), com o token no cabeçalho; nada disso, nem o token, vai para o Firebase (falso) nem
// para qualquer outro lugar.
export function assertOnlyDriveCarriesData(requests, appOrigin) {
  const mockOrigin = new URL(MOCK).origin;
  expect(requests.length, 'a página fez requisições (o vigia está ligado)').toBeGreaterThan(0);
  for (const { url, method, body, authorization } of requests) {
    const { protocol, origin } = new URL(url);
    if (protocol === 'blob:' || protocol === 'data:') continue;
    expect([appOrigin, mockOrigin], `requisição para fora: ${method} ${url}`).toContain(origin);
    expect(url, `token no endereço: ${method} ${url}`).not.toMatch(/drive-token|access_token/);
    if (isDriveUrl(url)) {
      // Só as requisições ao Drive levam o token, e sempre no cabeçalho.
      expect(authorization, `sem token: ${method} ${url}`).toMatch(/^Bearer drive-token-\d+$/);
      continue;
    }
    expect(authorization, `token fora do Drive: ${method} ${url}`).toBeNull();
    if (origin === appOrigin) {
      expect(method, `${method} ${url}`).toBe('GET');
      expect(body, `corpo em ${method} ${url}`).toBeNull();
      continue;
    }
    if (isGoogleSignIn(url)) {
      expect(body, `corpo em ${method} ${url}`).toBeNull();
      continue;
    }
    // Firebase (falso): nem o caminho nem o corpo falam de fotos ou do registro privado.
    expect(url, `caminho indevido: ${method} ${url}`).not.toMatch(/photo|foto|thumb|image|privad|private|manifest/i);
    if (!body) continue;
    const text = body.toString('latin1');
    expect(body.includes(JPEG_MAGIC), `JPEG no corpo de ${method} ${url}`).toBe(false);
    expect(text, `foto ou registro privado no corpo de ${method} ${url}`).not.toMatch(
      /data:image|\/9j\/|base64|photo|foto|thumb|privad|private|manifest|zarabatana|drive-token/i,
    );
  }
}

// O banco (falso) não guarda nada das fotos, do registro privado nem do Drive.
export async function assertFirebaseIsClean() {
  const db = await (await fetch(`${MOCK}/__db`)).text();
  expect(db).not.toMatch(/photo|foto|thumb|data:image|\/9j\/|privad|private|manifest|zarabatana|drive-token/i);
  for (const line of await mock.log()) expect(line).not.toMatch(/photo|foto|thumb|privad|private|manifest|google/i);
  // O login do app (desligado neste build) não foi chamado, muito menos com um token do Drive.
  const auth = await (await fetch(`${MOCK}/__auth`)).json();
  expect(auth.calls).toEqual([]);
  expect(JSON.stringify(auth)).not.toMatch(/drive-token/);
}

export const test = base.extend({
  // Vigia de todos os testes do backup: liga sozinho e confere no fim.
  network: [
    async ({ page, baseURL }, use) => {
      const requests = watchRequests(page);
      await use(requests);
      assertOnlyDriveCarriesData(requests, new URL(baseURL).origin);
      await assertFirebaseIsClean();
    },
    { auto: true },
  ],
});

// Registro privado já em uso no aparelho antes de o app abrir (uma vez só: ao recarregar, vale o
// que o app gravou).
export const seedPrivate = (page, days, at = '2026-06-01T12:00:00.000Z') =>
  page.addInitScript(
    ([log, prefs]) => {
      if (sessionStorage.getItem('e2e-drive-seeded')) return;
      sessionStorage.setItem('e2e-drive-seeded', '1');
      localStorage.setItem('diet-private-log', log);
      localStorage.setItem('diet-private-prefs', prefs);
    },
    [
      JSON.stringify({ v: 2, days: Object.fromEntries(days.map((date) => [date, { on: true, at }])) }),
      JSON.stringify({
        enabled: true,
        hideNumbers: false,
        label: LABEL,
        icon: 'flame',
        named: true,
        labelAt: at,
        iconAt: at,
      }),
    ],
  );

export const privateDays = (page) =>
  page.evaluate(() => {
    const days = JSON.parse(localStorage.getItem('diet-private-log') ?? '{}').days ?? {};
    return Object.keys(days)
      .filter((date) => days[date].on)
      .sort();
  });

// A seção de Ajustes e os pedaços dela.
export const section = (page) => page.locator('[data-drive-backup]');
export const status = (page) => page.locator('[data-drive-status]');

export async function openDriveSettings(page) {
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(section(page)).toBeVisible();
  await section(page).scrollIntoViewIfNeeded();
}

// Toca em Conectar e espera a primeira sincronização terminar.
export async function connectDrive(page) {
  await openDriveSettings(page);
  await section(page).getByRole('button', { name: 'Conectar ao Google Drive' }).click();
  await expect(status(page)).toHaveText(/^Tudo salvo no Drive/);
}

// O que o aparelho guardou do backup (nunca o token).
export const storedDrivePrefs = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('diet-drive') ?? 'null'));

// Nada do que o app guarda no aparelho contém um token do Drive.
export async function expectNoStoredToken(page) {
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stored).not.toMatch(/drive-token|access_token|Bearer/);
}
