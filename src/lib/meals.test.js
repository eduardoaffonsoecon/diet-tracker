import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MEALS_PER_DAY,
  MEAL_CAPTION_MAX,
  MealLimitError,
  buildMealDays,
  cleanCaption,
  createMealId,
  createMealStore,
  dayIsFull,
  flattenMeals,
  formatMealCount,
  mealFileName,
  mealLabel,
  mealMoment,
  mealTime,
  neighborMeal,
  parseMealFileName,
  parseMealId,
  suggestMealKind,
} from './meals.js';
import { createMemoryBackend } from './photos.js';

const TODAY = '2026-12-25';

// Um "JPEG" mínimo, com um enchimento que identifica a foto.
function fakeJpeg(fill = 7, size = 64) {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0xc0, 0x05, 0x00];
  const bytes = new Uint8Array(size).fill(fill);
  bytes.set(head);
  return bytes;
}
const photo = (fill = 7, size = 64) => ({
  full: fakeJpeg(fill, size),
  thumb: fakeJpeg(fill, 32),
  width: 1280,
  height: 960,
});
const at = (time) => new Date(`2026-12-25T${time}`);

function setup({ backend = createMemoryBackend(), start = '2026-12-25T15:00:00.000Z' } = {}) {
  let clock = Date.parse(start);
  let seed = 0;
  const store = createMealStore({
    backend,
    now: () => new Date((clock += 1000)),
    today: () => TODAY,
    // Sufixos previsíveis e diferentes a cada id.
    random: () => ((seed += 7) % 36) / 36,
    storage: null,
    createObjectURL: () => 'blob:x',
  });
  const changes = [];
  store.subscribeChanges((change) => changes.push(change));
  return { store, backend, changes };
}

test('tipo sugerido pela hora do relógio', () => {
  const cases = {
    '05:00': 'breakfast',
    '07:15': 'breakfast',
    '10:29': 'breakfast',
    '10:30': 'lunch',
    '12:30': 'lunch',
    '14:59': 'lunch',
    '15:00': 'snack',
    '18:29': 'snack',
    '18:30': 'dinner',
    '20:00': 'dinner',
    '22:59': 'dinner',
    '23:00': 'snack',
    '02:10': 'snack',
    '04:59': 'snack',
  };
  for (const [time, kind] of Object.entries(cases)) assert.equal(suggestMealKind(time), kind, time);
  // Sem hora legível, a sugestão é a mais neutra.
  for (const bad of [null, undefined, '', 'meio-dia']) assert.equal(suggestMealKind(bad), 'snack');
});

test('o id junta o dia, a hora do relógio e um sufixo; o nome do arquivo é o id', () => {
  const id = createMealId('2026-12-25', at('12:30:45'), () => 0);
  assert.equal(id, '2026-12-25_123045_aaaa');
  assert.deepEqual(parseMealId(id), { id, date: '2026-12-25', time: '12:30' });
  assert.equal(mealTime(id), '12:30');
  assert.equal(mealFileName(id), '2026-12-25_123045_aaaa.jpg');
  assert.deepEqual(parseMealFileName('2026-12-25_123045_aaaa.jpg'), { id, date: '2026-12-25', time: '12:30' });
  // O dia é o escolhido na tela, mesmo que a foto seja guardada em outro.
  assert.equal(
    createMealId('2026-12-24', at('08:05:09'), () => 0.99),
    '2026-12-24_080509_9999',
  );

  for (const bad of [
    '2026-12-25_frente',
    '2026-12-25_123045',
    '2026-12-25_123045_AAAA',
    '2026-12-25_123045_aaa',
    '2026-12-25_246045_aaaa', // hora 24
    '2026-12-25_126045_aaaa', // minuto 60
    '2026-02-30_123045_aaaa', // dia que não existe
    'pasta/2026-12-25_123045_aaaa',
    '../2026-12-25_123045_aaaa',
    '',
    null,
    42,
  ]) {
    assert.equal(parseMealId(bad), null, String(bad));
  }
  for (const bad of ['2026-12-25_123045_aaaa.jpeg', '2026-12-25_123045_aaaa.JPG', '2026-12-25_frente.jpg', 'x.jpg']) {
    assert.equal(parseMealFileName(bad), null, bad);
  }
});

