import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createEntryStore } from './storage.js';

const BASE = 'https://fake.firebaseio.test';
const PREFIX = `${BASE}/users/eu/entries`;

// Firebase falso em memória, com interruptor de conexão. Com `hold`, as gravações ficam
// paradas até release() (simula uma requisição em andamento); o sinal de tempo limite é respeitado.
function fakeFirebase(initial = {}) {
  const db = { ...initial };
  const calls = [];
  const held = [];
  const fake = {
    db,
    calls,
    online: true,
    hold: false,
    holdGets: false,
    fail: {}, // id → status com que o servidor recusa gravações daquele registro
    release: () => held.splice(0).forEach((resume) => resume()),
    async fetch(url, { method = 'GET', body, signal } = {}) {
      calls.push(`${method} ${url.replace(BASE, '')}`);
      // O GET lê o banco quando chega ao servidor; com holdGets, a resposta demora a voltar.
      const snapshot = { ...db };
      if (fake.holdGets && method === 'GET') await new Promise((resolve) => held.push(resolve));
      if (fake.hold && method !== 'GET') {
        // O timer só mantém o processo vivo enquanto a requisição está parada
        // (o AbortSignal.timeout do Node não segura o laço de eventos sozinho).
        const keepAlive = setTimeout(() => {}, 60_000);
        await new Promise((resolve, reject) => {
          held.push(resolve);
          signal?.addEventListener('abort', () => reject(signal.reason));
        }).finally(() => clearTimeout(keepAlive));
      }
      if (!fake.online) throw new TypeError('Failed to fetch');
      const ok = (data) => ({ ok: true, status: 200, json: async () => data });
      const failure = method !== 'GET' && fake.fail[decodeURIComponent(url.slice(PREFIX.length + 1, -5))];
      if (failure) return { ok: false, status: failure, json: async () => ({ error: 'Permission denied' }) };
      if (url === `${PREFIX}.json`) return ok(Object.keys(snapshot).length ? snapshot : null);
      const id = decodeURIComponent(url.slice(PREFIX.length + 1, -'.json'.length));
      if (method === 'PUT') db[id] = JSON.parse(body);
      if (method === 'DELETE') delete db[id];
      return ok(null);
    },
  };
  return fake;
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
}

const entry = (id, date, fields = {}) => ({ id, date, diet: true, ...fields });
const pendingIn = (storage) => JSON.parse(storage.getItem('diet-pending') ?? '{}');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let firebase;
let storage;
let store;

beforeEach(() => {
  firebase = fakeFirebase({ a: entry('a', '2026-01-02'), b: entry('b', '2026-01-01') });
  storage = memoryStorage();
  store = createEntryStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch });
});

test('load baixa e ordena os registros por data', async () => {
  const { entries, status } = await store.load();
  assert.deepEqual(
    entries.map((e) => e.id),
    ['b', 'a'],
  );
  assert.equal(status, 'synced');
});

test('save grava só o registro alterado, sem regravar a coleção', async () => {
  await store.load();
  await store.save(entry('c', '2026-01-03'));
  assert.deepEqual(firebase.calls.slice(-1), ['PUT /users/eu/entries/c.json']);
  assert.deepEqual(Object.keys(firebase.db).sort(), ['a', 'b', 'c']);
});

test('registros criados em outro aparelho não são apagados por uma cópia antiga', async () => {
  await store.load();
  firebase.db.outro = entry('outro', '2026-01-05'); // criado em outro aparelho
  await store.save(entry('c', '2026-01-03'));
  await store.remove('a');
  assert.deepEqual(Object.keys(firebase.db).sort(), ['b', 'c', 'outro']);
});

