import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDriveMock, driveFetch } from '../../tests/e2e/mock-drive.js';
import { DriveApiError, DriveNetworkError, createDriveApi } from './drive-api.js';
import { DriveAuthError, createNativeDriveAuth } from './drive-auth.js';
import { buildManifest, parseManifest } from './drive-merge.js';
import { createDrivePrefs } from './drive-prefs.js';
import {
  CHANGE_DEBOUNCE_MS,
  CHECKPOINT_EVERY,
  DriveSyncError,
  RETRY_DELAYS_MS,
  createDriveSync,
  describeFailure,
} from './drive-sync.js';
import { createMemoryBackend, createPhotoStore } from './photos.js';
import { createPrivateLog } from './private-log.js';
import { createPrivatePrefs } from './private-prefs.js';

const BASE = 'https://drive.teste';
const TODAY = '2026-12-22';

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

// Um "JPEG" mínimo, com as dimensões no cabeçalho e um enchimento que identifica a foto.
function fakeJpeg(fill = 7, size = 64) {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00];
  const bytes = new Uint8Array(size).fill(fill);
  bytes.set(head);
  return bytes;
}
const photo = (fill = 7) => ({ full: fakeJpeg(fill), thumb: fakeJpeg(fill, 32), width: 1200, height: 1600 });
// O último byte diz qual foto é.
const fillOf = (bytes) => bytes.at(-1);

// O mundo dos testes: um Drive falso e um relógio só, que anda um segundo a cada consulta.
function world() {
  let time = Date.parse('2026-12-22T10:00:00.000Z');
  const tick = () => (time += 1000);
  const drive = createDriveMock({ now: () => new Date(tick()) });
  return { drive, tick };
}

// Um aparelho: acervos em memória, o motor de sincronização de verdade, o cliente do Drive de
// verdade e o Drive falso no lugar da rede. `skew` atrasa ou adianta o relógio dele.
function device({ drive, tick }, { skew = 0, backend = createMemoryBackend() } = {}) {
  const now = () => new Date(tick() + skew);
  const stamp = () => now().toISOString();
  const storage = memoryStorage();
  const photos = createPhotoStore({ backend, now, today: () => TODAY, storage: null, createObjectURL: () => 'blob:x' });
  const privateLog = createPrivateLog({ storage, events: null, now: stamp });
  const privatePrefs = createPrivatePrefs({ storage, events: null, now: stamp });
  const prefs = createDrivePrefs({ storage, events: null });

  const net = { online: true, before: null };
  const native = { calls: [], answer: () => ({ status: 'granted', accessToken: drive.issueToken() }) };
  const auth = createNativeDriveAuth({
    authorize: async ({ interactive }) => {
      native.calls.push(interactive ? 'tela' : 'silencioso');
      return native.answer({ interactive });
    },
    clearToken: async () => {
      native.calls.push('clearToken');
    },
    now: () => tick(),
  });

  let timerId = 0;
  const timers = new Map();
  const unreadable = new Set();
  const sync = createDriveSync({
    photos,
    privateLog,
    privatePrefs,
    prefs,
    auth,
    makeApi: (getToken) =>
      createDriveApi({
        baseUrl: BASE,
        getToken,
        fetchImpl: driveFetch(drive, BASE, {
          before: async (url, init) => {
            if (!net.online) throw new TypeError('Failed to fetch');
            await net.before?.(url, init);
          },
        }),
      }),
    prepare: async (bytes) => {
      if (bytes[0] !== 0xff || unreadable.has(fillOf(bytes))) throw new Error('não é uma imagem');
      return { full: bytes, thumb: fakeJpeg(fillOf(bytes), 32), width: 1200, height: 1600 };
    },
    now,
    isOnline: () => net.online,
    setTimer: (task, ms) => {
      timers.set(++timerId, { task, ms });
      return timerId;
    },
    clearTimer: (id) => timers.delete(id),
  });

  const states = [];
  sync.subscribe(() => states.push(sync.getStatus()));

  return {
    photos,
    privateLog,
    privatePrefs,
    prefs,
    storage,
    sync,
    net,
    native,
    timers,
    states,
    unreadable,
    status: () => sync.getStatus(),
    // Roda os temporizadores pendentes (a espera depois de uma mudança, uma nova tentativa) e
    // espera a rodada terminar.
    async flush() {
      for (const [id, timer] of [...timers]) {
        timers.delete(id);
        timer.task();
      }
      await sync.whenIdle();
    },
    async connect() {
      sync.start();
      const result = await sync.connect();
      await sync.whenIdle();
      return result;
    },
    // O acervo como outro aparelho o veria: chave → carimbo (ou "excluída").
    async inventory() {
      return Object.fromEntries(
        (await photos.list()).map((item) => [
          `${item.date}|${item.pose}`,
          item.deleted ? `excluída ${item.updatedAt}` : item.updatedAt,
        ]),
      );
    },
    async fill(date, pose) {
      const blob = await photos.getBlob(date, pose);
      return blob ? fillOf(new Uint8Array(await blob.arrayBuffer())) : null;
    },
  };
}

