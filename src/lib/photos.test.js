import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PhotoRollbackError,
  buildDays,
  compareDefaults,
  coverCrop,
  createIndexedDBBackend,
  createMemoryBackend,
  createPhotoStore,
  datesWithPose,
  daysBetween,
  fitWithin,
  formatBytes,
  formatDaySpan,
  formatWeekSpan,
  ghostDate,
  groupByMonth,
  jpegSize,
  neighborDay,
  parsePhotoKey,
  photoAlt,
  photoFileName,
  photoKey,
  resolveCompare,
} from './photos.js';

const TODAY = '2026-12-22';

// Um "JPEG" mínimo: SOI, APP0 e SOF0 com as dimensões, seguido de enchimento.
function fakeJpeg(width = 1200, height = 1600, size = 64, fill = 7) {
  const head = [
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
    0x00, 0xff, 0xc0, 0x00, 0x11, 0x08,
  ];
  const bytes = new Uint8Array(Math.max(size, head.length + 4)).fill(fill);
  bytes.set(head);
  bytes.set([height >> 8, height & 0xff, width >> 8, width & 0xff], head.length);
  return bytes;
}

const photo = (size = 64, fill = 7, extra = {}) => ({
  full: fakeJpeg(1200, 1600, size, fill),
  thumb: fakeJpeg(240, 320, 32, fill),
  width: 1200,
  height: 1600,
  ...extra,
});

function setup(options = {}) {
  const backend = createMemoryBackend();
  let clock = Date.parse('2026-12-22T10:00:00.000Z');
  const urls = [];
  const store = createPhotoStore({
    backend,
    now: () => new Date((clock += 1000)),
    today: () => TODAY,
    storage: null,
    createObjectURL: (blob) => {
      urls.push(blob);
      return `blob:teste/${urls.length}`;
    },
    ...options,
  });
  return { backend, store, urls };
}

test('chaves: data e pose, e só as válidas voltam do texto', () => {
  assert.equal(photoKey('2026-12-22', 'front'), '2026-12-22|front');
  assert.deepEqual(parsePhotoKey('2026-12-22|side'), { date: '2026-12-22', pose: 'side' });
  for (const bad of ['2026-12-22', '2026-12-22|back', '2026-02-30|front', '2026-12-22|front|x', '', null, 42]) {
    assert.equal(parsePhotoKey(bad), null, String(bad));
  }
});

test('grava, lê de volta e mantém o índice de dias e poses', async () => {
  const { store, backend } = setup();
  assert.equal(store.getSnapshot().ready, false);
  await store.load();
  assert.deepEqual(store.getSnapshot().days, []);
  assert.equal(store.getSnapshot().ready, true);

  const front = await store.put('2026-12-21', 'front', photo(100, 1));
  await store.put('2026-12-21', 'side', photo(200, 2));
  await store.put('2026-12-22', 'front', photo(300, 3, { takenAt: '2026-12-22T07:40:00.000Z' }));

  assert.deepEqual(front, {
    key: '2026-12-21|front',
    date: '2026-12-21',
    pose: 'front',
    width: 1200,
    height: 1600,
    bytes: 100,
    thumbBytes: 32,
    takenAt: '2026-12-22T10:00:01.000Z',
    savedAt: '2026-12-22T10:00:01.000Z',
    updatedAt: '2026-12-22T10:00:01.000Z',
  });

  const { days, byDate, count, bytes } = store.getSnapshot();
  assert.deepEqual(
    days.map((d) => [d.date, Boolean(d.front), Boolean(d.side)]),
    [
      ['2026-12-21', true, true],
      ['2026-12-22', true, false],
    ],
  );
  assert.equal(byDate.get('2026-12-22').front.takenAt, '2026-12-22T07:40:00.000Z');
  assert.equal(byDate.get('2026-12-22').side, null);
  assert.equal(count, 3);
  assert.equal(bytes, 100 + 200 + 300 + 3 * 32);
  assert.deepEqual(store.usage(), { count: 3, days: 2, bytes: 696 });

  // A imagem e a miniatura voltam byte a byte, como JPEG.
  const blob = await store.getBlob('2026-12-21', 'side');
  assert.equal(blob.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), fakeJpeg(1200, 1600, 200, 2));
  assert.equal((await store.getBlob('2026-12-21', 'side', 'thumb')).size, 32);
  assert.equal(await store.getBlob('2026-12-22', 'side'), null);

  // As três partes de cada foto ficam no backend com a mesma chave.
  for (const name of ['index', 'full', 'thumb']) {
    assert.deepEqual([...backend.stores[name].keys()].sort(), [
      '2026-12-21|front',
      '2026-12-21|side',
      '2026-12-22|front',
    ]);
  }
});

test('o índice sobrevive a uma nova sessão (outro store sobre o mesmo backend)', async () => {
  const { store, backend } = setup();
  await store.put('2026-12-20', 'front', photo(50));
  await store.put('2026-12-22', 'side', photo(60));

  const later = createPhotoStore({ backend, today: () => TODAY, storage: null });
  const snapshot = await later.load();
  assert.deepEqual(
    snapshot.days.map((d) => d.date),
    ['2026-12-20', '2026-12-22'],
  );
  assert.equal(snapshot.count, 2);
  assert.equal((await later.getBlob('2026-12-22', 'side')).size, 60);
});

