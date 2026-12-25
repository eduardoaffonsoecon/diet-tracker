import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openBackupFile } from './full-backup.js';
import {
  archiveFilename,
  importPhotoArchive,
  parsePhotoFileName,
  parsePhotoManifest,
  planPhotoImport,
  writePhotoArchive,
  writePhotoEntries,
} from './photo-archive.js';
import { createMemoryBackend, createPhotoStore, jpegSize, photoFileName } from './photos.js';
import { ZipError, bytesSource, concatBytes, createZipWriter, openZip, zipSync } from './zip.js';

const TODAY = '2026-12-22';
const NOW = new Date('2026-12-22T12:00:00.000Z');
const has = (command) => spawnSync(command, ['-v'], { stdio: 'ignore' }).status === 0;

// "JPEG" mínimo (cabeçalho com as dimensões + enchimento).
function fakeJpeg(width, height, size, fill) {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff];
  const bytes = new Uint8Array(Math.max(size, head.length + 2)).fill(fill);
  bytes.set(head);
  return bytes;
}

// Cada gravação acontece um segundo depois da anterior, a partir de start.
function newStore(start = '2026-12-22T11:00:00.000Z') {
  let clock = Date.parse(start);
  return createPhotoStore({
    backend: createMemoryBackend(),
    now: () => new Date((clock += 1000)),
    today: () => TODAY,
    storage: null,
  });
}

async function seeded() {
  const store = newStore();
  const put = (date, pose, size, fill, takenAt) =>
    store.put(date, pose, {
      full: fakeJpeg(1200, 1600, size, fill),
      thumb: fakeJpeg(240, 320, 20, fill),
      width: 1200,
      height: 1600,
      takenAt,
    });
  await put('2026-12-21', 'front', 3000, 1, '2026-12-21T10:41:00.000Z');
  await put('2026-12-21', 'side', 2500, 2, '2026-12-21T10:42:00.000Z');
  await put('2026-11-02', 'front', 4000, 3, '2026-11-02T10:00:00.000Z');
  return store;
}

async function exportBytes(store, options) {
  const parts = [];
  const result = await writePhotoArchive(store, { write: async (bytes) => void parts.push(bytes.slice()) }, options);
  return { bytes: concatBytes(parts), result };
}

// Abre e confere o zip como o app faz (lib/full-backup.js) e devolve a parte das fotos.
const openPhotoArchive = async (source) => (await openBackupFile(source)).photos;

// Como o navegador prepara a foto importada: aqui, só confere que é um JPEG e inventa a miniatura.
const prepare = async (bytes) => {
  const size = jpegSize(bytes);
  if (!size) throw new Error('não é uma imagem');
  return { full: bytes, thumb: bytes.subarray(0, 16), ...size };
};

test('nomes dos arquivos: data e pose em português, e só o nome exato que o app escreve é aceito', () => {
  assert.equal(archiveFilename('2026-12-22'), 'diet-tracker-fotos-2026-12-22.zip');
  assert.equal(photoFileName('2026-12-22', 'front'), '2026-12-22_frente.jpg');
  assert.equal(photoFileName('2026-12-22', 'side'), '2026-12-22_lado.jpg');
  assert.deepEqual(parsePhotoFileName('2026-12-22_frente.jpg'), { date: '2026-12-22', pose: 'front' });
  assert.deepEqual(parsePhotoFileName('2026-12-22_lado.jpg'), { date: '2026-12-22', pose: 'side' });
  for (const bad of [
    'manifest.json',
    '2026-12-22_costas.jpg',
    '2026-13-40_frente.jpg',
    '2026-02-30_frente.jpg',
    'frente.jpg',
    '2026-12-22_frente.png',
    '2026-12-22_frente.jpeg',
    '2026-12-22_Frente.jpg',
    '2026-12-22_frente.JPG',
    '2026-12-22-frente.jpg',
    '2026-12-22_front.jpg',
    'fotos/2026-12-22_frente.jpg',
    '../2026-12-22_frente.jpg',
    '/2026-12-22_frente.jpg',
    '2026-12-22_frente.jpg/',
    ' 2026-12-22_frente.jpg',
    '2026-12-22_frente.jpg\n',
    '',
    null,
  ]) {
    assert.equal(parsePhotoFileName(bad), null, String(bad));
  }
});

