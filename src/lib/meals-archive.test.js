import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup } from './backup.js';
import { BackupFileError, MAX_BACKUP_ENTRIES, openBackupFile, restoreBackup, writeFullBackup } from './full-backup.js';
import {
  MEALS_ARCHIVE_VERSION,
  MEALS_DIR,
  importMealArchive,
  parseMealsManifest,
  planMealImport,
  writeMealEntries,
} from './meals-archive.js';
import { MEALS_PER_DAY, createMealStore } from './meals.js';
import { planPhotoImport, writePhotoArchive } from './photo-archive.js';
import { createMemoryBackend, createPhotoStore, jpegSize } from './photos.js';
import { ZipError, bytesSource, concatBytes, createZipWriter, openZip, zipSync } from './zip.js';

// As refeições no backup completo: a pasta refeicoes/, o manifesto delas, a ida e volta entre dois
// aparelhos e a convivência com os arquivos de antes de o diário existir.

const TODAY = '2026-12-25';
const NOW = new Date('2026-12-25T21:00:00.000Z');
const text = (value) => new TextEncoder().encode(value);

// "JPEG" mínimo (cabeçalho com as dimensões + enchimento).
function fakeJpeg(width, height, size, fill) {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff];
  const bytes = new Uint8Array(Math.max(size, head.length + 2)).fill(fill);
  bytes.set(head);
  return bytes;
}
const picture = (fill, size = 900) => ({
  full: fakeJpeg(1280, 960, size, fill),
  thumb: fakeJpeg(320, 240, 20, fill),
  width: 1280,
  height: 960,
});
const at = (day, time) => new Date(`${day}T${time}`);

// Um aparelho: o acervo de fotos de progresso e o das refeições, cada um no seu banco.
function device(start = '2026-12-25T18:00:00.000Z') {
  let clock = Date.parse(start);
  let seed = 0;
  const tick = () => new Date((clock += 1000));
  return {
    photos: createPhotoStore({ backend: createMemoryBackend(), now: tick, today: () => TODAY, storage: null }),
    meals: createMealStore({
      backend: createMemoryBackend(),
      now: tick,
      today: () => TODAY,
      random: () => ((seed += 5) % 36) / 36,
      storage: null,
    }),
  };
}

async function filledDevice() {
  const phone = device();
  await phone.photos.put('2026-12-24', 'front', {
    full: fakeJpeg(1200, 1600, 3000, 1),
    thumb: fakeJpeg(240, 320, 20, 1),
    width: 1200,
    height: 1600,
  });
  const lunch = await phone.meals.add('2026-12-24', picture(11), { at: at('2026-12-24', '12:30:00') });
  const dinner = await phone.meals.add('2026-12-24', picture(12, 1200), { at: at('2026-12-24', '20:10:00') });
  const breakfast = await phone.meals.add(TODAY, picture(13), { at: at(TODAY, '07:20:00') });
  await phone.meals.update(dinner.id, { caption: 'Sopa de legumes' });
  await phone.meals.update(breakfast.id, { kind: 'snack' });
  const gone = await phone.meals.add(TODAY, picture(14), { at: at(TODAY, '10:00:00') });
  await phone.meals.remove(gone.id);
  return { ...phone, ids: { lunch: lunch.id, dinner: dinner.id, breakfast: breakfast.id, gone: gone.id } };
}

const backupOf = (now = NOW) => createBackup([], {}, now, {});

async function exportFull(phone, { now = NOW, onProgress, withMeals = true } = {}) {
  const parts = [];
  const result = await writeFullBackup({
    backup: backupOf(now),
    photoStore: phone.photos,
    mealStore: withMeals ? phone.meals : null,
    sink: { write: async (bytes) => void parts.push(bytes.slice()) },
    now,
    onProgress,
  });
  return { bytes: concatBytes(parts), result };
}

// Como o navegador prepara a foto importada: aqui, só confere que é um JPEG e inventa a miniatura.
const prepare = async (bytes) => {
  const size = jpegSize(bytes);
  if (!size) throw new Error('não é uma imagem');
  return { full: bytes, thumb: bytes.subarray(0, 16), ...size };
};

// Restaura um arquivo já aberto num aparelho, como a tela de Ajustes faz.
async function restoreInto(target, opened, options = {}) {
  await Promise.all([target.photos.load(), target.meals.load()]);
  return restoreBackup({
    photoStore: target.photos,
    photoPlan: opened.photos ? planPhotoImport(opened.photos, target.photos.getSnapshot(), TODAY) : null,
    prepare,
    mealStore: target.meals,
    mealPlan: opened.meals ? planMealImport(opened.meals, target.meals.getSnapshot(), TODAY) : null,
    prepareMeal: prepare,
    ...options,
  });
}