test('a ordem dos nomes é a ordem do dia', () => {
  const ids = [
    createMealId('2026-12-25', at('20:00:00'), () => 0),
    createMealId('2026-12-24', at('21:00:00'), () => 0),
    createMealId('2026-12-25', at('07:10:00'), () => 0.5),
    createMealId('2026-12-25', at('12:30:00'), () => 0.9),
  ];
  assert.deepEqual(
    [...ids].sort().map((id) => `${parseMealId(id).date} ${mealTime(id)}`),
    ['2026-12-24 21:00', '2026-12-25 07:10', '2026-12-25 12:30', '2026-12-25 20:00'],
  );
});

test('a hora de uma foto da galeria vale quando é do mesmo dia; senão, a de agora', () => {
  const now = at('19:40:00');
  const sameDay = at('12:31:00').getTime();
  assert.equal(mealMoment('2026-12-25', { now, fileTime: sameDay }).getTime(), sameDay);
  assert.equal(mealMoment('2026-12-25', { now, fileTime: new Date('2026-12-20T09:00:00').getTime() }), now);
  assert.equal(mealMoment('2026-12-25', { now, fileTime: null }), now);
  assert.equal(mealMoment('2026-12-25', { now, fileTime: Number.NaN }), now);
  assert.equal(mealMoment('2026-12-25', { now }), now);
});

test('legenda: uma linha, sem pontas e com limite', () => {
  assert.equal(cleanCaption('  arroz,\n feijão   e bife  '), 'arroz, feijão e bife');
  assert.equal(cleanCaption('x'.repeat(200)).length, MEAL_CAPTION_MAX);
  for (const empty of [undefined, null, 12, '', '   ']) assert.equal(cleanCaption(empty), '');
});

test('textos: rótulo da refeição e contagem', () => {
  assert.equal(mealLabel({ id: '2026-12-25_123045_aaaa', kind: 'lunch', caption: '' }), 'Almoço às 12:30');
  assert.equal(mealLabel({ id: '2026-12-25_200000_aaaa', kind: 'dinner', caption: 'sopa' }), 'Jantar às 20:00: sopa');
  assert.equal(mealLabel({ id: '2026-12-25_200000_aaaa', kind: 'outro' }), 'Refeição às 20:00');
  assert.equal(formatMealCount(1), '1 refeição');
  assert.equal(formatMealCount(3), '3 refeições');
});

