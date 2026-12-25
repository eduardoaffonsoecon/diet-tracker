import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDriveMock, driveFetch } from '../../tests/e2e/mock-drive.js';
import { createDriveApi } from './drive-api.js';
import { createNativeDriveAuth } from './drive-auth.js';
import { indexFiles } from './drive-merge.js';
import { createDrivePrefs } from './drive-prefs.js';
import { createDriveSync } from './drive-sync.js';
import {
  MEALS_CHECKPOINT_EVERY,
  MEALS_MANIFEST_NAME,
  buildMealsIndex,
  cleanMealRecord,
  indexMealFiles,
  mergeMealIndexes,
  parseMealsIndex,
  planMealSync,
} from './meals-drive.js';
import { createMealStore } from './meals.js';
import { createMemoryBackend, createPhotoStore } from './photos.js';
import { createPrivateLog } from './private-log.js';
import { createPrivatePrefs } from './private-prefs.js';

// O diário de refeições no backup do Google Drive: as regras do índice (refeicoes.json) e a ida e
// volta entre dois aparelhos, com o motor de sincronização de verdade e um Drive falso.

const BASE = 'https://drive.teste';
const TODAY = '2026-12-25';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

// Um "JPEG" mínimo; o último byte diz qual foto é.
function fakeJpeg(fill = 7, size = 64) {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00];
  const bytes = new Uint8Array(size).fill(fill);
  bytes.set(head);
  return bytes;
}
const picture = (fill = 7) => ({ full: fakeJpeg(fill), thumb: fakeJpeg(fill, 32), width: 1280, height: 960 });
const fillOf = (bytes) => bytes.at(-1);
const at = (day, time) => new Date(`${day}T${time}`);

function world() {
  let time = Date.parse('2026-12-25T10:00:00.000Z');
  const tick = () => (time += 1000);
  const drive = createDriveMock({ now: () => new Date(tick()) });
  return { drive, tick };
}

// Um aparelho com o app de agora. Com `diary: false`, um app de antes do diário: o mesmo motor, sem
// o acervo das refeições (é assim que ele trata os arquivos que não conhece).
function device({ drive, tick }, { diary = true, seed = 0 } = {}) {
  const now = () => new Date(tick());
  const stamp = () => now().toISOString();
  const storage = memoryStorage();
  const photos = createPhotoStore({
    backend: createMemoryBackend(),
    now,
    today: () => TODAY,
    storage: null,
    createObjectURL: () => 'blob:x',
  });
  let random = seed;
  const meals = createMealStore({
    backend: createMemoryBackend(),
    now,
    today: () => TODAY,
    random: () => ((random += 7) % 36) / 36,
    storage: null,
    createObjectURL: () => 'blob:x',
  });
  const privateLog = createPrivateLog({ storage, events: null, now: stamp });
  const privatePrefs = createPrivatePrefs({ storage, events: null, now: stamp });
  const prefs = createDrivePrefs({ storage, events: null });
  const net = { before: null };
  const auth = createNativeDriveAuth({
    authorize: async () => ({ status: 'granted', accessToken: drive.issueToken() }),
    clearToken: async () => {},
    now: () => tick(),
  });
  let timerId = 0;
  const timers = new Map();
  const unreadable = new Set();
  const prepare = async (bytes) => {
    if (bytes[0] !== 0xff || unreadable.has(fillOf(bytes))) throw new Error('não é uma imagem');
    return { full: bytes, thumb: fakeJpeg(fillOf(bytes), 32), width: 1280, height: 960 };
  };
  const sync = createDriveSync({
    photos,
    ...(diary && { meals, prepareMeal: prepare }),
    privateLog,
    privatePrefs,
    prefs,
    auth,
    makeApi: (getToken) =>
      createDriveApi({
        baseUrl: BASE,
        getToken,
        fetchImpl: driveFetch(drive, BASE, { before: async (url, init) => net.before?.(url, init) }),
      }),
    prepare,
    now,
    isOnline: () => true,
    setTimer: (task, ms) => {
      timers.set(++timerId, { task, ms });
      return timerId;
    },
    clearTimer: (id) => timers.delete(id),
  });
  return {
    photos,
    meals,
    sync,
    net,
    timers,
    unreadable,
    status: () => sync.getStatus(),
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
    // O diário como outro aparelho o veria: id → [tipo, legenda, carimbo] (ou "excluída").
    async inventory() {
      return Object.fromEntries(
        (await meals.list()).map((item) => [
          item.id,
          item.deleted ? `excluída ${item.updatedAt}` : [item.kind, item.caption, item.updatedAt],
        ]),
      );
    },
    async fill(id) {
      const blob = await meals.getBlob(id);
      return blob ? fillOf(new Uint8Array(await blob.arrayBuffer())) : null;
    },
  };
}

