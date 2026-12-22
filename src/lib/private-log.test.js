import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LEGACY_AT,
  PRIVATE_LOG_KEY,
  changedRecords,
  cleanDates,
  cleanRecords,
  cleanTimestamp,
  createPrivateLog,
  markedDates,
  mergeRecords,
  parseStored,
} from './private-log.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

// Janela falsa: recebe o evento "storage" que o navegador dispara nas outras abas.
function fakeWindow() {
  const target = new EventTarget();
  target.dispatchStorage = (key, storageArea) => {
    const event = new Event('storage');
    Object.assign(event, { key, storageArea });
    target.dispatchEvent(event);
  };
  return target;
}

// Relógio falso: cada chamada avança um minuto a partir das 12:00 de 22/12/2026 (UTC).
function fakeClock(start = '2026-12-22T12:00:00.000Z') {
  let time = Date.parse(start);
  const now = () => {
    const stamp = new Date(time).toISOString();
    time += 60_000;
    return stamp;
  };
  now.set = (iso) => (time = Date.parse(iso));
  return now;
}

const stored = (storage) => JSON.parse(storage.getItem(PRIVATE_LOG_KEY));
const TODAY = '2026-12-22';
const T1 = '2026-12-22T12:00:00.000Z';
const T2 = '2026-12-22T12:01:00.000Z';
const T3 = '2026-12-22T12:02:00.000Z';
const on = (at) => ({ on: true, at });
const off = (at) => ({ on: false, at });
const newLog = (options = {}) =>
  createPrivateLog({ storage: memoryStorage(), events: null, now: fakeClock(), ...options });

test('marca e desmarca dias: um registro por data, com a hora da mudança, numa chave só', () => {
  const storage = memoryStorage();
  const log = createPrivateLog({ storage, events: null, now: fakeClock() });
  assert.deepEqual(log.list(), []);
  assert.deepEqual(log.records(), {});
  assert.equal(log.has('2026-12-20'), false);

  assert.equal(log.set('2026-12-20', true, TODAY), true);
  assert.equal(log.set('2026-03-08', true, { today: TODAY }), true);
  assert.equal(log.set('2026-12-20', true, TODAY), true); // de novo: nada muda, nem a hora
  assert.deepEqual(log.list(), ['2026-03-08', '2026-12-20']);
  assert.equal(log.has('2026-12-20'), true);
  assert.deepEqual(stored(storage), { v: 2, days: { '2026-03-08': on(T2), '2026-12-20': on(T1) } });
  assert.deepEqual([...storage.data.keys()], [PRIVATE_LOG_KEY]);

  // Desmarcar não apaga o registro: fica como `on: false`, com a hora, para outro aparelho saber.
  assert.equal(log.set('2026-12-20', false, TODAY), false);
  assert.deepEqual(log.list(), ['2026-03-08']);
  assert.equal(log.has('2026-12-20'), false);
  assert.deepEqual(log.records(), { '2026-03-08': on(T2), '2026-12-20': off(T3) });
  assert.deepEqual(stored(storage).days['2026-12-20'], off(T3));
});