test('sem conexão, alterações ficam na fila e são enviadas depois', async () => {
  await store.load();
  firebase.online = false;

  const saved = await store.save(entry('c', '2026-01-03'));
  assert.equal(saved.synced, false);
  assert.equal(saved.status, 'pending');
  await store.remove('a');
  assert.equal(store.pendingCount(), 2);

  // Recarregar offline mantém as alterações locais.
  const offline = await store.load();
  assert.equal(offline.status, 'offline');
  assert.deepEqual(
    offline.entries.map((e) => e.id),
    ['b', 'c'],
  );

  // Uma nova sessão (página recarregada) com a conexão de volta envia a fila.
  firebase.online = true;
  const reopened = createEntryStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch });
  const online = await reopened.load();
  assert.equal(online.status, 'synced');
  assert.equal(reopened.pendingCount(), 0);
  assert.deepEqual(Object.keys(firebase.db).sort(), ['b', 'c']);
  assert.deepEqual(
    online.entries.map((e) => e.id),
    ['b', 'c'],
  );
});

test('gravação bem-sucedida descarta operação antiga do mesmo registro na fila', async () => {
  await store.load();
  firebase.online = false;
  await store.save(entry('a', '2026-01-02', { diet: false }));
  firebase.online = true;
  await store.save(entry('a', '2026-01-02', { diet: true, cheatMeal: true }));
  assert.equal(store.pendingCount(), 0);
  assert.equal(firebase.db.a.cheatMeal, true);
});

test('usa a chave do Firebase como id e ignora nós inválidos', async () => {
  firebase.db.semId = { date: '2026-01-04', diet: true };
  firebase.db.lixo = 'texto solto';
  const { entries } = await store.load();
  assert.deepEqual(
    entries.map((e) => e.id),
    ['b', 'a', 'semId'],
  );
});

test('banco vazio retorna lista vazia', async () => {
  const empty = createEntryStore({
    baseUrl: BASE,
    userId: 'eu',
    storage: memoryStorage(),
    fetchImpl: fakeFirebase().fetch,
  });
  const { entries, status } = await empty.load();
  assert.deepEqual(entries, []);
  assert.equal(status, 'synced');
});

test('a alteração entra na fila antes do envio e sobrevive a uma recarga no meio do PUT', async () => {
  await store.load();
  firebase.hold = true;
  store.save(entry('c', '2026-01-03', { diet: false })); // o envio nunca termina nesta "aba"
  assert.deepEqual(pendingIn(storage).c.entry, entry('c', '2026-01-03', { diet: false }));
  assert.equal(store.pendingCount(), 1);

  // A página recarrega com o PUT em andamento: uma nova sessão envia a fila.
  const reopened = createEntryStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch });
  firebase.hold = false;
  const { status, entries } = await reopened.load();
  assert.equal(status, 'synced');
  assert.equal(firebase.db.c.diet, false);
  assert.ok(entries.some((e) => e.id === 'c'));
  assert.equal(reopened.pendingCount(), 0);
  firebase.release();
});

test('envio sem resposta estoura o tempo limite e continua na fila', async () => {
  const slow = createEntryStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch, timeoutMs: 20 });
  await slow.load();
  firebase.hold = true;
  const result = await slow.save(entry('c', '2026-01-03'));
  assert.equal(result.synced, false);
  assert.equal(result.status, 'pending');
  assert.equal(slow.pendingCount(), 1);
  assert.equal(firebase.db.c, undefined);
});

test('sucesso só tira da fila a versão enviada; envios do mesmo registro saem em ordem', async () => {
  await store.load();
  firebase.hold = true;
  const first = store.save(entry('a', '2026-01-02', { diet: false }));
  const second = store.save(entry('a', '2026-01-02', { diet: false, cheatMeal: true }));
  await tick();
  // Um envio por vez: o segundo PUT espera o primeiro terminar.
  assert.deepEqual(firebase.calls.slice(-1), ['PUT /users/eu/entries/a.json']);
  assert.equal(firebase.calls.filter((c) => c.startsWith('PUT')).length, 1);
  firebase.hold = false;
  firebase.release();
  assert.equal((await first).synced, true);
  assert.equal((await second).synced, true);
  assert.equal(firebase.db.a.cheatMeal, true);
  assert.equal(store.pendingCount(), 0);
});