const MEAL_FILE = /^\d{4}-\d{2}-\d{2}_\d{6}_[a-z0-9]{4}\.jpg$/;
const mealFiles = (drive) => drive.files().filter((file) => MEAL_FILE.test(file.name));
const indexOf = (drive) => {
  const files = drive.files().filter((file) => file.name === MEALS_MANIFEST_NAME);
  assert.equal(files.length, 1, 'um índice de refeições só');
  return JSON.parse(files[0].content.toString());
};
const writes = (drive, from = 0) =>
  drive.log
    .slice(from)
    .filter((entry) => entry.method !== 'GET')
    .map((entry) => `${entry.method} ${entry.path.replace(/file-\d+/, '{id}')}`);

// ---- Regras ----

const ID = '2026-12-25_123045_k3f9';
const STAMP = '2026-12-25T15:31:00.000Z';
const record = (id = ID, fields = {}) => ({ id, updatedAt: STAMP, kind: 'lunch', ...fields });

test('o registro do índice é validado: id, carimbo, tipo e legenda', () => {
  assert.deepEqual(
    cleanMealRecord({ ...record(), date: '1999-01-01', caption: '  arroz   e feijão ', bytes: 1234.4, sobra: 1 }),
    { id: ID, date: '2026-12-25', updatedAt: STAMP, kind: 'lunch', caption: 'arroz e feijão', bytes: 1234 },
  );
  assert.deepEqual(cleanMealRecord({ id: ID, deleted: true, updatedAt: STAMP, kind: 'lunch' }), {
    id: ID,
    date: '2026-12-25',
    updatedAt: STAMP,
    deleted: true,
  });
  assert.equal(cleanMealRecord(record(ID, { kind: 'ceia' })).kind, undefined);
  for (const bad of [
    null,
    'x',
    record('2026-12-25_frente'),
    record('../../etc'),
    record(ID, { updatedAt: 'ontem' }),
    record(ID, { updatedAt: '2999-01-01T00:00:00.000Z' }),
  ]) {
    assert.equal(cleanMealRecord(bad), null);
  }
});

