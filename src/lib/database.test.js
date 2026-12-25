// Cliente do banco (lib/database.js) e, com o login ligado, o comportamento dos três stores:
// toda requisição leva o token, um token recusado é renovado uma vez e um 401/403 que continua
// nunca tira uma alteração da fila.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { AuthError, createAuth } from './auth.js';
import { AccessDeniedError, buildRules, createDatabase, isAccessDenied } from './database.js';
import { createHeartStore } from './heart.js';
import { HttpError, isRetryable } from './http.js';
import { createSettingsStore } from './settings.js';
import { createStepsStore } from './steps.js';
import { createEntryStore } from './storage.js';

const BASE = 'https://fake.firebaseio.test';
const ROOT = '/users/eu';

// Firebase falso com regras: aceita qualquer token, ou só os de `valid` quando definido; sem
// token, só se estiver aberto.
function fakeFirebase(initial = {}) {
  const fake = {
    db: structuredClone(initial), // o nó /users/eu
    calls: [], // 'PUT /users/eu/entries/a.json [tok-1]'
    online: true,
    open: false, // aceita requisições sem token?
    valid: null, // Set com os únicos tokens aceitos (vazio: as regras não liberam ninguém)
    readOnly: false, // as regras liberam só a leitura
    denyStatus: 401,
    badRequest: null, // trecho do caminho cujas gravações o servidor recusa com 400
    async fetch(url, { method = 'GET', body, signal } = {}) {
      const { pathname, searchParams } = new URL(url);
      const token = searchParams.get('auth');
      fake.calls.push(`${method} ${pathname}${token ? ` [${token}]` : ''}`);
      assert.ok(signal instanceof AbortSignal);
      if (!fake.online) throw new TypeError('Failed to fetch');
      const reply = (status, data) => ({ ok: status < 400, status, json: async () => data });
      const allowed = token ? (fake.valid?.has(token) ?? true) : fake.open;
      if (!allowed || (fake.readOnly && method !== 'GET'))
        return reply(fake.denyStatus, { error: 'Permission denied' });
      if (fake.badRequest && method !== 'GET' && pathname.includes(fake.badRequest)) return reply(400, { error: 'x' });

      assert.ok(pathname.startsWith(ROOT) && pathname.endsWith('.json'), pathname);
      const parts = pathname.slice(ROOT.length, -'.json'.length).split('/').filter(Boolean).map(decodeURIComponent);
      if (parts.length === 0) {
        const keys = Object.fromEntries(Object.keys(fake.db).map((key) => [key, true]));
        return reply(200, searchParams.get('shallow') === 'true' ? keys : fake.db);
      }
      let node = fake.db;
      for (const part of parts.slice(0, -1)) node = node[part] ??= {};
      const key = parts.at(-1);
      if (method === 'GET') return reply(200, node[key] ?? null);
      if (method === 'PUT') node[key] = JSON.parse(body);
      if (method === 'PATCH') {
        node[key] ??= {};
        for (const [path, value] of Object.entries(JSON.parse(body))) {
          const steps = path.split('/');
          let target = node[key];
          for (const step of steps.slice(0, -1)) target = target[step] ??= {};
          target[steps.at(-1)] = value;
        }
      }
      if (method === 'DELETE') delete node[key];
      return reply(200, null);
    },
  };
  return fake;
}

