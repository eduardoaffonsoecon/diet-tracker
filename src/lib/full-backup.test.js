import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackup } from './backup.js';
import {
  BackupFileError,
  MAX_BACKUP_ENTRIES,
  MAX_README_BYTES,
  fullBackupFilename,
  isBackupFileError,
  openBackupFile,
  restoreBackup,
  writeFullBackup,
} from './full-backup.js';
import { MAX_PHOTO_BYTES, planPhotoImport, writePhotoArchive } from './photo-archive.js';
import { PhotoRollbackError, createMemoryBackend, createPhotoStore, jpegSize } from './photos.js';
import { exportPrivateSection, importPrivateSection } from './private-backup.js';
import { createPrivateLog } from './private-log.js';
import { createPrivatePrefs } from './private-prefs.js';
import { ZipError, bytesSource, concatBytes, openZip, zipSync } from './zip.js';

// O backup completo: um .zip com o backup em JSON (backup.json), as fotos (fotos/) e um leia-me.
// A restauração confere o arquivo inteiro antes de mudar qualquer coisa e, se falhar no meio das
// fotos, desfaz o que tinha gravado.

const TODAY = '2026-12-22';
const NOW = new Date('2026-12-22T12:00:00.000Z');
const has = (command) => spawnSync(command, ['-v'], { stdio: 'ignore' }).status === 0;
const text = (value) => new TextEncoder().encode(value);

// "JPEG" mínimo (cabeçalho com as dimensões + enchimento).
function fakeJpeg(width, height, size, fill) {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff];
  const bytes = new Uint8Array(Math.max(size, head.length + 2)).fill(fill);
  bytes.set(head);
  return bytes;
}

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

// Um aparelho: os registros que iriam para a nuvem, o acervo de fotos e o registro privado.
function device(start = '2026-12-22T11:00:00.000Z') {
  let clock = Date.parse(start);
  const tick = () => new Date((clock += 1000));
  const backend = createMemoryBackend();
  const storage = memoryStorage();
  return {
    backend,
    storage,
    entries: [],
    steps: {},
    photos: createPhotoStore({ backend, now: tick, today: () => TODAY, storage: null }),
    log: createPrivateLog({ storage, events: null, now: () => tick().toISOString() }),
    prefs: createPrivatePrefs({ storage, events: null, now: () => tick().toISOString() }),
  };
}

const entry = (date, fields = {}) => ({
  id: `id-${date}`,
  date,
  diet: true,
  exercise: 'Caminhada',
  weight: 82.4,
  note: 'Dia tranquilo',
  updatedAt: `${date}T22:00:00.000Z`,
  ...fields,
});
const SETTINGS = { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 4, stepGoal: 9000 };
const STEPS = { '2026-12-20': { count: 9100, source: 'health-connect', updatedAt: '2026-12-20T23:00:00.000Z' } };

// Um aparelho com tudo: registros, passos, metas, fotos e registro privado.
async function filledDevice() {
  const phone = device();
  phone.entries = [entry('2026-12-19'), entry('2026-12-20', { diet: false }), entry('2026-12-21')];
  phone.steps = STEPS;
  const put = (date, pose, size, fill, takenAt) =>
    phone.photos.put(date, pose, {
      full: fakeJpeg(1200, 1600, size, fill),
      thumb: fakeJpeg(240, 320, 20, fill),
      width: 1200,
      height: 1600,
      takenAt,
    });
  await put('2026-12-21', 'front', 3000, 1, '2026-12-21T10:41:00.000Z');
  await put('2026-12-21', 'side', 2500, 2, '2026-12-21T10:42:00.000Z');
  await put('2026-11-02', 'front', 4000, 3, '2026-11-02T10:00:00.000Z');
  phone.log.set('2026-12-05', true, TODAY);
  phone.log.set('2026-12-12', true, TODAY);
  phone.log.set('2026-12-12', false, TODAY);
  phone.log.set('2026-12-19', true, TODAY);
  phone.prefs.rename('Violão', 'flame');
  return phone;
}

const backupOf = (phone, now = NOW) =>
  createBackup(phone.entries, SETTINGS, now, phone.steps, exportPrivateSection(phone.log, phone.prefs));

async function exportFull(phone, { now = NOW, onProgress } = {}) {
  const parts = [];
  const result = await writeFullBackup({
    backup: backupOf(phone, now),
    photoStore: phone.photos,
    sink: { write: async (bytes) => void parts.push(bytes.slice()) },
    now,
    onProgress,
  });
  return { bytes: concatBytes(parts), parts, result };
}

// Como o navegador prepara a foto importada: aqui, só confere que é um JPEG e inventa a miniatura.
const prepare = async (bytes) => {
  const size = jpegSize(bytes);
  if (!size) throw new Error('não é uma imagem');
  return { full: bytes, thumb: bytes.subarray(0, 16), ...size };
};