test('o índice ilegível vale como vazio, e um de versão mais nova para a rodada', () => {
  assert.deepEqual(parseMealsIndex(null), { ok: true, meals: new Map(), damaged: false });
  for (const bad of ['{', '[]', 'null', JSON.stringify({ app: 'outro', kind: 'drive-meals', version: 1 })]) {
    assert.deepEqual(parseMealsIndex(bad), { ok: true, meals: new Map(), damaged: true });
  }
  // O manifesto das fotos de progresso não serve de índice das refeições.
  assert.equal(
    parseMealsIndex(JSON.stringify({ app: 'diet-tracker', kind: 'drive-backup', version: 1 })).damaged,
    true,
  );
  const built = buildMealsIndex([record(), { id: 'lixo' }, record('2026-12-24_080000_aaaa')], new Date(STAMP));
  assert.deepEqual(
    [built.app, built.kind, built.version, built.writtenAt, built.meals.map((meal) => meal.id)],
    ['diet-tracker', 'drive-meals', 1, STAMP, ['2026-12-24_080000_aaaa', ID]],
  );
  const parsed = parseMealsIndex(JSON.stringify(built));
  assert.equal(parsed.ok && !parsed.damaged, true);
  assert.deepEqual([...parsed.meals.keys()], ['2026-12-24_080000_aaaa', ID]);
  assert.deepEqual(parseMealsIndex(JSON.stringify({ ...built, version: 2 })), {
    ok: false,
    reason: 'newer',
    version: 2,
  });
  // Dois índices (dois aparelhos criaram ao mesmo tempo): vale o registro mais novo.
  const newer = new Map([[ID, cleanMealRecord(record(ID, { kind: 'dinner', updatedAt: '2026-12-25T16:00:00.000Z' }))]]);
  assert.equal(mergeMealIndexes(parsed.meals, newer).get(ID).kind, 'dinner');
  assert.equal(mergeMealIndexes(newer, parsed.meals).get(ID).kind, 'dinner');
});

test('entre os arquivos do Drive, só os de nome de refeição são do diário', () => {
  const file = (id, name, extra = {}) => ({ id, name, size: '100', createdTime: STAMP, modifiedTime: STAMP, ...extra });
  const listing = [
    file('f1', '2026-12-25_frente.jpg'),
    file('f2', 'manifest.json'),
    file('f3', `${ID}.jpg`, { appProperties: { updatedAt: STAMP, kind: 'lunch', width: '1280', height: '960' } }),
    file('f4', `${ID}.jpg`, { createdTime: '2026-12-25T15:40:00.000Z' }),
    file('f5', MEALS_MANIFEST_NAME),
    file('f6', 'manifest-ilegivel-2026.txt'),
    file('f7', '2026-12-25_123045_k3f9.png'),
  ];
  // Para as regras das fotos de progresso, tudo isso é "outro arquivo": fica como está.
  const { other, photos, manifests } = indexFiles(listing);
  assert.deepEqual([photos.size, manifests.length], [1, 1]);
  assert.deepEqual(
    other.map((item) => item.id),
    ['f3', 'f4', 'f5', 'f6', 'f7'],
  );
  const indexed = indexMealFiles(other);
  assert.deepEqual(
    indexed.manifests.map((item) => item.id),
    ['f5'],
  );
  assert.deepEqual([...indexed.meals.keys()], [ID]);
  const first = indexed.meals.get(ID);
  assert.deepEqual(
    [first.fileId, first.kind, first.updatedAt, first.width, first.bytes],
    ['f3', 'lunch', STAMP, 1280, 100],
  );
  // O repetido sobra; o resto não é do diário e ninguém toca.
  assert.deepEqual(
    indexed.extras.map((item) => item.fileId),
    ['f4'],
  );
});