const mealsOf = async (store) =>
  (await store.list())
    .filter((item) => !item.deleted)
    .map((item) => [item.id, item.kind, item.caption, item.takenAt, item.updatedAt, item.bytes]);

// Os nomes que um app de antes do diário aceita num backup completo (a conferência dele recusa
// qualquer outro): é o que mantém o arquivo sem refeições compatível com ele.
const OLD_APP_NAMES =
  /^(backup\.json|LEIA-ME\.txt|fotos\/|fotos\/manifest\.json|fotos\/\d{4}-\d{2}-\d{2}_(frente|lado)\.jpg)$/;

test('o zip leva as refeições na pasta refeicoes/, em ordem, com o manifesto delas', async () => {
  const phone = await filledDevice();
  const progress = [];
  const { bytes, result } = await exportFull(phone, { onProgress: (done, total) => progress.push([done, total]) });
  assert.deepEqual(result, { photos: 1, meals: 3, bytes: bytes.length });
  // O progresso conta as fotos dos dois acervos.
  assert.deepEqual(progress, [
    [1, 4],
    [2, 4],
    [3, 4],
    [4, 4],
  ]);

  const zip = await openZip(bytesSource(bytes));
  const { lunch, dinner, breakfast } = phone.ids;
  assert.deepEqual(
    zip.entries.map((item) => item.name),
    [
      'backup.json',
      'fotos/2026-12-24_frente.jpg',
      'fotos/manifest.json',
      `refeicoes/${lunch}.jpg`,
      `refeicoes/${dinner}.jpg`,
      `refeicoes/${breakfast}.jpg`,
      'refeicoes/manifest.json',
      'LEIA-ME.txt',
    ],
  );
  assert.match(lunch, /^2026-12-24_123000_[a-z0-9]{4}$/);
  // Os mesmos bytes do acervo.
  assert.deepEqual(await zip.read(zip.entries[4]), fakeJpeg(1280, 960, 1200, 12));
  assert.equal(zip.entries[4].modified.getTime(), at('2026-12-24', '20:10:00').getTime());

  const manifest = JSON.parse(new TextDecoder().decode(await zip.read(zip.entries[6])));
  assert.deepEqual(
    [manifest.app, manifest.kind, manifest.version, manifest.exportedAt],
    ['diet-tracker', 'meal-photos', MEALS_ARCHIVE_VERSION, NOW.toISOString()],
  );
  assert.deepEqual(
    manifest.meals.map((meal) => [meal.file, meal.id, meal.date, meal.kind, meal.caption, meal.bytes]),
    [
      [`${lunch}.jpg`, lunch, '2026-12-24', 'lunch', undefined, 900],
      [`${dinner}.jpg`, dinner, '2026-12-24', 'dinner', 'Sopa de legumes', 1200],
      [`${breakfast}.jpg`, breakfast, TODAY, 'snack', undefined, 900],
    ],
  );
  for (const meal of manifest.meals) {
    assert.ok(!Number.isNaN(Date.parse(meal.takenAt)) && !Number.isNaN(Date.parse(meal.updatedAt)));
    assert.deepEqual([meal.width, meal.height], [1280, 960]);
  }
  // O manifesto das fotos de progresso não mudou de formato nem de versão.
  const photos = JSON.parse(new TextDecoder().decode(await zip.read(zip.entries[2])));
  assert.deepEqual([photos.kind, photos.version, Object.keys(photos)], ['progress-photos', 1, Object.keys(photos)]);
  assert.equal('meals' in photos, false);
  const readme = new TextDecoder().decode(await zip.read(zip.entries[7]));
  assert.match(readme, /refeicoes\//);
});

test('sem refeições o zip sai igual ao de antes: nem pasta, nem manifesto, só nomes que o app antigo aceita', async () => {
  const phone = device();
  await phone.photos.put('2026-12-24', 'side', {
    full: fakeJpeg(1200, 1600, 3000, 1),
    thumb: fakeJpeg(240, 320, 20, 1),
    width: 1200,
    height: 1600,
  });
  const withStore = await exportFull(phone);
  const withoutStore = await exportFull(phone, { withMeals: false });
  assert.deepEqual(withStore.bytes, withoutStore.bytes);
  assert.equal(withStore.result.meals, 0);
  const zip = await openZip(bytesSource(withStore.bytes));
  const names = zip.entries.map((item) => item.name);
  assert.deepEqual(names, ['backup.json', 'fotos/2026-12-24_lado.jpg', 'fotos/manifest.json', 'LEIA-ME.txt']);
  for (const name of names) assert.match(name, OLD_APP_NAMES);

  // Só com lápides (todas as refeições foram apagadas), também não há o que escrever.
  const meal = await phone.meals.add(TODAY, picture(1));
  await phone.meals.remove(meal.id);
  const afterDelete = await exportFull(phone);
  assert.deepEqual(
    (await openZip(bytesSource(afterDelete.bytes))).entries.map((item) => item.name),
    names,
  );

  // Controle: com uma refeição, o app antigo recusaria o arquivo inteiro (ele só aceita os nomes acima).
  await phone.meals.add(TODAY, picture(2));
  const withMeal = await openZip(bytesSource((await exportFull(phone)).bytes));
  assert.ok(withMeal.entries.some((item) => !OLD_APP_NAMES.test(item.name)));
});

test('ida e volta: outro aparelho fica com as mesmas refeições, e importar de novo não duplica', async () => {
  const phone = await filledDevice();
  const { bytes } = await exportFull(phone);
  const opened = await openBackupFile(bytesSource(bytes));
  assert.equal(opened.kind, 'full');
  assert.equal(opened.meals.exportedAt, NOW.toISOString());
  assert.deepEqual(
    opened.meals.meals.map((meal) => [meal.id, meal.kind, meal.caption]),
    [
      [phone.ids.lunch, 'lunch', ''],
      [phone.ids.dinner, 'dinner', 'Sopa de legumes'],
      [phone.ids.breakfast, 'snack', ''],
    ],
  );

  const fresh = device('2026-12-25T20:00:00.000Z');
  await fresh.meals.load();
  const plan = planMealImport(opened.meals, fresh.meals.getSnapshot(), TODAY);
  assert.deepEqual([plan.total, plan.fresh.length, plan.existing.length, plan.future.length], [3, 3, 0, 0]);

  const changes = [];
  fresh.meals.subscribeChanges((change) => changes.push(change));
  const progress = [];
  const restored = await restoreInto(fresh, opened, { onPhotoProgress: (done, total) => progress.push([done, total]) });
  assert.deepEqual(restored.meals, { added: 3, skipped: 0, invalid: 0 });
  assert.deepEqual(restored.photos, { added: 1, skipped: 0, invalid: 0 });
  assert.deepEqual(progress, [
    [1, 4],
    [2, 4],
    [3, 4],
    [4, 4],
  ]);
  // Tipo, legenda, hora e carimbo iguais nos dois aparelhos; a refeição apagada lá não veio.
  assert.deepEqual(await mealsOf(fresh.meals), await mealsOf(phone.meals));
  assert.equal(
    (await fresh.meals.list()).some((item) => item.id === phone.ids.gone),
    false,
  );
  const blob = await fresh.meals.getBlob(phone.ids.dinner);
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), fakeJpeg(1280, 960, 1200, 12));
  // Os avisos de mudança (que acordam o backup no Drive) saem depois que tudo entrou.
  assert.deepEqual(
    changes.map((change) => [change.type, change.origin]),
    Array(3).fill(['put', 'local']),
  );

  // De novo, no mesmo aparelho: nada a fazer.
  const again = planMealImport(opened.meals, fresh.meals.getSnapshot(), TODAY);
  assert.deepEqual([again.fresh.length, again.existing.length], [0, 3]);
  const second = await restoreInto(fresh, opened);
  assert.deepEqual(second.meals, { added: 0, skipped: 0, invalid: 0 });
  assert.equal(fresh.meals.getSnapshot().count, 3);

  // E no aparelho de origem, que apagou uma delas depois do backup: só a apagada volta.
  await phone.meals.remove(phone.ids.lunch);
  const back = await restoreInto(phone, opened);
  assert.deepEqual(back.meals, { added: 1, skipped: 0, invalid: 0 });
  assert.equal(phone.meals.getSnapshot().count, 3);
});