test('desfazer logo depois de excluir: o PUT só sai depois do DELETE', async () => {
  await store.load();
  firebase.hold = true;
  const removal = store.remove('a');
  await tick(); // o DELETE já saiu e está em andamento quando a pessoa toca em "Desfazer"
  const restore = store.save(entry('a', '2026-01-02'));
  assert.equal(pendingIn(storage).a.type, 'upsert'); // a restauração substitui a exclusão na fila
  await tick();
  assert.deepEqual(firebase.calls.slice(-1), ['DELETE /users/eu/entries/a.json']);
  firebase.hold = false;
  firebase.release();
  await Promise.all([removal, restore]);
  assert.deepEqual(
    firebase.calls.filter((c) => !c.startsWith('GET')),
    ['DELETE /users/eu/entries/a.json', 'PUT /users/eu/entries/a.json'],
  );
  assert.deepEqual(firebase.db.a, entry('a', '2026-01-02'));
});

test('importação põe tudo na fila antes do primeiro envio e, sem conexão, para no primeiro erro', async () => {
  await store.load();
  const incoming = [entry('x', '2026-02-01'), entry('y', '2026-02-02'), entry('z', '2026-02-03')];
  let queuedAtFirstSend = null;
  const original = firebase.fetch;
  const fetchImpl = (url, options) => {
    if (options?.method === 'PUT' && !queuedAtFirstSend) queuedAtFirstSend = Object.keys(pendingIn(storage)).sort();
    return original(url, options);
  };
  const importer = createEntryStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl });
  await importer.load();
  firebase.online = false;
  const progress = [];
  const result = await importer.saveMany(incoming, (done) => progress.push(done));
  assert.deepEqual(queuedAtFirstSend, ['x', 'y', 'z']);
  assert.equal(firebase.calls.filter((c) => c.startsWith('PUT')).length, 1);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.deepEqual(result, { entries: result.entries, synced: false, rejected: [], unsynced: 3, status: 'pending' });
  assert.deepEqual(
    result.entries.map((e) => e.id),
    ['b', 'a', 'x', 'y', 'z'],
  );

  firebase.online = true;
  await importer.load();
  assert.deepEqual(Object.keys(firebase.db).sort(), ['a', 'b', 'x', 'y', 'z']);
  assert.equal(importer.pendingCount(), 0);
});

test('dados malformados da nuvem e da cópia local chegam normalizados, sem gravar nada', async () => {
  firebase.db.ruim = { date: '2026-01-04', diet: 'sim', note: 42, weight: 'abc', cheatMealDesc: {} };
  firebase.db.outro = { date: '2026-01-05', note: { texto: 'x' }, exerciseMinutes: '30', weight: 81.5 };
  firebase.db.semData = { date: '2026-02-30', diet: true };
  const { entries } = await store.load();
  const byId = Object.fromEntries(entries.map((e) => [e.id, e]));
  assert.deepEqual(Object.keys(byId).sort(), ['a', 'b', 'outro', 'ruim']);
  assert.deepEqual(byId.ruim, { id: 'ruim', date: '2026-01-04', diet: true });
  assert.deepEqual(byId.outro, { id: 'outro', date: '2026-01-05', exerciseMinutes: 30, weight: 81.5 });
  assert.deepEqual(
    firebase.calls.filter((c) => !c.startsWith('GET')),
    [],
  );
  assert.equal(firebase.db.ruim.note, 42); // a nuvem só muda quando o registro é salvo de novo

  // Cópia local antiga (de outra versão) corrompida, aberta sem conexão.
  storage.setItem('diet-entries', JSON.stringify([{ id: 'x', date: '2026-01-06', note: [] }, 'lixo', null]));
  firebase.online = false;
  const offline = createEntryStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch });
  assert.deepEqual((await offline.load()).entries, [{ id: 'x', date: '2026-01-06' }]);
});