test('o plano: quem envia, quem baixa, o que muda só no índice e o que é apagado', () => {
  const older = '2026-12-25T15:00:00.000Z';
  const newer = '2026-12-25T16:00:00.000Z';
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(
    (letter) => `2026-12-25_1200${letter === 'a' ? '00' : '01'}_${letter.repeat(4)}`,
  );
  const [onlyHere, onlyThere, editedThere, editedHere, deletedThere, deletedHere, ghost, neverSeen] = ids;
  const local = (id, fields = {}) => ({
    id,
    date: '2026-12-25',
    kind: 'lunch',
    caption: '',
    updatedAt: older,
    ...fields,
  });
  const fileOf = (id) => ({
    id: `file-${id.slice(-4)}`,
    name: `${id}.jpg`,
    size: '500',
    createdTime: older,
    modifiedTime: older,
  });
  const files = indexMealFiles([onlyThere, editedThere, editedHere, deletedThere, deletedHere].map(fileOf));
  const manifestMeals = new Map(
    [
      record(onlyThere, { updatedAt: older, caption: 'do outro aparelho' }),
      record(editedThere, { updatedAt: newer, kind: 'dinner', caption: 'mudou lá' }),
      record(editedHere, { updatedAt: older }),
      { id: deletedThere, deleted: true, updatedAt: newer },
      record(deletedHere, { updatedAt: older }),
      record(ghost, { updatedAt: older }),
    ].map((item) => [item.id, cleanMealRecord(item)]),
  );
  const plan = planMealSync({
    localMeals: [
      local(onlyHere),
      local(editedThere),
      local(editedHere, { updatedAt: newer, kind: 'snack' }),
      local(deletedThere),
      { id: deletedHere, date: '2026-12-25', deleted: true, updatedAt: newer },
      { id: neverSeen, date: '2026-12-25', deleted: true, updatedAt: newer },
    ],
    manifestMeals,
    files,
  });
  assert.deepEqual(
    plan.uploads.map((item) => item.id),
    [onlyHere],
  );
  assert.deepEqual(
    plan.downloads.map((item) => [item.id, item.fileId, item.caption]),
    [[onlyThere, 'file-bbbb', 'do outro aparelho']],
  );
  assert.deepEqual(plan.localUpdates, [{ id: editedThere, kind: 'dinner', caption: 'mudou lá', updatedAt: newer }]);
  assert.deepEqual(plan.localDeletes, [{ id: deletedThere, updatedAt: newer }]);
  assert.deepEqual(plan.remoteDeletes.map((item) => item.fileId).sort(), ['file-eeee', 'file-ffff']);
  assert.equal(plan.missing, 1);
  // O índice antes dos envios: tudo o que já está no Drive, com a versão que vale. A refeição que
  // falta enviar ainda não consta, e a apagada aqui que o Drive nunca viu não vira lápide.
  assert.deepEqual(
    [...plan.meals.keys()].sort(),
    [onlyThere, editedThere, editedHere, deletedThere, deletedHere, ghost].sort(),
  );
  assert.equal(plan.meals.get(editedHere).kind, 'snack');
  assert.equal(plan.meals.get(deletedHere).deleted, true);
  assert.equal(plan.meals.has(onlyHere), false);
  assert.equal(plan.meals.has(neverSeen), false);
});

test('um arquivo de refeição sem índice vale pelo que ele mesmo diz', () => {
  const files = indexMealFiles([
    {
      id: 'f1',
      name: `${ID}.jpg`,
      size: '500',
      modifiedTime: STAMP,
      appProperties: { updatedAt: STAMP, kind: 'dinner' },
    },
    { id: 'f2', name: '2026-12-24_080000_aaaa.jpg', size: '400', modifiedTime: '2026-12-24T11:00:10.000Z' },
  ]);
  const plan = planMealSync({ localMeals: [], manifestMeals: new Map(), files });
  assert.deepEqual(
    plan.downloads.map((item) => [item.id, item.kind, item.updatedAt]),
    [
      [ID, 'dinner', STAMP],
      ['2026-12-24_080000_aaaa', undefined, '2026-12-24T11:00:10.000Z'],
    ],
  );
  assert.equal(plan.meals.size, 2);
});

// ---- Ida e volta ----

test('sem refeições, a sincronização não cria nada nem faz requisição a mais', async () => {
  const w = world();
  const withDiary = device(w);
  await withDiary.photos.put('2026-12-24', 'front', picture(1));
  await withDiary.connect();
  const requests = w.drive.log.length;
  assert.deepEqual(
    w.drive
      .files()
      .map((file) => file.name)
      .sort(),
    ['2026-12-24_frente.jpg', 'manifest.json'],
  );
  assert.deepEqual(withDiary.status().remote, { photos: 1, privateLog: false, meals: 0 });

  // O mesmo aparelho, com um app de antes do diário, faz exatamente as mesmas requisições.
  const w2 = world();
  const old = device(w2, { diary: false });
  await old.photos.put('2026-12-24', 'front', picture(1));
  await old.connect();
  assert.equal(w2.drive.log.length, requests);
  assert.deepEqual(old.status().remote, { photos: 1, privateLog: false });

  // Uma refeição fotografada e apagada antes de qualquer cópia também não cria nada.
  const gone = await withDiary.meals.add(TODAY, picture(9), { at: at(TODAY, '08:00:00') });
  await withDiary.meals.remove(gone.id);
  const before = w.drive.log.length;
  await withDiary.flush();
  assert.deepEqual(writes(w.drive, before), []);
  assert.equal(w.drive.files().length, 2);
});