test('as contas usam só os dias marcados: os desmarcados ficam guardados, mas não contam', () => {
  const log = newLog();
  for (const date of ['2025-12-31', '2026-01-01', '2026-01-15', '2026-03-08']) log.set(date, true, TODAY);
  log.set('2026-01-15', false, TODAY);
  log.set('2025-12-31', false, TODAY);
  assert.deepEqual(log.list(), ['2026-01-01', '2026-03-08']);
  assert.equal(Object.keys(log.records()).length, 4);
  assert.equal(log.count(2026), 2);
  assert.equal(log.count(2025), 0);
  assert.deepEqual(log.months(2026), [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(log.years(), [2026]);
  assert.equal(log.last(), '2026-03-08');
  assert.equal(log.has('2026-01-15'), false);
  // Marcar de novo um dia desmarcado reaproveita o registro, com uma hora mais nova.
  assert.equal(log.set('2026-01-15', true, TODAY), true);
  assert.equal(log.count(2026), 3);
  assert.ok(log.records()['2026-01-15'].at > log.records()['2026-01-01'].at);
});

test('dias futuros nunca são marcados; hoje e dias passados, sim', () => {
  const log = newLog();
  assert.equal(log.set('2026-12-23', true, TODAY), false);
  assert.equal(log.set('2027-01-01', true, { today: TODAY }), false);
  assert.deepEqual(log.records(), {});
  assert.equal(log.set(TODAY, true, TODAY), true);
  assert.equal(log.set('2019-06-01', true, TODAY), true);
  assert.deepEqual(log.list(), ['2019-06-01', TODAY]);
});

test('um dia futuro que veio de fora pode ser desmarcado', () => {
  const storage = memoryStorage({ [PRIVATE_LOG_KEY]: JSON.stringify({ v: 2, days: { '2027-01-01': on(T1) } }) });
  const log = createPrivateLog({ storage, events: null, now: fakeClock() });
  assert.equal(log.has('2027-01-01'), true);
  assert.equal(log.set('2027-01-01', false, TODAY), false);
  assert.deepEqual(log.list(), []);
});

test('datas inválidas são recusadas ao marcar', () => {
  const log = newLog();
  for (const bad of ['2026-02-30', '2025-02-29', '2026-13-01', '26-01-01', '', null, undefined, 20260101, {}]) {
    assert.equal(log.set(bad, true, TODAY), false);
  }
  assert.deepEqual(log.records(), {});
  assert.equal(log.set('2024-02-29', true, TODAY), true); // 29 de fevereiro de ano bissexto existe
});

test('contagens por ano e por mês, anos com dados e última data', () => {
  const log = newLog();
  for (const date of ['2024-02-29', '2025-12-31', '2026-01-01', '2026-01-15', '2026-03-08', '2026-12-20']) {
    log.set(date, true, TODAY);
  }
  assert.equal(log.count(2026), 4);
  assert.equal(log.count(2025), 1);
  assert.equal(log.count(2024), 1);
  assert.equal(log.count(2023), 0);
  assert.deepEqual(log.months(2026), [2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(log.months(2024), [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(log.months(2025), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(log.years(), [2024, 2025, 2026]);
  assert.equal(log.last(), '2026-12-20');
  assert.equal(newLog().last(), null);
});

test('a hora de uma mudança local é sempre mais nova que a anterior, mesmo com o relógio atrasado', () => {
  const now = fakeClock();
  const log = newLog({ now });
  log.set('2026-12-20', true, TODAY);
  assert.equal(log.records()['2026-12-20'].at, T1);
  now.set('2020-01-01T00:00:00.000Z'); // o relógio do aparelho voltou no tempo
  log.set('2026-12-20', false, TODAY);
  assert.deepEqual(log.records()['2026-12-20'], off('2026-12-22T12:00:00.001Z'));
  // Um relógio que devolve lixo não quebra a gravação.
  const odd = newLog({ now: () => 'não é hora' });
  assert.equal(odd.set('2026-12-20', true, TODAY), true);
  assert.ok(cleanTimestamp(odd.records()['2026-12-20'].at));
});

// ---- Leitura: lixo e formato antigo ----

test('lixo no armazenamento é ignorado na leitura', () => {
  const read = (raw) =>
    createPrivateLog({ storage: memoryStorage({ [PRIVATE_LOG_KEY]: raw }), events: null }).records();
  assert.deepEqual(read('isto não é JSON'), {});
  assert.deepEqual(read('null'), {});
  assert.deepEqual(read('42'), {});
  assert.deepEqual(read('"2026-01-01"'), {});
  assert.deepEqual(read('{}'), {});
  assert.deepEqual(read('{"v":2,"days":"2026-01-01"}'), {});
  assert.deepEqual(read('{"v":2,"days":7}'), {});
  // Só os registros bem formados, de datas que existem, ficam; a ordem é corrigida.
  const mixed = JSON.stringify({
    v: 2,
    days: {
      '2026-03-08': on(T1),
      '2026-02-30': on(T1), // data que não existe
      ontem: on(T1),
      '2026-01-02': off('2026-01-03T10:00:00-03:00'), // hora com fuso: vira UTC
      '2026-01-03': { on: 'sim', at: T1 }, // `on` não é booleano
      '2026-01-04': { on: true }, // sem hora
      '2026-01-05': { on: true, at: 'ontem à noite' },
      '2026-01-06': true,
      '2026-01-07': null,
      '2026-01-08': { on: true, at: T2, extra: 'ignorado' },
    },
  });
  assert.deepEqual(read(mixed), {
    '2026-01-02': off('2026-01-03T13:00:00.000Z'),
    '2026-01-08': on(T2),
    '2026-03-08': on(T1),
  });
});

test('migração: a lista de datas do formato antigo vira dias marcados com uma hora antiga e fixa', () => {
  assert.equal(LEGACY_AT, '2000-01-01T00:00:00.000Z');
  const legacy = { '2026-04-01': on(LEGACY_AT), '2026-05-01': on(LEGACY_AT) };
  // { v: 1, days: [...] } e a lista simples.
  assert.deepEqual(parseStored('{"v":1,"days":["2026-05-01","2026-04-01"]}'), legacy);
  assert.deepEqual(parseStored('["2026-05-01","2026-04-01"]'), legacy);
  // Lixo dentro da lista é ignorado; repetidas contam uma vez.
  assert.deepEqual(
    parseStored(JSON.stringify({ v: 1, days: ['2026-05-01', '2026-02-30', 'x', 7, null, '2026-05-01', '2026-04-01'] })),
    legacy,
  );

  // O app lê o formato antigo, conta os dias e regrava no formato novo na primeira mudança.
  const storage = memoryStorage({ [PRIVATE_LOG_KEY]: '{"v":1,"days":["2026-05-01","2026-04-01"]}' });
  const log = createPrivateLog({ storage, events: null, now: fakeClock() });
  assert.deepEqual(log.list(), ['2026-04-01', '2026-05-01']);
  assert.equal(log.count(2026), 2);
  log.set('2026-12-20', true, TODAY);
  assert.deepEqual(stored(storage), { v: 2, days: { ...legacy, '2026-12-20': on(T1) } });
  // Qualquer mudança feita depois ganha de um dia migrado.
  log.set('2026-04-01', false, TODAY);
  assert.deepEqual(log.records()['2026-04-01'], off(T2));
  assert.deepEqual(log.list(), ['2026-05-01', '2026-12-20']);
});

test('cleanRecords, cleanDates e cleanTimestamp', () => {
  assert.deepEqual(parseStored(null), {});
  assert.deepEqual(parseStored(undefined), {});
  assert.deepEqual(parseStored(''), {});
  assert.deepEqual(cleanDates('2026-01-01'), []);
  assert.deepEqual(cleanDates(undefined), []);
  assert.deepEqual(cleanDates(['2026-01-02', '2026-01-01']), ['2026-01-01', '2026-01-02']);
  assert.ok(Object.isFrozen(cleanDates(['2026-01-02'])));
  for (const bad of [null, undefined, 7, 'texto', true]) assert.deepEqual(cleanRecords(bad), {});
  const records = cleanRecords({ '2026-01-02': on(T1), '2026-01-01': off(T2) });
  assert.deepEqual(Object.keys(records), ['2026-01-01', '2026-01-02']);
  assert.ok(Object.isFrozen(records));
  assert.ok(Object.isFrozen(records['2026-01-01']));
  assert.deepEqual(markedDates(records), ['2026-01-02']);
  assert.deepEqual(markedDates({}), []);

  assert.equal(cleanTimestamp('2026-01-03T10:00:00-03:00'), '2026-01-03T13:00:00.000Z');
  assert.equal(cleanTimestamp(T1), T1);
  for (const bad of ['', 'ontem', null, undefined, 1767441600000, {}]) assert.equal(cleanTimestamp(bad), null);
});

// ---- Juntar dois aparelhos ----

test('mergeRecords: por data, vale o registro mais novo, para os dois lados', () => {
  const local = cleanRecords({ '2026-01-01': on(T1), '2026-01-02': on(T2), '2026-01-03': off(T2) });
  const incoming = {
    '2026-01-01': off(T2), // mais novo: desmarca aqui
    '2026-01-02': off(T1), // mais velho: a marca daqui fica
    '2026-01-03': on(T3), // mais novo: marca de novo
    '2026-01-04': on(T1), // dia que só o outro aparelho tem
  };
  assert.deepEqual(mergeRecords(local, incoming), {
    '2026-01-01': off(T2),
    '2026-01-02': on(T2),
    '2026-01-03': on(T3),
    '2026-01-04': on(T1),
  });
  // No sentido contrário, o resultado é o mesmo: os dois aparelhos chegam ao mesmo estado.
  assert.deepEqual(mergeRecords(cleanRecords(incoming), local), mergeRecords(local, incoming));
  assert.deepEqual(markedDates(mergeRecords(local, incoming)), ['2026-01-02', '2026-01-03', '2026-01-04']);
});

test('mergeRecords: no empate de hora, fica o registro local', () => {
  const local = cleanRecords({ '2026-01-01': on(T1), '2026-01-02': off(T1) });
  const incoming = { '2026-01-01': off(T1), '2026-01-02': on(T1) };
  assert.equal(mergeRecords(local, incoming), local);
  // Horas iguais escritas com fusos diferentes também são empate.
  assert.equal(mergeRecords(local, { '2026-01-01': off('2026-12-22T09:00:00.000-03:00') }), local);
});

test('mergeRecords: lixo é ignorado, nada é apagado e sem mudança devolve o próprio local', () => {
  const local = cleanRecords({ '2026-01-01': on(T2), '2026-01-02': off(T2) });
  for (const garbage of [null, undefined, 7, 'texto', [], {}, { ontem: on(T3) }, { '2026-02-30': on(T3) }]) {
    assert.equal(mergeRecords(local, garbage), local);
  }
  assert.equal(mergeRecords(local, { '2026-01-01': { on: 'sim', at: T3 }, '2026-01-02': { on: true } }), local);
  assert.equal(mergeRecords(local, { '2026-01-01': on('sem hora') }), local);
  // O que o outro lado não tem continua aqui.
  assert.deepEqual(mergeRecords(local, { '2026-01-03': on(T1) }), {
    '2026-01-01': on(T2),
    '2026-01-02': off(T2),
    '2026-01-03': on(T1),
  });
  assert.ok(Object.isFrozen(mergeRecords(local, { '2026-01-03': on(T1) })));
  assert.deepEqual(mergeRecords({}, {}), {});
});

test('mergeRecords: uma lista de datas do formato antigo só preenche o que falta', () => {
  const local = cleanRecords({ '2026-01-01': off(T1) });
  assert.deepEqual(mergeRecords(local, ['2026-01-01', '2026-01-02', 'lixo']), {
    '2026-01-01': off(T1), // a desmarcação daqui é mais nova que a hora antiga
    '2026-01-02': on(LEGACY_AT),
  });
  // E um registro com hora de verdade ganha de um migrado.
  assert.deepEqual(mergeRecords(cleanRecords(['2026-01-02']), { '2026-01-02': off(T1) }), { '2026-01-02': off(T1) });
});

test('changedRecords lista o que mudou, em ordem de data', () => {
  const before = cleanRecords({ '2026-01-01': on(T1), '2026-01-02': on(T1), '2026-01-05': on(T1) });
  const after = cleanRecords({ '2026-01-01': on(T1), '2026-01-02': off(T2), '2026-01-03': on(T2) });
  assert.deepEqual(changedRecords(before, after), [
    { date: '2026-01-02', on: false, at: T2 },
    { date: '2026-01-03', on: true, at: T2 },
    { date: '2026-01-05', on: false, at: T1 }, // sumiu de vez: aparece como desmarcado
  ]);
  assert.deepEqual(changedRecords(before, before), []);
  assert.deepEqual(changedRecords({}, {}), []);
});

// ---- Importar e exportar ----

test('importar junta com o que está no aparelho e não apaga registro nenhum', () => {
  const storage = memoryStorage();
  const log = createPrivateLog({ storage, events: null, now: fakeClock() });
  log.set('2026-03-08', true, TODAY); // T1
  log.set('2026-12-20', true, TODAY); // T2

  // De outro aparelho: um dia novo, um desmarcado antes da marca daqui e lixo.
  const result = log.importData({
    days: { '2026-06-01': on(T1), '2026-03-08': off('2026-01-01T00:00:00.000Z'), lixo: on(T1), '2026-02-31': on(T1) },
  });
  assert.deepEqual(result, { added: 1, removed: 0 });
  assert.deepEqual(log.list(), ['2026-03-08', '2026-06-01', '2026-12-20']);

  // Uma desmarcação mais nova que a marca daqui desmarca; o registro continua guardado.
  assert.deepEqual(log.importData({ '2026-12-20': off(T3) }), { added: 0, removed: 1 });
  assert.deepEqual(log.list(), ['2026-03-08', '2026-06-01']);
  assert.deepEqual(log.records()['2026-12-20'], off(T3));

  // Importar um arquivo sem os dias daqui não muda nada; lixo também não.
  for (const nothing of [{ days: {} }, { days: [] }, [], {}, null, undefined, '2026-01-01', 7, { days: 'errado' }]) {
    assert.deepEqual(log.importData(nothing), { added: 0, removed: 0 });
  }
  assert.equal(Object.keys(log.records()).length, 3);

  // Formato antigo: uma lista de datas (só entra o que ainda não tem registro aqui).
  assert.deepEqual(log.importData(['2024-02-29', '2026-12-20', '2026-03-08']), { added: 1, removed: 0 });
  assert.deepEqual(log.list(), ['2024-02-29', '2026-03-08', '2026-06-01']);
  assert.deepEqual(log.importData({ days: ['2023-01-01'] }), { added: 1, removed: 0 });
  assert.equal(stored(storage).v, 2);
});

test('exportar devolve todos os registros, inclusive os dias desmarcados; null sem registro nenhum', () => {
  const log = newLog();
  assert.equal(log.exportData(), null);
  log.set('2026-12-20', true, TODAY);
  log.set('2026-03-08', true, TODAY);
  log.set('2026-12-20', false, TODAY);
  assert.deepEqual(log.exportData(), { days: { '2026-03-08': on(T2), '2026-12-20': off(T3) } });
  // A cópia exportada não é o registro interno.
  log.exportData().days['2026-01-01'] = on(T1);
  assert.deepEqual(log.list(), ['2026-03-08']);
});

test('exportar de um aparelho e importar em outro devolve os mesmos dias, nos dois sentidos', () => {
  const phone = newLog();
  for (const date of ['2024-02-29', '2025-12-31', '2026-01-01', '2026-12-20']) phone.set(date, true, TODAY);
  phone.set('2025-12-31', false, TODAY);
  const file = JSON.parse(JSON.stringify({ privateLog: phone.exportData() }));

  const tablet = newLog({ now: fakeClock('2026-12-22T15:00:00.000Z') });
  tablet.set('2026-07-04', true, TODAY);
  assert.deepEqual(tablet.importData(file.privateLog), { added: 3, removed: 0 });
  assert.deepEqual(tablet.list(), ['2024-02-29', '2026-01-01', '2026-07-04', '2026-12-20']);
  // De volta para o primeiro: os dois ficam iguais.
  assert.deepEqual(phone.importData(tablet.exportData()), { added: 1, removed: 0 });
  assert.deepEqual(phone.records(), tablet.records());
  // De novo, nada muda.
  assert.deepEqual(tablet.importData(phone.exportData()), { added: 0, removed: 0 });
});

// ---- Avisos de mudança ----

test('subscribe avisa cada mudança com data, estado, hora e origem', () => {
  const log = newLog();
  const feed = [];
  const unsubscribe = log.subscribe((change) => feed.push(change));

  log.set('2026-12-20', true, TODAY);
  assert.deepEqual(feed, [{ date: '2026-12-20', on: true, at: T1, origin: 'local' }]);
  log.set('2026-12-20', true, TODAY); // sem mudança, sem aviso
  log.set('2026-12-23', true, TODAY); // dia futuro recusado, sem aviso
  assert.equal(feed.length, 1);
  log.set('2026-12-20', false, TODAY);
  assert.deepEqual(feed[1], { date: '2026-12-20', on: false, at: T2, origin: 'local' });

  // Importar avisa um registro por vez, em ordem de data, com origem 'import'.
  log.importData({ '2026-01-02': on(T1), '2026-01-01': off(T1), '2026-12-20': off(T1) });
  assert.deepEqual(feed.slice(2), [
    { date: '2026-01-01', on: false, at: T1, origin: 'import' },
    { date: '2026-01-02', on: true, at: T1, origin: 'import' },
  ]);
  log.importData({ '2026-01-02': on(T1) }); // nada novo
  assert.equal(feed.length, 4);

  unsubscribe();
  log.set('2026-12-21', true, TODAY);
  assert.equal(feed.length, 4);
});

test('mudança remota: vale se for mais nova, é avisada como "remote" e não volta para quem mandou', () => {
  const log = newLog();
  log.set('2026-12-20', true, TODAY); // T1
  const feed = [];
  log.subscribe((change) => feed.push(change));

  // Outro aparelho desmarcou depois: vale aqui.
  assert.equal(log.set('2026-12-20', false, { origin: 'remote', at: T3 }), false);
  assert.deepEqual(log.records()['2026-12-20'], off(T3)); // a hora é a de lá, não a de agora
  assert.deepEqual(feed, [{ date: '2026-12-20', on: false, at: T3, origin: 'remote' }]);

  // Uma mudança remota mais velha (ou com a mesma hora) que a daqui é ignorada, sem aviso.
  assert.equal(log.set('2026-12-20', true, { origin: 'remote', at: T2 }), false);
  assert.equal(log.set('2026-12-20', true, { origin: 'remote', at: T3 }), false);
  assert.equal(feed.length, 1);
  // Sem hora válida, não há como comparar: ignorada.
  assert.equal(log.set('2026-12-19', true, { origin: 'remote' }), false);
  assert.equal(log.set('2026-12-19', true, { origin: 'remote', at: 'agora' }), false);
  assert.deepEqual(Object.keys(log.records()), ['2026-12-20']);

  // Um dia novo vindo de fora entra, mesmo sendo "futuro" no relógio daqui (o outro aparelho sabe o dia dele).
  assert.equal(log.set('2026-12-23', true, { origin: 'remote', at: T1, today: TODAY }), true);
  assert.deepEqual(feed[1], { date: '2026-12-23', on: true, at: T1, origin: 'remote' });

  // Vários registros de uma vez, do mesmo jeito.
  assert.deepEqual(log.importData({ '2026-12-01': on(T1) }, { origin: 'remote' }), { added: 1, removed: 0 });
  assert.deepEqual(feed[2], { date: '2026-12-01', on: true, at: T1, origin: 'remote' });

  // Quem sincroniza manda adiante tudo, menos o que é 'remote': aqui, nada.
  assert.deepEqual(
    feed.filter((change) => change.origin !== 'remote'),
    [],
  );
  // E uma mudança feita aqui depois de uma remota ganha uma hora mais nova que a dela.
  log.set('2026-12-20', true, TODAY);
  assert.equal(feed.at(-1).origin, 'local');
  assert.ok(feed.at(-1).at > T3);
});

test('a lista é a mesma referência enquanto os dias marcados não mudam', () => {
  const log = newLog();
  log.set('2026-12-20', true, TODAY);
  const before = log.list();
  assert.equal(log.list(), before);
  log.set('2026-12-20', true, TODAY);
  assert.equal(log.list(), before);
  log.set('2026-12-21', true, TODAY);
  assert.notEqual(log.list(), before);
  assert.ok(Object.isFrozen(log.list()));
  assert.ok(Object.isFrozen(log.records()));
});

// ---- Armazenamento bloqueado e outras abas ----

test('armazenamento bloqueado: vale em memória e avisa que não gravou', () => {
  const blocked = {
    getItem: () => {
      throw new Error('bloqueado');
    },
    setItem: () => {
      throw new Error('bloqueado');
    },
    removeItem: () => {
      throw new Error('bloqueado');
    },
  };
  for (const storage of [blocked, null]) {
    const log = createPrivateLog({ storage, events: null, now: fakeClock() });
    assert.deepEqual(log.list(), []);
    assert.equal(log.set('2026-12-20', true, TODAY), true);
    assert.equal(log.persistent(), false);
    assert.equal(log.has('2026-12-20'), true);
    assert.equal(log.set('2026-12-21', true, TODAY), true);
    assert.deepEqual(log.list(), ['2026-12-20', '2026-12-21']);
    assert.deepEqual(log.importData(['2026-01-01']), { added: 1, removed: 0 });
    assert.deepEqual(log.list(), ['2026-01-01', '2026-12-20', '2026-12-21']);
  }
});

test('cota cheia ao gravar: o dia continua marcado na memória', () => {
  const storage = memoryStorage();
  const full = { ...storage, setItem: () => assert.fail('QuotaExceededError') };
  const log = createPrivateLog({ storage: full, events: null, now: fakeClock() });
  assert.equal(log.persistent(), true);
  assert.equal(log.set('2026-12-20', true, TODAY), true);
  assert.equal(log.persistent(), false);
  assert.deepEqual(log.list(), ['2026-12-20']);
});

test('outra aba: o evento "storage" atualiza a lista e avisa as telas abertas', () => {
  const storage = memoryStorage();
  const events = fakeWindow();
  const log = createPrivateLog({ storage, events, now: fakeClock() });
  const feed = [];
  const unsubscribe = log.subscribe((change) => feed.push(change));
  assert.deepEqual(log.list(), []);

  // Outra aba marcou um dia.
  storage.setItem(PRIVATE_LOG_KEY, JSON.stringify({ v: 2, days: { '2026-12-19': on(T1) } }));
  events.dispatchStorage(PRIVATE_LOG_KEY, storage);
  assert.deepEqual(feed, [{ date: '2026-12-19', on: true, at: T1, origin: 'storage' }]);
  assert.deepEqual(log.list(), ['2026-12-19']);

  // Outra chave não interessa; de outro armazenamento (sessionStorage), também não.
  events.dispatchStorage('diet-entries', storage);
  events.dispatchStorage(PRIVATE_LOG_KEY, memoryStorage());
  assert.equal(feed.length, 1);

  // localStorage.clear() em outra aba chega com a chave null: o dia some da lista.
  storage.removeItem(PRIVATE_LOG_KEY);
  events.dispatchStorage(null, storage);
  assert.deepEqual(feed[1], { date: '2026-12-19', on: false, at: T1, origin: 'storage' });
  assert.deepEqual(log.list(), []);

  // Depois de cancelar, a janela não é mais ouvida.
  unsubscribe();
  storage.setItem(PRIVATE_LOG_KEY, JSON.stringify({ v: 2, days: { '2026-12-18': on(T1) } }));
  events.dispatchStorage(PRIVATE_LOG_KEY, storage);
  assert.equal(feed.length, 2);
});

test('duas abas marcando dias diferentes não se atropelam', () => {
  const storage = memoryStorage();
  const tabA = createPrivateLog({ storage, events: null, now: fakeClock() });
  const tabB = createPrivateLog({ storage, events: null, now: fakeClock('2026-12-22T13:00:00.000Z') });
  const feedA = [];
  tabA.subscribe((change) => feedA.push(change));
  assert.deepEqual(tabA.list(), []);
  assert.deepEqual(tabB.list(), []);
  // Sem o evento "storage" (ainda não chegou): cada gravação parte do que está guardado.
  tabA.set('2026-12-20', true, TODAY);
  tabB.set('2026-12-21', true, TODAY);
  assert.deepEqual(Object.keys(stored(storage).days), ['2026-12-20', '2026-12-21']);
  tabA.set('2026-12-19', true, TODAY);
  assert.deepEqual(Object.keys(stored(storage).days), ['2026-12-19', '2026-12-20', '2026-12-21']);
  // A aba A fica sabendo do dia da aba B como vindo de fora, e do seu como local.
  assert.deepEqual(
    feedA.map((change) => [change.date, change.origin]),
    [
      ['2026-12-20', 'local'],
      ['2026-12-21', 'storage'],
      ['2026-12-19', 'local'],
    ],
  );
});