test('guardar: tipo sugerido, hora no id, índice por dia e aviso de mudança', async () => {
  const { store, changes } = setup();
  assert.equal(store.getSnapshot().ready, false);
  const lunch = await store.add(TODAY, photo(1), { at: at('12:30:10') });
  assert.equal(lunch.id.slice(0, 18), '2026-12-25_123010_');
  assert.equal(lunch.kind, 'lunch');
  assert.equal(lunch.caption, '');
  assert.equal(lunch.date, TODAY);
  assert.equal(lunch.takenAt, at('12:30:10').toISOString());
  assert.equal(lunch.bytes, 64);
  assert.equal(lunch.thumbBytes, 32);
  assert.deepEqual([lunch.width, lunch.height], [1280, 960]);

  const breakfast = await store.add(TODAY, photo(2), { at: at('07:05:00') });
  const dinner = await store.add('2026-12-24', photo(3), { at: at('20:15:00'), kind: 'dinner', caption: ' pizza ' });
  assert.equal(dinner.caption, 'pizza');
  // Sem hora informada, vale a de agora (o relógio do teste).
  const untimed = await store.add(TODAY, photo(4));
  assert.match(untimed.id, /^2026-12-25_\d{6}_[a-z0-9]{4}$/);

  const snapshot = store.getSnapshot();
  assert.deepEqual([snapshot.ready, snapshot.available, snapshot.count], [true, true, 4]);
  assert.equal(snapshot.bytes, 4 * (64 + 32));
  assert.deepEqual(
    snapshot.days.map((day) => day.date),
    ['2026-12-24', '2026-12-25'],
  );
  // No dia, a ordem é a da hora, não a em que foram guardadas.
  const today = snapshot.byDate.get(TODAY);
  assert.equal(today[0].id, breakfast.id);
  assert.equal(today.find((meal) => meal.id === lunch.id).kind, 'lunch');
  assert.deepEqual(store.usage(), { count: 4, days: 2, bytes: 4 * 96 });

  assert.deepEqual(
    changes.map((change) => [change.type, change.id, change.origin]),
    [lunch, breakfast, dinner, untimed].map((meal) => ['put', meal.id, 'local']),
  );
  assert.equal(changes[0].updatedAt, lunch.updatedAt);

  const blob = await store.getBlob(lunch.id);
  assert.equal(blob.type, 'image/jpeg');
  assert.equal(new Uint8Array(await blob.arrayBuffer()).at(-1), 1);
  assert.equal((await store.getBlob(lunch.id, 'thumb')).size, 32);
  assert.equal(await store.getURL(lunch.id, 'thumb'), 'blob:x');
});

test('dias futuros e datas inválidas são recusados; foto vazia também', async () => {
  const { store } = setup();
  await assert.rejects(store.add('2026-12-26', photo()), RangeError);
  await assert.rejects(store.add('25/12/2026', photo()), TypeError);
  await assert.rejects(
    store.add(TODAY, { full: new Uint8Array(0), thumb: fakeJpeg(), width: 1, height: 1 }),
    TypeError,
  );
  assert.equal(store.getSnapshot().count, 0);
});

test(`limite de ${MEALS_PER_DAY} por dia: a seguinte é recusada, e outro dia continua livre`, async () => {
  const { store } = setup();
  for (let i = 0; i < MEALS_PER_DAY; i += 1) await store.add(TODAY, photo(i));
  assert.equal(dayIsFull(store.getSnapshot().byDate.get(TODAY)), true);
  await assert.rejects(store.add(TODAY, photo(99)), MealLimitError);
  assert.equal(store.getSnapshot().count, MEALS_PER_DAY);
  await store.add('2026-12-24', photo(50));
  assert.equal(store.getSnapshot().count, MEALS_PER_DAY + 1);
  assert.equal(dayIsFull(undefined), false);
  assert.equal(dayIsFull([]), false);
});

test('trocar o tipo e a legenda: grava só quando muda e renova o carimbo', async () => {
  const { store, changes, backend } = setup();
  const meal = await store.add(TODAY, photo(1), { at: at('12:30:00') });
  changes.length = 0;

  const same = await store.update(meal.id, { kind: 'lunch', caption: '' });
  assert.equal(same.updatedAt, meal.updatedAt);
  assert.deepEqual(changes, []);

  const snack = await store.update(meal.id, { kind: 'snack' });
  assert.equal(snack.kind, 'snack');
  assert.ok(snack.updatedAt > meal.updatedAt);
  const captioned = await store.update(meal.id, { caption: '  fruta  e\tiogurte ' });
  assert.equal(captioned.caption, 'fruta e iogurte');
  assert.equal(captioned.kind, 'snack');
  assert.ok(captioned.updatedAt > snack.updatedAt);
  // Um tipo desconhecido não apaga o que estava.
  assert.equal((await store.update(meal.id, { kind: 'ceia' })).kind, 'snack');
  assert.deepEqual(
    changes.map((change) => change.type),
    ['update', 'update'],
  );
  // A imagem não foi tocada.
  assert.equal(new Uint8Array(await backend.get('full', meal.id)).at(-1), 1);
  assert.equal(store.getSnapshot().byDate.get(TODAY)[0].caption, 'fruta e iogurte');
  assert.equal(await store.update('2026-12-25_000000_zzzz', { kind: 'lunch' }), null);
  await assert.rejects(store.update('nada', { kind: 'lunch' }), TypeError);
});