test('a importação junta com o que já está aqui: nada é substituído nem apagado', async () => {
  const phone = await filledDevice();
  const opened = await openBackupFile(bytesSource((await exportFull(phone)).bytes));
  // O outro aparelho tem uma refeição só dele e uma em comum, com outra legenda.
  const other = device('2026-12-25T20:00:00.000Z');
  const mine = await other.meals.add(TODAY, picture(40), { at: at(TODAY, '13:00:00'), caption: 'só daqui' });
  await other.meals.put({ id: phone.ids.dinner, kind: 'snack', caption: 'editada aqui' }, picture(41));

  const restored = await restoreInto(other, opened);
  assert.deepEqual(restored.meals, { added: 2, skipped: 0, invalid: 0 });
  const kept = other.meals
    .getSnapshot()
    .byDate.get('2026-12-24')
    .find((meal) => meal.id === phone.ids.dinner);
  assert.deepEqual([kept.kind, kept.caption], ['snack', 'editada aqui']);
  assert.ok(
    other.meals
      .getSnapshot()
      .byDate.get(TODAY)
      .some((meal) => meal.id === mine.id),
  );
  assert.equal(other.meals.getSnapshot().count, 4);
});

test('um backup de antes do diário continua importando, e um JSON também', async () => {
  const old = device();
  await old.photos.put('2026-12-24', 'front', {
    full: fakeJpeg(1200, 1600, 3000, 1),
    thumb: fakeJpeg(240, 320, 20, 1),
    width: 1200,
    height: 1600,
  });
  // Como o app antigo escrevia: sem o acervo das refeições.
  const { bytes } = await exportFull(old, { withMeals: false });
  const opened = await openBackupFile(bytesSource(bytes));
  assert.deepEqual(opened.meals, { meals: [], exportedAt: null });

  const phone = await filledDevice();
  const before = await mealsOf(phone.meals);
  const restored = await restoreInto(phone, opened);
  assert.deepEqual(restored.meals, { added: 0, skipped: 0, invalid: 0 });
  assert.deepEqual(await mealsOf(phone.meals), before);

  const json = await openBackupFile(bytesSource(text(JSON.stringify(backupOf()))));
  assert.equal(json.kind, 'json');
  assert.equal(json.meals, null);
  // O zip só das fotos de progresso não traz (nem aceita) refeições.
  const parts = [];
  await writePhotoArchive(old.photos, { write: async (chunk) => void parts.push(chunk.slice()) }, { now: NOW });
  const photosOnly = await openBackupFile(bytesSource(concatBytes(parts)));
  assert.equal(photosOnly.kind, 'photos');
  assert.equal(photosOnly.meals, null);
  // Quem restaura sem conhecer as refeições (sem os parâmetros novos) continua funcionando.
  const bare = device();
  await bare.photos.load();
  const result = await restoreBackup({
    photoStore: bare.photos,
    photoPlan: planPhotoImport(opened.photos, bare.photos.getSnapshot(), TODAY),
    prepare,
  });
  assert.deepEqual(result.photos, { added: 1, skipped: 0, invalid: 0 });
  assert.deepEqual(result.meals, { added: 0, skipped: 0, invalid: 0 });
});