const photoFiles = (drive) => drive.files().filter((file) => file.name.endsWith('.jpg'));
const manifestOf = (drive) => {
  const files = drive.files().filter((file) => file.name === 'manifest.json');
  assert.equal(files.length, 1, 'um manifesto só');
  return JSON.parse(files[0].content.toString());
};
// A requisição envia uma foto (e não o manifesto)?
const isPhotoUpload = async (init) =>
  init.method === 'POST' && init.body instanceof Blob && (await init.body.slice(0, 600).text()).includes('image/jpeg');
// Requisições de escrita que o Drive recebeu desde `from`: "MÉTODO caminho".
const writes = (drive, from = 0) =>
  drive.log
    .slice(from)
    .filter((entry) => entry.method !== 'GET')
    .map((entry) => `${entry.method} ${entry.path.replace(/file-\d+/, '{id}')}`);

test('conectar faz a primeira cópia: fotos, manifesto e registro privado; repetir não grava nada', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  await a.photos.put('2026-12-20', 'side', photo(2));
  await a.photos.put('2026-12-22', 'front', photo(3));
  await a.photos.put('2026-12-19', 'front', photo(4));
  await a.photos.remove('2026-12-19', 'front');
  a.privateLog.set('2026-12-21', true, TODAY);
  a.privatePrefs.rename('Treino', 'flame');

  assert.deepEqual(
    { available: a.status().available, connected: a.status().connected, state: a.status().state },
    { available: true, connected: false, state: 'off' },
  );
  a.sync.start();
  await a.sync.whenIdle();
  assert.equal(w.drive.log.length, 0, 'desligado, nada sai do aparelho');

  assert.deepEqual(await a.connect(), { ok: true });
  assert.deepEqual(a.native.calls, ['tela']);
  const status = a.status();
  assert.deepEqual(
    { state: status.state, step: status.step, error: status.error, busy: status.busy, remote: status.remote },
    { state: 'synced', step: null, error: null, busy: null, remote: { photos: 3, privateLog: true } },
  );
  assert.equal(status.lastSyncAt, a.prefs.get().lastSyncAt);
  assert.ok(status.lastSyncAt);

  assert.deepEqual(
    photoFiles(w.drive)
      .map((file) => file.name)
      .sort(),
    ['2026-12-20_frente.jpg', '2026-12-20_lado.jpg', '2026-12-22_frente.jpg'],
  );
  const local = await a.photos.list();
  for (const file of photoFiles(w.drive)) {
    const item = local.find((entry) => entry.fileName === file.name);
    assert.equal(file.appProperties.updatedAt, item.updatedAt);
    assert.equal(file.mimeType, 'image/jpeg');
    assert.equal(file.size, '64');
  }
  const manifest = manifestOf(w.drive);
  assert.deepEqual(
    manifest.photos.map((record) => `${record.date}|${record.pose}${record.deleted ? ' excluída' : ''}`),
    ['2026-12-19|front excluída', '2026-12-20|front', '2026-12-20|side', '2026-12-22|front'],
  );
  assert.deepEqual(Object.keys(manifest.privateLog.days), ['2026-12-21']);
  assert.equal(manifest.privateLog.label.value, 'Treino');
  assert.equal(manifest.privateLog.icon.value, 'flame');
  // O envio mostrou o progresso das fotos.
  assert.deepEqual(
    a.states.filter((state) => state.step === 'upload').map((state) => state.progress),
    [0, 1, 2].map((done) => ({ done, total: 3 })),
  );

  // Outra rodada, sem nada novo: só leituras.
  const before = w.drive.log.length;
  await a.sync.syncNow();
  assert.deepEqual(writes(w.drive, before), []);
  assert.equal(a.status().state, 'synced');
  // Em nenhum momento um token ficou guardado no aparelho.
  assert.equal([...a.storage.data.values()].join(' ').includes('drive-token'), false);
});

test('aparelho novo: ao conectar, tudo volta do Drive, com o progresso do download', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  await a.photos.put('2026-12-21', 'side', photo(2));
  await a.photos.put('2026-12-22', 'front', photo(3));
  a.privateLog.set('2026-12-20', true, TODAY);
  a.privateLog.set('2026-12-21', true, TODAY);
  a.privateLog.set('2026-12-21', false, TODAY);
  a.privatePrefs.rename('Meu registro', 'heart');
  await a.connect();

  const b = device(w);
  const before = w.drive.log.length;
  await b.connect();
  assert.deepEqual(await b.inventory(), await a.inventory());
  assert.deepEqual(
    [await b.fill('2026-12-20', 'front'), await b.fill('2026-12-21', 'side'), await b.fill('2026-12-22', 'front')],
    [1, 2, 3],
  );
  assert.deepEqual(b.privateLog.records(), a.privateLog.records());
  assert.deepEqual(b.privateLog.list(), ['2026-12-20']);
  assert.deepEqual([b.privatePrefs.get().label, b.privatePrefs.get().icon], ['Meu registro', 'heart']);
  assert.equal((await b.photos.list())[0].takenAt, (await a.photos.list())[0].takenAt);
  // As mais recentes chegam primeiro, e a tela acompanha.
  assert.deepEqual(
    b.states.filter((state) => state.step === 'download').map((state) => state.progress),
    [0, 1, 2].map((done) => ({ done, total: 3 })),
  );
  // O aparelho novo só leu: nada foi enviado nem regravado, e o que chegou não agenda outro envio.
  assert.deepEqual(writes(w.drive, before), []);
  assert.equal(b.timers.size, 0);
  assert.deepEqual(b.status().remote, { photos: 3, privateLog: true });
});