test('apagar deixa a lápide e devolve o que saiu; desfazer traz a mesma refeição de volta', async () => {
  const { store, changes, backend } = setup();
  const meal = await store.add(TODAY, photo(5), { at: at('12:30:00'), caption: 'salada' });
  const other = await store.add(TODAY, photo(6), { at: at('20:00:00') });
  changes.length = 0;

  const removed = await store.remove(meal.id);
  assert.equal(removed.meta.id, meal.id);
  assert.equal(new Uint8Array(removed.full).at(-1), 5);
  assert.equal(store.getSnapshot().count, 1);
  assert.equal(await store.getBlob(meal.id), null);
  assert.equal(await backend.get('thumb', meal.id), undefined);
  const [tombstone] = (await store.list()).filter((item) => item.deleted);
  assert.equal(tombstone.id, meal.id);
  assert.ok(tombstone.updatedAt > meal.updatedAt);
  assert.deepEqual(
    changes.map((change) => [change.type, change.id]),
    [['delete', meal.id]],
  );
  // Apagar de novo não faz nada.
  assert.equal(await store.remove(meal.id), null);

  const back = await store.restore(removed);
  assert.equal(back.id, meal.id);
  assert.equal(back.caption, 'salada');
  assert.equal(back.kind, 'lunch');
  assert.equal(back.takenAt, meal.takenAt);
  assert.ok(back.updatedAt > tombstone.updatedAt, 'a volta vale mais do que a exclusão');
  assert.equal(new Uint8Array(await backend.get('full', meal.id)).at(-1), 5);
  assert.deepEqual(
    store
      .getSnapshot()
      .byDate.get(TODAY)
      .map((item) => item.id),
    [meal.id, other.id],
  );
  assert.equal((await store.list()).filter((item) => item.deleted).length, 0);
  assert.equal(await store.restore(null), null);
  assert.equal(await store.restore({ meta: meal }), null);
});

test('apagar todas: cada uma deixa a sua lápide', async () => {
  const { store, changes } = setup();
  await store.add(TODAY, photo(1));
  await store.add(TODAY, photo(2));
  await store.add('2026-12-24', photo(3));
  changes.length = 0;
  assert.equal(await store.clear(), 3);
  assert.deepEqual(store.usage(), { count: 0, days: 0, bytes: 0 });
  assert.equal((await store.list()).filter((item) => item.deleted).length, 3);
  assert.deepEqual(
    changes.map((change) => change.type),
    ['delete', 'delete', 'delete'],
  );
  assert.equal(await store.clear(), 0);
});

test('o acervo sobrevive a fechar e abrir o app', async () => {
  const backend = createMemoryBackend();
  const first = setup({ backend });
  const meal = await first.store.add(TODAY, photo(9), { at: at('12:30:00'), caption: 'peixe' });
  const gone = await first.store.add(TODAY, photo(8), { at: at('13:00:00') });
  await first.store.remove(gone.id);

  const second = setup({ backend, start: '2026-12-25T18:00:00.000Z' });
  const snapshot = await second.store.load();
  assert.equal(snapshot.count, 1);
  assert.deepEqual(snapshot.byDate.get(TODAY)[0], meal);
  assert.equal((await second.store.list()).length, 2);
});

test('sem IndexedDB o app segue sem o diário', async () => {
  const broken = {
    getAll: async () => {
      throw new Error('IndexedDB indisponível');
    },
  };
  const store = createMealStore({ backend: broken, storage: null });
  const snapshot = await store.load();
  assert.deepEqual([snapshot.ready, snapshot.available, snapshot.count], [true, false, 0]);
});

