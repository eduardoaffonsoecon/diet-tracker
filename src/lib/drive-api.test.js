import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDriveMock, driveFetch } from '../../tests/e2e/mock-drive.js';
import {
  DriveApiError,
  DriveNetworkError,
  MULTIPART_MAX_BYTES,
  createDriveApi,
  isApiDisabledError,
  isQuotaError,
  isRetryableError,
} from './drive-api.js';

const BASE = 'https://drive.teste/api';

// Cliente sobre o Drive falso. `calls` guarda cada requisição que saiu (endereço e opções).
function setup({ baseUrl = BASE, before } = {}) {
  const drive = createDriveMock();
  const calls = [];
  const asked = [];
  let token = drive.issueToken();
  const fetchImpl = driveFetch(drive, baseUrl, {
    before: async (url, init) => {
      calls.push({ url: url.href, init });
      await before?.(url, init);
    },
  });
  const api = createDriveApi({
    baseUrl,
    fetchImpl,
    getToken: async (options) => {
      asked.push(options ?? null);
      if (options?.staleToken) token = drive.issueToken();
      return token;
    },
  });
  return { drive, api, calls, asked, currentToken: () => token };
}

const text = (content) => Buffer.from(content).toString();

test('cria, lista, baixa, substitui e apaga na pasta do app', async () => {
  const { drive, api, calls } = setup();
  const created = await api.upload({
    name: '2026-12-22_frente.jpg',
    content: new Blob([new Uint8Array([1, 2, 3, 250])]),
    contentType: 'image/jpeg',
    appProperties: { updatedAt: '2026-12-22T10:00:00.000Z' },
  });
  assert.equal(created.name, '2026-12-22_frente.jpg');
  await api.upload({ name: 'manifest.json', content: '{"ação":"é"}', contentType: 'application/json' });

  const files = await api.listFiles();
  assert.deepEqual(files.map((file) => file.name).sort(), ['2026-12-22_frente.jpg', 'manifest.json']);
  const photo = files.find((file) => file.id === created.id);
  assert.deepEqual(photo.appProperties, { updatedAt: '2026-12-22T10:00:00.000Z' });
  assert.equal(photo.size, '4');

  assert.deepEqual([...(await api.download(created.id))], [1, 2, 3, 250]);
  const manifest = files.find((file) => file.name === 'manifest.json');
  assert.equal(await api.download(manifest.id, { as: 'text' }), '{"ação":"é"}');

  // Substituir mantém o arquivo (mesmo id e nome) e troca o conteúdo e as propriedades.
  const replaced = await api.upload({
    id: created.id,
    name: 'ignorado.jpg',
    content: new Uint8Array([9, 9]),
    contentType: 'image/jpeg',
    appProperties: { updatedAt: '2026-12-23T10:00:00.000Z' },
  });
  assert.deepEqual([replaced.id, replaced.name], [created.id, '2026-12-22_frente.jpg']);
  assert.deepEqual([...(await api.download(created.id))], [9, 9]);
  assert.equal(
    drive.files().find((file) => file.id === created.id).appProperties.updatedAt,
    '2026-12-23T10:00:00.000Z',
  );

  await api.remove(created.id);
  await api.remove(created.id); // já não existe: conta como apagado
  assert.deepEqual(
    drive.files().map((file) => file.name),
    ['manifest.json'],
  );

  // Toda requisição pede só a pasta do app, sem cookies e sem cache.
  for (const { url, init } of calls) {
    assert.ok(url.startsWith(`${BASE}/`), url);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
  }
  const listing = new URL(calls.find(({ url }) => new URL(url).pathname === '/api/drive/v3/files').url);
  assert.equal(listing.searchParams.get('spaces'), 'appDataFolder');
  assert.equal(api.baseUrl, BASE);
});