test('exporta um zip com as fotos, o manifesto e o leia-me', async () => {
  const store = await seeded();
  const progress = [];
  const { bytes, result } = await exportBytes(store, {
    now: NOW,
    onProgress: (done, total) => progress.push([done, total]),
  });
  assert.deepEqual(result, { count: 3, bytes: bytes.length });
  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);

  const zip = await openZip(bytesSource(bytes));
  assert.deepEqual(
    zip.entries.map((entry) => [entry.name, entry.size]),
    [
      ['2026-11-02_frente.jpg', 4000],
      ['2026-12-21_frente.jpg', 3000],
      ['2026-12-21_lado.jpg', 2500],
      ['manifest.json', zip.entries[3].size],
      ['LEIA-ME.txt', zip.entries[4].size],
    ],
  );
  assert.deepEqual(await zip.read(zip.entries[2]), fakeJpeg(1200, 1600, 2500, 2));
  const manifest = JSON.parse(new TextDecoder().decode(await zip.read(zip.entries[3])));
  assert.deepEqual(manifest, {
    app: 'diet-tracker',
    kind: 'progress-photos',
    version: 1,
    exportedAt: '2026-12-22T12:00:00.000Z',
    photos: [
      {
        file: '2026-11-02_frente.jpg',
        date: '2026-11-02',
        pose: 'front',
        takenAt: '2026-11-02T10:00:00.000Z',
        updatedAt: '2026-12-22T11:00:03.000Z',
        width: 1200,
        height: 1600,
        bytes: 4000,
      },
      {
        file: '2026-12-21_frente.jpg',
        date: '2026-12-21',
        pose: 'front',
        takenAt: '2026-12-21T10:41:00.000Z',
        updatedAt: '2026-12-22T11:00:01.000Z',
        width: 1200,
        height: 1600,
        bytes: 3000,
      },
      {
        file: '2026-12-21_lado.jpg',
        date: '2026-12-21',
        pose: 'side',
        takenAt: '2026-12-21T10:42:00.000Z',
        updatedAt: '2026-12-22T11:00:02.000Z',
        width: 1200,
        height: 1600,
        bytes: 2500,
      },
    ],
  });
  assert.match(new TextDecoder().decode(await zip.read(zip.entries[4])), /Ajustes > Backup e fotos > Importar backup/);
  // A data do arquivo dentro do zip é a da foto.
  assert.equal(zip.entries[0].modified.getTime(), new Date('2026-11-02T10:00:00.000Z').getTime());
});