test('uma mudança aqui sobe sozinha alguns segundos depois; o que chega do Drive não volta como eco', async () => {
  const w = world();
  const a = device(w);
  await a.connect();
  assert.equal(a.status().state, 'synced');

  await a.photos.put('2026-12-22', 'front', photo(5));
  assert.equal(a.status().state, 'pending');
  assert.deepEqual(
    [...a.timers.values()].map((timer) => timer.ms),
    [CHANGE_DEBOUNCE_MS],
  );
  // Outra mudança dentro da espera: continua um temporizador só.
  a.privateLog.set('2026-12-22', true, TODAY);
  a.privatePrefs.rename('Nome novo');
  assert.equal(a.timers.size, 1);
  // Uma preferência que não sincroniza não agenda nada.
  await a.flush();
  a.privatePrefs.set({ hideNumbers: true });
  assert.equal(a.timers.size, 0);

  assert.equal(a.status().state, 'synced');
  assert.equal(photoFiles(w.drive).length, 1);
  assert.equal(manifestOf(w.drive).privateLog.label.value, 'Nome novo');

  // Refazer a foto substitui o arquivo (o mesmo id), e excluir tira o arquivo e deixa a lápide.
  const [file] = photoFiles(w.drive);
  await a.photos.put('2026-12-22', 'front', photo(6));
  await a.flush();
  assert.deepEqual(
    photoFiles(w.drive).map((entry) => [entry.id, fillOf(entry.content)]),
    [[file.id, 6]],
  );
  await a.photos.remove('2026-12-22', 'front');
  await a.flush();
  assert.equal(photoFiles(w.drive).length, 0);
  assert.equal(manifestOf(w.drive).photos[0].deleted, true);
  assert.deepEqual(a.status().remote, { photos: 0, privateLog: true });
});

test('dois aparelhos, cada um na sua vez, chegam ao mesmo acervo', async () => {
  const w = world();
  const a = device(w);
  const b = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  await a.photos.put('2026-12-21', 'front', photo(2));
  await a.connect();
  await b.connect();

  // Mudanças dos dois lados antes de qualquer um sincronizar de novo.
  await a.photos.put('2026-12-20', 'front', photo(11)); // A refaz
  await b.photos.remove('2026-12-21', 'front'); // B exclui
  await b.photos.put('2026-12-22', 'side', photo(3)); // B tira uma nova
  a.privateLog.set('2026-12-20', true, TODAY);
  b.privateLog.set('2026-12-21', true, TODAY);
  b.privatePrefs.rename('Do B', 'lock');
  a.privatePrefs.setIcon('heart'); // escolha mais nova que a do B

  await a.flush();
  await b.flush();
  await a.sync.syncNow();
  await b.sync.syncNow();

  assert.deepEqual(await a.inventory(), await b.inventory());
  assert.deepEqual(Object.keys(await a.inventory()).sort(), [
    '2026-12-20|front',
    '2026-12-21|front',
    '2026-12-22|side',
  ]);
  assert.match((await a.inventory())['2026-12-21|front'], /^excluída /);
  assert.deepEqual([await a.fill('2026-12-20', 'front'), await b.fill('2026-12-20', 'front')], [11, 11]);
  assert.deepEqual([await a.fill('2026-12-22', 'side'), await b.fill('2026-12-22', 'side')], [3, 3]);
  assert.deepEqual(a.privateLog.records(), b.privateLog.records());
  assert.deepEqual(a.privateLog.list(), ['2026-12-20', '2026-12-21']);
  for (const each of [a, b]) {
    assert.deepEqual([each.privatePrefs.get().label, each.privatePrefs.get().icon], ['Do B', 'heart']);
    assert.equal(each.status().state, 'synced');
  }
  assert.deepEqual(
    photoFiles(w.drive)
      .map((file) => file.name)
      .sort(),
    ['2026-12-20_frente.jpg', '2026-12-22_lado.jpg'],
  );

  // Assentado: mais uma volta de cada um não grava nada.
  const before = w.drive.log.length;
  await a.sync.syncNow();
  await b.sync.syncNow();
  assert.deepEqual(writes(w.drive, before), []);
});

