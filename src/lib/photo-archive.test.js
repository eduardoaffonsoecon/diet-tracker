import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  archiveFilename,
  importPhotoArchive,
  openPhotoArchive,
  parsePhotoFileName,
  planPhotoImport,
  writePhotoArchive,
} from './photo-archive.js';
import { createMemoryBackend, createPhotoStore, jpegSize, photoFileName } from './photos.js';
import { ZipError, bytesSource, concatBytes, openZip, zipSync } from './zip.js';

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

// Como o navegador prepara a foto importada: aqui, só confere que é um JPEG e inventa a miniatura.
const prepare = async (bytes) => {
  const size = jpegSize(bytes);
  if (!size) throw new Error('não é uma imagem');
  return { full: bytes, thumb: bytes.subarray(0, 16), ...size };
};

test('nomes dos arquivos: data e pose em português, ida e volta', () => {
  assert.equal(archiveFilename('2026-12-22'), 'diet-tracker-fotos-2026-12-22.zip');
  assert.equal(photoFileName('2026-12-22', 'front'), '2026-12-22_frente.jpg');
  assert.equal(photoFileName('2026-12-22', 'side'), '2026-12-22_lado.jpg');
  assert.deepEqual(parsePhotoFileName('2026-12-22_frente.jpg'), { date: '2026-12-22', pose: 'front' });
  assert.deepEqual(parsePhotoFileName('fotos/2026/2026-12-22-Lado.JPEG'), { date: '2026-12-22', pose: 'side' });
  assert.deepEqual(parsePhotoFileName('2026-12-22_front.jpg'), { date: '2026-12-22', pose: 'front' });
  assert.deepEqual(parsePhotoFileName('2026-12-22 perfil.jpg'), { date: '2026-12-22', pose: 'side' });
  for (const bad of ['manifest.json', '2026-12-22_costas.jpg', '2026-13-40_frente.jpg', 'frente.jpg', '', null]) {
    assert.equal(parsePhotoFileName(bad), null, String(bad));
  }
  assert.equal(parsePhotoFileName('2026-12-22_frente.png'), null);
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
  assert.match(new TextDecoder().decode(await zip.read(zip.entries[4])), /Importar fotos \(\.zip\)/);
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
  assert.equal(archive.ignored, 0);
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

test('aceita um zip refeito à mão: pastas, sem manifesto, lixo do macOS e arquivos estranhos', async () => {
  const bytes = zipSync([
    { name: 'minhas fotos/', data: new Uint8Array(0) },
    {
      name: 'minhas fotos/2026-12-01_Frente.JPG',
      data: fakeJpeg(900, 1200, 500, 1),
      modified: new Date(2026, 11, 1, 7, 30),
    },
    { name: 'minhas fotos/2026-12-01-lado.jpeg', data: fakeJpeg(900, 1200, 400, 2) },
    { name: 'outra/2026-12-01_frente.jpg', data: fakeJpeg(900, 1200, 300, 3) }, // repetida: vale a primeira
    { name: '__MACOSX/minhas fotos/._2026-12-01_frente.jpg', data: new Uint8Array(40) },
    { name: 'minhas fotos/.DS_Store', data: new Uint8Array(10) },
    { name: 'ferias.jpg', data: fakeJpeg(10, 10, 100, 4) },
    { name: '2026-12-02_frente.jpg', data: new Uint8Array(0) }, // vazia
    { name: '2026-12-03_frente.jpg', data: new TextEncoder().encode('isto não é uma imagem') },
  ]);
  const archive = await openPhotoArchive(bytesSource(bytes));
  assert.equal(archive.exportedAt, null);
  assert.equal(archive.ignored, 3); // repetida, ferias.jpg e a vazia
  assert.deepEqual(
    archive.photos.map((p) => [p.name, p.bytes]),
    [
      ['minhas fotos/2026-12-01_Frente.JPG', 500],
      ['minhas fotos/2026-12-01-lado.jpeg', 400],
      ['2026-12-03_frente.jpg', 23],
    ],
  );
  // Sem manifesto, a hora vem da data do arquivo dentro do zip.
  assert.equal(archive.photos[0].takenAt, new Date(2026, 11, 1, 7, 30).toISOString());

  const store = newStore();
  await store.load();
  const result = await importPhotoArchive(store, planPhotoImport(archive, store.getSnapshot(), TODAY), { prepare });
  // O arquivo que não é imagem conta como inválido e não derruba a importação.
  assert.deepEqual(result, { added: 2, skipped: 0, invalid: 1 });
  assert.deepEqual(store.usage().count, 2);
});

test('zip sem fotos, de versão mais nova ou que não é zip: erro claro', async () => {
  await assert.rejects(openPhotoArchive(bytesSource(zipSync([{ name: 'notas.txt', data: 'oi' }]))), /Não há fotos/);
  await assert.rejects(openPhotoArchive(bytesSource(zipSync([]))), ZipError);
  await assert.rejects(
    openPhotoArchive(bytesSource(new TextEncoder().encode('{"app":"diet-tracker"}'.repeat(4)))),
    ZipError,
  );
  const future = zipSync([
    { name: '2026-12-01_frente.jpg', data: fakeJpeg(3, 4, 50, 1) },
    {
      name: 'manifest.json',
      data: JSON.stringify({ app: 'diet-tracker', kind: 'progress-photos', version: 2, photos: [] }),
    },
  ]);
  await assert.rejects(openPhotoArchive(bytesSource(future)), /versão mais nova/);
  // Manifesto de outro app ou quebrado é ignorado; as fotos entram pelos nomes.
  const foreign = zipSync([
    { name: '2026-12-01_frente.jpg', data: fakeJpeg(3, 4, 50, 1) },
    { name: 'manifest.json', data: '{ quebrado' },
  ]);
  assert.equal((await openPhotoArchive(bytesSource(foreign))).photos.length, 1);
});

test('uma foto corrompida dentro do zip é pulada; as outras entram', async () => {
  const { bytes } = await exportBytes(await seeded(), { now: NOW });
  const zip = await openZip(bytesSource(bytes));
  const broken = bytes.slice();
  broken[zip.entries[1].offset + 30 + zip.entries[1].name.length + 500] ^= 0xff;
  const archive = await openPhotoArchive(bytesSource(broken));
  const store = newStore();
  await store.load();
  const result = await importPhotoArchive(store, planPhotoImport(archive, store.getSnapshot(), TODAY), { prepare });
  assert.deepEqual(result, { added: 2, skipped: 0, invalid: 1 });
  assert.equal(store.getSnapshot().byDate.get('2026-12-21').front, null);
});