test('refazer substitui a foto do mesmo dia e pose, sem mexer na outra', async () => {
  const { store } = setup();
  await store.put('2026-12-22', 'front', photo(100, 1));
  await store.put('2026-12-22', 'side', photo(100, 2));
  const again = await store.put('2026-12-22', 'front', photo(500, 9));
  assert.equal(again.bytes, 500);
  assert.equal(store.getSnapshot().count, 2);
  assert.equal(new Uint8Array(await (await store.getBlob('2026-12-22', 'front')).arrayBuffer())[40], 9);
  assert.equal(new Uint8Array(await (await store.getBlob('2026-12-22', 'side')).arrayBuffer())[40], 2);
  // savedAt muda a cada gravação: é o que renova a miniatura na tela.
  assert.notEqual(again.savedAt, store.getSnapshot().byDate.get('2026-12-22').side.savedAt);
});

test('excluir tira a foto e a miniatura e deixa só a lápide no índice; o dia some quando fica vazio', async () => {
  const { store, backend } = setup();
  await store.put('2026-12-22', 'front', photo());
  await store.put('2026-12-22', 'side', photo());
  assert.equal(await store.remove('2026-12-22', 'front'), true);
  assert.equal(await store.remove('2026-12-22', 'front'), false);
  assert.equal(store.getSnapshot().byDate.get('2026-12-22').front, null);
  assert.equal(await store.getBlob('2026-12-22', 'front'), null);
  assert.equal(await store.getBlob('2026-12-22', 'front', 'thumb'), null);

  await store.remove('2026-12-22', 'side');
  assert.deepEqual(store.getSnapshot().days, []);
  assert.deepEqual(store.usage(), { count: 0, days: 0, bytes: 0 });
  for (const name of ['full', 'thumb']) assert.equal(backend.stores[name].size, 0);
  // No índice ficam só as duas lápides: data, pose e a hora da exclusão.
  assert.deepEqual(
    [...backend.stores.index.values()],
    [
      {
        key: '2026-12-22|front',
        date: '2026-12-22',
        pose: 'front',
        deleted: true,
        deletedAt: '2026-12-22T10:00:03.000Z',
      },
      {
        key: '2026-12-22|side',
        date: '2026-12-22',
        pose: 'side',
        deleted: true,
        deletedAt: '2026-12-22T10:00:04.000Z',
      },
    ],
  );
});

test('nunca aceita dia futuro, data ou pose inválida, nem foto vazia', async () => {
  const { store } = setup();
  await assert.rejects(store.put('2026-12-23', 'front', photo()), RangeError);
  await assert.rejects(store.put('2026-02-30', 'front', photo()), TypeError);
  await assert.rejects(store.put('22/12/2026', 'front', photo()), TypeError);
  await assert.rejects(store.put(TODAY, 'back', photo()), TypeError);
  await assert.rejects(store.put(TODAY, 'front', { full: 'texto', thumb: new Uint8Array(3) }), TypeError);
  await assert.rejects(store.put(TODAY, 'front', { full: new Uint8Array(0), thumb: new Uint8Array(3) }), TypeError);
  await assert.rejects(store.remove(TODAY, 'costas'), TypeError);
  assert.equal(store.getSnapshot().count, 0);
  // Hoje e dias passados valem.
  await store.put(TODAY, 'front', photo());
  await store.put('2024-02-29', 'side', photo());
  assert.equal(store.getSnapshot().count, 2);
});

test('aceita Blob, ArrayBuffer e Uint8Array (inclusive uma fatia de um buffer maior)', async () => {
  const { store } = setup();
  const big = new Uint8Array(100).fill(5);
  await store.put(TODAY, 'front', {
    full: new Blob([fakeJpeg(3, 4, 80)]),
    thumb: big.subarray(10, 30),
    width: 3,
    height: 4,
  });
  await store.put(TODAY, 'side', { full: fakeJpeg(3, 4, 70).buffer, thumb: fakeJpeg(3, 4, 40), width: 3, height: 4 });
  assert.equal((await store.getBlob(TODAY, 'front')).size, 80);
  assert.equal((await store.getBlob(TODAY, 'front', 'thumb')).size, 20);
  assert.equal((await store.getBlob(TODAY, 'side')).size, 70);
});

test('avisa quem assina a cada mudança, com um snapshot novo', async () => {
  const { store } = setup();
  const seen = [];
  const stop = store.subscribe(() => seen.push(store.getSnapshot().count));
  await store.load();
  const before = store.getSnapshot();
  await store.put(TODAY, 'front', photo());
  assert.notEqual(store.getSnapshot(), before);
  assert.equal(before.count, 0); // o snapshot antigo não muda
  await store.remove(TODAY, 'front');
  await store.remove(TODAY, 'front'); // nada a excluir: não avisa
  stop();
  await store.put(TODAY, 'side', photo());
  assert.deepEqual(seen, [0, 1, 0]);
  assert.throws(() => store.getSnapshot().days.push({}), TypeError);
});

test('getURL devolve um object URL do blob pedido (quem chama revoga)', async () => {
  const { store, urls } = setup();
  await store.put(TODAY, 'front', photo(90));
  assert.equal(await store.getURL(TODAY, 'front', 'thumb'), 'blob:teste/1');
  assert.equal(await store.getURL(TODAY, 'front'), 'blob:teste/2');
  assert.equal(await store.getURL(TODAY, 'side'), null);
  assert.deepEqual(
    urls.map((blob) => blob.size),
    [32, 90],
  );
});

test('pede armazenamento persistente uma vez, ao gravar a primeira foto', async () => {
  const calls = [];
  const storage = {
    persisted: async () => (calls.push('persisted'), false),
    persist: async () => (calls.push('persist'), true),
  };
  const { store } = setup({ storage });
  await store.load();
  assert.deepEqual(calls, []); // sem fotos, não pede nada
  await store.put(TODAY, 'front', photo());
  await store.put(TODAY, 'side', photo());
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, ['persisted', 'persist']);

  // Já persistente: não pede de novo. Erro do navegador: ignorado.
  const already = setup({
    storage: { persisted: async () => true, persist: async () => assert.fail('não devia pedir') },
  });
  assert.equal(await already.store.persist(), true);
  const broken = setup({
    storage: {
      persist: async () => {
        throw new Error('negado');
      },
    },
  });
  assert.equal(await broken.store.persist(), null);
});