const full = (extra) =>
  zipSync([{ name: 'backup.json', data: JSON.stringify(backupOf()) }, ...extra, { name: 'LEIA-ME.txt', data: 'oi' }]);
const mealFile = (id, fill = 3) => ({ name: `${MEALS_DIR}${id}.jpg`, data: fakeJpeg(1280, 960, 300, fill) });

test('um zip refeito sem o manifesto das refeições ainda importa: o tipo vem da hora do nome', async () => {
  const bytes = full([
    { name: MEALS_DIR, data: '' }, // o item da pasta, que um zip refeito no computador costuma trazer
    mealFile('2026-12-24_073000_abcd'),
    mealFile('2026-12-24_200000_abcd', 4),
  ]);
  const opened = await openBackupFile(bytesSource(bytes));
  assert.deepEqual(
    opened.meals.meals.map((meal) => [meal.id, meal.kind, meal.caption, meal.updatedAt]),
    [
      ['2026-12-24_073000_abcd', null, '', null],
      ['2026-12-24_200000_abcd', null, '', null],
    ],
  );
  const phone = device();
  await restoreInto(phone, opened);
  assert.deepEqual(
    phone.meals
      .getSnapshot()
      .byDate.get('2026-12-24')
      .map((meal) => meal.kind),
    ['breakfast', 'dinner'],
  );
});