// Restaura um arquivo já aberto num aparelho, como a tela de Ajustes faz.
async function restoreInto(target, opened, options = {}) {
  await target.photos.load();
  const photoPlan = opened.photos ? planPhotoImport(opened.photos, target.photos.getSnapshot(), TODAY) : null;
  return restoreBackup({
    photoStore: target.photos,
    photoPlan,
    prepare,
    importDevice: () => importPrivateSection(opened.backup?.privateLog, target.log, target.prefs),
    importCloud: async () => {
      // No app, os registros entram na fila de envio; aqui, só no "aparelho".
      target.entries = [...target.entries, ...(opened.backup?.entries ?? [])];
      target.steps = { ...target.steps, ...(opened.backup?.steps ?? {}) };
      return opened.backup?.entries.length ?? 0;
    },
    ...options,
  });
}

// Tudo o que um aparelho guarda, para comparar o antes e o depois.
const stateOf = (target) => ({
  entries: structuredClone(target.entries),
  steps: structuredClone(target.steps),
  storage: [...target.storage.data.entries()],
  index: [...target.backend.stores.index.entries()].map(([key, value]) => [key, structuredClone(value)]),
  full: [...target.backend.stores.full.entries()].map(([key, value]) => [key, value.byteLength]),
  thumb: [...target.backend.stores.thumb.entries()].map(([key, value]) => [key, value.byteLength]),
});

// Troca um nome dentro de um zip pronto (no cabeçalho do item e no diretório central), por outro do
// mesmo tamanho: é como montar um arquivo com nomes que o escritor do app não aceitaria.
function renameInside(bytes, from, to) {
  const a = text(from);
  const b = text(to);
  assert.equal(a.length, b.length);
  const out = bytes.slice();
  let changed = 0;
  for (let i = 0; i + a.length <= out.length; i++) {
    if (a.every((value, k) => out[i + k] === value)) {
      out.set(b, i);
      changed += 1;
      i += a.length - 1;
    }
  }
  assert.equal(changed, 2, `esperava ${from} duas vezes no zip`);
  return out;
}

const rejects = async (bytes, pattern) => {
  await assert.rejects(openBackupFile(bytesSource(bytes)), (error) => {
    assert.ok(isBackupFileError(error), `erro inesperado: ${error?.stack}`);
    assert.match(error.message, pattern);
    return true;
  });
};

const PHOTO = fakeJpeg(900, 1200, 500, 1);
const JSON_BACKUP = JSON.stringify(createBackup([entry('2026-12-20')], SETTINGS, NOW, {}, null));
// Um backup completo mínimo, com os nomes que o app escreve, mais os itens extras do teste.
const fullZip = (extra = [], { photos = [{ name: 'fotos/2026-12-01_frente.jpg', data: PHOTO }] } = {}) =>
  zipSync([{ name: 'backup.json', data: JSON_BACKUP }, ...photos, ...extra]);

test('o arquivo do backup completo tem o nome do dia e a extensão .zip', () => {
  assert.equal(fullBackupFilename('2026-12-22'), 'diet-tracker-backup-2026-12-22.zip');
});

test('o zip leva o backup em JSON, as fotos na pasta fotos/ com o manifesto e o leia-me', async () => {
  const phone = await filledDevice();
  const progress = [];
  const { bytes, result } = await exportFull(phone, { onProgress: (done, total) => progress.push([done, total]) });
  assert.deepEqual(result, { photos: 3, bytes: bytes.length });
  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);

  const zip = await openZip(bytesSource(bytes));
  assert.deepEqual(
    zip.entries.map((item) => item.name),
    [
      'backup.json',
      'fotos/2026-11-02_frente.jpg',
      'fotos/2026-12-21_frente.jpg',
      'fotos/2026-12-21_lado.jpg',
      'fotos/manifest.json',
      'LEIA-ME.txt',
    ],
  );
  // backup.json é o backup em JSON de sempre, sem tirar nem pôr.
  const json = new TextDecoder().decode(await zip.read(zip.entries[0]));
  assert.equal(json, JSON.stringify(backupOf(phone), null, 2));
  assert.deepEqual(Object.keys(JSON.parse(json)), [
    'app',
    'version',
    'exportedAt',
    'entries',
    'settings',
    'steps',
    'privateLog',
  ]);
  // As fotos são os mesmos bytes do acervo, e o manifesto é o do zip só das fotos.
  assert.deepEqual(await zip.read(zip.entries[3]), fakeJpeg(1200, 1600, 2500, 2));
  const manifest = JSON.parse(new TextDecoder().decode(await zip.read(zip.entries[4])));
  assert.deepEqual(
    [manifest.app, manifest.kind, manifest.version, manifest.exportedAt],
    ['diet-tracker', 'progress-photos', 1, '2026-12-22T12:00:00.000Z'],
  );
  assert.deepEqual(
    manifest.photos.map((item) => [item.file, item.bytes, item.takenAt]),
    [
      ['2026-11-02_frente.jpg', 4000, '2026-11-02T10:00:00.000Z'],
      ['2026-12-21_frente.jpg', 3000, '2026-12-21T10:41:00.000Z'],
      ['2026-12-21_lado.jpg', 2500, '2026-12-21T10:42:00.000Z'],
    ],
  );
  const readme = new TextDecoder().decode(await zip.read(zip.entries[5]));
  assert.match(readme, /Ajustes > Dados > Importar backup/);
  assert.doesNotMatch(readme, /—/);
});