test('registros duplicados no mesmo dia: a lista mostra o mais recente e carregar não exclui nada', async () => {
  firebase.db['2026-01-02-velho'] = entry('2026-01-02-velho', '2026-01-02', { updatedAt: '2026-01-02T08:00:00.000Z' });
  firebase.db.a = entry('a', '2026-01-02', { diet: false, updatedAt: '2026-01-02T22:00:00.000Z' });
  const { entries } = await store.load();
  assert.deepEqual(
    entries.map((e) => e.id),
    ['b', 'a'],
  );
  assert.deepEqual(store.entries(), entries);
  assert.deepEqual(
    firebase.calls.filter((c) => !c.startsWith('GET')),
    [],
  );
  // A cópia local guarda tudo (inclusive a duplicata), para saber o que excluir ao salvar offline.
  assert.equal(JSON.parse(storage.getItem('diet-entries')).length, 3);
});

test('salvar um dia exclui as outras cópias daquela data', async () => {
  firebase.db['2026-01-02-velho'] = entry('2026-01-02-velho', '2026-01-02');
  await store.load();
  const result = await store.save(entry('a', '2026-01-02', { cheatMeal: true, updatedAt: '2026-01-03T00:00:00Z' }));
  assert.equal(result.synced, true);
  assert.deepEqual(firebase.calls.slice(-2), [
    'PUT /users/eu/entries/a.json',
    'DELETE /users/eu/entries/2026-01-02-velho.json',
  ]);
  assert.deepEqual(Object.keys(firebase.db).sort(), ['a', 'b']);
  assert.deepEqual(
    result.entries.map((e) => e.id),
    ['b', 'a'],
  );
});

test('sem conexão, salvar o dia também põe na fila a exclusão das cópias', async () => {
  firebase.db['2026-01-02-velho'] = entry('2026-01-02-velho', '2026-01-02');
  await store.load();
  firebase.online = false;
  await store.save(entry('2026-01-02', '2026-01-02', { diet: false }));
  assert.deepEqual(Object.keys(pendingIn(storage)).sort(), ['2026-01-02', '2026-01-02-velho', 'a']);
  firebase.online = true;
  await store.load();
  assert.deepEqual(Object.keys(firebase.db).sort(), ['2026-01-02', 'b']);
});

test('excluir um dia exclui todas as cópias dele', async () => {
  firebase.db['2026-01-02-velho'] = entry('2026-01-02-velho', '2026-01-02');
  await store.load();
  const result = await store.remove('a');
  assert.deepEqual(
    result.entries.map((e) => e.id),
    ['b'],
  );
  assert.deepEqual(Object.keys(firebase.db), ['b']);
});

test('save devolve a lista do fim do envio: uma exclusão feita no meio continua valendo', async () => {
  await store.load();
  firebase.hold = true;
  const saving = store.save(entry('c', '2026-01-03'));
  const removing = store.remove('b'); // enquanto o PUT de "c" está em andamento
  firebase.hold = false;
  firebase.release();
  const [saved] = await Promise.all([saving, removing]);
  assert.deepEqual(
    saved.entries.map((e) => e.id),
    ['a', 'c'],
  );
  assert.deepEqual(saved.entries, store.entries());
  assert.deepEqual(Object.keys(firebase.db).sort(), ['a', 'c']);
});

test('gravação concluída durante o GET do load não some da lista', async () => {
  await store.load();
  firebase.holdGets = true;
  const loading = store.load();
  await tick(); // o GET já leu o banco (sem o registro novo) e a resposta está a caminho
  const saved = await store.save(entry('c', '2026-01-03'));
  assert.equal(saved.synced, true);
  assert.equal(store.pendingCount(), 0); // já saiu da fila: só o contador de geração o protege
  firebase.release();
  const { entries } = await loading;
  assert.deepEqual(
    entries.map((e) => e.id),
    ['b', 'a', 'c'],
  );
  assert.deepEqual(store.entries(), entries);
});