test('o manifesto só vale para o arquivo que ele descreve: foto trocada entra como mudança de agora', async () => {
  const id = '2026-12-24_123000_abcd';
  const manifest = {
    app: 'diet-tracker',
    kind: 'meal-photos',
    version: 1,
    exportedAt: NOW.toISOString(),
    meals: [
      {
        id,
        kind: 'dinner',
        caption: '  com   espaços ',
        takenAt: '2026-12-24T15:30:00.000Z',
        updatedAt: '2026-12-24T16:00:00.000Z',
        bytes: 999,
      },
      { id: 'lixo', kind: 'lunch' },
      null,
    ],
  };
  const opened = await openBackupFile(
    bytesSource(full([mealFile(id), { name: `${MEALS_DIR}manifest.json`, data: JSON.stringify(manifest) }])),
  );
  const [meal] = opened.meals.meals;
  // O tamanho não bate com o do manifesto: o carimbo antigo não é reaproveitado.
  assert.deepEqual(
    [meal.kind, meal.caption, meal.takenAt, meal.updatedAt],
    ['dinner', 'com espaços', '2026-12-24T15:30:00.000Z', null],
  );
});

test('manifesto das refeições de uma versão mais nova, de outro app ou ilegível recusa o arquivo', async () => {
  const id = '2026-12-24_123000_abcd';
  const withManifest = (manifest) =>
    openBackupFile(bytesSource(full([mealFile(id), { name: `${MEALS_DIR}manifest.json`, data: manifest }])));
  const base = { app: 'diet-tracker', kind: 'meal-photos', version: 1, meals: [] };
  await assert.rejects(
    withManifest(JSON.stringify({ ...base, version: MEALS_ARCHIVE_VERSION + 1 })),
    (error) => error instanceof ZipError && /versão mais nova do app/.test(error.message),
  );
  for (const bad of [
    '{',
    'null',
    JSON.stringify({ ...base, app: 'outro' }),
    JSON.stringify({ ...base, kind: 'progress-photos' }),
    JSON.stringify({ ...base, version: 0 }),
    JSON.stringify({ ...base, meals: {} }),
  ]) {
    await assert.rejects(
      withManifest(bad),
      (error) => error instanceof ZipError && /índice das refeições/.test(error.message),
    );
  }
  assert.throws(() => parseMealsManifest(text('{')), ZipError);
  assert.deepEqual(parseMealsManifest(text(JSON.stringify({ ...base, meals: undefined }))).listed, new Map());
});

test('nomes fora do padrão em refeicoes/ recusam o arquivo, antes de qualquer mudança', async () => {
  const rejects = (extra, pattern) =>
    assert.rejects(
      openBackupFile(bytesSource(full(extra))),
      (error) => error instanceof BackupFileError && pattern.test(error.message),
    );
  const jpeg = fakeJpeg(1280, 960, 300, 3);
  await rejects([{ name: 'refeicoes/../backup.json', data: jpeg }], /caminho que o app não aceita/);
  for (const name of [
    'refeicoes/almoco.jpg',
    'refeicoes/2026-12-24_123000_abcd.png',
    'refeicoes/2026-12-24_123000_abcd.jpg.exe',
    'refeicoes/2026-12-24_frente.jpg',
    'refeicoes/sub/2026-12-24_123000_abcd.jpg',
    'refeicoes/2026-13-40_123000_abcd.jpg',
    'refeicoes/2026-12-24_253000_abcd.jpg',
    'refeicoes/LEIA-ME.txt',
    'refeicoes/backup.json',
    'Refeicoes/2026-12-24_123000_abcd.jpg',
    '2026-12-24_123000_abcd.jpg', // fora da pasta
    'fotos/2026-12-24_123000_abcd.jpg', // na pasta errada
  ]) {
    await rejects([{ name, data: jpeg }], /item que o app não reconhece/);
  }
  await rejects([{ name: 'refeicoes/2026-12-24_123000_abcd.jpg', data: text('não é jpeg') }], /não é uma foto JPEG/);
  await rejects([{ name: 'refeicoes/2026-12-24_123000_abcd.jpg', data: new Uint8Array(0) }], /está vazia/);
  await rejects([{ name: 'refeicoes/', data: 'x' }], /grande demais/);
  // No zip só das fotos de progresso (sem backup.json), refeições não são aceitas.
  await assert.rejects(
    openBackupFile(
      bytesSource(
        zipSync([
          { name: '2026-12-24_frente.jpg', data: fakeJpeg(1200, 1600, 300, 1) },
          { name: 'refeicoes/2026-12-24_123000_abcd.jpg', data: jpeg },
        ]),
      ),
    ),
    (error) => error instanceof BackupFileError && /item que o app não reconhece/.test(error.message),
  );
});