test('mudanças remotas: só entram se forem mais novas, e saem com origin "remote"', async () => {
  const { store, changes } = setup();
  const meal = await store.add(TODAY, photo(1), { at: at('12:30:00') });
  changes.length = 0;

  // Mais antiga do que a daqui: fica como está.
  const old = '2026-12-25T00:00:00.000Z';
  assert.equal(await store.update(meal.id, { kind: 'dinner' }, { origin: 'remote', updatedAt: old }), null);
  assert.equal(await store.remove(meal.id, { origin: 'remote', updatedAt: old }), null);
  assert.equal(store.getSnapshot().count, 1);

  const later = '2026-12-26T00:00:00.000Z';
  const updated = await store.update(
    meal.id,
    { kind: 'dinner', caption: 'do Drive' },
    { origin: 'remote', updatedAt: later },
  );
  assert.deepEqual([updated.kind, updated.caption, updated.updatedAt], ['dinner', 'do Drive', later]);
  // A mesma mudança chegando de novo não faz nada.
  assert.equal(await store.update(meal.id, { kind: 'dinner' }, { origin: 'remote', updatedAt: later }), null);

  // Uma refeição de outro aparelho, com o id dela.
  const theirs = { id: '2026-12-24_190000_abcd', kind: 'dinner', caption: 'sopa', takenAt: '2026-12-24T22:00:00.000Z' };
  const put = await store.put(theirs, photo(4), { origin: 'remote', updatedAt: later });
  assert.deepEqual(
    [put.id, put.date, put.kind, put.caption, put.updatedAt],
    [theirs.id, '2026-12-24', 'dinner', 'sopa', later],
  );
  assert.equal(await store.put(theirs, photo(5), { origin: 'remote', updatedAt: old }), null);

  // Uma exclusão remota de algo que nem existe aqui fica anotada, para barrar uma cópia antiga.
  const ghost = '2026-12-23_120000_wxyz';
  assert.equal(await store.remove(ghost, { origin: 'remote', updatedAt: later }), null);
  assert.equal(await store.put({ id: ghost }, photo(6), { origin: 'remote', updatedAt: old }), null);
  assert.equal((await store.list()).find((item) => item.id === ghost).deleted, true);

  const gone = await store.remove(meal.id, { origin: 'remote', updatedAt: '2026-12-27T00:00:00.000Z' });
  assert.equal(gone.meta.id, meal.id);
  assert.deepEqual(
    changes.map((change) => [change.type, change.origin]),
    [
      ['update', 'remote'],
      ['put', 'remote'],
      ['delete', 'remote'],
      ['delete', 'remote'],
    ],
  );
  await assert.rejects(store.remove(meal.id, { origin: 'remote' }), TypeError);
});

test('a ação feita aqui vence o que estava guardado, mesmo com o relógio atrasado', async () => {
  const { store } = setup({ start: '2026-12-20T00:00:00.000Z' });
  const future = '2026-12-30T00:00:00.000Z';
  const meal = await store.put({ id: '2026-12-24_190000_abcd' }, photo(1), { origin: 'remote', updatedAt: future });
  const updated = await store.update(meal.id, { caption: 'agora' });
  assert.ok(updated.updatedAt > future);
  const removed = await store.remove(meal.id);
  const [tombstone] = await store.list();
  assert.ok(tombstone.updatedAt > updated.updatedAt);
  assert.ok((await store.restore(removed)).updatedAt > tombstone.updatedAt);
});