test('exclusão contra foto refeita: a mudança mais nova vence nos dois aparelhos', async () => {
  // A exclui e, depois, B refaz a mesma foto: ela fica.
  {
    const w = world();
    const a = device(w);
    const b = device(w);
    await a.photos.put('2026-12-22', 'front', photo(1));
    await a.connect();
    await b.connect();
    await a.photos.remove('2026-12-22', 'front');
    await b.photos.put('2026-12-22', 'front', photo(2));
    await a.flush();
    assert.equal(photoFiles(w.drive).length, 0);
    await b.flush();
    await a.sync.syncNow();
    assert.deepEqual([await a.fill('2026-12-22', 'front'), await b.fill('2026-12-22', 'front')], [2, 2]);
    assert.deepEqual(await a.inventory(), await b.inventory());
    assert.equal(manifestOf(w.drive).photos[0].deleted, undefined);
  }
  // B refaz e, depois, A exclui: ela sai dos dois, mesmo com B sincronizando primeiro.
  {
    const w = world();
    const a = device(w);
    const b = device(w);
    await a.photos.put('2026-12-22', 'front', photo(1));
    await a.connect();
    await b.connect();
    await b.photos.put('2026-12-22', 'front', photo(2));
    await a.photos.remove('2026-12-22', 'front');
    await b.flush();
    await a.flush();
    await b.sync.syncNow();
    assert.deepEqual([await a.fill('2026-12-22', 'front'), await b.fill('2026-12-22', 'front')], [null, null]);
    assert.deepEqual(await a.inventory(), await b.inventory());
    assert.equal(photoFiles(w.drive).length, 0);
    assert.equal(manifestOf(w.drive).photos[0].deleted, true);
  }
});

test('rodada interrompida no meio dos envios: a próxima continua de onde parou', async () => {
  const w = world();
  const a = device(w);
  const total = 2 * CHECKPOINT_EVERY + 5;
  for (let index = 0; index < total; index += 1) {
    const day = String(index + 1).padStart(2, '0');
    await a.photos.put(`2026-11-${day}`, 'front', photo(index + 1));
  }
  // A conexão cai no 13º envio de foto.
  let sent = 0;
  a.net.before = async (url, init) => {
    if ((await isPhotoUpload(init)) && ++sent === 13) a.net.online = false;
    if (!a.net.online) throw new TypeError('Failed to fetch');
  };
  await a.connect();
  assert.equal(a.status().state, 'offline');
  assert.equal(photoFiles(w.drive).length, 12);
  // O manifesto foi regravado no caminho e só lista fotos que já estão no Drive.
  assert.equal(manifestOf(w.drive).photos.length, CHECKPOINT_EVERY);
  assert.equal((await a.photos.list()).length, total, 'nada se perde no aparelho');
  assert.deepEqual(
    [...a.timers.values()].map((timer) => timer.ms),
    [RETRY_DELAYS_MS[0]],
  );

  // A conexão volta: só as 13 que faltavam sobem.
  a.net.online = true;
  a.net.before = null;
  const before = w.drive.log.length;
  a.sync.wake('online');
  await a.sync.whenIdle();
  assert.equal(a.status().state, 'synced');
  assert.equal(writes(w.drive, before).filter((entry) => entry === 'POST /upload/drive/v3/files').length, total - 12);
  assert.equal(photoFiles(w.drive).length, total);
  assert.equal(manifestOf(w.drive).photos.length, total);
  assert.equal(a.timers.size, 0);

  // Outro aparelho recebe as 25.
  const b = device(w);
  await b.connect();
  assert.deepEqual(await b.inventory(), await a.inventory());
});

test('falhas passageiras: novas tentativas com espera crescente, e a volta ao normal', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-22', 'front', photo(1));
  a.net.online = false;
  await a.connect();
  assert.deepEqual([a.status().state, a.status().error], ['offline', null]);
  const waits = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    waits.push([...a.timers.values()].map((timer) => timer.ms));
    await a.flush();
  }
  assert.deepEqual(waits, [[RETRY_DELAYS_MS[0]], [RETRY_DELAYS_MS[1]], [RETRY_DELAYS_MS[2]], [RETRY_DELAYS_MS[2]]]);
  assert.equal(w.drive.log.length, 0);

  // O servidor do Google com problema também é passageiro.
  a.net.online = true;
  w.drive.set({ fail: { status: 503, match: 'GET', times: 1 } });
  await a.flush();
  assert.deepEqual([a.status().state, a.status().error], ['error', 'server']);
  await a.flush();
  assert.equal(a.status().state, 'synced');
  assert.equal(photoFiles(w.drive).length, 1);
  assert.equal(a.timers.size, 0);
});

test('relógio atrasado: a mudança feita por último continua vencendo', async () => {
  const w = world();
  const a = device(w);
  const b = device(w, { skew: -400 * 24 * 60 * 60 * 1000 }); // mais de um ano atrás
  await a.photos.put('2026-12-22', 'front', photo(1));
  a.privateLog.set('2026-12-22', true, TODAY);
  await a.connect();
  await b.connect();
  assert.equal(await b.fill('2026-12-22', 'front'), 1);

  // B, com o relógio errado, refaz a foto e desmarca o dia: são as mudanças mais novas.
  await b.photos.put('2026-12-22', 'front', photo(2));
  b.privateLog.set('2026-12-22', false, TODAY);
  await b.flush();
  await a.sync.syncNow();
  assert.equal(await a.fill('2026-12-22', 'front'), 2);
  assert.deepEqual(a.privateLog.list(), []);
  assert.deepEqual(await a.inventory(), await b.inventory());
  // A última sincronização é contada no relógio do próprio aparelho.
  assert.ok(b.status().lastSyncAt < a.status().lastSyncAt);
});