test('o backup completo passa no unzip do sistema', { skip: !has('unzip') }, async () => {
  const { bytes } = await exportFull(await filledDevice());
  const dir = mkdtempSync(join(tmpdir(), 'diet-backup-'));
  try {
    const path = join(dir, fullBackupFilename(TODAY));
    writeFileSync(path, bytes);
    const listing = execFileSync('unzip', ['-l', path], { encoding: 'utf8' });
    assert.match(listing, /backup\.json/);
    assert.match(listing, /\b2500\b.*fotos\/2026-12-21_lado\.jpg/);
    assert.match(listing, /6 files/);
    assert.match(execFileSync('unzip', ['-t', path], { encoding: 'utf8' }), /No errors detected/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ida e volta com todas as seções: outro aparelho fica com registros, passos, fotos e registro privado', async () => {
  const phone = await filledDevice();
  const { bytes } = await exportFull(phone);
  const progress = [];
  const opened = await openBackupFile(bytesSource(bytes), {
    onProgress: (done, total) => progress.push([done, total]),
  });
  assert.equal(opened.kind, 'full');
  assert.equal(opened.exportedAt, '2026-12-22T12:00:00.000Z');
  assert.deepEqual(progress.at(-1), [6, 6]);
  assert.deepEqual(opened.backup.entries, phone.entries);
  assert.deepEqual(opened.backup.steps, STEPS);
  assert.equal(opened.backup.settings.stepGoal, 9000);
  assert.equal(opened.photos.exportedAt, '2026-12-22T12:00:00.000Z');
  assert.deepEqual(
    opened.photos.photos.map((p) => [p.name, p.date, p.pose, p.bytes, p.takenAt, p.updatedAt]),
    [
      [
        'fotos/2026-11-02_frente.jpg',
        '2026-11-02',
        'front',
        4000,
        '2026-11-02T10:00:00.000Z',
        '2026-12-22T11:00:03.000Z',
      ],
      [
        'fotos/2026-12-21_frente.jpg',
        '2026-12-21',
        'front',
        3000,
        '2026-12-21T10:41:00.000Z',
        '2026-12-22T11:00:01.000Z',
      ],
      ['fotos/2026-12-21_lado.jpg', '2026-12-21', 'side', 2500, '2026-12-21T10:42:00.000Z', '2026-12-22T11:00:02.000Z'],
    ],
  );

  // O celular novo, horas depois, sem nada.
  const other = device('2026-12-22T18:00:00.000Z');
  const order = [];
  const result = await restoreInto(other, opened, {
    onPhotoProgress: (done, total) => order.push(`foto ${done}/${total}`),
    importDevice: (photos) => {
      order.push(`aparelho (${photos.added} fotos)`);
      return importPrivateSection(opened.backup.privateLog, other.log, other.prefs);
    },
    importCloud: async (photos, changed) => {
      order.push(`nuvem (${changed.added} dias)`);
      other.entries = opened.backup.entries;
      other.steps = opened.backup.steps;
      return 'ok';
    },
  });
  // Primeiro as fotos, depois o que fica só no aparelho e, por último, o que vai para a nuvem.
  assert.deepEqual(order, ['foto 1/3', 'foto 2/3', 'foto 3/3', 'aparelho (3 fotos)', 'nuvem (2 dias)']);
  assert.deepEqual(result.photos, { added: 3, skipped: 0, invalid: 0 });
  assert.deepEqual(result.device, { added: 2, removed: 0, renamed: true });
  assert.equal(result.cloud, 'ok');

  assert.deepEqual(other.entries, phone.entries);
  assert.deepEqual(other.steps, phone.steps);
  // Fotos: os mesmos bytes, a mesma hora e o mesmo carimbo de mudança do aparelho de origem.
  assert.deepEqual(
    (await other.photos.list()).map((item) => [item.fileName, item.bytes, item.takenAt, item.updatedAt]),
    (await phone.photos.list()).map((item) => [item.fileName, item.bytes, item.takenAt, item.updatedAt]),
  );
  assert.deepEqual(
    new Uint8Array(await (await other.photos.getBlob('2026-12-21', 'side')).arrayBuffer()),
    fakeJpeg(1200, 1600, 2500, 2),
  );
  // Registro privado: os mesmos dias (com o desmarcado), o nome e o ícone.
  assert.deepEqual(other.log.records(), phone.log.records());
  assert.deepEqual(other.log.list(), ['2026-12-05', '2026-12-19']);
  assert.equal(other.prefs.get().label, 'Violão');
  assert.equal(other.prefs.get().icon, 'flame');

  // Restaurar de novo no mesmo aparelho não muda nada nem duplica fotos.
  const before = stateOf(other);
  const again = await restoreInto(other, opened, { importCloud: async () => null });
  assert.deepEqual(again.photos, { added: 0, skipped: 0, invalid: 0 });
  assert.deepEqual(again.device, { added: 0, removed: 0, renamed: false });
  assert.deepEqual(stateOf(other), before);
});

test('restaurar junta com o que o aparelho já tem: nenhuma foto é trocada ou excluída, e o registro privado vale pelo mais novo', async () => {
  const phone = await filledDevice();
  const { bytes } = await exportFull(phone);
  const opened = await openBackupFile(bytesSource(bytes));

  // Este aparelho já tem a frente do dia 21 (outra foto), um dia que o backup não tem, e marcou
  // de novo, mais tarde, o dia que o backup traz desmarcado.
  const other = device('2026-12-22T18:00:00.000Z');
  const mine = { full: fakeJpeg(600, 800, 777, 9), thumb: fakeJpeg(60, 80, 20, 9), width: 600, height: 800 };
  await other.photos.put('2026-12-21', 'front', mine);
  await other.photos.put('2026-12-10', 'side', mine);
  other.log.set('2026-12-12', true, TODAY);
  other.log.set('2026-12-01', true, TODAY);

  const result = await restoreInto(other, opened);
  assert.deepEqual(result.photos, { added: 2, skipped: 0, invalid: 0 });
  assert.deepEqual(
    other.photos.getSnapshot().days.map((d) => [d.date, d.front?.bytes ?? null, d.side?.bytes ?? null]),
    [
      ['2026-11-02', 4000, null],
      ['2026-12-10', null, 777],
      ['2026-12-21', 777, 2500], // a frente continua sendo a deste aparelho
    ],
  );
  assert.deepEqual(other.log.list(), ['2026-12-01', '2026-12-05', '2026-12-12', '2026-12-19']);
});

test('seções vazias: um backup sem registros, sem fotos e sem registro privado vai e volta', async () => {
  const empty = device();
  const { bytes, result } = await exportFull(empty);
  assert.equal(result.photos, 0);
  const zip = await openZip(bytesSource(bytes));
  assert.deepEqual(
    zip.entries.map((item) => item.name),
    ['backup.json', 'fotos/manifest.json', 'LEIA-ME.txt'],
  );
  const opened = await openBackupFile(bytesSource(bytes));
  assert.equal(opened.kind, 'full');
  assert.deepEqual(opened.backup.entries, []);
  assert.deepEqual(opened.backup.privateLog.records, {});
  assert.deepEqual(opened.photos.photos, []);

  const other = await filledDevice();
  const before = stateOf(other);
  const restored = await restoreInto(other, opened);
  assert.deepEqual(restored.photos, { added: 0, skipped: 0, invalid: 0 });
  assert.deepEqual(restored.device, { added: 0, removed: 0, renamed: false });
  assert.deepEqual(stateOf(other), before);

  // Só fotos, sem registros; e só registros, sem fotos.
  const onlyPhotos = device();
  await onlyPhotos.photos.put('2026-12-01', 'front', {
    full: PHOTO,
    thumb: PHOTO.subarray(0, 20),
    width: 900,
    height: 1200,
  });
  const a = await openBackupFile(bytesSource((await exportFull(onlyPhotos)).bytes));
  assert.deepEqual([a.backup.entries.length, a.photos.photos.length], [0, 1]);
  const onlyEntries = device();
  onlyEntries.entries = [entry('2026-12-01')];
  const b = await openBackupFile(bytesSource((await exportFull(onlyEntries)).bytes));
  assert.deepEqual([b.backup.entries.length, b.photos.photos.length], [1, 0]);
});

test('o backup em JSON antigo continua sendo aceito', async () => {
  const phone = await filledDevice();
  const json = JSON.stringify(backupOf(phone), null, 2);
  const opened = await openBackupFile(bytesSource(text(json)));
  assert.equal(opened.kind, 'json');
  assert.equal(opened.photos, null);
  assert.equal(opened.exportedAt, '2026-12-22T12:00:00.000Z');
  assert.deepEqual(opened.backup.entries, phone.entries);
  assert.deepEqual(opened.backup.privateLog.records, phone.log.records());

  const other = device();
  const result = await restoreInto(other, opened);
  assert.deepEqual(result.photos, { added: 0, skipped: 0, invalid: 0 });
  assert.deepEqual(other.entries, phone.entries);
  assert.deepEqual(other.log.list(), ['2026-12-05', '2026-12-19']);
  assert.equal(other.photos.usage().count, 0);

  // Um JSON de antes dos passos e do registro privado, e com o marcador de início do Windows (BOM).
  const old = `\ufeff${JSON.stringify({ app: 'diet-tracker', version: 1, entries: [entry('2026-01-05')] })}`;
  const legacy = await openBackupFile(bytesSource(text(old)));
  assert.equal(legacy.kind, 'json');
  assert.equal(legacy.backup.entries.length, 1);
  assert.equal(legacy.exportedAt, null);
});

test('o zip só das fotos continua sendo aceito, com ou sem o manifesto', async () => {
  const phone = await filledDevice();
  const parts = [];
  await writePhotoArchive(phone.photos, { write: async (bytes) => void parts.push(bytes.slice()) }, { now: NOW });
  const opened = await openBackupFile(bytesSource(concatBytes(parts)));
  assert.equal(opened.kind, 'photos');
  assert.equal(opened.backup, null);
  assert.equal(opened.exportedAt, '2026-12-22T12:00:00.000Z');
  assert.deepEqual(
    opened.photos.photos.map((p) => [p.name, p.updatedAt]),
    [
      ['2026-11-02_frente.jpg', '2026-12-22T11:00:03.000Z'],
      ['2026-12-21_frente.jpg', '2026-12-22T11:00:01.000Z'],
      ['2026-12-21_lado.jpg', '2026-12-22T11:00:02.000Z'],
    ],
  );
  const other = device();
  other.log.set('2026-12-01', true, TODAY);
  const result = await restoreInto(other, opened);
  assert.deepEqual(result.photos, { added: 3, skipped: 0, invalid: 0 });
  assert.equal(other.photos.usage().count, 3);
  // Um zip só de fotos não mexe em registros nem no registro privado.
  assert.deepEqual(other.entries, []);
  assert.deepEqual(other.log.list(), ['2026-12-01']);

  const bare = await openBackupFile(bytesSource(zipSync([{ name: '2026-12-01_lado.jpg', data: PHOTO }])));
  assert.equal(bare.kind, 'photos');
  assert.equal(bare.exportedAt, null);
  assert.deepEqual(
    bare.photos.photos.map((p) => [p.date, p.pose, p.updatedAt]),
    [['2026-12-01', 'side', null]],
  );
});

test(
  'um zip refeito no computador com os mesmos nomes (comprimido, com o item da pasta) é aceito',
  { skip: !has('zip') },
  async () => {
    const { bytes } = await exportFull(await filledDevice());
    const zip = await openZip(bytesSource(bytes));
    const dir = mkdtempSync(join(tmpdir(), 'diet-backup-'));
    try {
      execFileSync('mkdir', ['-p', join(dir, 'fotos')]);
      for (const item of zip.entries) writeFileSync(join(dir, item.name), await zip.read(item));
      execFileSync('zip', ['-q', '-r', '-9', 'refeito.zip', 'backup.json', 'fotos', 'LEIA-ME.txt'], { cwd: dir });
      const redone = new Uint8Array(readFileSync(join(dir, 'refeito.zip')));
      const names = (await openZip(bytesSource(redone))).entries.map((item) => item.name);
      assert.ok(names.includes('fotos/'), names.join(', '));
      const opened = await openBackupFile(bytesSource(redone));
      assert.equal(opened.kind, 'full');
      assert.equal(opened.photos.photos.length, 3);
      assert.deepEqual(await opened.photos.photos[2].read(), fakeJpeg(1200, 1600, 2500, 2));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test('a conferência lê um item por vez, sem carregar o arquivo inteiro', async () => {
  const phone = device();
  const sizes = [300_000, 500_000, 200_000, 400_000];
  for (const [i, size] of sizes.entries()) {
    await phone.photos.put(`2026-12-${10 + i}`, 'front', {
      full: fakeJpeg(1200, 1600, size, i + 1),
      thumb: fakeJpeg(240, 320, 20, i + 1),
      width: 1200,
      height: 1600,
    });
  }
  const { bytes } = await exportFull(phone);
  const reads = [];
  let open = 0;
  let mostOpen = 0;
  const source = {
    size: bytes.length,
    async read(start, end) {
      reads.push(end - start);
      open += 1;
      mostOpen = Math.max(mostOpen, open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open -= 1;
      return bytes.subarray(start, end);
    },
  };
  const opened = await openBackupFile(source);
  assert.equal(opened.photos.photos.length, 4);
  assert.equal(mostOpen, 1, 'duas leituras ao mesmo tempo');
  assert.ok(Math.max(...reads) <= Math.max(...sizes), `leu ${Math.max(...reads)} bytes de uma vez`);
  // Cada foto foi lida uma única vez na conferência.
  for (const size of sizes) assert.equal(reads.filter((n) => n === size).length, 1);
  // Na importação, de novo uma por vez.
  reads.length = 0;
  const other = device();
  await restoreInto(other, opened);
  assert.equal(mostOpen, 1);
  assert.deepEqual(
    reads.filter((n) => n > 1000),
    sizes,
  );
});

test('arquivos que não são um backup: vazio, texto qualquer, JSON de outro app, zip sem nada do app', async () => {
  await rejects(new Uint8Array(0), /vazio/);
  await rejects(text('isto não é um backup'), /JSON válido/);
  await rejects(text(JSON.stringify({ app: 'outro-app', entries: [] })), /não é um backup do Diet Tracker/);
  await rejects(text(' '.repeat(5 * 1024 * 1024 + 1)), /não é um backup do Diet Tracker/);
  await rejects(zipSync([]), /não é um backup do Diet Tracker/);
  await rejects(zipSync([{ name: 'LEIA-ME.txt', data: 'oi' }]), /Não há fotos/);
  await rejects(zipSync([{ name: 'manifest.json', data: '{}' }]), /Não há fotos/);
  // backup.json que não é um backup do app, mesmo com fotos certas ao lado.
  await rejects(
    zipSync([
      { name: 'backup.json', data: '{"app":"outro-app"}' },
      { name: 'fotos/2026-12-01_frente.jpg', data: PHOTO },
    ]),
    /não é um backup do Diet Tracker/,
  );
  await rejects(zipSync([{ name: 'backup.json', data: '{ quebrado' }]), /JSON válido/);
  assert.equal(isBackupFileError(new BackupFileError('x')), true);
  assert.equal(isBackupFileError(new ZipError('x')), true);
  assert.equal(isBackupFileError(new TypeError('x')), false);
});

test('zip corrompido: cortado, com lixo no meio ou só com o começo de um zip', async () => {
  const { bytes } = await exportFull(await filledDevice());
  await rejects(bytes.subarray(0, bytes.length - 40), /zip/);
  await rejects(bytes.subarray(0, 2000), /zip/);
  await rejects(concatBytes([text('PK\u0003\u0004'), new Uint8Array(500).fill(7)]), /zip/);
  // O diretório central aponta para um lugar que não é o começo de um item.
  const zip = await openZip(bytesSource(bytes));
  const shifted = bytes.slice();
  shifted.set([1, 2, 3, 4], zip.entries[2].offset);
  await rejects(shifted, /corrompido/);
  // Diretório central com lixo no lugar de um item.
  const central = bytes.slice();
  central.fill(0xee, bytes.length - 200, bytes.length - 150);
  await rejects(central, /zip|corrompido|reconhece|aceita/);
});

test('CRC errado: um byte trocado em qualquer item recusa o arquivo inteiro', async () => {
  const { bytes } = await exportFull(await filledDevice());
  const zip = await openZip(bytesSource(bytes));
  const dataStart = (item) => item.offset + 30 + text(item.name).length;
  for (const item of zip.entries) {
    const broken = bytes.slice();
    broken[dataStart(item) + Math.floor(item.size / 2)] ^= 0x01;
    // O byte trocado pode quebrar o JSON antes do CRC ser a queixa: de todo jeito, é recusado.
    await rejects(broken, /corrompido/);
  }
  // O conteúdo está certo, mas o CRC anotado no diretório central é outro.
  const second = zip.entries[1];
  const central = bytes.slice();
  const nameAt = bytes.length - 22 - 400;
  let patched = false;
  for (let i = Math.max(0, nameAt - 2000); i < bytes.length - 46; i++) {
    const view = new DataView(central.buffer, i, 46);
    if (view.getUint32(0, true) === 0x02014b50 && view.getUint32(42, true) === second.offset) {
      view.setUint32(16, (second.crc ^ 0xffff) >>> 0, true);
      patched = true;
      break;
    }
  }
  assert.ok(patched);
  await rejects(central, /corrompido/);
});

test('nomes inesperados: caminhos que sobem de pasta, absolutos, com barra invertida, outras pastas e outros arquivos', async () => {
  const tricks = [
    '../2026-12-01_frente.jpg',
    'fotos/../backup.json',
    'fotos/../../etc/passwd',
    '/etc/passwd',
    '/backup.json',
    'fotos\\2026-12-01_frente.jpg',
    '..\\backup.json',
    'C:\\Users\\backup.json',
    'c:/backup.json',
    'fotos/..',
    '..',
    'fotos/2026-12-01_frente.jpg\u0000.exe',
    'LEIA-ME.txt\n',
  ];
  for (const name of tricks) {
    await rejects(fullZip([{ name, data: PHOTO }]), /caminho que o app não aceita/);
    // Sem o backup.json (um zip que se passa por zip de fotos), também.
    await rejects(
      zipSync([
        { name: '2026-12-01_lado.jpg', data: PHOTO },
        { name, data: PHOTO },
      ]),
      /caminho que o app não aceita/,
    );
  }
  const unknown = [
    'notas.txt',
    'fotos/notas.txt',
    'fotos/sub/2026-12-01_frente.jpg',
    'outra/2026-12-01_frente.jpg',
    'fotos/fotos/2026-12-01_frente.jpg',
    '2026-12-01_lado.jpg', // foto na raiz de um backup completo
    'manifest.json', // manifesto na raiz de um backup completo
    'fotos/backup.json',
    'fotos/LEIA-ME.txt',
    'fotos/2026-12-01_frente.JPG',
    'fotos/2026-12-01_frente.jpeg',
    'fotos/2026-12-01_costas.jpg',
    'fotos/2026-13-45_frente.jpg',
    'fotos/2026-12-01_frente.jpg.exe',
    'fotos/2026-12-01_frente.jpg/',
    'fotos/.DS_Store',
    '__MACOSX/._backup.json',
    'Backup.json',
    'backup.json/',
    'fotos',
    'fotos/x/',
    './backup.json',
    'fotos/./2026-12-02_frente.jpg',
    'fotos//2026-12-02_frente.jpg',
  ];
  for (const name of unknown) {
    await rejects(fullZip([{ name, data: PHOTO }]), /não reconhece|caminho que o app não aceita/);
  }
  // No zip só das fotos, a pasta fotos/ não é esperada, nem o item da pasta.
  for (const name of ['fotos/2026-12-02_frente.jpg', 'fotos/manifest.json', 'fotos/', 'pasta/2026-12-02_frente.jpg']) {
    await rejects(
      zipSync([
        { name: '2026-12-01_lado.jpg', data: PHOTO },
        { name, data: PHOTO.subarray(0, name.endsWith('/') ? 0 : 500) },
      ]),
      /não reconhece/,
    );
  }
  // O nome que aparece na mensagem é curto e sem caracteres de controle.
  await assert.rejects(
    openBackupFile(bytesSource(fullZip([{ name: `${'a'.repeat(300)}\u0007.txt`, data: 'x' }]))),
    (error) => {
      assert.ok(error.message.length < 200);
      assert.ok(!error.message.includes('\u0007'));
      return true;
    },
  );
});

test('dois itens com o mesmo nome recusam o arquivo', async () => {
  const twice = renameInside(
    fullZip([{ name: 'fotos/2026-12-02_frente.jpg', data: fakeJpeg(900, 1200, 400, 2) }]),
    'fotos/2026-12-02_frente.jpg',
    'fotos/2026-12-01_frente.jpg',
  );
  await rejects(twice, /mesmo nome/);
  const twoBackups = renameInside(
    zipSync([
      { name: 'backup.json', data: JSON_BACKUP },
      { name: 'backup.jsom', data: JSON_BACKUP },
    ]),
    'backup.jsom',
    'backup.json',
  );
  await rejects(twoBackups, /mesmo nome/);
});

test('itens grandes demais, vazios ou que não são o que o nome diz', async () => {
  await rejects(fullZip([{ name: 'LEIA-ME.txt', data: new Uint8Array(MAX_README_BYTES + 1) }]), /grande demais/);
  await rejects(fullZip([{ name: 'fotos/manifest.json', data: new Uint8Array(5 * 1024 * 1024 + 1) }]), /grande demais/);
  await rejects(
    zipSync([{ name: 'backup.json', data: `${JSON_BACKUP}${' '.repeat(5 * 1024 * 1024)}` }]),
    /grande demais/,
  );
  // O item da pasta não pode ter conteúdo.
  await rejects(fullZip([{ name: 'fotos/', data: 'x' }]), /grande demais/);
  assert.equal((await openBackupFile(bytesSource(fullZip([{ name: 'fotos/', data: '' }])))).kind, 'full');
  // Foto vazia, foto que não é JPEG e foto maior do que o app grava.
  await rejects(fullZip([{ name: 'fotos/2026-12-02_frente.jpg', data: new Uint8Array(0) }]), /vazia/);
  await rejects(
    fullZip([{ name: 'fotos/2026-12-02_frente.jpg', data: text('isto não é uma imagem') }]),
    /não é uma foto JPEG/,
  );
  await rejects(
    zipSync([{ name: '2026-12-02_frente.jpg', data: text('<html><script>alert(1)</script>') }]),
    /não é uma foto JPEG/,
  );
  const big = new Uint8Array(MAX_PHOTO_BYTES + 1);
  big.set(PHOTO);
  await rejects(fullZip([{ name: 'fotos/2026-12-02_frente.jpg', data: big }]), /grande demais/);
  const limit = big.subarray(0, MAX_PHOTO_BYTES);
  assert.equal(
    (await openBackupFile(bytesSource(fullZip([{ name: 'fotos/2026-12-02_frente.jpg', data: limit }])))).photos.photos
      .length,
    2,
  );
});

test('o tamanho declarado é conferido antes de ler o conteúdo de qualquer item', async () => {
  // O item grande demais é o último: se a conferência lesse os itens em ordem até chegar nele, as
  // fotos anteriores já teriam sido lidas.
  const bytes = fullZip([
    { name: 'fotos/2026-12-02_frente.jpg', data: fakeJpeg(900, 1200, 300_000, 2) },
    { name: 'LEIA-ME.txt', data: new Uint8Array(MAX_README_BYTES + 1) },
  ]);
  const reads = [];
  const source = {
    size: bytes.length,
    read: async (start, end) => (reads.push(end - start), bytes.subarray(start, end)),
  };
  await assert.rejects(openBackupFile(source), /grande demais para um backup do app/);
  // Só o começo do arquivo (para saber que é um zip), o fim e o diretório central.
  assert.equal(reads.length, 3);
  assert.ok(reads[0] <= 4);
  assert.ok(
    reads.every((n) => n < 100_000),
    reads.join(', '),
  );
});

test('itens demais: o arquivo é recusado antes de ler os nomes', async () => {
  const many = Array.from({ length: MAX_BACKUP_ENTRIES + 1 }, (_, i) => ({ name: `item-${i}`, data: '' }));
  await rejects(zipSync(many), /itens demais/);
});

test('manifesto das fotos quebrado, de outro app ou de uma versão mais nova recusa o arquivo', async () => {
  const manifest = (value) => [
    { name: 'fotos/manifest.json', data: typeof value === 'string' ? value : JSON.stringify(value) },
  ];
  const base = { app: 'diet-tracker', kind: 'progress-photos', version: 1, photos: [] };
  await rejects(fullZip(manifest('{ quebrado')), /índice das fotos/);
  await rejects(fullZip(manifest({ ...base, app: 'outro' })), /índice das fotos/);
  await rejects(fullZip(manifest({ ...base, version: 2 })), /versão mais nova/);
  assert.equal((await openBackupFile(bytesSource(fullZip(manifest(base))))).kind, 'full');
  await rejects(
    zipSync([
      { name: '2026-12-01_frente.jpg', data: PHOTO },
      { name: 'manifest.json', data: '[]' },
    ]),
    /índice das fotos/,
  );
});

test('importação que falha no meio das fotos deixa o aparelho exatamente como estava', async () => {
  const phone = await filledDevice();
  const { bytes } = await exportFull(phone);
  const opened = await openBackupFile(bytesSource(bytes));

  // O aparelho de destino já tem coisas: registros, uma foto, uma foto excluída e dias marcados.
  const other = device('2026-12-22T18:00:00.000Z');
  other.entries = [entry('2026-12-01')];
  const mine = { full: fakeJpeg(600, 800, 777, 9), thumb: fakeJpeg(60, 80, 20, 9), width: 600, height: 800 };
  await other.photos.put('2026-12-10', 'side', mine);
  await other.photos.put('2026-11-02', 'front', mine);
  await other.photos.remove('2026-11-02', 'front'); // o backup traz esta foto de volta
  other.log.set('2026-12-03', true, TODAY);
  other.prefs.rename('Meu nome', 'star');
  const before = stateOf(other);
  const changes = [];
  other.photos.subscribeChanges((change) => changes.push(change));
  const called = [];
  const spies = {
    importDevice: () => called.push('aparelho'),
    importCloud: async () => called.push('nuvem'),
  };

  // 1. A última foto não abre no aparelho (a imagem está estragada por dentro).
  let seen = 0;
  await assert.rejects(
    restoreInto(other, opened, {
      ...spies,
      prepare: async (data) => {
        if (++seen === 3) throw new Error('imagem ilegível');
        return prepare(data);
      },
    }),
    (error) => isBackupFileError(error) && /2026-12-21_lado\.jpg/.test(error.message),
  );
  assert.equal(seen, 3);
  assert.deepEqual(stateOf(other), before);

  // 2. Falta espaço na segunda foto.
  const write = other.backend.write.bind(other.backend);
  let writes = 0;
  other.backend.write = async (ops) => {
    if (++writes === 2) throw new DOMException('sem espaço', 'QuotaExceededError');
    return write(ops);
  };
  await assert.rejects(restoreInto(other, opened, spies), (error) => error.name === 'QuotaExceededError');
  other.backend.write = write;
  assert.deepEqual(stateOf(other), before);

  // 3. O arquivo muda debaixo da importação (a leitura de uma foto falha na hora de gravar).
  let reads = 0;
  const flaky = {
    ...opened,
    photos: {
      ...opened.photos,
      photos: opened.photos.photos.map((photo) => ({
        ...photo,
        read: async () => {
          if (++reads === 2) throw new ZipError('"x" está corrompido dentro do .zip.');
          return photo.read();
        },
      })),
    },
  };
  await assert.rejects(restoreInto(other, flaky, spies), /corrompido/);
  assert.deepEqual(stateOf(other), before);

  // Nada foi avisado a quem acompanha o acervo, e os outros passos nem começaram.
  assert.deepEqual(changes, []);
  assert.deepEqual(called, []);
  assert.deepEqual(
    other.photos.getSnapshot().days.map((d) => d.date),
    ['2026-12-10'],
  );

  // Sem a falha, a mesma importação entra inteira.
  const result = await restoreInto(other, opened);
  assert.deepEqual(result.photos, { added: 3, skipped: 0, invalid: 0 });
  assert.equal(other.photos.usage().count, 4);
});

test('se nem desfazer as fotos for possível, o erro diz isso e os outros passos não rodam', async () => {
  const { bytes } = await exportFull(await filledDevice());
  const opened = await openBackupFile(bytesSource(bytes));
  const other = device();
  await other.photos.load();
  const write = other.backend.write.bind(other.backend);
  let writes = 0;
  other.backend.write = async (ops) => {
    if (++writes >= 2) throw new DOMException('sem espaço', 'QuotaExceededError');
    return write(ops);
  };
  const called = [];
  await assert.rejects(
    restoreInto(other, opened, {
      importDevice: () => called.push('aparelho'),
      importCloud: async () => called.push('nuvem'),
    }),
    PhotoRollbackError,
  );
  assert.deepEqual(called, []);
});

test('um arquivo recusado não chega a tocar no aparelho', async () => {
  const { bytes } = await exportFull(await filledDevice());
  const zip = await openZip(bytesSource(bytes));
  const broken = bytes.slice();
  broken[zip.entries[3].offset + 30 + zip.entries[3].name.length + 100] ^= 0xff;
  // A foto estragada é a última: as anteriores passam na conferência, e mesmo assim nada entra,
  // porque o arquivo só é entregue para a importação depois de conferido inteiro.
  const other = await filledDevice();
  const before = stateOf(other);
  let opened = null;
  await assert.rejects(async () => {
    opened = await openBackupFile(bytesSource(broken));
  }, /corrompido/);
  assert.equal(opened, null);
  assert.deepEqual(stateOf(other), before);
});