test('exclusão concluída durante o GET do load não faz o registro voltar', async () => {
  await store.load();
  firebase.holdGets = true;
  const loading = store.load();
  await tick();
  await store.remove('a');
  firebase.release();
  assert.deepEqual(
    (await loading).entries.map((e) => e.id),
    ['b'],
  );
});

test('alteração local de antes do load não se sobrepõe a uma mudança mais nova da nuvem', async () => {
  await store.load();
  await store.save(entry('a', '2026-01-02', { diet: false }));
  firebase.db.a = entry('a', '2026-01-02', { diet: true, note: 'editado em outro aparelho' });
  const { entries } = await store.load();
  assert.equal(entries.find((e) => e.id === 'a').note, 'editado em outro aparelho');
});

test('o servidor recusa a gravação (4xx): sai da fila e volta como recusada', async () => {
  await store.load();
  firebase.fail.c = 400;
  const result = await store.save(entry('c', '2026-01-03'));
  assert.equal(result.synced, false);
  assert.deepEqual(result.rejected, [{ id: 'c', type: 'upsert', date: '2026-01-03', status: 400 }]);
  assert.equal(result.status, 'synced'); // nada ficou pendente
  assert.equal(store.pendingCount(), 0);

  firebase.fail.a = 401; // regras do banco recusando
  const removal = await store.remove('a');
  assert.deepEqual(removal.rejected, [{ id: 'a', type: 'delete', date: '2026-01-02', status: 401 }]);
  assert.equal(store.pendingCount(), 0);
});

test('erro 5xx, 408 e 429 ficam na fila para tentar de novo', async () => {
  await store.load();
  for (const [id, status] of [
    ['c', 500],
    ['d', 503],
    ['e', 408],
    ['f', 429],
  ]) {
    firebase.fail[id] = status;
    const result = await store.save(entry(id, `2026-01-1${id.charCodeAt(0) - 96}`));
    assert.equal(result.synced, false, id);
    assert.deepEqual(result.rejected, []);
    assert.equal(result.status, 'pending');
  }
  assert.equal(store.pendingCount(), 4);
});

test('na fila, um envio recusado não trava os seguintes; sem conexão, para', async () => {
  await store.load();
  firebase.online = false;
  await store.save(entry('c', '2026-01-03'));
  await store.remove('a');
  await store.save(entry('d', '2026-01-04'));
  assert.equal(store.pendingCount(), 3);

  firebase.online = true;
  firebase.fail.c = 400;
  const { rejected, status } = await store.load();
  assert.deepEqual(rejected, [{ id: 'c', type: 'upsert', date: '2026-01-03', status: 400 }]);
  assert.equal(status, 'synced');
  assert.deepEqual(Object.keys(firebase.db).sort(), ['b', 'd']);
  assert.equal(store.pendingCount(), 0);

  // Sem conexão a fila para no primeiro erro, e nada é descartado.
  firebase.online = false;
  await store.save(entry('e', '2026-01-05'));
  await store.save(entry('f', '2026-01-06'));
  const calls = firebase.calls.length;
  const offline = await store.load();
  assert.equal(offline.status, 'offline');
  assert.equal(firebase.calls.length - calls, 2); // um PUT e o GET
  assert.equal(store.pendingCount(), 2);
});

test('importação: registros recusados são informados e os outros seguem', async () => {
  await store.load();
  firebase.fail.y = 400;
  const result = await store.saveMany([entry('x', '2026-02-01'), entry('y', '2026-02-02'), entry('z', '2026-02-03')]);
  assert.deepEqual(
    result.rejected.map((r) => r.id),
    ['y'],
  );
  assert.equal(result.unsynced, 0);
  assert.deepEqual(Object.keys(firebase.db).sort(), ['a', 'b', 'x', 'z']);
});

// ---- Registros que somem da nuvem ----