test('o zip exportado passa no unzip do sistema', { skip: !has('unzip') }, async () => {
  const { bytes } = await exportBytes(await seeded(), { now: NOW });
  const dir = mkdtempSync(join(tmpdir(), 'diet-fotos-'));
  try {
    const path = join(dir, archiveFilename(TODAY));
    writeFileSync(path, bytes);
    const listing = execFileSync('unzip', ['-l', path], { encoding: 'utf8' });
    assert.match(listing, /\b4000\b.*2026-11-02_frente\.jpg/);
    assert.match(listing, /\b2500\b.*2026-12-21_lado\.jpg/);
    assert.match(listing, /5 files/);
    assert.match(execFileSync('unzip', ['-t', path], { encoding: 'utf8' }), /No errors detected/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('exportar e importar em outro aparelho devolve as mesmas fotos, com a hora original', async () => {
  const { bytes } = await exportBytes(await seeded(), { now: NOW });
  const archive = await openPhotoArchive(bytesSource(bytes));
  assert.equal(archive.exportedAt, '2026-12-22T12:00:00.000Z');
  assert.deepEqual(
    archive.photos.map((p) => [p.date, p.pose, p.bytes, p.takenAt, p.updatedAt]),
    [
      ['2026-11-02', 'front', 4000, '2026-11-02T10:00:00.000Z', '2026-12-22T11:00:03.000Z'],
      ['2026-12-21', 'front', 3000, '2026-12-21T10:41:00.000Z', '2026-12-22T11:00:01.000Z'],
      ['2026-12-21', 'side', 2500, '2026-12-21T10:42:00.000Z', '2026-12-22T11:00:02.000Z'],
    ],
  );

  // O outro aparelho importa horas depois.
  const other = newStore('2026-12-22T18:00:00.000Z');
  await other.load();
  const plan = planPhotoImport(archive, other.getSnapshot(), TODAY);
  assert.deepEqual([plan.total, plan.fresh.length, plan.existing.length, plan.future.length], [3, 3, 0, 0]);
  const progress = [];
  const result = await importPhotoArchive(other, plan, {
    prepare,
    onProgress: (done, total) => progress.push([done, total]),
  });
  assert.deepEqual(result, { added: 3, skipped: 0, invalid: 0 });
  assert.deepEqual(progress.at(-1), [3, 3]);

  const day = other.getSnapshot().byDate.get('2026-12-21');
  assert.equal(day.side.takenAt, '2026-12-21T10:42:00.000Z');
  assert.equal(day.side.width, 1200);
  assert.deepEqual(
    new Uint8Array(await (await other.getBlob('2026-12-21', 'side')).arrayBuffer()),
    fakeJpeg(1200, 1600, 2500, 2),
  );
  assert.deepEqual(other.usage(), { count: 3, days: 2, bytes: 4000 + 3000 + 2500 + 3 * 16 });
  // O updatedAt de cada foto é o do aparelho de origem: os dois acervos ficam iguais para uma
  // sincronização, que não precisa reenviar nada.
  assert.deepEqual(
    (await other.list()).map((item) => [item.fileName, item.updatedAt]),
    [
      ['2026-11-02_frente.jpg', '2026-12-22T11:00:03.000Z'],
      ['2026-12-21_frente.jpg', '2026-12-22T11:00:01.000Z'],
      ['2026-12-21_lado.jpg', '2026-12-22T11:00:02.000Z'],
    ],
  );
});

test('zip sem updatedAt (backup antigo) ou com a foto trocada à mão: importa como mudança de agora', async () => {
  const source = await seeded();
  const { bytes } = await exportBytes(source, { now: NOW });
  const zip = await openZip(bytesSource(bytes));
  const files = await Promise.all(
    zip.entries.map(async (entry) => ({ name: entry.name, data: await zip.read(entry) })),
  );
  const manifest = JSON.parse(new TextDecoder().decode(files.find((file) => file.name === 'manifest.json').data));
  const rebuild = (photos, replace = {}) =>
    zipSync(
      files.map((file) =>
        file.name === 'manifest.json'
          ? { name: file.name, data: JSON.stringify({ ...manifest, photos }) }
          : { name: file.name, data: replace[file.name] ?? file.data },
      ),
    );

  // Backup de antes do updatedAt: o manifesto só tem a hora da foto.
  const old = await openPhotoArchive(
    bytesSource(rebuild(manifest.photos.map((item) => ({ ...item, updatedAt: undefined })))),
  );
  assert.deepEqual(
    old.photos.map((p) => [p.takenAt, p.updatedAt]),
    [
      ['2026-11-02T10:00:00.000Z', null],
      ['2026-12-21T10:41:00.000Z', null],
      ['2026-12-21T10:42:00.000Z', null],
    ],
  );
  const target = newStore('2026-12-22T18:00:00.000Z');
  await target.load();
  const result = await importPhotoArchive(target, planPhotoImport(old, target.getSnapshot(), TODAY), { prepare });
  assert.deepEqual(result, { added: 3, skipped: 0, invalid: 0 });
  assert.deepEqual(
    (await target.list()).map((item) => [item.takenAt, item.updatedAt]),
    [
      ['2026-11-02T10:00:00.000Z', '2026-12-22T18:00:01.000Z'],
      ['2026-12-21T10:41:00.000Z', '2026-12-22T18:00:02.000Z'],
      ['2026-12-21T10:42:00.000Z', '2026-12-22T18:00:03.000Z'],
    ],
  );

  // Alguém trocou um JPEG dentro do zip: o updatedAt do manifesto já não fala dessa imagem.
  const edited = await openPhotoArchive(
    bytesSource(rebuild(manifest.photos, { '2026-12-21_lado.jpg': fakeJpeg(1200, 1600, 999, 8) })),
  );
  assert.deepEqual(
    edited.photos.map((p) => [p.bytes, p.updatedAt]),
    [
      [4000, '2026-12-22T11:00:03.000Z'],
      [3000, '2026-12-22T11:00:01.000Z'],
      [999, null],
    ],
  );
  // Um updatedAt que não é uma data também é deixado de lado.
  const broken = await openPhotoArchive(
    bytesSource(rebuild(manifest.photos.map((item) => ({ ...item, updatedAt: 'ontem' })))),
  );
  assert.deepEqual(
    broken.photos.map((p) => p.updatedAt),
    [null, null, null],
  );
});

test('importar mescla: o que já existe fica como está, dia futuro não entra, nada é excluído', async () => {
  const { bytes } = await exportBytes(await seeded(), { now: NOW });
  const target = newStore();
  // Este aparelho já tem a frente do dia 21 (outra foto) e um dia que o zip não tem.
  const mine = { full: fakeJpeg(600, 800, 777, 9), thumb: fakeJpeg(60, 80, 20, 9), width: 600, height: 800 };
  await target.put('2026-12-21', 'front', mine);
  await target.put('2026-12-10', 'side', mine);

  const archive = await openPhotoArchive(bytesSource(bytes));
  // "Hoje" é 20/12: as fotos do dia 21 seriam de um dia futuro.
  const early = planPhotoImport(archive, target.getSnapshot(), '2026-12-20');
  assert.deepEqual(
    [early.fresh, early.existing, early.future].map((list) => list.map((p) => `${p.date} ${p.pose}`)),
    [['2026-11-02 front'], [], ['2026-12-21 front', '2026-12-21 side']],
  );

  const plan = planPhotoImport(archive, target.getSnapshot(), TODAY);
  assert.deepEqual(
    [plan.fresh, plan.existing].map((list) => list.map((p) => `${p.date} ${p.pose}`)),
    [['2026-11-02 front', '2026-12-21 side'], ['2026-12-21 front']],
  );
  assert.deepEqual(await importPhotoArchive(target, plan, { prepare }), { added: 2, skipped: 0, invalid: 0 });
  assert.deepEqual(
    target.getSnapshot().days.map((d) => [d.date, d.front?.bytes ?? null, d.side?.bytes ?? null]),
    [
      ['2026-11-02', 4000, null],
      ['2026-12-10', null, 777],
      ['2026-12-21', 777, 2500], // a frente continua sendo a deste aparelho
    ],
  );
  // Importar de novo não muda nada.
  const again = planPhotoImport(archive, target.getSnapshot(), TODAY);
  assert.equal(again.fresh.length, 0);
  assert.deepEqual(await importPhotoArchive(target, again, { prepare }), { added: 0, skipped: 0, invalid: 0 });
});

test('zip só com as fotos, sem manifesto: a hora vem da data do arquivo dentro do zip', async () => {
  const bytes = zipSync([
    { name: '2026-12-01_frente.jpg', data: fakeJpeg(900, 1200, 500, 1), modified: new Date(2026, 11, 1, 7, 30) },
    { name: '2026-12-01_lado.jpg', data: fakeJpeg(900, 1200, 400, 2) },
  ]);
  const archive = await openPhotoArchive(bytesSource(bytes));
  assert.equal(archive.exportedAt, null);
  assert.deepEqual(
    archive.photos.map((p) => [p.name, p.bytes, p.updatedAt]),
    [
      ['2026-12-01_frente.jpg', 500, null],
      ['2026-12-01_lado.jpg', 400, null],
    ],
  );
  assert.equal(archive.photos[0].takenAt, new Date(2026, 11, 1, 7, 30).toISOString());
  const store = newStore();
  await store.load();
  const result = await importPhotoArchive(store, planPhotoImport(archive, store.getSnapshot(), TODAY), { prepare });
  assert.deepEqual(result, { added: 2, skipped: 0, invalid: 0 });
});

test('o manifesto das fotos: só o do app, na versão conhecida', () => {
  const encode = (value) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
  const base = { app: 'diet-tracker', kind: 'progress-photos', version: 1, exportedAt: '2026-12-22T12:00:00.000Z' };
  const item = { file: '2026-12-01_frente.jpg', date: '2026-12-01', pose: 'front', bytes: 50 };
  const parsed = parsePhotoManifest(encode({ ...base, photos: [item, null, { date: 'ontem', pose: 'front' }, 7] }));
  assert.equal(parsed.exportedAt, '2026-12-22T12:00:00.000Z');
  assert.deepEqual([...parsed.listed.keys()], ['2026-12-01|front']);
  assert.deepEqual(parsePhotoManifest(encode({ ...base, exportedAt: 'ontem' })), {
    exportedAt: null,
    listed: new Map(),
  });
  for (const bad of [
    '{ quebrado',
    'null',
    '[]',
    { ...base, app: 'outro-app' },
    { ...base, kind: 'outra-coisa' },
    { ...base, version: 0 },
    { ...base, version: '1' },
    { ...base, photos: {} },
  ]) {
    assert.throws(() => parsePhotoManifest(encode(bad)), ZipError, JSON.stringify(bad));
  }
  assert.throws(() => parsePhotoManifest(encode({ ...base, version: 2 })), /versão mais nova/);
});

test('a exportação lê uma foto por vez e entrega as partes sem juntar tudo num bloco', async () => {
  const store = newStore();
  // Fotos de tamanhos bem diferentes: nenhuma parte entregue pode ser maior do que a maior foto.
  const sizes = [50_000, 80_000, 120_000, 60_000];
  for (const [i, size] of sizes.entries()) {
    await store.put(`2026-12-${10 + i}`, 'front', {
      full: fakeJpeg(1200, 1600, size, i + 1),
      thumb: fakeJpeg(240, 320, 20, i + 1),
      width: 1200,
      height: 1600,
    });
  }
  // A ordem dos acontecimentos: quando cada foto sai do acervo e quando cada parte chega ao destino.
  const log = [];
  const exportAll = store.exportAll.bind(store);
  const watched = {
    usage: () => store.usage(),
    async *exportAll() {
      for await (const photo of exportAll()) {
        log.push(`lê ${photo.meta.date}`);
        yield photo;
      }
    },
  };
  const parts = [];
  const sink = {
    async write(bytes) {
      // Um destino lento: a próxima foto só pode ser lida depois que esta parte foi entregue.
      await new Promise((resolve) => setTimeout(resolve, 1));
      log.push(`grava ${bytes.length}`);
      parts.push(bytes);
    },
  };
  const { count, bytes } = await writePhotoArchive(watched, sink, { now: NOW });
  assert.equal(count, 4);
  assert.equal(
    bytes,
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  // Cada foto: lida, depois o cabeçalho (30 bytes + o nome) e o conteúdo, antes da foto seguinte.
  assert.deepEqual(log.slice(0, 12), [
    'lê 2026-12-10',
    'grava 51',
    'grava 50000',
    'lê 2026-12-11',
    'grava 51',
    'grava 80000',
    'lê 2026-12-12',
    'grava 51',
    'grava 120000',
    'lê 2026-12-13',
    'grava 51',
    'grava 60000',
  ]);
  assert.ok(Math.max(...parts.map((part) => part.length)) <= Math.max(...sizes));
  // E as partes, na ordem, formam um zip que a importação aceita.
  const archive = await openPhotoArchive(bytesSource(concatBytes(parts)));
  assert.deepEqual(
    archive.photos.map((p) => p.bytes),
    sizes,
  );
});

test('as fotos dentro de uma pasta de outro zip: mesmo conteúdo, com o prefixo nos nomes', async () => {
  const store = await seeded();
  const writer = createZipWriter();
  const parts = [];
  const sink = { write: async (bytes) => void parts.push(bytes.slice()) };
  const result = await writePhotoEntries(writer, store, sink, { prefix: 'fotos/', now: NOW });
  assert.deepEqual(result, { count: 3 });
  parts.push(writer.finish());
  const zip = await openZip(bytesSource(concatBytes(parts)));
  assert.deepEqual(
    zip.entries.map((entry) => entry.name),
    ['fotos/2026-11-02_frente.jpg', 'fotos/2026-12-21_frente.jpg', 'fotos/2026-12-21_lado.jpg', 'fotos/manifest.json'],
  );
  // No manifesto, o nome do arquivo é o mesmo do zip só das fotos (sem a pasta).
  const manifest = JSON.parse(new TextDecoder().decode(await zip.read(zip.entries[3])));
  assert.deepEqual(
    manifest.photos.map((item) => item.file),
    ['2026-11-02_frente.jpg', '2026-12-21_frente.jpg', '2026-12-21_lado.jpg'],
  );
});

test('importação atômica: uma foto que não abre desfaz as que já tinham entrado', async () => {
  const bytes = zipSync([
    { name: '2026-12-01_frente.jpg', data: fakeJpeg(900, 1200, 500, 1) },
    { name: '2026-12-02_frente.jpg', data: fakeJpeg(900, 1200, 400, 2) },
    { name: '2026-12-03_frente.jpg', data: fakeJpeg(900, 1200, 300, 3) },
  ]);
  const archive = await openPhotoArchive(bytesSource(bytes));
  const store = newStore();
  await store.put('2026-12-10', 'side', {
    full: fakeJpeg(600, 800, 777, 9),
    thumb: fakeJpeg(60, 80, 20, 9),
    width: 600,
    height: 800,
  });
  const changes = [];
  store.subscribeChanges((change) => changes.push(change));
  const plan = planPhotoImport(archive, store.getSnapshot(), TODAY);
  // A terceira foto passa na conferência do arquivo, mas o aparelho não consegue abrir a imagem.
  const picky = async (data, photo) => {
    if (photo.date === '2026-12-03') throw new Error('imagem ilegível');
    return prepare(data);
  };
  await assert.rejects(
    importPhotoArchive(store, plan, { prepare: picky, atomic: true }),
    (error) => error instanceof ZipError && /2026-12-03_frente\.jpg/.test(error.message),
  );
  assert.deepEqual(store.usage(), { count: 1, days: 1, bytes: 777 + 20 });
  assert.deepEqual(
    (await store.list()).map((item) => item.fileName),
    ['2026-12-10_lado.jpg'],
  );
  assert.deepEqual(changes, []);

  // Sem o modo atômico (como antes), a foto ilegível é pulada e as outras entram.
  const lenient = await importPhotoArchive(store, plan, { prepare: picky });
  assert.deepEqual(lenient, { added: 2, skipped: 0, invalid: 1 });
});