test('importar mescla: não duplica, não substitui, ignora dias futuros e não aplica o limite do dia', async () => {
  const { store, changes } = setup();
  const mine = await store.add(TODAY, photo(1), { at: at('12:30:00'), caption: 'a daqui' });
  changes.length = 0;
  const incoming = [
    { id: mine.id, ...photo(9), caption: 'a do arquivo' },
    { id: '2026-12-24_080000_aaaa', ...photo(2), kind: 'breakfast', updatedAt: '2026-12-24T11:00:00.000Z' },
    { id: '2026-12-26_080000_aaaa', ...photo(3) }, // dia futuro
    { id: 'qualquer', ...photo(4) },
    null,
    // Dez no mesmo dia: mais do que a tela deixa guardar, mas um backup não perde fotos.
    ...Array.from({ length: 10 }, (_, i) => ({ id: `2026-12-23_12000${i}_aaaa`, ...photo(10 + i) })),
  ];
  const progress = [];
  const result = await store.importAll(incoming, (done) => progress.push(done));
  assert.deepEqual([result.added, result.skipped, result.invalid], [11, 1, 3]);
  assert.equal(progress.at(-1), incoming.length);
  assert.equal(store.getSnapshot().byDate.get(TODAY)[0].caption, 'a daqui');
  assert.equal(store.getSnapshot().byDate.get('2026-12-23').length, 10);
  const breakfast = store.getSnapshot().byDate.get('2026-12-24')[0];
  // O carimbo do backup é mantido: o mesmo acervo em dois aparelhos fica igual.
  assert.equal(breakfast.updatedAt, '2026-12-24T11:00:00.000Z');
  assert.equal(changes.length, 11);
  // Importar o mesmo arquivo de novo não muda nada.
  const again = await store.importAll(incoming);
  assert.deepEqual([again.added, again.skipped], [0, 12]);
  assert.equal(store.getSnapshot().count, 12);
  // Sem atomic, não há o que desfazer depois.
  assert.equal(await result.undo(), false);
});

test('uma refeição que volta de um backup depois de apagada aqui vale mais do que a exclusão', async () => {
  const { store } = setup();
  const meal = await store.add(TODAY, photo(1), { at: at('12:30:00') });
  await store.remove(meal.id);
  const [tombstone] = await store.list();
  const result = await store.importAll([{ id: meal.id, ...photo(1), updatedAt: meal.updatedAt }]);
  assert.equal(result.added, 1);
  assert.ok(store.getSnapshot().byDate.get(TODAY)[0].updatedAt > tombstone.updatedAt);
});

test('importação atômica: uma falha desfaz o que já entrou e deixa as lápides como estavam', async () => {
  const { store, changes } = setup();
  const kept = await store.add(TODAY, photo(1), { at: at('12:30:00') });
  const gone = await store.add(TODAY, photo(2), { at: at('13:00:00') });
  await store.remove(gone.id);
  const before = await store.list();
  changes.length = 0;

  const incoming = [
    { id: gone.id, ...photo(2) },
    { id: '2026-12-24_080000_aaaa', ...photo(3) },
    { id: '2026-12-24_090000_aaaa', full: new Uint8Array(0), thumb: fakeJpeg(), width: 1, height: 1 },
  ];
  await assert.rejects(store.importAll(incoming, undefined, { atomic: true }), TypeError);
  assert.deepEqual(await store.list(), before);
  assert.equal(store.getSnapshot().count, 1);
  assert.equal(await store.getBlob('2026-12-24_080000_aaaa'), null);
  assert.deepEqual(changes, []);
  assert.equal(store.getSnapshot().byDate.get(TODAY)[0].id, kept.id);
});