test('ida e volta entre dois aparelhos: fotos, tipo, legenda, edição e exclusão', async () => {
  const w = world();
  const a = device(w);
  const lunch = await a.meals.add(TODAY, picture(1), { at: at(TODAY, '12:30:00'), caption: 'arroz e feijão' });
  const dinner = await a.meals.add('2026-12-24', picture(2), { at: at('2026-12-24', '20:00:00') });
  assert.deepEqual(await a.connect(), { ok: true });
  assert.deepEqual(a.status().remote, { photos: 0, privateLog: false, meals: 2 });
  assert.deepEqual(
    mealFiles(w.drive)
      .map((file) => file.name)
      .sort(),
    [`${dinner.id}.jpg`, `${lunch.id}.jpg`],
  );
  const uploaded = mealFiles(w.drive).find((file) => file.name === `${lunch.id}.jpg`);
  assert.equal(fillOf(uploaded.content), 1);
  assert.deepEqual(uploaded.appProperties, {
    updatedAt: lunch.updatedAt,
    kind: 'lunch',
    takenAt: lunch.takenAt,
    width: '1280',
    height: '960',
  });
  assert.equal(JSON.stringify(uploaded.appProperties).includes('arroz'), false, 'a legenda fica só no índice');
  const index = indexOf(w.drive);
  assert.deepEqual(
    [index.app, index.kind, index.version, index.meals.map((meal) => [meal.id, meal.kind, meal.caption])],
    [
      'diet-tracker',
      'drive-meals',
      1,
      [
        [dinner.id, 'dinner', undefined],
        [lunch.id, 'lunch', 'arroz e feijão'],
      ],
    ],
  );
  // O manifesto das fotos de progresso não fala das refeições.
  const manifest = w.drive
    .files()
    .find((file) => file.name === 'manifest.json')
    .content.toString();
  assert.equal(manifest.includes(lunch.id) || manifest.includes('meal') || manifest.includes('refei'), false);

  // Repetir não grava nada.
  let mark = w.drive.log.length;
  await a.sync.syncNow();
  assert.deepEqual(writes(w.drive, mark), []);

  // Outro aparelho conecta: recebe as duas, iguais.
  const b = device(w, { seed: 3 });
  const changes = [];
  b.meals.subscribeChanges((change) => changes.push([change.type, change.origin]));
  mark = w.drive.log.length;
  await b.connect();
  assert.deepEqual(await b.inventory(), await a.inventory());
  assert.deepEqual([await b.fill(lunch.id), await b.fill(dinner.id)], [1, 2]);
  assert.deepEqual(changes, [
    ['put', 'remote'],
    ['put', 'remote'],
  ]);
  assert.deepEqual(writes(w.drive, mark), [], 'baixar não grava nada no Drive');
  assert.equal(b.timers.size, 0, 'o que veio do Drive não agenda outro envio');

  // B troca o tipo e a legenda: só o índice é regravado, a foto não sobe de novo.
  await b.meals.update(lunch.id, { kind: 'snack', caption: 'só a salada' });
  mark = w.drive.log.length;
  await b.flush();
  assert.equal(writes(w.drive, mark).length, 1);
  assert.equal(mealFiles(w.drive).length, 2);
  await a.sync.syncNow();
  const edited = a.meals.getSnapshot().byDate.get(TODAY)[0];
  assert.deepEqual([edited.kind, edited.caption], ['snack', 'só a salada']);
  assert.deepEqual(await a.inventory(), await b.inventory());

  // A apaga o jantar: o arquivo sai do Drive, a lápide fica no índice e B apaga a cópia dele.
  await a.meals.remove(dinner.id);
  await a.flush();
  assert.deepEqual(
    mealFiles(w.drive).map((file) => file.name),
    [`${lunch.id}.jpg`],
  );
  assert.equal(indexOf(w.drive).meals.find((meal) => meal.id === dinner.id).deleted, true);
  await b.sync.syncNow();
  assert.equal(b.meals.getSnapshot().count, 1);
  assert.deepEqual(await b.inventory(), await a.inventory());
  assert.deepEqual(b.status().remote, { photos: 0, privateLog: false, meals: 1 });

  // Uma foto nova em cada aparelho, no mesmo dia: as duas ficam nos dois.
  await a.meals.add(TODAY, picture(5), { at: at(TODAY, '16:00:00') });
  await b.meals.add(TODAY, picture(6), { at: at(TODAY, '19:30:00') });
  await a.flush();
  await b.flush();
  await a.sync.syncNow();
  assert.deepEqual(await a.inventory(), await b.inventory());
  assert.equal(a.meals.getSnapshot().count, 3);
});