test('manifesto ilegível ou ausente: vale como vazio, é refeito, e nada daqui é apagado', async () => {
  for (const content of ['{ isto não é json', JSON.stringify({ app: 'outro' }), null]) {
    const w = world();
    const earlier = device(w);
    await earlier.photos.put('2026-12-19', 'side', photo(9));
    await earlier.connect();
    // O manifesto some ou é estragado; os arquivos das fotos continuam no Drive.
    const [old] = w.drive.files().filter((file) => file.name === 'manifest.json');
    w.drive.remove(old.id);
    if (content !== null) w.drive.seed([{ name: 'manifest.json', content }]);

    const a = device(w);
    await a.photos.put('2026-12-22', 'front', photo(1));
    await a.photos.put('2026-12-21', 'front', photo(2));
    await a.photos.remove('2026-12-21', 'front');
    a.privateLog.set('2026-12-22', true, TODAY);
    await a.connect();

    assert.equal(a.status().state, 'synced', String(content));
    const inventory = await a.inventory();
    assert.deepEqual(Object.keys(inventory).sort(), ['2026-12-19|side', '2026-12-21|front', '2026-12-22|front']);
    assert.equal(await a.fill('2026-12-22', 'front'), 1);
    assert.equal(await a.fill('2026-12-19', 'side'), 9, 'a foto que só estava no Drive volta');
    assert.deepEqual(a.privateLog.list(), ['2026-12-22']);
    const manifest = manifestOf(w.drive);
    assert.equal(parseManifest(JSON.stringify(manifest)).damaged, false);
    assert.equal(manifest.photos.length, 3);
    assert.equal(photoFiles(w.drive).length, 2);
    // O arquivo ilegível fica guardado com outro nome, uma vez só.
    await a.sync.syncNow();
    const kept = w.drive.files().filter((file) => file.name.startsWith('manifest-ilegivel-'));
    assert.equal(kept.length, content === null ? 0 : 1);
  }
});

test('manifesto de um formato mais novo: para, avisa e não mexe em nada', async () => {
  const w = world();
  w.drive.seed([
    { name: 'manifest.json', content: JSON.stringify({ ...buildManifest([], null), version: 2, novidade: true }) },
    { name: '2026-12-22_frente.jpg', content: fakeJpeg(9), appProperties: { updatedAt: '2026-12-22T09:00:00.000Z' } },
  ]);
  const snapshot = JSON.stringify(w.drive.files());
  const a = device(w);
  await a.photos.put('2026-12-22', 'front', photo(1));
  await a.photos.put('2026-12-20', 'side', photo(2));
  a.privateLog.set('2026-12-22', true, TODAY);
  await a.connect();

  assert.deepEqual([a.status().state, a.status().error, a.status().lastSyncAt], ['error', 'newer_format', null]);
  assert.deepEqual(writes(w.drive), []);
  assert.equal(JSON.stringify(w.drive.files()), snapshot);
  assert.deepEqual([await a.fill('2026-12-22', 'front'), await a.fill('2026-12-20', 'side')], [1, 2]);
  assert.deepEqual(a.privateLog.list(), ['2026-12-22']);
  assert.equal(a.timers.size, 0, 'não adianta tentar de novo sozinho');
});

test('Drive cheio: diz que está cheio, não perde nada e segue quando houver espaço', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-22', 'front', photo(1));
  a.privateLog.set('2026-12-22', true, TODAY);
  w.drive.set({ quotaFull: true });
  await a.connect();
  assert.deepEqual([a.status().state, a.status().error, a.status().connected], ['error', 'quota', true]);
  assert.equal(a.timers.size, 0);
  assert.equal(await a.fill('2026-12-22', 'front'), 1);
  // Continua dando para usar o app: a mudança fica esperando.
  await a.photos.put('2026-12-21', 'front', photo(2));
  assert.deepEqual(a.privateLog.list(), ['2026-12-22']);

  w.drive.set({ quotaFull: false });
  await a.sync.syncNow();
  assert.equal(a.status().state, 'synced');
  assert.equal(photoFiles(w.drive).length, 2);

  // A API do Drive desligada no projeto do Google também vira um aviso próprio.
  w.drive.set({ apiDisabled: true });
  await a.sync.syncNow();
  assert.deepEqual([a.status().state, a.status().error], ['error', 'api_disabled']);
});