test('importação atômica: os avisos só saem ao confirmar, e desfazer não deixa rastro', async () => {
  const { store, changes } = setup();
  const incoming = [
    { id: '2026-12-24_080000_aaaa', ...photo(3) },
    { id: '2026-12-24_123000_aaaa', ...photo(4) },
  ];
  const first = await store.importAll(incoming, undefined, { atomic: true });
  assert.equal(first.added, 2);
  assert.equal(store.getSnapshot().count, 2);
  assert.deepEqual(changes, []);
  assert.equal(await first.undo(), true);
  assert.equal(store.getSnapshot().count, 0);
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(changes, []);
  first.commit(); // depois de desfeita, confirmar não faz nada
  assert.deepEqual(changes, []);

  const second = await store.importAll(incoming, undefined, { atomic: true });
  second.commit();
  second.commit();
  assert.deepEqual(
    changes.map((change) => [change.type, change.id, change.origin]),
    incoming.map((meal) => ['put', meal.id, 'local']),
  );
  assert.equal(await second.undo(), false);
  assert.equal(store.getSnapshot().count, 2);
});

test('exportar percorre as refeições em ordem, com os bytes de cada uma', async () => {
  const { store } = setup();
  await store.add(TODAY, photo(2), { at: at('20:00:00') });
  await store.add('2026-12-24', photo(1), { at: at('12:00:00') });
  const removed = await store.add(TODAY, photo(3), { at: at('07:00:00') });
  await store.remove(removed.id);
  const seen = [];
  for await (const { meta, bytes } of store.exportAll()) seen.push([meta.date, mealTime(meta.id), bytes.at(-1)]);
  assert.deepEqual(seen, [
    ['2026-12-24', '12:00', 1],
    ['2026-12-25', '20:00', 2],
  ]);
});

test('dias, fila e vizinhas para o visualizador', () => {
  const meta = (id, extra = {}) => ({ key: id, id, date: id.slice(0, 10), ...extra });
  const days = buildMealDays([
    meta('2026-12-25_200000_aaaa'),
    meta('2026-12-24_120000_aaaa'),
    meta('2026-12-25_070000_aaaa'),
    meta('2026-12-25_120000_aaaa', { deleted: true }),
    { key: 'x', id: 'x', date: '2026-12-25' },
    null,
  ]);
  assert.deepEqual(
    days.map((day) => [day.date, day.meals.map((meal) => mealTime(meal.id))]),
    [
      ['2026-12-24', ['12:00']],
      ['2026-12-25', ['07:00', '20:00']],
    ],
  );
  assert.equal(flattenMeals(days).length, 3);
  assert.equal(neighborMeal(days, '2026-12-25_070000_aaaa', -1).id, '2026-12-24_120000_aaaa');
  assert.equal(neighborMeal(days, '2026-12-25_070000_aaaa', 1).id, '2026-12-25_200000_aaaa');
  assert.equal(neighborMeal(days, '2026-12-25_200000_aaaa', 1), null);
  assert.equal(neighborMeal(days, '2026-12-24_120000_aaaa', -1), null);
  assert.equal(neighborMeal(days, 'não existe', 1), null);
});

test('duas fotos do mesmo segundo ficam na ordem em que foram tiradas', () => {
  const meta = (id, takenAt) => ({ key: id, id, date: id.slice(0, 10), takenAt });
  const [day] = buildMealDays([
    meta('2026-12-25_123045_zzzz', '2026-12-25T15:30:45.100Z'),
    meta('2026-12-25_123046_aaaa', '2026-12-25T15:30:46.000Z'),
    meta('2026-12-25_123045_aaaa', '2026-12-25T15:30:45.900Z'),
    meta('2026-12-25_123044_mmmm', '2026-12-25T15:30:44.500Z'),
  ]);
  assert.deepEqual(
    day.meals.map((meal) => meal.id),
    ['2026-12-25_123044_mmmm', '2026-12-25_123045_zzzz', '2026-12-25_123045_aaaa', '2026-12-25_123046_aaaa'],
  );
  // Sem a hora exata (um índice antigo ou estragado), vale a ordem do id.
  const [plain] = buildMealDays([meta('2026-12-25_123045_zzzz'), meta('2026-12-25_123045_aaaa')]);
  assert.deepEqual(
    plain.meals.map((meal) => meal.id),
    ['2026-12-25_123045_aaaa', '2026-12-25_123045_zzzz'],
  );
});