const week = () =>
  Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [`2026-01-0${d}`, entry(`2026-01-0${d}`, `2026-01-0${d}`)]));
const opened = async (records) => {
  const firebase = fakeFirebase(records);
  const storage = memoryStorage();
  const reopen = () => createEntryStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch });
  await reopen().load();
  return { firebase, storage, reopen };
};
const wipe = (db) => Object.keys(db).forEach((id) => delete db[id]);

test('banco apagado: os registros continuam no aparelho e voltam para a nuvem com restoreHeld', async () => {
  const { firebase, reopen } = await opened(week());
  wipe(firebase.db);
  const s = reopen();
  assert.equal((await s.load()).entries.length, 7);
  assert.equal(s.heldCount(), 7);
  assert.deepEqual(firebase.db, {}, 'nada é enviado sem a pessoa pedir');

  // Um registro novo depois disso não faz os retidos sumirem.
  await s.save(entry('2026-01-08', '2026-01-08'));
  const later = reopen();
  assert.equal((await later.load()).entries.length, 8);
  assert.equal(later.heldCount(), 7);

  assert.equal((await later.restoreHeld()).synced, true);
  assert.equal(later.heldCount(), 0);
  assert.equal(Object.keys(firebase.db).length, 8);
  assert.equal((await later.load()).entries.length, 8);
});

test('discardHeld aceita a exclusão feita na nuvem', async () => {
  const { firebase, reopen } = await opened(week());
  wipe(firebase.db);
  const s = reopen();
  await s.load();
  assert.deepEqual(s.discardHeld(), []);
  assert.equal(s.heldCount(), 0);
  assert.deepEqual((await reopen().load()).entries, []);
});

test('a maior parte sumiu: retém; poucas exclusões em outro aparelho valem na hora', async () => {
  const most = await opened(week());
  for (const day of [1, 2, 3, 4, 5]) delete most.firebase.db[`2026-01-0${day}`];
  const a = most.reopen();
  assert.equal((await a.load()).entries.length, 7);
  assert.equal(a.heldCount(), 5);

  const few = await opened(week());
  for (const day of [1, 2, 3]) delete few.firebase.db[`2026-01-0${day}`];
  const b = few.reopen();
  assert.equal((await b.load()).entries.length, 4);
  assert.equal(b.heldCount(), 0);
});

test('registro retido: excluir ou salvar o tira da espera, e a volta dele na nuvem também', async () => {
  const { firebase, reopen } = await opened(week());
  wipe(firebase.db);
  const s = reopen();
  await s.load();
  await s.remove('2026-01-01');
  await s.save(entry('2026-01-02', '2026-01-02', { diet: false }));
  assert.equal(s.heldCount(), 5);
  firebase.db['2026-01-03'] = entry('2026-01-03', '2026-01-03', { notes: 'da nuvem' });
  const { entries } = await s.load();
  assert.equal(s.heldCount(), 4);
  assert.equal(entries.length, 6);
  assert.equal(entries.find((e) => e.id === '2026-01-03').notes, 'da nuvem');
});

test('excluir aqui o último registro não retém nada', async () => {
  const { reopen } = await opened({ x: entry('x', '2026-01-06') });
  const s = reopen();
  await s.load();
  await s.remove('x');
  assert.deepEqual((await s.load()).entries, []);
  assert.equal(s.heldCount(), 0);
});

test('primeiro registro salvo durante o load não parece perdido na nuvem', async () => {
  const firebase = fakeFirebase();
  const s = createEntryStore({ baseUrl: BASE, userId: 'eu', storage: memoryStorage(), fetchImpl: firebase.fetch });
  firebase.holdGets = true;
  const loading = s.load();
  await tick();
  await s.save(entry('2026-01-06', '2026-01-06')); // confirmado antes de a leitura (vazia) voltar
  firebase.release();
  assert.equal((await loading).entries.length, 1);
  assert.equal(s.heldCount(), 0);
});