test('um app de antes do diário no mesmo Drive deixa as refeições como estão', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-24', 'front', picture(1));
  const meal = await a.meals.add(TODAY, picture(2), { at: at(TODAY, '12:30:00') });
  await a.connect();
  const mealsBefore = w.drive
    .files()
    .filter((file) => MEAL_FILE.test(file.name) || file.name === MEALS_MANIFEST_NAME)
    .map((file) => [file.id, file.name, file.modifiedTime]);
  assert.equal(mealsBefore.length, 2);

  // O app antigo conecta, baixa as fotos de progresso, envia as dele e regrava o manifesto dele.
  const old = device(w, { diary: false });
  await old.photos.put('2026-12-23', 'side', picture(3));
  await old.connect();
  assert.equal(old.status().state, 'synced');
  assert.equal(old.photos.getSnapshot().count, 2);
  assert.deepEqual(
    w.drive
      .files()
      .filter((file) => MEAL_FILE.test(file.name) || file.name === MEALS_MANIFEST_NAME)
      .map((file) => [file.id, file.name, file.modifiedTime]),
    mealsBefore,
  );
  // E o app novo continua sincronizando com ele.
  await a.sync.syncNow();
  assert.equal(a.photos.getSnapshot().count, 2);
  assert.equal(a.meals.getSnapshot().count, 1);
  assert.equal(indexOf(w.drive).meals[0].id, meal.id);
});

test('envio interrompido: o arquivo que já subiu é reconhecido pelo nome e não sobe de novo', async () => {
  const w = world();
  const a = device(w);
  const total = MEALS_CHECKPOINT_EVERY + 2;
  for (let i = 0; i < total; i += 1) {
    await a.meals.add(`2026-12-${String(10 + i).padStart(2, '0')}`, picture(i + 1), { at: at(TODAY, '12:00:00') });
  }
  // A rede cai no envio da quarta foto.
  let sent = 0;
  a.net.before = async (url, init) => {
    if (
      init.method === 'POST' &&
      init.body instanceof Blob &&
      (await init.body.slice(0, 600).text()).includes('image/jpeg')
    ) {
      sent += 1;
      if (sent === 4) throw new TypeError('Failed to fetch');
    }
  };
  await a.connect();
  assert.equal(a.status().state, 'offline');
  assert.equal(mealFiles(w.drive).length, 3);
  // O índice ainda não existe (nenhum punhado terminou), mas os arquivos estão lá.
  assert.equal(
    w.drive.files().some((file) => file.name === MEALS_MANIFEST_NAME),
    false,
  );

  a.net.before = null;
  const mark = w.drive.log.length;
  await a.flush();
  assert.equal(a.status().state, 'synced');
  assert.equal(mealFiles(w.drive).length, total);
  assert.equal(new Set(mealFiles(w.drive).map((file) => file.name)).size, total, 'nenhum repetido');
  // Só as que faltavam subiram (mais as gravações do índice).
  const posts = writes(w.drive, mark).filter((line) => line.startsWith('POST')).length;
  assert.ok(posts <= total - 3 + 3, `envios demais: ${posts}`);
  assert.equal(indexOf(w.drive).meals.length, total);

  // Outro aparelho, sem índice no Drive (apagado por engano), ainda recebe tudo pelos arquivos.
  const indexFile = w.drive.files().find((file) => file.name === MEALS_MANIFEST_NAME);
  w.drive.remove(indexFile.id);
  const b = device(w, { seed: 4 });
  await b.connect();
  assert.equal(b.meals.getSnapshot().count, total);
  assert.equal(indexOf(w.drive).meals.length, total, 'o índice é refeito');
});