// Login falso: tokens numerados ('tok-1', 'tok-2'…); um token recusado (staleToken) leva ao próximo.
function fakeAuth() {
  const listeners = new Set();
  const auth = {
    enabled: true,
    current: 1,
    refreshes: 0,
    error: null, // erro que getIdToken lança (sem conexão para renovar, sessão encerrada…)
    uid: 'uid-1',
    user: () => (auth.uid ? { uid: auth.uid, email: 'eu@exemplo.com' } : null),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    switchUser(uid) {
      auth.uid = uid;
      for (const listener of listeners) listener({ user: auth.user(), notice: null });
    },
    async getIdToken({ staleToken } = {}) {
      if (auth.error) throw auth.error;
      if (staleToken === `tok-${auth.current}`) {
        auth.current++;
        auth.refreshes++;
      }
      return `tok-${auth.current}`;
    },
  };
  return auth;
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const entry = (id, date, fields = {}) => ({ id, date, diet: true, ...fields });

let firebase;
let auth;
let storage;

beforeEach(() => {
  firebase = fakeFirebase({ entries: { a: entry('a', '2026-01-02') } });
  auth = fakeAuth();
  storage = memoryStorage();
});

const database = (options = {}) =>
  createDatabase({ baseUrl: BASE, userId: 'eu', fetchImpl: firebase.fetch, ...options });
const withLogin = () => ({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch, auth });

// ---- Cliente do banco ----------------------------------------------------------------------

test('login desligado: os endereços saem como sempre, sem token, e um 401 é uma recusa comum', async () => {
  firebase.open = true;
  const db = database();
  assert.equal(db.loginOn, false);
  assert.deepEqual(await db.request(['entries', 'a'], { json: true }), entry('a', '2026-01-02'));
  await db.request(['entries', 'com espaço/e barra'], { method: 'PUT', body: '{"date":"2026-01-03"}' });
  await db.request(['settings'], { method: 'PATCH', body: '{"stepGoal":9000}' });
  assert.deepEqual(firebase.calls, [
    'GET /users/eu/entries/a.json',
    'PUT /users/eu/entries/com%20espa%C3%A7o%2Fe%20barra.json',
    'PATCH /users/eu/settings.json',
  ]);

  firebase.open = false;
  await assert.rejects(db.request(['entries']), (error) => {
    assert.ok(error instanceof HttpError && error.status === 401);
    assert.equal(isAccessDenied(error), false);
    assert.equal(isRetryable(error), false); // como antes: recusado, sai da fila
    return true;
  });
  assert.equal(db.accessDenied(), false);
  // Um login desligado passado adiante (auth.enabled falso) dá no mesmo.
  assert.equal(database({ auth: { enabled: false } }).loginOn, false);
});

test('o id do usuário é codificado no endereço', async () => {
  firebase.open = true;
  const calls = [];
  const db = createDatabase({
    baseUrl: BASE,
    userId: 'ana lima',
    fetchImpl: async (url) => {
      calls.push(url);
      return { ok: true, status: 200, json: async () => null };
    },
  });
  await db.request(['steps', '2026-01-02']);
  await db.checkOpen();
  assert.deepEqual(calls, [
    `${BASE}/users/ana%20lima/steps/2026-01-02.json`,
    `${BASE}/users/ana%20lima.json?shallow=true`,
  ]);
});

test('login ligado: toda requisição leva o token em ?auth=', async () => {
  auth.getIdToken = async () => 'tok/1+a b';
  const urls = [];
  const db = database({
    auth,
    fetchImpl: (url, options) => {
      urls.push(url);
      return firebase.fetch(url, options);
    },
  });
  assert.equal(db.loginOn, true);
  await db.request(['entries'], { json: true });
  await db.request(['entries', 'b'], { method: 'PUT', body: '{"date":"2026-01-03"}' });
  assert.deepEqual(urls, [
    `${BASE}/users/eu/entries.json?auth=tok%2F1%2Ba+b`,
    `${BASE}/users/eu/entries/b.json?auth=tok%2F1%2Ba+b`,
  ]);
  assert.equal(db.accessDenied(), false);
});

test('token recusado: renova uma vez e tenta de novo, sem ninguém perceber', async () => {
  firebase.valid = new Set(['tok-2']); // o tok-1 foi invalidado antes do prazo
  const db = database({ auth });
  const changes = [];
  db.onAccessChange((denied) => changes.push(denied));

  assert.deepEqual(await db.request(['entries', 'a'], { json: true }), entry('a', '2026-01-02'));
  assert.deepEqual(firebase.calls, ['GET /users/eu/entries/a.json [tok-1]', 'GET /users/eu/entries/a.json [tok-2]']);
  assert.equal(auth.refreshes, 1);
  assert.equal(db.accessDenied(), false);
  assert.deepEqual(changes, []);
});

test('401 ou 403 que continua depois da renovação: AccessDeniedError, que as filas tratam como "tentar depois"', async () => {
  for (const status of [401, 403]) {
    firebase = fakeFirebase();
    firebase.valid = new Set();
    firebase.denyStatus = status;
    auth = fakeAuth();
    const db = database({ auth });
    const changes = [];
    const stop = db.onAccessChange((denied) => changes.push(denied));

    await assert.rejects(db.request(['entries', 'a'], { method: 'PUT', body: '{}' }), (error) => {
      assert.ok(error instanceof AccessDeniedError);
      assert.equal(error.status, status);
      assert.ok(isAccessDenied(error));
      assert.ok(isRetryable(error));
      return true;
    });
    assert.equal(firebase.calls.length, 2); // a original e uma única nova tentativa
    assert.equal(auth.refreshes, 1);
    assert.equal(db.accessDenied(), true);

    // O banco volta a aceitar: o estado se desfaz na primeira gravação que passa.
    firebase.valid = null;
    await db.request(['entries', 'a'], { method: 'PUT', body: '{}' });
    assert.equal(db.accessDenied(), false);
    assert.deepEqual(changes, [true, false]);

    stop();
    firebase.valid = new Set();
    await assert.rejects(db.request(['entries']), isAccessDenied);
    assert.deepEqual(changes, [true, false]); // quem cancelou não é mais avisado
  }
});

test('ler com sucesso não desfaz a recusa das gravações', async () => {
  firebase.readOnly = true;
  const db = database({ auth });
  await assert.rejects(db.request(['entries', 'a'], { method: 'DELETE' }), isAccessDenied);
  assert.equal(db.accessDenied(), true);
  await db.request(['entries'], { json: true });
  assert.equal(db.accessDenied(), true);
  firebase.readOnly = false;
  await db.request(['entries', 'a'], { method: 'DELETE' });
  assert.equal(db.accessDenied(), false);
});

test('outros erros passam direto: 400 é recusa dos dados, 5xx e falta de conexão valem nova tentativa', async () => {
  const db = database({ auth });
  firebase.badRequest = '/entries/';
  await assert.rejects(db.request(['entries', 'a'], { method: 'PUT', body: '{}' }), (error) => {
    assert.ok(error instanceof HttpError && error.status === 400);
    assert.equal(isRetryable(error), false);
    return true;
  });
  firebase.online = false;
  await assert.rejects(db.request(['entries']), (error) => error instanceof TypeError && isRetryable(error));
  assert.equal(auth.refreshes, 0);
  assert.equal(db.accessDenied(), false);
});

test('um 400 que fala do token vale como acesso negado, e não como recusa dos dados', async () => {
  // Resposta de verdade (Response), como a do navegador: o corpo é lido de uma cópia.
  const calls = [];
  const refused = { error: 'Could not parse auth token.' };
  let reply = refused;
  const fetchImpl = async (url, { method = 'GET' } = {}) => {
    calls.push(`${method} ${new URL(url).searchParams.get('auth')}`);
    return new Response(JSON.stringify(reply), { status: 400 });
  };
  const db = createDatabase({ baseUrl: BASE, userId: 'eu', auth, fetchImpl });
  await assert.rejects(db.request(['entries', 'a'], { method: 'PUT', body: '{}' }), (error) => {
    assert.ok(isAccessDenied(error) && isRetryable(error));
    return true;
  });
  assert.deepEqual(calls, ['PUT tok-1', 'PUT tok-2']); // renovou o token e tentou de novo
  assert.equal(db.accessDenied(), true);

  // Um 400 comum (dados inválidos) continua sendo recusa, sem renovar o token.
  reply = { error: "Invalid data; couldn't parse JSON object" };
  await assert.rejects(
    db.request(['entries', 'a'], { method: 'PUT', body: '{' }),
    (error) => error instanceof HttpError && error.status === 400,
  );
  assert.equal(auth.refreshes, 1);

  // Com o login desligado, nada disso se aplica: o 400 chega como veio.
  reply = refused;
  const plain = createDatabase({ baseUrl: BASE, userId: 'eu', fetchImpl });
  await assert.rejects(plain.request(['entries']), (error) => error instanceof HttpError && error.status === 400);
});

test('sem token (offline para renovar, ou sem sessão) nada é enviado e o erro vale nova tentativa', async () => {
  const db = database({ auth });
  for (const code of ['NETWORK', 'SIGNED_OUT']) {
    auth.error = new AuthError(code, 'mensagem');
    await assert.rejects(db.request(['entries', 'a'], { method: 'PUT', body: '{}' }), (error) => {
      assert.equal(error.code, code);
      assert.ok(isRetryable(error));
      assert.equal(isAccessDenied(error), false);
      return true;
    });
  }
  assert.deepEqual(firebase.calls, []);
  assert.equal(db.accessDenied(), false);
});

test('a sessão encerrada no meio da nova tentativa não vira "acesso negado"', async () => {
  firebase.valid = new Set();
  const db = database({ auth });
  const getIdToken = auth.getIdToken;
  auth.getIdToken = async (options = {}) => {
    if (options.staleToken) throw new AuthError('SIGNED_OUT', 'Sua sessão expirou.');
    return getIdToken(options);
  };
  await assert.rejects(db.request(['entries']), (error) => error.code === 'SIGNED_OUT' && isRetryable(error));
  assert.equal(firebase.calls.length, 1);
  assert.equal(db.accessDenied(), false);
});

test('trocar de conta zera o estado de acesso negado', async () => {
  firebase.valid = new Set();
  const db = database({ auth });
  const changes = [];
  db.onAccessChange((denied) => changes.push(denied));
  await assert.rejects(db.request(['entries']), isAccessDenied);
  assert.equal(db.accessDenied(), true);

  auth.switchUser('uid-1'); // mesma conta (ex.: refresh token trocado): nada muda
  assert.equal(db.accessDenied(), true);
  auth.switchUser(null); // saiu
  assert.equal(db.accessDenied(), false);
  assert.deepEqual(changes, [true, false]);
});

test('com o login de verdade: o banco recusa o token, o app renova e a requisição passa', async () => {
  let issued = 1;
  const tokenServer = async (_url, { body }) => {
    assert.equal(new URLSearchParams(body).get('refresh_token'), 'refresh-1');
    return { ok: true, status: 200, json: async () => ({ id_token: `tok-${++issued}`, expires_in: '3600' }) };
  };
  const session = memoryStorage();
  session.setItem('diet-auth', JSON.stringify({ uid: 'uid-1', email: 'eu@exemplo.com', refreshToken: 'refresh-1' }));
  const real = createAuth({
    apiKey: 'k',
    tokenUrl: 'https://token.test',
    storage: session,
    fetchImpl: tokenServer,
    events: null,
  });
  firebase.valid = new Set(['tok-2', 'tok-3']);
  const db = database({ auth: real });

  await db.request(['entries']); // primeiro uso: renova e já sai com o tok-2
  firebase.valid.delete('tok-2'); // o banco invalida o token antes do prazo
  await db.request(['entries']);
  assert.deepEqual(firebase.calls, [
    'GET /users/eu/entries.json [tok-2]',
    'GET /users/eu/entries.json [tok-2]',
    'GET /users/eu/entries.json [tok-3]',
  ]);
  assert.equal(db.accessDenied(), false);
});

test('checkOpen: um GET sem token e sem dados diz se o banco está aberto, trancado ou fora de alcance', async () => {
  const db = database({ auth });
  const sent = [];
  const probe = createDatabase({
    baseUrl: BASE,
    userId: 'eu',
    auth,
    fetchImpl: (url, options) => {
      sent.push({ url, method: options.method ?? 'GET', body: options.body });
      return firebase.fetch(url, options);
    },
  });

  firebase.open = true;
  assert.equal(await probe.checkOpen(), 'open');
  firebase.open = false;
  assert.equal(await probe.checkOpen(), 'locked');
  firebase.denyStatus = 403;
  assert.equal(await probe.checkOpen(), 'locked');
  firebase.online = false;
  assert.equal(await probe.checkOpen(), 'unknown');
  for (const request of sent) {
    assert.deepEqual(request, { url: `${BASE}/users/eu.json?shallow=true`, method: 'GET', body: undefined });
  }
  // Um erro que não é de permissão (5xx) também é "não sei".
  const broken = database({ fetchImpl: async () => ({ ok: false, status: 503 }) });
  assert.equal(await broken.checkOpen(), 'unknown');
  // A sondagem não pede token nem mexe no estado de acesso.
  assert.equal(auth.refreshes, 0);
  assert.equal(db.accessDenied(), false);
  assert.equal(probe.accessDenied(), false);
});

test('buildRules libera o nó do usuário só para o UID da conta', () => {
  assert.equal(
    buildRules('eduardoaffonso', 'AbC123xyz'),
    `{
  "rules": {
    ".read": false,
    ".write": false,
    "users": {
      "eduardoaffonso": {
        ".read": "auth != null && auth.uid === 'AbC123xyz'",
        ".write": "auth != null && auth.uid === 'AbC123xyz'"
      }
    }
  }
}`,
  );
  // Aspas no id ou no UID não quebram o JSON nem a expressão da regra.
  const odd = JSON.parse(buildRules('ana "a"', "o'brien")).rules.users['ana "a"'];
  assert.equal(odd['.read'], "auth != null && auth.uid === 'o\\'brien'");
});

// ---- Registros (storage.js) com o login ligado ------------------------------------------------

const pendingEntries = () => JSON.parse(storage.getItem('diet-pending') ?? '{}');

test('registros: gravar, excluir e carregar levam o token', async () => {
  const store = createEntryStore(withLogin());
  await store.load();
  await store.save(entry('b', '2026-01-03'));
  await store.remove('a');
  assert.deepEqual(firebase.calls, [
    'GET /users/eu/entries.json [tok-1]',
    'PUT /users/eu/entries/b.json [tok-1]',
    'DELETE /users/eu/entries/a.json [tok-1]',
  ]);
  assert.deepEqual(Object.keys(firebase.db.entries), ['b']);
});

test('registros: token vencido no meio do uso é renovado e a gravação chega', async () => {
  const store = createEntryStore(withLogin());
  await store.load();
  firebase.valid = new Set(['tok-2']);
  const result = await store.save(entry('b', '2026-01-03'));
  assert.equal(result.synced, true);
  assert.equal(result.denied, undefined);
  assert.equal(store.pendingCount(), 0);
  assert.equal(firebase.db.entries.b.date, '2026-01-03');
  assert.equal(auth.refreshes, 1);
});

test('registros: um 401 que continua nunca tira a alteração da fila', async () => {
  const store = createEntryStore(withLogin());
  await store.load();
  firebase.valid = new Set(); // as regras não liberam esta conta

  const saved = await store.save(entry('b', '2026-01-03'));
  assert.deepEqual(
    { synced: saved.synced, rejected: saved.rejected, status: saved.status, denied: saved.denied },
    { synced: false, rejected: [], status: 'pending', denied: true },
  );
  const removed = await store.remove('a');
  assert.equal(removed.denied, true);
  assert.deepEqual(removed.rejected, []);
  assert.deepEqual(Object.keys(pendingEntries()).sort(), ['a', 'b']);
  assert.equal(store.pendingCount(), 2);

  // Sincronizar de novo com o acesso ainda negado: nada sai da fila, e a tela fica com a cópia local.
  const loaded = await store.load();
  assert.deepEqual(
    { status: loaded.status, rejected: loaded.rejected, denied: loaded.denied },
    { status: 'offline', rejected: [], denied: true },
  );
  assert.deepEqual(
    loaded.entries.map((e) => e.id),
    ['b'],
  );
  assert.equal(store.pendingCount(), 2);
  assert.deepEqual(Object.keys(firebase.db.entries), ['a']); // nada mudou na nuvem

  // Uma nova sessão do app (página recarregada), com as regras corrigidas, envia a fila.
  firebase.valid = null;
  const reopened = createEntryStore(withLogin());
  const synced = await reopened.load();
  assert.deepEqual({ status: synced.status, denied: synced.denied }, { status: 'synced', denied: undefined });
  assert.equal(reopened.pendingCount(), 0);
  assert.deepEqual(Object.keys(firebase.db.entries), ['b']);
});

test('registros: 403 e só leitura liberada também deixam a gravação na fila', async () => {
  firebase.readOnly = true;
  firebase.denyStatus = 403;
  const store = createEntryStore(withLogin());
  await store.load();
  const saved = await store.save(entry('b', '2026-01-03'));
  assert.equal(saved.denied, true);
  // A leitura funciona: a lista vem da nuvem com a alteração local por cima, e `denied` avisa da fila.
  const loaded = await store.load();
  assert.deepEqual({ status: loaded.status, denied: loaded.denied }, { status: 'pending', denied: true });
  assert.deepEqual(
    loaded.entries.map((e) => e.id),
    ['a', 'b'],
  );
  assert.equal(store.pendingCount(), 1);
});

test('registros: sem conseguir o token (offline ou sessão encerrada), a alteração fica na fila', async () => {
  const store = createEntryStore(withLogin());
  await store.load();
  for (const code of ['NETWORK', 'SIGNED_OUT']) {
    auth.error = new AuthError(code, 'mensagem');
    const saved = await store.save(entry(`dia-${code}`, code === 'NETWORK' ? '2026-01-03' : '2026-01-04'));
    assert.deepEqual(
      { synced: saved.synced, rejected: saved.rejected, denied: saved.denied },
      { synced: false, rejected: [], denied: undefined },
    );
  }
  assert.equal(store.pendingCount(), 2);
  assert.equal((await store.load()).status, 'offline');
  assert.equal(firebase.calls.length, 1); // só o primeiro load chegou ao banco

  auth.error = null;
  assert.equal((await store.load()).status, 'synced');
  assert.equal(store.pendingCount(), 0);
});

test('registros: com o login ligado, um 400 continua sendo recusa dos dados (sai da fila)', async () => {
  const store = createEntryStore(withLogin());
  await store.load();
  firebase.badRequest = '/entries/b';
  const saved = await store.save(entry('b', '2026-01-03'));
  assert.deepEqual(saved.rejected, [{ id: 'b', type: 'upsert', date: '2026-01-03', status: 400 }]);
  assert.equal(saved.denied, undefined);
  assert.equal(store.pendingCount(), 0);
});

test('registros: importação com o acesso negado para no primeiro envio e guarda tudo na fila', async () => {
  const store = createEntryStore(withLogin());
  await store.load();
  firebase.valid = new Set();
  const before = firebase.calls.length;
  const result = await store.saveMany([entry('b', '2026-01-03'), entry('c', '2026-01-04'), entry('d', '2026-01-05')]);
  assert.deepEqual(
    { synced: result.synced, rejected: result.rejected, unsynced: result.unsynced, denied: result.denied },
    { synced: false, rejected: [], unsynced: 3, denied: true },
  );
  assert.equal(firebase.calls.length - before, 2); // o primeiro envio e a nova tentativa dele
  assert.equal(store.pendingCount(), 3);
});

// ---- Ajustes (settings.js) com o login ligado -------------------------------------------------

const pendingSettings = () => JSON.parse(storage.getItem('diet-settings-pending') ?? '[]');

test('ajustes: carregar e gravar levam o token; token vencido é renovado', async () => {
  const store = createSettingsStore(withLogin());
  await store.load();
  firebase.valid = new Set(['tok-2']);
  assert.deepEqual(await store.save({ stepGoal: 9000 }).then(({ synced, denied }) => ({ synced, denied })), {
    synced: true,
    denied: undefined,
  });
  assert.deepEqual(firebase.calls, [
    'GET /users/eu/settings.json [tok-1]',
    'PATCH /users/eu/settings.json [tok-1]',
    'PATCH /users/eu/settings.json [tok-2]',
  ]);
  assert.equal(firebase.db.settings.stepGoal, 9000);
});

test('ajustes: um 401 que continua deixa os campos pendentes, sem "recusado"', async () => {
  const store = createSettingsStore(withLogin());
  await store.load();
  firebase.valid = new Set();

  const saved = await store.save({ stepGoal: 9000, cheatLimitPerWeek: 3 });
  assert.deepEqual(
    { synced: saved.synced, rejected: saved.rejected, denied: saved.denied },
    { synced: false, rejected: undefined, denied: true },
  );
  assert.deepEqual(pendingSettings().sort(), ['cheatLimitPerWeek', 'stepGoal']);
  assert.equal(store.pendingCount(), 1);
  assert.equal(store.get().stepGoal, 9000);

  // Sincronizar com o acesso ainda negado: o valor local e a pendência continuam.
  const loaded = await store.load();
  assert.deepEqual({ status: loaded.status, denied: loaded.denied }, { status: 'offline', denied: true });
  assert.equal(loaded.settings.stepGoal, 9000);
  assert.deepEqual(pendingSettings().sort(), ['cheatLimitPerWeek', 'stepGoal']);

  // Depois de recarregar a página, com as regras corrigidas, os campos sobem.
  firebase.valid = null;
  const reopened = createSettingsStore(withLogin());
  assert.equal(reopened.get().stepGoal, 9000);
  const synced = await reopened.load();
  assert.deepEqual({ status: synced.status, denied: synced.denied }, { status: 'synced', denied: undefined });
  assert.equal(reopened.pendingCount(), 0);
  assert.deepEqual(
    { stepGoal: firebase.db.settings.stepGoal, cheatLimitPerWeek: firebase.db.settings.cheatLimitPerWeek },
    { stepGoal: 9000, cheatLimitPerWeek: 3 },
  );
});

test('ajustes: leitura negada sem nada pendente também avisa', async () => {
  firebase.valid = new Set();
  const loaded = await createSettingsStore(withLogin()).load();
  assert.deepEqual({ status: loaded.status, denied: loaded.denied }, { status: 'offline', denied: true });
});

test('ajustes: sem conseguir o token, o campo fica pendente; um 400 ainda é recusa', async () => {
  const store = createSettingsStore(withLogin());
  await store.load();
  auth.error = new AuthError('NETWORK', 'Sem conexão.');
  const offline = await store.save({ stepGoal: 9500 });
  assert.deepEqual(
    { synced: offline.synced, rejected: offline.rejected, denied: offline.denied },
    { synced: false, rejected: undefined, denied: undefined },
  );
  assert.deepEqual(pendingSettings(), ['stepGoal']);

  auth.error = null;
  firebase.badRequest = '/settings';
  const refused = await store.save({ stepGoal: 10000 });
  assert.deepEqual({ synced: refused.synced, rejected: refused.rejected }, { synced: false, rejected: true });
  assert.deepEqual(pendingSettings(), []);
});

// ---- Passos (steps.js) com o login ligado ---------------------------------------------------

const unsentSteps = () => JSON.parse(storage.getItem('diet-steps-unsent') ?? '[]');
const stepsStore = () => createStepsStore({ ...withLogin(), now: () => new Date('2026-01-05T15:00:00.000Z') });

test('passos: carregar e gravar levam o token; token vencido é renovado', async () => {
  const store = stepsStore();
  await store.load();
  firebase.valid = new Set(['tok-2']);
  const result = await store.saveReadings({ '2026-01-05': 6200 });
  assert.deepEqual({ synced: result.synced, denied: result.denied }, { synced: true, denied: undefined });
  assert.deepEqual(firebase.calls, [
    'GET /users/eu/steps.json [tok-1]',
    'PUT /users/eu/steps/2026-01-05.json [tok-1]',
    'PUT /users/eu/steps/2026-01-05.json [tok-2]',
  ]);
  assert.equal(firebase.db.steps['2026-01-05'].count, 6200);
});

test('passos: um 401 que continua deixa os dias pendentes e para no primeiro', async () => {
  const store = stepsStore();
  await store.load();
  firebase.valid = new Set();
  const before = firebase.calls.length;

  const result = await store.saveReadings({ '2026-01-04': 5100, '2026-01-05': 6200 });
  assert.deepEqual(
    { synced: result.synced, rejected: result.rejected, denied: result.denied },
    { synced: false, rejected: 0, denied: true },
  );
  assert.equal(firebase.calls.length - before, 2); // o primeiro dia e a nova tentativa dele
  assert.deepEqual(unsentSteps().sort(), ['2026-01-04', '2026-01-05']);
  assert.equal(store.pendingCount(), 2);
  assert.equal(store.get()['2026-01-05'].count, 6200); // aparece na tela mesmo assim

  const loaded = await store.load();
  assert.deepEqual({ status: loaded.status, denied: loaded.denied }, { status: 'offline', denied: true });
  assert.equal(store.pendingCount(), 2);

  // Regras corrigidas: os dias sobem na próxima sincronização (também depois de recarregar).
  firebase.valid = null;
  const reopened = stepsStore();
  const synced = await reopened.load();
  assert.deepEqual({ status: synced.status, denied: synced.denied }, { status: 'synced', denied: undefined });
  assert.equal(reopened.pendingCount(), 0);
  assert.deepEqual(Object.keys(firebase.db.steps).sort(), ['2026-01-04', '2026-01-05']);
});

test('passos: só leitura liberada deixa o dia pendente e a lista vem da nuvem', async () => {
  firebase.db.steps = { '2026-01-03': { count: 4000, source: 'health-connect' } };
  firebase.readOnly = true;
  const store = stepsStore();
  await store.saveReadings({ '2026-01-05': 6200 });
  const loaded = await store.load();
  assert.deepEqual({ status: loaded.status, denied: loaded.denied }, { status: 'pending', denied: true });
  assert.deepEqual(Object.keys(loaded.days).sort(), ['2026-01-03', '2026-01-05']);
});

test('passos: sem conseguir o token, os dias ficam pendentes; um 400 ainda é recusa', async () => {
  const store = stepsStore();
  auth.error = new AuthError('SIGNED_OUT', 'Sua sessão expirou.');
  const offline = await store.saveReadings({ '2026-01-05': 6200 });
  assert.deepEqual(
    { synced: offline.synced, rejected: offline.rejected, denied: offline.denied },
    { synced: false, rejected: 0, denied: undefined },
  );
  assert.deepEqual(unsentSteps(), ['2026-01-05']);

  auth.error = null;
  firebase.badRequest = '/steps/';
  const refused = await store.saveReadings({ '2026-01-05': 6300 });
  assert.deepEqual({ synced: refused.synced, rejected: refused.rejected }, { synced: true, rejected: 1 });
  assert.deepEqual(unsentSteps(), []);
});

test('batimentos: levam o token, e um 401 que continua deixa o dia pendente', async () => {
  const store = createHeartStore({ ...withLogin(), now: () => new Date('2026-01-05T15:00:00.000Z') });
  await store.load();
  await store.saveReadings({ '2026-01-04': { avg: 72, min: 50, max: 140 } });
  assert.deepEqual(firebase.calls, ['GET /users/eu/heart.json [tok-1]', 'PUT /users/eu/heart/2026-01-04.json [tok-1]']);
  assert.equal(firebase.db.heart['2026-01-04'].avg, 72);

  firebase.valid = new Set();
  const result = await store.saveReadings({ '2026-01-05': { avg: 70, min: 52, max: 120 } });
  assert.deepEqual({ synced: result.synced, denied: result.denied }, { synced: false, denied: true });
  assert.equal(store.pendingCount(), 1);
  assert.equal(store.get()['2026-01-05'].avg, 70);
});

// ---- Guarda: só lib/database.js monta endereços do banco --------------------------------------

const SRC = new URL('..', import.meta.url).pathname;
// Comentários de linha e de bloco fora ('//' só conta no começo da linha ou depois de um espaço,
// para não cortar 'https://').
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

test('só lib/database.js monta endereços do banco e só ele e lib/auth.js fazem requisições', () => {
  const files = readdirSync(SRC, { recursive: true })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /\.jsx?$/.test(file) && !file.endsWith('.test.js'));
  assert.ok(files.includes('lib/database.js') && files.includes('lib/storage.js') && files.includes('App.jsx'));

  const problems = [];
  for (const file of files) {
    const code = withoutComments(readFileSync(join(SRC, file), 'utf8'));
    const flag = (what) => problems.push(`${file}: ${what}`);
    if (file !== 'lib/database.js') {
      // O caminho dos dados (/users/{id}/…) e o sufixo .json do REST só existem no cliente do banco.
      if (/\/users\//.test(code)) flag('monta o caminho /users/…');
      if (/\$\{[^}]*[uU]rl[^}]*\}[^`'"\s]*\.json|[uU]rl\s*\+\s*['"`][^'"`]*\.json/.test(code)) {
        flag('monta um endereço .json a partir de uma URL');
      }
      if (/FIREBASE_DATABASE_URL\s*\+|\$\{\s*(FIREBASE_DATABASE_URL|baseUrl)\b/.test(code)) {
        flag('concatena a URL do banco');
      }
    }
    // Requisições: lib/http.js (o fetch com tempo limite), o cliente do banco e o login. E
    // lib/app-update.js, que só faz um GET público ao GitHub (o último release do app), sem token,
    // sem o id do usuário e sem nada do banco: app-update.test.js confere o endereço e os
    // cabeçalhos exatos, e as regras acima (endereços do banco) continuam valendo para ele.
    // E lib/drive-api.js, o cliente do Google Drive do backup das fotos e do registro privado: só
    // fala com a API do Drive configurada (recusa qualquer outra origem antes de enviar o token),
    // nunca com o banco, e as regras acima continuam valendo para ele. drive-api.test.js e
    // drive-privacy.test.js conferem os endereços e quem pode usá-lo.
    // E lib/pdf/font-files.js, que lê do próprio app as fontes do PDF: só arquivos importados com ?url,
    // sem nenhum endereço escrito nele.
    if (file === 'lib/pdf/font-files.js') {
      const imports = [...code.matchAll(/from\s*'([^']+)'/g)].map((match) => match[1]);
      if (!imports.every((path) => /^\.\/fonts\/[\w-]+\.ttf\?url$/.test(path))) flag('importa algo além das fontes');
      if (/https?:|import\s*\(/.test(code)) flag('busca algo além das fontes do app');
      continue;
    }
    if (!['lib/http.js', 'lib/database.js', 'lib/auth.js', 'lib/app-update.js', 'lib/drive-api.js'].includes(file)) {
      if (/\bfetch\s*\(/.test(code)) flag('chama fetch direto');
      if (/import\s*\{[^}]*\brequest\b[^}]*\}\s*from\s*['"][^'"]*http\.js['"]/.test(code)) {
        flag('importa request de lib/http.js');
      }
    }
  }
  assert.deepEqual(problems, [], 'use createDatabase (lib/database.js) para falar com o banco');
});

test('a guarda reconhece um endereço montado à mão', () => {
  const bad = [
    'const url = `${baseUrl}/users/${id}/photos.json`;',
    "const url = FIREBASE_DATABASE_URL + '/users/' + id;",
    'await fetch(`${dbUrl}/fotos/${id}.json`);',
  ];
  for (const line of bad) {
    const code = withoutComments(line);
    assert.ok(
      /\/users\//.test(code) || /\$\{[^}]*[uU]rl[^}]*\}[^`'"\s]*\.json/.test(code) || /\bfetch\s*\(/.test(code),
      line,
    );
  }
  // Comentários que citam o caminho não contam.
  assert.equal(/\/users\//.test(withoutComments('// fica em /users/{id}/entries\nconst a = 1; /* /users/x */')), false);
});