test('token recusado (401): pega outro e continua; sem consentimento, pede um toque', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-22', 'front', photo(1));
  await a.connect();

  // O token venceu no Google: a rodada troca o token sozinha.
  w.drive.expireTokens();
  await a.photos.put('2026-12-21', 'front', photo(2));
  const before = w.drive.log.length;
  a.native.calls.length = 0;
  await a.flush();
  assert.equal(a.status().state, 'synced');
  assert.equal(photoFiles(w.drive).length, 2);
  assert.deepEqual(
    w.drive.log.slice(before, before + 2).map((entry) => entry.status),
    [401, 200],
  );
  assert.equal(w.drive.log.slice(before).filter((entry) => entry.status === 401).length, 1);
  assert.deepEqual(a.native.calls, ['clearToken', 'silencioso']);

  // A pessoa tirou a permissão na conta do Google: sem tela, não há token.
  w.drive.expireTokens();
  a.native.answer = ({ interactive }) =>
    interactive ? { status: 'granted', accessToken: w.drive.issueToken() } : { status: 'needs_consent' };
  await a.photos.put('2026-12-20', 'front', photo(3));
  await a.flush();
  assert.deepEqual([a.status().state, a.status().error, a.status().connected], ['needs_auth', null, true]);
  assert.equal(a.timers.size, 0);
  assert.equal(await a.fill('2026-12-20', 'front'), 3);
  // Voltar para o app não abre a tela do Google.
  a.native.calls.length = 0;
  a.sync.wake('resume');
  await a.sync.whenIdle();
  assert.equal(a.native.calls.includes('tela'), false);
  assert.equal(a.status().state, 'needs_auth');

  // "Toque para reconectar": com o toque, a tela do Google pode aparecer.
  await a.sync.syncNow();
  assert.equal(a.status().state, 'synced');
  assert.equal(photoFiles(w.drive).length, 3);

  // A pessoa fecha a tela do Google ao reconectar: continua pedindo o toque.
  w.drive.expireTokens();
  a.native.answer = ({ interactive }) => (interactive ? { status: 'cancelled' } : { status: 'needs_consent' });
  await a.photos.put('2026-12-19', 'front', photo(4));
  await a.flush();
  await a.sync.syncNow();
  assert.equal(a.status().state, 'needs_auth');
});

test('conectar sem sucesso: nada muda e o motivo volta para a tela', async () => {
  const w = world();
  const a = device(w);
  a.sync.start();
  for (const [answer, code] of [
    [{ status: 'cancelled' }, 'cancelled'],
    [{ status: 'denied' }, 'denied'],
    [{ status: 'unavailable' }, 'unavailable'],
    [{ status: 'misconfigured' }, 'misconfigured'],
    [{ status: 'offline' }, 'offline'],
  ]) {
    a.native.answer = () => answer;
    assert.deepEqual(await a.sync.connect(), { ok: false, code });
    assert.deepEqual([a.status().connected, a.status().state, a.status().busy], [false, 'off', null]);
  }
  assert.equal(w.drive.log.length, 0);
  assert.equal(a.storage.data.size, 0);
});

test('sem Google Play services depois de conectado: avisa e não tenta de novo sozinho', async () => {
  const w = world();
  const a = device(w);
  await a.connect();
  w.drive.expireTokens();
  a.native.answer = () => ({ status: 'unavailable' });
  await a.photos.put('2026-12-22', 'front', photo(1));
  await a.flush();
  assert.deepEqual([a.status().state, a.status().error], ['error', 'unavailable']);
  assert.equal(a.timers.size, 0);
  assert.equal(await a.fill('2026-12-22', 'front'), 1);
});

test('voltar para o app logo depois de sincronizar não repete a rodada; a conexão voltando, sim', async () => {
  const w = world();
  const a = device(w);
  await a.connect();
  const before = w.drive.log.length;
  a.sync.wake('resume');
  await a.sync.whenIdle();
  assert.equal(w.drive.log.length, before);
  a.sync.wake('online');
  await a.sync.whenIdle();
  assert.ok(w.drive.log.length > before);
  // Passado um tempo, voltar para o app sincroniza (é como chegam as mudanças de outro aparelho).
  for (let second = 0; second < 61; second += 1) w.tick();
  const later = w.drive.log.length;
  a.sync.wake('resume');
  await a.sync.whenIdle();
  assert.ok(w.drive.log.length > later);
});

test('desconectar mantendo a cópia: o Drive fica como está e o aparelho para de enviar', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-22', 'front', photo(1));
  a.privateLog.set('2026-12-22', true, TODAY);
  await a.connect();
  const snapshot = JSON.stringify(w.drive.files());
  const before = w.drive.log.length;

  assert.deepEqual(await a.sync.disconnect(), { ok: true });
  assert.deepEqual(
    {
      connected: a.status().connected,
      state: a.status().state,
      lastSyncAt: a.status().lastSyncAt,
      busy: a.status().busy,
    },
    { connected: false, state: 'off', lastSyncAt: null, busy: null },
  );
  assert.equal(JSON.stringify(w.drive.files()), snapshot);
  assert.equal(w.drive.log.length, before);
  assert.equal(a.native.calls.at(-1), 'clearToken');
  assert.equal(a.storage.data.has('diet-drive'), false);
  // Os dados do aparelho continuam, e mudanças novas não saem mais.
  assert.equal(await a.fill('2026-12-22', 'front'), 1);
  await a.photos.put('2026-12-21', 'front', photo(2));
  a.privateLog.set('2026-12-21', true, TODAY);
  assert.equal(a.timers.size, 0);
  a.sync.wake('online');
  await a.sync.syncNow();
  assert.equal(w.drive.log.length, before);

  // Conectar de novo retoma de onde estava.
  await a.connect();
  assert.equal(photoFiles(w.drive).length, 2);
});