test('tudo ou nada nos dois acervos: se uma foto de progresso falha, as refeições já gravadas são desfeitas', async () => {
  const phone = await filledDevice();
  const opened = await openBackupFile(bytesSource((await exportFull(phone)).bytes));
  const target = device('2026-12-25T20:00:00.000Z');
  const kept = await target.meals.add(TODAY, picture(50), { at: at(TODAY, '09:00:00') });
  const changes = [];
  target.meals.subscribeChanges((change) => changes.push(change));

  let prepared = 0;
  await assert.rejects(
    restoreInto(target, opened, {
      prepareMeal: async (bytes) => {
        prepared += 1;
        return prepare(bytes);
      },
      prepare: async () => {
        throw new Error('foto de progresso estragada');
      },
      importDevice: () => assert.fail('o resto do aparelho não pode ser tocado'),
    }),
    ZipError,
  );
  assert.equal(prepared, 3, 'as refeições chegaram a ser gravadas');
  assert.deepEqual(
    (await target.meals.list()).map((item) => item.id),
    [kept.id],
  );
  assert.equal(target.photos.getSnapshot().count, 0);
  assert.deepEqual(changes, []);

  // E uma refeição que não abre para a importação antes de tocar nas fotos de progresso.
  let photoCalls = 0;
  await assert.rejects(
    restoreInto(target, opened, {
      prepareMeal: async (bytes, meal) => {
        if (meal.id === phone.ids.dinner) throw new Error('estragada');
        return prepare(bytes);
      },
      prepare: async (bytes) => {
        photoCalls += 1;
        return prepare(bytes);
      },
    }),
    (error) => error instanceof ZipError && /não abre/.test(error.message),
  );
  assert.equal(photoCalls, 0);
  assert.equal(target.meals.getSnapshot().count, 1);
});

test('fora da restauração, uma foto que não abre conta como inválida e as outras entram', async () => {
  const phone = await filledDevice();
  const opened = await openBackupFile(bytesSource((await exportFull(phone)).bytes));
  const target = device();
  await target.meals.load();
  const plan = planMealImport(opened.meals, target.meals.getSnapshot(), TODAY);
  const result = await importMealArchive(target.meals, plan, {
    prepare: async (bytes, meal) => {
      if (meal.id === phone.ids.lunch) throw new Error('estragada');
      return prepare(bytes);
    },
  });
  assert.deepEqual([result.added, result.skipped, result.invalid], [2, 0, 1]);
});

test('refeições de dias futuros (relógio errado no outro aparelho) ficam de fora', async () => {
  const opened = await openBackupFile(
    bytesSource(full([mealFile('2026-12-25_120000_abcd'), mealFile('2026-12-26_120000_abcd')])),
  );
  const phone = device();
  await phone.meals.load();
  const plan = planMealImport(opened.meals, phone.meals.getSnapshot(), TODAY);
  assert.deepEqual([plan.fresh.length, plan.future.length], [1, 1]);
  const restored = await restoreInto(phone, opened);
  assert.deepEqual(restored.meals, { added: 1, skipped: 0, invalid: 0 });
});

test('o limite de itens do backup cobre anos de fotos de refeição', () => {
  // Duas fotos de progresso e o máximo de refeições por dia, por dez anos, mais os índices.
  assert.ok((2 + MEALS_PER_DAY) * 3653 + 6 < MAX_BACKUP_ENTRIES);
  assert.ok(MAX_BACKUP_ENTRIES < 0xffff, 'um zip sem ZIP64 não passa de 65.535 itens');
});

test('writeMealEntries escreve na pasta pedida e não escreve nada sem refeições', async () => {
  const phone = await filledDevice();
  const collect = async (store) => {
    const writer = createZipWriter();
    const parts = [];
    const sink = { write: async (bytes) => void parts.push(bytes.slice()) };
    const result = await writeMealEntries(writer, store, sink, { prefix: 'x/', now: NOW });
    await sink.write(writer.finish());
    return { result, names: (await openZip(bytesSource(concatBytes(parts)))).entries.map((item) => item.name) };
  };
  const filled = await collect(phone.meals);
  assert.equal(filled.result.count, 3);
  assert.deepEqual(filled.names.at(-1), 'x/manifest.json');
  assert.equal(filled.names.length, 4);
  const empty = await collect(device().meals);
  assert.deepEqual(empty, { result: { count: 0 }, names: [] });
});