test('índice de uma versão mais nova para a rodada sem mexer em nada; ilegível é guardado e refeito', async () => {
  const w = world();
  const a = device(w);
  const meal = await a.meals.add(TODAY, picture(1), { at: at(TODAY, '12:30:00') });
  const [indexId] = w.drive.seed([
    {
      name: MEALS_MANIFEST_NAME,
      contentType: 'application/json',
      content: JSON.stringify({ app: 'diet-tracker', kind: 'drive-meals', version: 2, meals: [] }),
    },
  ]);
  await a.connect();
  assert.deepEqual([a.status().state, a.status().error], ['error', 'newer_format']);
  assert.equal(mealFiles(w.drive).length, 0);
  assert.equal(a.meals.getSnapshot().count, 1);

  w.drive.remove(indexId);
  w.drive.seed([{ name: MEALS_MANIFEST_NAME, contentType: 'application/json', content: '{ quebrado' }]);
  await a.sync.syncNow();
  assert.equal(a.status().state, 'synced');
  assert.equal(indexOf(w.drive).meals[0].id, meal.id);
  const kept = w.drive.files().find((file) => file.name.startsWith('refeicoes-ilegivel-'));
  assert.equal(kept.content.toString(), '{ quebrado');
  assert.equal(a.meals.getSnapshot().count, 1, 'nada daqui é apagado por causa de um índice ruim');
});

test('uma foto do Drive que este aparelho não abre fica de fora, sem travar as outras', async () => {
  const w = world();
  const a = device(w);
  await a.meals.add(TODAY, picture(1), { at: at(TODAY, '08:00:00') });
  await a.meals.add(TODAY, picture(2), { at: at(TODAY, '12:30:00') });
  await a.connect();
  const b = device(w, { seed: 5 });
  b.unreadable.add(1);
  await b.connect();
  assert.equal(b.status().state, 'synced');
  assert.equal(b.meals.getSnapshot().count, 1);
  // A que não abriu continua no Drive e no índice, para os outros aparelhos.
  assert.equal(mealFiles(w.drive).length, 2);
  assert.equal(indexOf(w.drive).meals.length, 2);
});

test('apagar a cópia do Drive ao desconectar leva as refeições junto', async () => {
  const w = world();
  const a = device(w);
  await a.photos.put('2026-12-24', 'front', picture(1));
  await a.meals.add(TODAY, picture(2), { at: at(TODAY, '12:30:00') });
  await a.connect();
  assert.equal(w.drive.files().length, 4);
  assert.deepEqual(await a.sync.disconnect({ erase: true }), { ok: true });
  assert.deepEqual(w.drive.files(), []);
  // Neste aparelho, tudo continua.
  assert.equal(a.meals.getSnapshot().count, 1);
  assert.equal(a.photos.getSnapshot().count, 1);
});