test('desconectar apagando a cópia: a pasta do app no Drive fica vazia, o aparelho não perde nada', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-22', 'front', photo(1));
  await a.photos.put('2026-12-21', 'side', photo(2));
  a.privateLog.set('2026-12-22', true, TODAY);
  await a.connect();
  assert.equal(w.drive.files().length, 3);

  // Sem conexão não dá para apagar: continua conectado e diz por quê.
  a.net.online = false;
  assert.deepEqual(await a.sync.disconnect({ erase: true }), { ok: false, state: 'offline', error: null });
  assert.deepEqual([a.status().connected, a.status().busy], [true, null]);
  assert.equal(w.drive.files().length, 3);

  a.net.online = true;
  const before = w.drive.log.length;
  assert.deepEqual(await a.sync.disconnect({ erase: true }), { ok: true });
  assert.equal(w.drive.files().length, 0);
  // O manifesto é o último a sair.
  const deleted = w.drive.log.slice(before).filter((entry) => entry.method === 'DELETE');
  assert.equal(deleted.length, 3);
  assert.deepEqual([a.status().connected, a.status().state], [false, 'off']);
  assert.deepEqual([await a.fill('2026-12-22', 'front'), await a.fill('2026-12-21', 'side')], [1, 2]);
  assert.deepEqual(a.privateLog.list(), ['2026-12-22']);
  assert.ok(a.states.some((state) => state.busy === 'erasing' && state.progress?.total === 3));
});

test('desconectar no meio de uma rodada: ela para e nada mais é enviado', async () => {
  const w = world();
  const a = device(w);
  for (const day of ['01', '02', '03', '04', '05']) await a.photos.put(`2026-12-${day}`, 'front', photo(Number(day)));
  let disconnecting = null;
  let uploads = 0;
  a.net.before = async (url, init) => {
    if ((await isPhotoUpload(init)) && ++uploads === 2) disconnecting = a.sync.disconnect();
  };
  a.sync.start();
  await a.sync.connect();
  await a.sync.whenIdle();
  assert.deepEqual(await disconnecting, { ok: true });
  assert.equal(photoFiles(w.drive).length, 2);
  assert.deepEqual([a.status().connected, a.status().state, a.status().step], [false, 'off', null]);
  assert.equal((await a.photos.list()).length, 5);
});

test('manifestos repetidos e arquivos repetidos são juntados e limpos', async () => {
  const w = world();
  const stamp = '2026-12-20T09:00:00.000Z';
  const newer = '2026-12-21T09:00:00.000Z';
  w.drive.seed([
    {
      name: 'manifest.json',
      content: JSON.stringify(
        buildManifest([{ date: '2026-12-20', pose: 'front', updatedAt: stamp }], {
          days: { '2026-12-20': { on: true, at: stamp } },
        }),
      ),
    },
    {
      name: 'manifest.json',
      content: JSON.stringify(
        buildManifest([{ date: '2026-12-21', pose: 'side', updatedAt: stamp }], {
          days: { '2026-12-21': { on: true, at: stamp } },
        }),
      ),
    },
    { name: '2026-12-20_frente.jpg', content: fakeJpeg(1), appProperties: { updatedAt: stamp } },
    { name: '2026-12-21_lado.jpg', content: fakeJpeg(2), appProperties: { updatedAt: stamp } },
    { name: '2026-12-21_lado.jpg', content: fakeJpeg(3), appProperties: { updatedAt: newer } },
    { name: 'outra-coisa.txt', content: 'fica' },
  ]);
  const a = device(w);
  await a.connect();
  assert.equal(a.status().state, 'synced');
  assert.deepEqual([await a.fill('2026-12-20', 'front'), await a.fill('2026-12-21', 'side')], [1, 3]);
  assert.deepEqual(a.privateLog.list(), ['2026-12-20', '2026-12-21']);
  assert.deepEqual(
    w.drive
      .files()
      .map((file) => file.name)
      .sort(),
    ['2026-12-20_frente.jpg', '2026-12-21_lado.jpg', 'manifest.json', 'outra-coisa.txt'],
  );
  const manifest = manifestOf(w.drive);
  assert.deepEqual(
    manifest.photos.map((record) => record.updatedAt),
    [stamp, newer],
  );
  assert.deepEqual(Object.keys(manifest.privateLog.days).sort(), ['2026-12-20', '2026-12-21']);
});

test('foto do Drive que este aparelho não consegue abrir é pulada; as outras chegam', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  await a.photos.put('2026-12-21', 'front', photo(2));
  await a.connect();
  const b = device(w);
  b.unreadable.add(1);
  await b.connect();
  assert.equal(b.status().state, 'synced');
  assert.deepEqual([await b.fill('2026-12-20', 'front'), await b.fill('2026-12-21', 'front')], [null, 2]);
  // Não apaga do Drive o que não conseguiu abrir, nem tenta baixar de novo a cada rodada.
  assert.equal(photoFiles(w.drive).length, 2);
  const before = w.drive.log.length;
  await b.sync.syncNow();
  assert.equal(
    w.drive.log.slice(before).filter((entry) => entry.path.includes('/files/') && entry.method === 'GET').length,
    1,
  );
  assert.equal(await a.fill('2026-12-20', 'front'), 1);
});