test('sem IndexedDB o app segue: índice vazio e indisponível, gravação recusada', async () => {
  const backend = createIndexedDBBackend({ indexedDB: undefined });
  const store = createPhotoStore({ backend, today: () => TODAY, storage: null });
  const snapshot = await store.load();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.available, false);
  assert.deepEqual(snapshot.days, []);
  await assert.rejects(store.put(TODAY, 'front', photo()), /IndexedDB/);
});

test('exportAll entrega todas as fotos em ordem de data e pose', async () => {
  const { store } = setup();
  await store.put('2026-12-22', 'side', photo(30, 3));
  await store.put('2026-12-01', 'front', photo(40, 4));
  await store.put('2026-12-22', 'front', photo(50, 5));
  const out = [];
  for await (const item of store.exportAll()) out.push([item.meta.key, item.bytes.length, item.bytes.at(-1)]);
  assert.deepEqual(out, [
    ['2026-12-01|front', 40, 4],
    ['2026-12-22|front', 50, 5],
    ['2026-12-22|side', 30, 3],
  ]);
});

test('importAll mescla: entra só o que falta, nada é substituído nem excluído', async () => {
  const { store } = setup();
  await store.put('2026-12-20', 'front', photo(100, 1));
  await store.put('2026-12-21', 'side', photo(100, 1));
  const progress = [];
  const result = await store.importAll(
    [
      { date: '2026-12-20', pose: 'front', ...photo(999, 9) }, // já existe: fica a atual
      { date: '2026-12-20', pose: 'side', ...photo(120, 2), takenAt: '2026-12-20T07:00:00.000Z' },
      { date: '2026-12-19', pose: 'front', ...photo(130, 3) },
      { date: '2026-12-25', pose: 'front', ...photo(140, 4) }, // futuro
      { date: '2026-12-18', pose: 'costas', ...photo(150, 5) }, // pose desconhecida
      { date: '2026-12-17', pose: 'front', full: new Uint8Array(0), thumb: new Uint8Array(0) }, // vazia
      null,
    ],
    (done) => progress.push(done),
  );
  assert.deepEqual(result, { added: 2, skipped: 1, invalid: 4 });
  assert.deepEqual(progress, [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(
    store.getSnapshot().days.map((d) => [d.date, d.front?.bytes ?? null, d.side?.bytes ?? null]),
    [
      ['2026-12-19', 130, null],
      ['2026-12-20', 100, 120],
      ['2026-12-21', null, 100],
    ],
  );
  assert.equal(store.getSnapshot().byDate.get('2026-12-20').side.takenAt, '2026-12-20T07:00:00.000Z');
});

test('importAll: se a gravação falhar no meio, o que já entrou aparece no índice', async () => {
  const backend = createMemoryBackend();
  const store = createPhotoStore({ backend, today: () => TODAY, storage: null });
  await store.load();
  const write = backend.write.bind(backend);
  let writes = 0;
  backend.write = async (ops) => {
    if (++writes === 2) throw new DOMException('sem espaço', 'QuotaExceededError');
    return write(ops);
  };
  await assert.rejects(
    store.importAll([
      { date: '2026-12-01', pose: 'front', ...photo() },
      { date: '2026-12-02', pose: 'front', ...photo() },
      { date: '2026-12-03', pose: 'front', ...photo() },
    ]),
    /sem espaço/,
  );
  assert.deepEqual(
    store.getSnapshot().days.map((d) => d.date),
    ['2026-12-01'],
  );
});

// Estado completo do backend: o que há em cada store, com os tamanhos das imagens.
const dump = (backend) => ({
  index: [...backend.stores.index.entries()].map(([key, value]) => [key, structuredClone(value)]),
  full: [...backend.stores.full.entries()].map(([key, value]) => [key, value.byteLength]),
  thumb: [...backend.stores.thumb.entries()].map(([key, value]) => [key, value.byteLength]),
});

test('importAll atômico: se a gravação falhar no meio, nada fica (nem foto, nem lápide a menos, nem aviso)', async () => {
  const { store, backend } = setup();
  await store.put('2026-12-10', 'front', photo(100, 1));
  await store.put('2026-12-11', 'front', photo(100, 1));
  await store.remove('2026-12-11', 'front'); // uma lápide que a importação vai cobrir e devolver
  const before = dump(backend);
  const snapshot = store.getSnapshot();
  const changes = [];
  store.subscribeChanges((change) => changes.push(change));
  let published = 0;
  store.subscribe(() => (published += 1));

  const write = backend.write.bind(backend);
  let writes = 0;
  backend.write = async (ops) => {
    if (++writes === 3) throw new DOMException('sem espaço', 'QuotaExceededError');
    return write(ops);
  };
  await assert.rejects(
    store.importAll(
      [
        { date: '2026-12-01', pose: 'front', ...photo(110, 2) },
        { date: '2026-12-11', pose: 'front', ...photo(120, 3) }, // por cima da lápide
        { date: '2026-12-10', pose: 'front', ...photo(999, 9) }, // já existe: pulada
        { date: '2026-12-03', pose: 'front', ...photo(130, 4) }, // a gravação falha aqui
        { date: '2026-12-04', pose: 'front', ...photo(140, 5) },
      ],
      undefined,
      { atomic: true },
    ),
    (error) => error.name === 'QuotaExceededError',
  );
  backend.write = write;
  assert.deepEqual(dump(backend), before);
  assert.deepEqual(changes, []);
  assert.deepEqual(store.getSnapshot().days, snapshot.days);
  assert.equal(store.getSnapshot().count, 1);
  // A lápide continua valendo o que valia.
  assert.deepEqual(
    (await store.list()).filter((item) => item.deleted).map((item) => `${item.date}|${item.pose}`),
    ['2026-12-11|front'],
  );
  // E o acervo segue funcionando: a mesma importação, agora sem a falha, entra inteira.
  const result = await store.importAll(
    [
      { date: '2026-12-01', pose: 'front', ...photo(110, 2) },
      { date: '2026-12-11', pose: 'front', ...photo(120, 3) },
    ],
    undefined,
    { atomic: true },
  );
  assert.deepEqual(result, { added: 2, skipped: 0, invalid: 0 });
  assert.deepEqual(
    changes.map((change) => [change.type, change.date]),
    [
      ['put', '2026-12-01'],
      ['put', '2026-12-11'],
    ],
  );
  assert.ok(published > 0);
});

test('importAll atômico: um item inválido recusa a importação inteira', async () => {
  const { store, backend } = setup();
  await store.load();
  const before = dump(backend);
  for (const bad of [
    null,
    { date: '2026-12-25', pose: 'front', ...photo() }, // futuro
    { date: '2026-12-02', pose: 'costas', ...photo() },
    { date: '2026-12-02', pose: 'front', full: new Uint8Array(0), thumb: new Uint8Array(0) }, // vazia
  ]) {
    await assert.rejects(
      store.importAll([{ date: '2026-12-01', pose: 'front', ...photo() }, bad], undefined, { atomic: true }),
      TypeError,
    );
    assert.deepEqual(dump(backend), before);
    assert.equal(store.getSnapshot().count, 0);
  }
  // Um erro vindo de quem fornece as fotos (a leitura do arquivo) também desfaz tudo.
  async function* broken() {
    yield { date: '2026-12-01', pose: 'front', ...photo() };
    throw new Error('arquivo corrompido');
  }
  await assert.rejects(store.importAll(broken(), undefined, { atomic: true }), /arquivo corrompido/);
  assert.deepEqual(dump(backend), before);
});

test('importAll atômico: uma foto refeita pela pessoa durante a importação não é desfeita', async () => {
  const { store } = setup();
  await store.load();
  async function* photos() {
    yield { date: '2026-12-01', pose: 'front', ...photo(110, 2) };
    yield { date: '2026-12-02', pose: 'front', ...photo(120, 3) };
    // No meio da importação, a pessoa refaz a foto do dia 1.
    await store.put('2026-12-01', 'front', photo(500, 8));
    throw new Error('parou');
  }
  await assert.rejects(store.importAll(photos(), undefined, { atomic: true }), /parou/);
  assert.deepEqual(
    store.getSnapshot().days.map((d) => [d.date, d.front.bytes]),
    [['2026-12-01', 500]],
  );
});

test('importAll atômico: se nem desfazer for possível, o erro diz isso e o que entrou aparece', async () => {
  const { store, backend } = setup();
  await store.load();
  const changes = [];
  store.subscribeChanges((change) => changes.push(change));
  const write = backend.write.bind(backend);
  let writes = 0;
  backend.write = async (ops) => {
    if (++writes >= 2) throw new DOMException('sem espaço', 'QuotaExceededError');
    return write(ops);
  };
  await assert.rejects(
    store.importAll(
      [
        { date: '2026-12-01', pose: 'front', ...photo() },
        { date: '2026-12-02', pose: 'front', ...photo() },
      ],
      undefined,
      { atomic: true },
    ),
    (error) => error instanceof PhotoRollbackError && error.cause.name === 'QuotaExceededError',
  );
  assert.deepEqual(
    store.getSnapshot().days.map((d) => d.date),
    ['2026-12-01'],
  );
  assert.deepEqual(
    changes.map((change) => [change.type, change.date]),
    [['put', '2026-12-01']],
  );
});

// ---- Índice de dias e poses ----

const meta = (date, pose) => ({ key: photoKey(date, pose), date, pose, bytes: 1, thumbBytes: 1 });
const DAYS = buildDays([
  meta('2026-12-22', 'front'),
  meta('2026-11-10', 'front'),
  meta('2026-11-10', 'side'),
  meta('2026-12-01', 'side'),
  meta('2026-12-15', 'front'),
  meta('2026-12-15', 'side'),
  meta('2025-12-31', 'front'),
]);

test('buildDays: um dia por data, em ordem, com frente e lado; ignora entradas inválidas', () => {
  assert.deepEqual(
    DAYS.map((d) => [d.date, Boolean(d.front), Boolean(d.side)]),
    [
      ['2025-12-31', true, false],
      ['2026-11-10', true, true],
      ['2026-12-01', false, true],
      ['2026-12-15', true, true],
      ['2026-12-22', true, false],
    ],
  );
  const junk = [null, 'x', { date: '2026-12-01', pose: 'front' }, { key: 'a|b', date: '2026-12-01', pose: 'front' }];
  assert.deepEqual(buildDays(junk), []);
  assert.deepEqual(datesWithPose(DAYS, 'side'), ['2026-11-10', '2026-12-01', '2026-12-15']);
});

test('groupByMonth: meses e dias do mais recente para o mais antigo', () => {
  assert.deepEqual(
    groupByMonth(DAYS).map((m) => [m.key, m.label, m.days.map((d) => d.date.slice(8))]),
    [
      ['2026-12', 'Dezembro de 2026', ['22', '15', '01']],
      ['2026-11', 'Novembro de 2026', ['10']],
      ['2025-12', 'Dezembro de 2025', ['31']],
    ],
  );
  assert.deepEqual(groupByMonth([]), []);
});

test('comparar: por padrão, a primeira e a mais recente de cada pose', () => {
  assert.deepEqual(compareDefaults(DAYS, 'front'), { before: '2025-12-31', after: '2026-12-22' });
  assert.deepEqual(compareDefaults(DAYS, 'side'), { before: '2026-11-10', after: '2026-12-15' });
  // Menos de duas fotos da pose: nada a comparar.
  assert.deepEqual(compareDefaults(buildDays([meta('2026-12-22', 'front')]), 'front'), { before: null, after: null });
  assert.deepEqual(compareDefaults(buildDays([meta('2026-12-22', 'front')]), 'side'), { before: null, after: null });
  assert.deepEqual(compareDefaults([], 'front'), { before: null, after: null });
});

test('comparar: a escolha da pessoa vale enquanto as datas existirem e estiverem em ordem', () => {
  assert.deepEqual(resolveCompare(DAYS, 'front', {}), { before: '2025-12-31', after: '2026-12-22' });
  assert.deepEqual(resolveCompare(DAYS, 'front', { before: '2026-11-10', after: '2026-12-15' }), {
    before: '2026-11-10',
    after: '2026-12-15',
  });
  // Uma das datas não tem mais foto daquela pose: só ela volta ao padrão.
  assert.deepEqual(resolveCompare(DAYS, 'front', { before: '2026-12-01', after: '2026-12-15' }), {
    before: '2025-12-31',
    after: '2026-12-15',
  });
  assert.deepEqual(resolveCompare(DAYS, 'side', { before: '2026-12-01', after: '2026-12-22' }), {
    before: '2026-12-01',
    after: '2026-12-15',
  });
  // Datas cruzadas ou iguais: preserva a que der.
  assert.deepEqual(resolveCompare(DAYS, 'front', { before: '2026-12-15', after: '2026-11-10' }), {
    before: '2025-12-31',
    after: '2026-11-10',
  });
  assert.deepEqual(resolveCompare(DAYS, 'front', { before: '2026-12-22', after: '2026-12-22' }), {
    before: '2025-12-31',
    after: '2026-12-22',
  });
  assert.deepEqual(resolveCompare(DAYS, 'front', { before: '2025-12-31', after: '2025-12-31' }), {
    before: '2025-12-31',
    after: '2026-12-22',
  });
  assert.deepEqual(resolveCompare([], 'front', { before: '2026-12-15' }), { before: null, after: null });
});

test('intervalo entre as fotos: dias e, a partir de duas semanas, semanas', () => {
  assert.equal(daysBetween('2026-11-10', '2026-12-22'), 42);
  assert.equal(daysBetween('2025-12-31', '2026-12-22'), 356);
  assert.equal(daysBetween('2026-12-22', '2026-12-22'), 0);
  assert.equal(daysBetween('2024-02-28', '2024-03-01'), 2); // ano bissexto
  assert.equal(formatDaySpan(1), '1 dia');
  assert.equal(formatDaySpan(42), '42 dias');
  assert.equal(formatWeekSpan(13), null);
  assert.equal(formatWeekSpan(42), '6 semanas');
  assert.equal(formatWeekSpan(40), '5 semanas e 5 dias');
  assert.equal(formatWeekSpan(15), '2 semanas e 1 dia');
});

test('fantasma: a foto anterior da mesma pose; sem anterior, a seguinte; por último, a do dia', () => {
  assert.equal(ghostDate(DAYS, '2026-12-22', 'front'), '2026-12-15');
  assert.equal(ghostDate(DAYS, '2026-12-22', 'side'), '2026-12-15');
  assert.equal(ghostDate(DAYS, '2026-12-01', 'front'), '2026-11-10');
  assert.equal(ghostDate(DAYS, '2025-12-31', 'front'), '2026-11-10');
  assert.equal(ghostDate(DAYS, '2025-01-01', 'side'), '2026-11-10');
  assert.equal(ghostDate(buildDays([meta('2026-12-22', 'front')]), '2026-12-22', 'front'), '2026-12-22');
  assert.equal(ghostDate(buildDays([meta('2026-12-22', 'front')]), '2026-12-22', 'side'), null);
  assert.equal(ghostDate([], '2026-12-22', 'front'), null);
});

test('vizinhos no visualizador: dia anterior e seguinte, de qualquer pose ou de uma só', () => {
  assert.equal(neighborDay(DAYS, '2026-12-15', -1), '2026-12-01');
  assert.equal(neighborDay(DAYS, '2026-12-15', 1), '2026-12-22');
  assert.equal(neighborDay(DAYS, '2026-12-22', 1), null);
  assert.equal(neighborDay(DAYS, '2025-12-31', -1), null);
  // O dia de partida não precisa ter foto.
  assert.equal(neighborDay(DAYS, '2026-12-02', 1), '2026-12-15');
  assert.equal(neighborDay(DAYS, '2026-12-02', -1), '2026-12-01');
  // Só os dias com aquela pose.
  for (const pose of ['front', 'side']) {
    const dates = datesWithPose(DAYS, pose);
    assert.equal(neighborDay(DAYS, dates[0], -1, pose), null);
    assert.equal(neighborDay(DAYS, dates.at(-1), 1, pose), null);
    assert.equal(neighborDay(DAYS, dates[0], 1, pose), dates[1]);
    assert.equal(neighborDay(DAYS, dates.at(-1), -1, pose), dates.at(-2));
  }
  assert.equal(neighborDay([], '2026-12-22', 1, 'front'), null);
});

// ---- Texto e dimensões ----

test('texto alternativo: "Foto de frente de 22 de dezembro", com o ano quando não é o corrente', () => {
  assert.equal(photoAlt('front', '2026-12-22', TODAY), 'Foto de frente de 22 de dezembro');
  assert.equal(photoAlt('side', '2026-12-01', TODAY), 'Foto de lado de 1 de dezembro');
  assert.equal(photoAlt('front', '2025-12-31', TODAY), 'Foto de frente de 31 de dezembro de 2025');
});

test('formatBytes: kB, MB e GB com vírgula decimal', () => {
  assert.equal(formatBytes(0), '0 kB');
  assert.equal(formatBytes(-5), '0 kB');
  assert.equal(formatBytes(NaN), '0 kB');
  assert.equal(formatBytes(512 * 1024), '512 kB');
  assert.equal(formatBytes(7.44 * 1024 * 1024), '7,4 MB');
  assert.equal(formatBytes(1024 * 1024), '1,0 MB');
  assert.equal(formatBytes(2.5 * 1024 ** 3), '2,5 GB');
});

test('fitWithin reduz para caber e nunca amplia', () => {
  assert.deepEqual(fitWithin(3000, 4000, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(4000, 3000, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(600, 800, 1600), { width: 600, height: 800 });
  assert.deepEqual(fitWithin(1200, 1600, 320), { width: 240, height: 320 });
  assert.deepEqual(fitWithin(5000, 3, 320), { width: 320, height: 1 });
});

test('coverCrop: recorte central na proporção 3:4, como o quadro da câmera', () => {
  // Câmera em paisagem (webcam): corta as laterais.
  assert.deepEqual(coverCrop(640, 480, 3 / 4), { x: 140, y: 0, width: 360, height: 480 });
  // 9:16 em retrato: corta em cima e embaixo.
  assert.deepEqual(coverCrop(1080, 1920, 3 / 4), { x: 0, y: 240, width: 1080, height: 1440 });
  // Já em 3:4: nada a cortar.
  assert.deepEqual(coverCrop(1440, 1920, 3 / 4), { x: 0, y: 0, width: 1440, height: 1920 });
});

test('jpegSize lê as dimensões do cabeçalho e recusa o que não é JPEG', () => {
  assert.deepEqual(jpegSize(fakeJpeg(1200, 1600)), { width: 1200, height: 1600 });
  assert.deepEqual(jpegSize(fakeJpeg(4000, 3000, 500)), { width: 4000, height: 3000 });
  assert.equal(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8])), null); // PNG
  assert.equal(jpegSize(new Uint8Array([0xff, 0xd8, 0xff])), null);
  assert.equal(jpegSize(new Uint8Array(0)), null);
  assert.equal(jpegSize('texto'), null);
  // Cortado antes do SOF.
  assert.equal(jpegSize(fakeJpeg(10, 10).subarray(0, 22)), null);
});

// ---- Pronto para sincronizar: identidade, lápides, avisos de mudança e gravações remotas ----

test('nome estável do arquivo de cada foto', () => {
  assert.equal(photoFileName('2026-12-22', 'front'), '2026-12-22_frente.jpg');
  assert.equal(photoFileName('2026-12-22', 'side'), '2026-12-22_lado.jpg');
});

test('list enumera fotos e lápides com data, pose, nome, updatedAt e tamanho, sem ler as imagens', async () => {
  const { store, backend } = setup();
  await store.put('2026-12-20', 'front', photo(100, 1, { takenAt: '2026-12-20T07:00:00.000Z' }));
  await store.put('2026-12-21', 'side', photo(200, 2));
  await store.put('2026-12-21', 'front', photo(300, 3));
  await store.remove('2026-12-21', 'side');

  const reads = [];
  const get = backend.get;
  backend.get = (name, key) => {
    reads.push(name);
    return get(name, key);
  };
  assert.deepEqual(await store.list(), [
    {
      date: '2026-12-20',
      pose: 'front',
      fileName: '2026-12-20_frente.jpg',
      deleted: false,
      updatedAt: '2026-12-22T10:00:01.000Z',
      bytes: 100,
      thumbBytes: 32,
      width: 1200,
      height: 1600,
      takenAt: '2026-12-20T07:00:00.000Z',
    },
    {
      date: '2026-12-21',
      pose: 'front',
      fileName: '2026-12-21_frente.jpg',
      deleted: false,
      updatedAt: '2026-12-22T10:00:03.000Z',
      bytes: 300,
      thumbBytes: 32,
      width: 1200,
      height: 1600,
      takenAt: '2026-12-22T10:00:03.000Z',
    },
    {
      date: '2026-12-21',
      pose: 'side',
      fileName: '2026-12-21_lado.jpg',
      deleted: true,
      updatedAt: '2026-12-22T10:00:04.000Z',
      deletedAt: '2026-12-22T10:00:04.000Z',
    },
  ]);
  assert.deepEqual(reads, []);
  // A imagem de uma foto vem por getBlob; a de uma lápide não existe.
  assert.equal((await store.getBlob('2026-12-21', 'front')).size, 300);
  assert.equal(await store.getBlob('2026-12-21', 'side'), null);
});

test('a lápide não conta como foto, sobrevive a reabrir o app e some quando a foto é tirada de novo', async () => {
  const { store, backend } = setup();
  await store.put(TODAY, 'front', photo(100, 1));
  await store.remove(TODAY, 'front');
  assert.deepEqual(store.usage(), { count: 0, days: 0, bytes: 0 });
  assert.deepEqual(store.getSnapshot().days, []);
  const exported = [];
  for await (const item of store.exportAll()) exported.push(item.meta.key);
  assert.deepEqual(exported, []);

  const reopened = setup({ backend }).store;
  await reopened.load();
  assert.equal(reopened.getSnapshot().count, 0);
  assert.deepEqual(
    (await reopened.list()).map((item) => [item.fileName, item.deleted, item.deletedAt]),
    [[`${TODAY}_frente.jpg`, true, '2026-12-22T10:00:02.000Z']],
  );

  const again = await store.put(TODAY, 'front', photo(150, 2));
  assert.equal(again.updatedAt, '2026-12-22T10:00:03.000Z');
  assert.deepEqual(
    (await store.list()).map((item) => [item.deleted, item.updatedAt, item.bytes]),
    [[false, '2026-12-22T10:00:03.000Z', 150]],
  );
  assert.equal(backend.stores.index.size, 1);
});

test('subscribeChanges avisa cada gravação e exclusão, com tipo, data, pose, updatedAt e origem', async () => {
  const { store } = setup();
  const changes = [];
  const stop = store.subscribeChanges((change) => changes.push(change));
  // Um ouvinte com erro não atrapalha a gravação nem os outros ouvintes.
  store.subscribeChanges(() => {
    throw new Error('ouvinte quebrado');
  });
  await store.load(); // abrir o acervo não é uma mudança
  await store.put(TODAY, 'front', photo());
  await store.put(TODAY, 'front', photo(80)); // refazer
  await store.remove(TODAY, 'front');
  await store.remove(TODAY, 'front'); // não havia mais foto: não avisa
  assert.deepEqual(changes, [
    { type: 'put', date: TODAY, pose: 'front', updatedAt: '2026-12-22T10:00:01.000Z', origin: 'local' },
    { type: 'put', date: TODAY, pose: 'front', updatedAt: '2026-12-22T10:00:02.000Z', origin: 'local' },
    { type: 'delete', date: TODAY, pose: 'front', updatedAt: '2026-12-22T10:00:03.000Z', origin: 'local' },
  ]);
  stop();
  await store.put(TODAY, 'side', photo());
  assert.equal(changes.length, 3);
});

test('gravação remota guarda o updatedAt recebido e é avisada como remota', async () => {
  const { store } = setup();
  const changes = [];
  store.subscribeChanges((change) => changes.push(change));
  const meta = await store.put('2026-12-20', 'front', photo(100, 1, { takenAt: '2026-12-20T07:00:00.000Z' }), {
    origin: 'remote',
    updatedAt: '2026-12-20T07:00:05.000Z',
  });
  assert.equal(meta.updatedAt, '2026-12-20T07:00:05.000Z');
  assert.equal(meta.takenAt, '2026-12-20T07:00:00.000Z');
  // savedAt é a hora deste aparelho: é o que renova a miniatura na tela.
  assert.equal(meta.savedAt, '2026-12-22T10:00:01.000Z');
  assert.deepEqual(changes, [
    { type: 'put', date: '2026-12-20', pose: 'front', updatedAt: '2026-12-20T07:00:05.000Z', origin: 'remote' },
  ]);
  assert.equal(store.getSnapshot().count, 1);

  // Sem updatedAt válido não dá para ordenar: é erro de quem chama.
  await assert.rejects(store.put('2026-12-20', 'side', photo(), { origin: 'remote' }), TypeError);
  await assert.rejects(store.put('2026-12-20', 'side', photo(), { origin: 'remote', updatedAt: 'ontem' }), TypeError);
  await assert.rejects(store.remove('2026-12-20', 'front', { origin: 'remote' }), TypeError);
  assert.equal(changes.length, 1);
});

test('a última gravação vence: mudança remota mais antiga (ou repetida) é ignorada, a mais nova entra', async () => {
  const { store } = setup();
  await store.put(TODAY, 'front', photo(100, 1)); // local, às 10:00:01
  const changes = [];
  store.subscribeChanges((change) => changes.push(change));

  const older = { origin: 'remote', updatedAt: '2026-12-22T09:00:00.000Z' };
  assert.equal(await store.put(TODAY, 'front', photo(200, 2), older), null);
  assert.equal(await store.remove(TODAY, 'front', older), false);
  // A mesma mudança chegando de novo (empate) também não muda nada.
  assert.equal(
    await store.put(TODAY, 'front', photo(200, 2), { ...older, updatedAt: '2026-12-22T10:00:01.000Z' }),
    null,
  );
  assert.equal((await store.getBlob(TODAY, 'front')).size, 100);
  assert.deepEqual(changes, []);

  const newer = await store.put(TODAY, 'front', photo(300, 3), {
    origin: 'remote',
    updatedAt: '2026-12-22T11:00:00.000Z',
  });
  assert.equal(newer.updatedAt, '2026-12-22T11:00:00.000Z');
  assert.equal((await store.getBlob(TODAY, 'front')).size, 300);
  assert.equal(await store.remove(TODAY, 'front', { origin: 'remote', updatedAt: '2026-12-22T12:00:00.000Z' }), true);
  assert.equal(store.getSnapshot().count, 0);
  assert.deepEqual(changes, [
    { type: 'put', date: TODAY, pose: 'front', updatedAt: '2026-12-22T11:00:00.000Z', origin: 'remote' },
    { type: 'delete', date: TODAY, pose: 'front', updatedAt: '2026-12-22T12:00:00.000Z', origin: 'remote' },
  ]);

  // A lápide também tem carimbo: uma foto mais antiga do que a exclusão não volta, uma mais nova volta.
  assert.equal(
    await store.put(TODAY, 'front', photo(400, 4), { origin: 'remote', updatedAt: '2026-12-22T11:30:00.000Z' }),
    null,
  );
  assert.equal(store.getSnapshot().count, 0);
  await store.put(TODAY, 'front', photo(500, 5), { origin: 'remote', updatedAt: '2026-12-22T12:30:00.000Z' });
  assert.equal((await store.getBlob(TODAY, 'front')).size, 500);
  assert.deepEqual(
    (await store.list()).map((item) => [item.deleted, item.updatedAt]),
    [[false, '2026-12-22T12:30:00.000Z']],
  );
});

test('exclusão remota de uma foto que este aparelho nunca teve fica anotada e barra a foto antiga', async () => {
  const { store } = setup();
  const changes = [];
  store.subscribeChanges((change) => changes.push(change.type));
  assert.equal(
    await store.remove('2026-12-10', 'side', { origin: 'remote', updatedAt: '2026-12-11T08:00:00.000Z' }),
    false,
  );
  assert.deepEqual(
    (await store.list()).map((item) => [item.fileName, item.deleted, item.deletedAt]),
    [['2026-12-10_lado.jpg', true, '2026-12-11T08:00:00.000Z']],
  );
  assert.equal(
    await store.put('2026-12-10', 'side', photo(), { origin: 'remote', updatedAt: '2026-12-10T08:00:00.000Z' }),
    null,
  );
  assert.equal(store.getSnapshot().count, 0);
  assert.deepEqual(changes, ['delete']);
});

test('a ação da pessoa neste aparelho vence o que está guardado, mesmo com o relógio atrasado', async () => {
  const { store } = setup();
  // Outro aparelho, com o relógio adiantado, gravou "no futuro".
  await store.put(TODAY, 'front', photo(100, 1), { origin: 'remote', updatedAt: '2026-12-25T00:00:00.000Z' });
  const retaken = await store.put(TODAY, 'front', photo(200, 2));
  assert.equal(retaken.updatedAt, '2026-12-25T00:00:00.001Z');
  assert.equal((await store.getBlob(TODAY, 'front')).size, 200);
  assert.equal(await store.remove(TODAY, 'front'), true);
  assert.equal((await store.list())[0].deletedAt, '2026-12-25T00:00:00.002Z');
});

test('dia futuro: barrado para o que nasce aqui, aceito quando vem de outro aparelho (outro fuso)', async () => {
  const { store } = setup();
  await assert.rejects(store.put('2026-12-23', 'front', photo()), RangeError);
  await store.put('2026-12-23', 'front', photo(), { origin: 'remote', updatedAt: '2026-12-22T23:30:00.000Z' });
  assert.equal(store.getSnapshot().count, 1);
});

test('gravações simultâneas no mesmo dia e pose saem em ordem: fica a mais nova, no índice e na imagem', async () => {
  const { store, backend } = setup();
  await store.load();
  await Promise.all([
    store.put(TODAY, 'front', photo(100, 1), { origin: 'remote', updatedAt: '2026-12-22T09:00:00.000Z' }),
    store.put(TODAY, 'front', photo(200, 2), { origin: 'remote', updatedAt: '2026-12-22T08:00:00.000Z' }),
    store.remove(TODAY, 'front', { origin: 'remote', updatedAt: '2026-12-22T07:00:00.000Z' }),
  ]);
  assert.equal(store.getSnapshot().byDate.get(TODAY).front.bytes, 100);
  assert.equal(backend.stores.full.get(`${TODAY}|front`).byteLength, 100);
  assert.equal(backend.stores.index.get(`${TODAY}|front`).updatedAt, '2026-12-22T09:00:00.000Z');
});

test('importAll mantém o updatedAt do backup, avisa as mudanças e devolve com carimbo novo o que tinha sido excluído', async () => {
  const { store } = setup();
  await store.put('2026-12-21', 'front', photo(100, 1));
  await store.remove('2026-12-21', 'front'); // lápide às 10:00:02
  const changes = [];
  store.subscribeChanges((change) => changes.push(change));

  const result = await store.importAll([
    { date: '2026-12-20', pose: 'front', ...photo(110, 1), updatedAt: '2026-12-20T07:00:09.000Z' },
    { date: '2026-12-20', pose: 'side', ...photo(120, 2) }, // backup antigo, sem updatedAt
    { date: '2026-12-21', pose: 'front', ...photo(130, 3), updatedAt: '2026-12-21T07:00:00.000Z' },
  ]);
  assert.deepEqual(result, { added: 3, skipped: 0, invalid: 0 });
  assert.deepEqual(changes, [
    { type: 'put', date: '2026-12-20', pose: 'front', updatedAt: '2026-12-20T07:00:09.000Z', origin: 'local' },
    { type: 'put', date: '2026-12-20', pose: 'side', updatedAt: '2026-12-22T10:00:04.000Z', origin: 'local' },
    // A pessoa pediu a foto de volta: a volta vale mais do que a exclusão (10:00:02).
    { type: 'put', date: '2026-12-21', pose: 'front', updatedAt: '2026-12-22T10:00:05.000Z', origin: 'local' },
  ]);
  assert.equal(store.getSnapshot().count, 3);
  assert.equal((await store.list()).filter((item) => item.deleted).length, 0);
});

test('fotos gravadas antes do updatedAt valem pela hora em que foram guardadas', async () => {
  const backend = createMemoryBackend();
  const key = '2026-12-01|front';
  await backend.write([
    { store: 'full', key, value: fakeJpeg(3, 4, 50).buffer },
    { store: 'thumb', key, value: fakeJpeg(3, 4, 30).buffer },
    {
      store: 'index',
      key,
      value: {
        key,
        date: '2026-12-01',
        pose: 'front',
        width: 3,
        height: 4,
        bytes: 50,
        thumbBytes: 30,
        takenAt: '2026-12-01T07:00:00.000Z',
        savedAt: '2026-12-01T07:00:02.000Z',
      },
    },
  ]);
  const { store } = setup({ backend });
  assert.equal((await store.list())[0].updatedAt, '2026-12-01T07:00:02.000Z');
  assert.equal(store.getSnapshot().byDate.get('2026-12-01').front.updatedAt, '2026-12-01T07:00:02.000Z');
});