test('a listagem segue as páginas até o fim', async () => {
  const { drive, api, calls } = setup();
  drive.seed(Array.from({ length: 7 }, (_, index) => ({ name: `arquivo-${index}.bin`, content: 'x' })));
  drive.set({ pageSize: 3 });
  const files = await api.listFiles();
  assert.equal(files.length, 7);
  assert.equal(calls.length, 3);
});

test('o token vai só no cabeçalho, nunca no endereço nem numa mensagem de erro', async () => {
  const { drive, api, calls, currentToken } = setup();
  drive.set({ quotaFull: true });
  const error = await api.upload({ name: 'manifest.json', content: '{}', contentType: 'application/json' }).then(
    () => null,
    (failure) => failure,
  );
  assert.ok(error instanceof DriveApiError);
  assert.deepEqual([error.status, error.reason], [403, 'storageQuotaExceeded']);
  const token = currentToken();
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${token}`);
  assert.equal(calls[0].url.includes(token), false);
  assert.equal(`${error.message} ${error.stack} ${JSON.stringify(error)}`.includes(token), false);
});

test('401: pede outro token uma vez e tenta de novo; se continuar, desiste', async () => {
  const { drive, api, asked } = setup();
  drive.seed([{ name: 'manifest.json', content: '{}' }]);
  await api.listFiles();
  drive.expireTokens();
  const files = await api.listFiles();
  assert.equal(files.length, 1);
  assert.equal(asked.length, 3);
  assert.equal(asked[0], null);
  assert.ok(asked[2].staleToken, 'o segundo pedido diz qual token foi recusado');
  assert.deepEqual(
    drive.log.map((entry) => `${entry.token} ${entry.status}`),
    ['valid 200', 'invalid 401', 'valid 200'],
  );

  // Um token que o Drive nunca aceita: duas tentativas, e o erro sobe.
  const stubborn = createDriveApi({ baseUrl: BASE, fetchImpl: driveFetch(drive, BASE), getToken: async () => 'falso' });
  const before = drive.log.length;
  await assert.rejects(stubborn.listFiles(), (error) => error instanceof DriveApiError && error.status === 401);
  assert.equal(drive.log.length - before, 2);
});

test('erros do Drive viram códigos: cheio, API desligada, servidor ocupado', async () => {
  const { drive, api } = setup();
  drive.set({ quotaFull: true });
  const full = await api.upload({ name: 'a.bin', content: 'x', contentType: 'text/plain' }).catch((error) => error);
  assert.deepEqual([isQuotaError(full), isRetryableError(full), isApiDisabledError(full)], [true, false, false]);

  drive.set({ quotaFull: false, apiDisabled: true });
  const disabled = await api.listFiles().catch((error) => error);
  assert.deepEqual(
    [isApiDisabledError(disabled), isQuotaError(disabled), isRetryableError(disabled)],
    [true, false, false],
  );

  drive.set({ apiDisabled: false, fail: { status: 503, match: 'GET', times: 1 } });
  const busy = await api.listFiles().catch((error) => error);
  assert.deepEqual([busy.status, isRetryableError(busy)], [503, true]);
  drive.set({ fail: { status: 403, reason: 'userRateLimitExceeded', match: 'GET', times: 1 } });
  assert.equal(isRetryableError(await api.listFiles().catch((error) => error)), true);
  drive.set({ fail: { status: 403, reason: 'insufficientPermissions', match: 'GET', times: 1 } });
  assert.equal(isRetryableError(await api.listFiles().catch((error) => error)), false);
  assert.deepEqual(await api.listFiles(), []);

  // Um motivo que não parece um código do Google não é repassado.
  const odd = createDriveApi({
    baseUrl: BASE,
    getToken: async () => 't',
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { errors: [{ reason: 'texto longo com espaços e dados' }] } }), {
        status: 400,
      }),
  });
  const failure = await odd.listFiles().catch((error) => error);
  assert.deepEqual([failure.status, failure.reason], [400, null]);
});

test('sem rede (ou com a conexão caindo no meio) o erro é de rede, para tentar depois', async () => {
  const offline = setup({
    before: () => {
      throw new TypeError('Failed to fetch');
    },
  });
  const error = await offline.api.listFiles().catch((failure) => failure);
  assert.ok(error instanceof DriveNetworkError);
  assert.equal(isRetryableError(error), true);

  const cut = createDriveApi({
    baseUrl: BASE,
    getToken: async () => 't',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => {
        throw new TypeError('network error');
      },
    }),
  });
  await assert.rejects(cut.download('abc'), DriveNetworkError);
});

test('o token nunca sai para outra origem: endereço de envio fora da API é recusado', async () => {
  const sent = [];
  // Um servidor que responde o começo do envio em duas partes apontando para outro lugar.
  const hijack = (location) =>
    createDriveApi({
      baseUrl: BASE,
      getToken: async () => 'segredo',
      fetchImpl: async (url, init) => {
        sent.push({ url, authorization: init.headers.Authorization });
        return new Response('', { status: 200, headers: { Location: location } });
      },
    });
  const big = new Uint8Array(MULTIPART_MAX_BYTES + 1);
  for (const location of [
    'https://evil.example/upload/drive/v3/files?upload_id=1',
    'https://drive.teste.evil.example/api/upload',
    'http://drive.teste/api/upload/drive/v3/files?upload_id=1', // outro esquema
    'https://drive.teste/outra-api/upload?upload_id=1', // mesma origem, fora do caminho configurado
    'https://drive.teste/api-falsa/upload?upload_id=1',
  ]) {
    sent.length = 0;
    await assert.rejects(
      hijack(location).upload({ name: 'grande.jpg', content: big, contentType: 'image/jpeg' }),
      TypeError,
      location,
    );
    assert.deepEqual(
      sent.map((request) => new URL(request.url).origin + new URL(request.url).pathname),
      [`${BASE}/upload/drive/v3/files`],
      location,
    );
  }

  // Sem o endereço de continuação, o envio falha sem mandar o arquivo a lugar nenhum.
  const missing = createDriveApi({
    baseUrl: BASE,
    getToken: async () => 't',
    fetchImpl: async () => new Response('', { status: 200 }),
  });
  const failure = await missing
    .upload({ name: 'grande.jpg', content: big, contentType: 'image/jpeg' })
    .catch((error) => error);
  assert.deepEqual([failure.status, failure.reason], [502, 'missingUploadSession']);
});

test('arquivo grande: envio em duas partes, dentro da API configurada', async () => {
  const { drive, api, calls } = setup();
  const big = new Uint8Array(MULTIPART_MAX_BYTES + 10).fill(7);
  const saved = await api.upload({
    name: '2026-12-22_lado.jpg',
    content: new Blob([big]),
    contentType: 'image/jpeg',
    appProperties: { updatedAt: '2026-12-22T10:00:00.000Z' },
  });
  const [file] = drive.files();
  assert.deepEqual([file.id, file.name, file.size], [saved.id, '2026-12-22_lado.jpg', String(big.length)]);
  assert.equal(file.appProperties.updatedAt, '2026-12-22T10:00:00.000Z');
  assert.deepEqual(
    calls.map(({ url, init }) => `${init.method} ${new URL(url).searchParams.get('uploadType')}`),
    ['POST resumable', 'PUT resumable'],
  );
});

test('a API pode ficar sob um caminho, e o padrão é o Google', async () => {
  const { api, calls } = setup({ baseUrl: 'http://localhost:9400/__drive/' });
  await api.listFiles();
  assert.ok(calls[0].url.startsWith('http://localhost:9400/__drive/drive/v3/files?'));
  const real = [];
  const standard = createDriveApi({
    getToken: async () => 't',
    fetchImpl: async (url) => {
      real.push(url);
      return new Response('{"files":[]}', { status: 200 });
    },
  });
  await standard.listFiles();
  assert.ok(real[0].startsWith('https://www.googleapis.com/drive/v3/files?'));
});