test('aparelho sem espaço para as fotos do Drive: avisa, e o Drive fica intacto', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  await a.connect();
  const backend = createMemoryBackend();
  const write = backend.write.bind(backend);
  backend.write = async (operations) => {
    if (operations.some((operation) => operation.store === 'full' && operation.value)) {
      throw Object.assign(new Error('cheio'), { name: 'QuotaExceededError' });
    }
    return write(operations);
  };
  const b = device(w, { backend });
  await b.connect();
  assert.deepEqual([b.status().state, b.status().error], ['error', 'device_full']);
  assert.equal(photoFiles(w.drive).length, 1);
  assert.equal(b.timers.size, 0);
});

test('navegador sem lugar para fotos: só o registro privado sincroniza, e as fotos do Drive ficam', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  a.privateLog.set('2026-12-20', true, TODAY);
  await a.connect();

  const backend = createMemoryBackend();
  backend.getAll = async () => {
    throw new Error('sem IndexedDB');
  };
  const b = device(w, { backend });
  b.privateLog.set('2026-12-21', true, TODAY);
  await b.connect();
  assert.equal(b.status().state, 'synced');
  assert.deepEqual(b.privateLog.list(), ['2026-12-20', '2026-12-21']);
  assert.equal(photoFiles(w.drive).length, 1);
  const manifest = manifestOf(w.drive);
  assert.equal(manifest.photos.length, 1);
  assert.deepEqual(Object.keys(manifest.privateLog.days).sort(), ['2026-12-20', '2026-12-21']);
});

test('foto refeita durante o envio: a rodada seguinte leva a versão nova', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  await a.photos.put('2026-12-21', 'front', photo(2));
  let retaken = false;
  a.net.before = async (url, init) => {
    if ((await isPhotoUpload(init)) && !retaken) {
      retaken = true;
      await a.photos.put('2026-12-21', 'front', photo(22));
    }
  };
  await a.connect();
  assert.equal(a.status().state, 'synced');
  const files = photoFiles(w.drive);
  assert.deepEqual(files.map((file) => fillOf(file.content)).sort(), [1, 22]);
  assert.equal(files.length, 2);
  assert.equal(manifestOf(w.drive).photos[1].updatedAt, (await a.photos.list())[1].updatedAt);
});

test('foto que este aparelho não consegue ler: avisa, envia as outras e não repete a rodada sem parar', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-20', 'front', photo(1));
  await a.photos.put('2026-12-21', 'front', photo(2));
  // O registro da foto existe, mas a imagem não (armazenamento danificado).
  const { getBlob } = a.photos;
  a.photos.getBlob = (date, ...rest) =>
    date === '2026-12-20' ? Promise.resolve(null) : getBlob.call(a.photos, date, ...rest);
  let requests = 0;
  a.net.before = async () => {
    requests += 1;
    if (requests > 40) a.net.online = false; // sem este freio, o defeito não terminaria nunca
  };
  await a.connect();
  assert.ok(requests < 20, `requisições demais: ${requests}`);
  assert.equal(a.status().state, 'error');
  assert.equal(a.status().error, 'photo_unreadable');
  assert.equal(a.timers.size, 0, 'não tenta de novo sozinho');
  assert.deepEqual(
    photoFiles(w.drive).map((file) => fillOf(file.content)),
    [2],
  );
  // Refeita, a foto sobe e tudo volta ao normal.
  delete a.photos.getBlob;
  a.photos.getBlob = getBlob;
  await a.photos.put('2026-12-20', 'front', photo(11));
  await a.flush();
  assert.equal(a.status().state, 'synced');
  assert.equal(photoFiles(w.drive).length, 2);
});

test('cada erro vira um estado para a tela e a decisão de tentar de novo', () => {
  const cases = [
    [new DriveSyncError('newer_format'), 'error', 'newer_format', false],
    [new DriveSyncError('device_full'), 'error', 'device_full', false],
    [new DriveSyncError('photo_unreadable'), 'error', 'photo_unreadable', false],
    [new DriveAuthError('needs_auth'), 'needs_auth', null, false],
    [new DriveAuthError('cancelled'), 'needs_auth', null, false],
    [new DriveAuthError('denied'), 'needs_auth', null, false],
    [new DriveAuthError('popup_blocked'), 'needs_auth', null, false],
    [new DriveAuthError('offline'), 'offline', null, true],
    [new DriveAuthError('unavailable'), 'error', 'unavailable', false],
    [new DriveAuthError('misconfigured'), 'error', 'misconfigured', false],
    [new DriveNetworkError(), 'offline', null, true],
    [new DriveApiError(403, 'storageQuotaExceeded'), 'error', 'quota', false],
    [new DriveApiError(403, 'accessNotConfigured'), 'error', 'api_disabled', false],
    [new DriveApiError(500), 'error', 'server', true],
    [new DriveApiError(429, 'rateLimitExceeded'), 'error', 'server', true],
    [new DriveApiError(401, 'authError'), 'needs_auth', null, false],
    [new DriveApiError(403, 'insufficientPermissions'), 'needs_auth', null, false],
    [new DriveApiError(400, 'badRequest'), 'error', 'unknown', false],
    [Object.assign(new Error('cheio'), { name: 'QuotaExceededError' }), 'error', 'device_full', false],
    [new TypeError('qualquer'), 'error', 'unknown', false],
  ];
  for (const [error, state, code, retry] of cases) {
    assert.deepEqual(describeFailure(error), { state, error: code, retry }, error.message);
  }
});
