import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { AUTH_KEY, AuthError, REFRESH_MARGIN_MS, createAuth, describeAuthError, errorCodeOf } from './auth.js';

const AUTH_URL = 'https://auth.fake.test/v1';
const TOKEN_URL = 'https://token.fake.test/v1/token';
const API_KEY = 'chave-de-teste';
const HOUR = 3600 * 1000;

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

// Firebase Authentication falso: uma conta, tokens numerados e erros sob encomenda.
function fakeFirebaseAuth() {
  const fake = {
    calls: [], // { url, body }
    online: true,
    accounts: { 'eu@exemplo.com': { uid: 'uid-1', password: 'senha-forte-1' } },
    issued: 0,
    fail: null, // { status, body }: resposta de erro para a próxima requisição
    refreshFail: null, // idem, só para a renovação do token
    rotate: false, // a renovação devolve um refresh token novo
    hold: null, // promessa que segura a renovação
    async fetch(url, { method, headers, body, signal }) {
      assert.equal(method, 'POST');
      assert.ok(signal instanceof AbortSignal);
      const form = headers['Content-Type'] === 'application/x-www-form-urlencoded';
      const data = form ? Object.fromEntries(new URLSearchParams(body)) : JSON.parse(body);
      fake.calls.push({ url, body: data });
      if (!fake.online) throw new TypeError('Failed to fetch');
      const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
      const error = (status, message) => reply(status, { error: { code: status, message } });
      if (fake.fail) return reply(fake.fail.status, fake.fail.body);

      if (url === `${TOKEN_URL}?key=${API_KEY}`) {
        if (fake.hold) await fake.hold;
        if (fake.refreshFail) return reply(fake.refreshFail.status, fake.refreshFail.body);
        assert.equal(data.grant_type, 'refresh_token');
        if (!data.refresh_token.startsWith('refresh-')) return error(400, 'INVALID_REFRESH_TOKEN');
        return reply(200, {
          id_token: `jwt-${++fake.issued}`,
          refresh_token: fake.rotate ? `refresh-novo-${fake.issued}` : data.refresh_token,
          expires_in: '3600',
          user_id: 'uid-1',
        });
      }
      const session = (email, uid) =>
        reply(200, {
          localId: uid,
          email,
          idToken: `jwt-${++fake.issued}`,
          refreshToken: `refresh-${uid}`,
          expiresIn: '3600',
        });
      if (url === `${AUTH_URL}/accounts:signInWithPassword?key=${API_KEY}`) {
        const account = fake.accounts[data.email];
        if (!account || account.password !== data.password) return error(400, 'INVALID_LOGIN_CREDENTIALS');
        assert.equal(data.returnSecureToken, true);
        return session(data.email, account.uid);
      }
      if (url === `${AUTH_URL}/accounts:signUp?key=${API_KEY}`) {
        if (fake.accounts[data.email]) return error(400, 'EMAIL_EXISTS');
        fake.accounts[data.email] = { uid: 'uid-novo', password: data.password };
        return session(data.email, 'uid-novo');
      }
      if (url === `${AUTH_URL}/accounts:sendOobCode?key=${API_KEY}`) {
        if (!fake.accounts[data.email]) return error(400, 'EMAIL_NOT_FOUND');
        return reply(200, { email: data.email });
      }
      return reply(404, null);
    },
  };
  return fake;
}

let firebase;
let storage;
let clock;
let tabs; // de onde vêm os eventos `storage` (as outras abas)

const create = (overrides = {}) =>
  createAuth({
    apiKey: API_KEY,
    authUrl: AUTH_URL,
    tokenUrl: TOKEN_URL,
    storage,
    fetchImpl: firebase.fetch,
    now: () => clock,
    events: tabs,
    ...overrides,
  });

const saved = () => JSON.parse(storage.getItem(AUTH_KEY));
const refreshCalls = () => firebase.calls.filter((call) => call.url.startsWith(TOKEN_URL)).length;
const rejectsWith = (code) => (error) => error instanceof AuthError && error.code === code;

beforeEach(() => {
  firebase = fakeFirebaseAuth();
  storage = memoryStorage();
  clock = Date.UTC(2026, 11, 22, 12);
  tabs = new EventTarget();
});

test('sem chave de API o login fica desligado e nada é requisitado', async () => {
  const auth = create({ apiKey: '' });
  assert.equal(auth.enabled, false);
  assert.equal(auth.user(), null);
  assert.equal(await auth.getIdToken(), null);
  assert.equal(auth.nativeSession(), null);
  await assert.rejects(auth.signIn('eu@exemplo.com', 'senha-forte-1'), rejectsWith('SIGNED_OUT'));
  assert.deepEqual(firebase.calls, []);
});

test('uma sessão guardada com o login desligado é ignorada', () => {
  storage.setItem(AUTH_KEY, JSON.stringify({ uid: 'uid-1', email: 'eu@exemplo.com', refreshToken: 'refresh-uid-1' }));
  assert.equal(create({ apiKey: '' }).user(), null);
});

test('entrar guarda a sessão (sem o ID token) e avisa quem está ouvindo', async () => {
  const auth = create();
  const seen = [];
  auth.subscribe((state) => seen.push(state));

  const user = await auth.signIn('  eu@exemplo.com ', 'senha-forte-1');
  assert.deepEqual(user, { uid: 'uid-1', email: 'eu@exemplo.com' });
  assert.deepEqual(auth.user(), user);
  assert.deepEqual(firebase.calls[0].body, {
    email: 'eu@exemplo.com',
    password: 'senha-forte-1',
    returnSecureToken: true,
  });
  // No aparelho ficam só o uid, o e-mail e o refresh token.
  assert.deepEqual(saved(), { uid: 'uid-1', email: 'eu@exemplo.com', refreshToken: 'refresh-uid-1' });
  assert.equal(JSON.stringify([...storage.data]).includes('jwt-1'), false);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], { user, notice: null });
  // O token do login já serve: nenhuma renovação.
  assert.equal(await auth.getIdToken(), 'jwt-1');
  assert.equal(refreshCalls(), 0);
  assert.deepEqual(auth.nativeSession(), { apiKey: API_KEY, tokenUrl: TOKEN_URL, refreshToken: 'refresh-uid-1' });
});

test('state() devolve o mesmo objeto enquanto nada muda', async () => {
  const auth = create();
  const before = auth.state();
  assert.equal(auth.state(), before);
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  assert.notEqual(auth.state(), before);
  assert.equal(auth.state(), auth.state());
});

test('criar conta entra direto; e-mail repetido é erro no campo de e-mail', async () => {
  const auth = create();
  assert.deepEqual(await auth.signUp('nova@exemplo.com', 'outra-senha-9'), {
    uid: 'uid-novo',
    email: 'nova@exemplo.com',
  });
  assert.equal(saved().uid, 'uid-novo');

  await assert.rejects(create().signUp('eu@exemplo.com', 'outra-senha-9'), (error) => {
    assert.equal(error.code, 'EMAIL_EXISTS');
    assert.equal(error.field, 'email');
    assert.match(error.message, /Já existe uma conta/);
    return true;
  });
});

test('senha errada: mensagem em português e nenhuma sessão', async () => {
  const auth = create();
  await assert.rejects(auth.signIn('eu@exemplo.com', 'errada'), (error) => {
    assert.equal(error.code, 'INVALID_LOGIN_CREDENTIALS');
    assert.equal(error.message, 'E-mail ou senha incorretos.');
    assert.equal(error.field, 'password');
    // A senha digitada não vai parar na mensagem de erro.
    assert.equal(JSON.stringify({ ...error, message: error.message }).includes('errada'), false);
    return true;
  });
  assert.equal(auth.user(), null);
  assert.equal(storage.getItem(AUTH_KEY), null);
});

test('cada código do Firebase vira uma mensagem em português', () => {
  const wrong = 'E-mail ou senha incorretos.';
  assert.equal(describeAuthError('INVALID_LOGIN_CREDENTIALS').message, wrong);
  assert.equal(describeAuthError('EMAIL_NOT_FOUND').message, wrong);
  assert.equal(describeAuthError('INVALID_PASSWORD').message, wrong);
  assert.match(describeAuthError('EMAIL_EXISTS').message, /Já existe uma conta com este e-mail/);
  assert.match(describeAuthError('WEAK_PASSWORD').message, /pelo menos 8 caracteres/);
  assert.match(describeAuthError('INVALID_EMAIL').message, /e-mail não parece válido/);
  assert.match(describeAuthError('TOO_MANY_ATTEMPTS_TRY_LATER').message, /Muitas tentativas/);
  assert.match(
    describeAuthError('OPERATION_NOT_ALLOWED').message,
    /^O login por e-mail e senha ainda não foi ativado no Firebase/,
  );
  assert.match(describeAuthError('ADMIN_ONLY_OPERATION').message, /^Novos cadastros estão desativados/);
  assert.match(describeAuthError('API_KEY_INVALID').message, /chave de API do Firebase não é válida/);
  assert.match(describeAuthError('NETWORK').message, /^Sem conexão/);
  assert.equal(describeAuthError('INVALID_EMAIL').field, 'email');
  assert.equal(describeAuthError('WEAK_PASSWORD').field, 'password');
  // Código desconhecido (ou nome de propriedade herdada): mensagem genérica, sem campo.
  for (const code of ['ALGO_NOVO', 'constructor', undefined]) {
    assert.deepEqual(describeAuthError(code), { message: 'Não foi possível concluir. Tente de novo.', field: null });
  }
});

test('errorCodeOf lê o código com complemento e a chave de API inválida ou bloqueada', () => {
  assert.equal(errorCodeOf({ error: { message: 'EMAIL_EXISTS' } }), 'EMAIL_EXISTS');
  assert.equal(
    errorCodeOf({ error: { message: 'WEAK_PASSWORD : Password should be at least 6 characters' } }),
    'WEAK_PASSWORD',
  );
  assert.equal(
    errorCodeOf({ error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER : Access temporarily disabled.' } }),
    'TOO_MANY_ATTEMPTS_TRY_LATER',
  );
  assert.equal(
    errorCodeOf({ error: { message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }),
    'API_KEY_INVALID',
  );
  assert.equal(
    errorCodeOf({ error: { message: 'Bad Request', details: [{ reason: 'API_KEY_INVALID' }] } }),
    'API_KEY_INVALID',
  );
  assert.equal(
    errorCodeOf({
      error: {
        message: 'Requests from referer <empty> are blocked.',
        details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }],
      },
    }),
    'API_KEY_BLOCKED',
  );
  for (const data of [null, undefined, 'texto', {}, { error: {} }, { error: { message: 'Quota exceeded.' } }]) {
    assert.equal(errorCodeOf(data), 'UNKNOWN');
  }
});

test('erros do servidor no login: chave inválida, cadastro desativado, login não ativado', async () => {
  const auth = create();
  const cases = [
    [{ error: { message: 'API key not valid. Please pass a valid API key.' } }, 'API_KEY_INVALID'],
    [{ error: { message: 'ADMIN_ONLY_OPERATION' } }, 'ADMIN_ONLY_OPERATION'],
    [{ error: { message: 'OPERATION_NOT_ALLOWED : Password sign-in is disabled.' } }, 'OPERATION_NOT_ALLOWED'],
  ];
  for (const [body, code] of cases) {
    firebase.fail = { status: 400, body };
    await assert.rejects(auth.signUp('nova@exemplo.com', 'outra-senha-9'), rejectsWith(code));
  }
  // 5xx ou resposta que não é JSON: o serviço não respondeu direito.
  firebase.fail = { status: 503, body: null };
  await assert.rejects(auth.signIn('eu@exemplo.com', 'senha-forte-1'), rejectsWith('UNAVAILABLE'));
  firebase.fail = { status: 200, body: { localId: 'uid-1' } }; // resposta incompleta
  await assert.rejects(auth.signIn('eu@exemplo.com', 'senha-forte-1'), rejectsWith('UNAVAILABLE'));
  assert.equal(auth.user(), null);
});

test('sem conexão: entrar falha com uma mensagem clara', async () => {
  firebase.online = false;
  await assert.rejects(create().signIn('eu@exemplo.com', 'senha-forte-1'), (error) => {
    assert.equal(error.code, 'NETWORK');
    assert.equal(error.message, 'Sem conexão. Confira a internet e tente de novo.');
    return true;
  });
});

test('requisição sem resposta estoura o tempo limite como falta de conexão', async () => {
  const hanging = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      const keepAlive = setTimeout(() => {}, 60_000);
      signal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        reject(signal.reason);
      });
    });
  const auth = create({ fetchImpl: hanging, timeoutMs: 15 });
  await assert.rejects(auth.signIn('eu@exemplo.com', 'senha-forte-1'), rejectsWith('NETWORK'));
});

test('e-mail de nova senha: conta inexistente não é erro; os outros erros aparecem', async () => {
  const auth = create();
  await auth.sendPasswordReset(' eu@exemplo.com ');
  assert.deepEqual(firebase.calls.at(-1), {
    url: `${AUTH_URL}/accounts:sendOobCode?key=${API_KEY}`,
    body: { requestType: 'PASSWORD_RESET', email: 'eu@exemplo.com' },
  });
  await auth.sendPasswordReset('ninguem@exemplo.com'); // EMAIL_NOT_FOUND: mesma confirmação
  firebase.fail = { status: 400, body: { error: { message: 'INVALID_EMAIL' } } };
  await assert.rejects(auth.sendPasswordReset('torto'), rejectsWith('INVALID_EMAIL'));
  firebase.fail = null;
  firebase.online = false;
  await assert.rejects(auth.sendPasswordReset('eu@exemplo.com'), rejectsWith('NETWORK'));
});

test('a sessão guardada volta ao recarregar, e o token é renovado no primeiro uso', async () => {
  await create().signIn('eu@exemplo.com', 'senha-forte-1');

  const reopened = create(); // página recarregada: só o que está no armazenamento
  assert.deepEqual(reopened.user(), { uid: 'uid-1', email: 'eu@exemplo.com' });
  assert.equal(refreshCalls(), 0);
  assert.equal(await reopened.getIdToken(), 'jwt-2');
  assert.deepEqual(firebase.calls.at(-1), {
    url: `${TOKEN_URL}?key=${API_KEY}`,
    body: { grant_type: 'refresh_token', refresh_token: 'refresh-uid-1' },
  });
  assert.equal(await reopened.getIdToken(), 'jwt-2'); // em memória até perto de vencer
  assert.equal(refreshCalls(), 1);
});

test('signedInNow: só quem criou a conta ou entrou agora, não quem reabriu o app', async () => {
  const auth = create();
  assert.equal(auth.signedInNow(), false);
  await assert.rejects(auth.signIn('eu@exemplo.com', 'errada'));
  assert.equal(auth.signedInNow(), false);
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  assert.equal(auth.signedInNow(), true);
  assert.equal(create().signedInNow(), false); // sessão restaurada

  auth.signOut();
  assert.equal(auth.signedInNow(), false);
  await auth.signUp('nova@exemplo.com', 'outra-senha-9');
  assert.equal(auth.signedInNow(), true);

  // Outra aba trocou a conta: nesta, ninguém acabou de entrar.
  storage.setItem(AUTH_KEY, JSON.stringify({ uid: 'uid-1', email: 'eu@exemplo.com', refreshToken: 'refresh-uid-1' }));
  tabs.dispatchEvent(Object.assign(new Event('storage'), { key: AUTH_KEY }));
  assert.equal(auth.user().uid, 'uid-1');
  assert.equal(auth.signedInNow(), false);
});

test('sessão corrompida no armazenamento é ignorada', () => {
  for (const raw of [
    '{',
    '"texto"',
    '[]',
    '{"uid":"uid-1"}',
    '{"uid":"","refreshToken":"r"}',
    '{"uid":1,"refreshToken":"r"}',
  ]) {
    storage.setItem(AUTH_KEY, raw);
    assert.equal(create().user(), null, raw);
  }
});

test('getIdToken renova uns 5 minutos antes de vencer', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');

  clock += HOUR - REFRESH_MARGIN_MS - 1000; // falta um pouco mais que a margem
  assert.equal(await auth.getIdToken(), 'jwt-1');
  assert.equal(refreshCalls(), 0);

  clock += 2000; // entrou na margem
  assert.equal(await auth.getIdToken(), 'jwt-2');
  assert.equal(refreshCalls(), 1);
  assert.equal(await auth.getIdToken(), 'jwt-2');
  assert.equal(refreshCalls(), 1);
});

test('pedidos simultâneos dividem a mesma renovação', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  clock += HOUR;

  let release;
  firebase.hold = new Promise((resolve) => (release = resolve));
  const waiting = [auth.getIdToken(), auth.getIdToken(), auth.getIdToken({ staleToken: 'jwt-1' })];
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(refreshCalls(), 1);
  release();
  assert.deepEqual(await Promise.all(waiting), ['jwt-2', 'jwt-2', 'jwt-2']);
  assert.equal(refreshCalls(), 1);
});

test('staleToken força a renovação só se o token recusado ainda for o atual', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');

  assert.equal(await auth.getIdToken({ staleToken: 'jwt-1' }), 'jwt-2'); // recusado pelo banco: renova
  assert.equal(refreshCalls(), 1);
  // Outra requisição que ainda usava o token antigo aproveita o novo, sem renovar de novo.
  assert.equal(await auth.getIdToken({ staleToken: 'jwt-1' }), 'jwt-2');
  assert.equal(refreshCalls(), 1);
});

test('sem conexão na renovação, a sessão continua', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  const seen = [];
  auth.subscribe((state) => seen.push(state));

  clock += HOUR + 1000; // token vencido
  firebase.online = false;
  await assert.rejects(auth.getIdToken(), rejectsWith('NETWORK'));
  assert.deepEqual(auth.user(), { uid: 'uid-1', email: 'eu@exemplo.com' });
  assert.notEqual(storage.getItem(AUTH_KEY), null);
  assert.deepEqual(seen, []);

  // Erro passageiro do servidor (5xx) ou erro desconhecido: também continua.
  firebase.online = true;
  firebase.refreshFail = { status: 503, body: null };
  await assert.rejects(auth.getIdToken(), rejectsWith('UNAVAILABLE'));
  firebase.refreshFail = { status: 400, body: { error: { message: 'Quota exceeded.' } } };
  await assert.rejects(auth.getIdToken(), rejectsWith('UNKNOWN'));
  assert.notEqual(auth.user(), null);

  firebase.refreshFail = null;
  assert.equal(await auth.getIdToken(), 'jwt-2');
});

test('sem conexão perto do vencimento, o token atual ainda serve', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  clock += HOUR - 60_000; // dentro da margem, mas ainda válido por 1 minuto
  firebase.online = false;
  assert.equal(await auth.getIdToken(), 'jwt-1');
  // Recusado pelo banco, não serve mais.
  await assert.rejects(auth.getIdToken({ staleToken: 'jwt-1' }), rejectsWith('NETWORK'));
});

test('renovação recusada pelo servidor encerra a sessão com uma mensagem clara', async () => {
  const messages = {
    TOKEN_EXPIRED: /Sua sessão expirou/,
    INVALID_REFRESH_TOKEN: /Sua sessão expirou/,
    USER_DISABLED: /conta foi desativada/,
    USER_NOT_FOUND: /conta não existe mais/,
  };
  for (const [code, pattern] of Object.entries(messages)) {
    firebase = fakeFirebaseAuth();
    storage = memoryStorage();
    const auth = create();
    await auth.signIn('eu@exemplo.com', 'senha-forte-1');
    const seen = [];
    auth.subscribe((state) => seen.push(state));

    clock += HOUR;
    firebase.refreshFail = { status: 400, body: { error: { code: 400, message: code, status: 'INVALID_ARGUMENT' } } };
    await assert.rejects(auth.getIdToken(), rejectsWith('SIGNED_OUT'), code);
    assert.equal(auth.user(), null, code);
    assert.equal(storage.getItem(AUTH_KEY), null, code);
    assert.equal(auth.nativeSession(), null, code);
    assert.equal(seen.length, 1, code);
    assert.equal(seen[0].user, null);
    assert.equal(seen[0].notice.code, code);
    assert.match(seen[0].notice.message, pattern);

    // Entrar de novo limpa o aviso.
    firebase.refreshFail = null;
    await auth.signIn('eu@exemplo.com', 'senha-forte-1');
    assert.equal(auth.state().notice, null);
  }
});

test('clearNotice apaga o aviso de sessão encerrada', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  clock += HOUR;
  firebase.refreshFail = { status: 400, body: { error: { message: 'TOKEN_EXPIRED' } } };
  await assert.rejects(auth.getIdToken());
  assert.notEqual(auth.state().notice, null);
  auth.clearNotice();
  assert.deepEqual(auth.state(), { user: null, notice: null });
});

test('sair apaga a sessão do aparelho e avisa', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  const seen = [];
  const stop = auth.subscribe((state) => seen.push(state));

  auth.signOut();
  assert.equal(auth.user(), null);
  assert.equal(storage.getItem(AUTH_KEY), null);
  assert.deepEqual(seen, [{ user: null, notice: null }]);
  await assert.rejects(auth.getIdToken(), rejectsWith('SIGNED_OUT'));
  assert.equal(refreshCalls(), 0);

  auth.signOut(); // já fora: nada muda
  assert.equal(seen.length, 1);
  stop();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  assert.equal(seen.length, 1); // quem cancelou não é mais avisado
});

test('sair durante a renovação descarta o token que chegar depois', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  clock += HOUR;
  let release;
  firebase.hold = new Promise((resolve) => (release = resolve));
  const pending = auth.getIdToken();
  await new Promise((resolve) => setTimeout(resolve, 5));
  auth.signOut();
  release();
  await assert.rejects(pending, rejectsWith('SIGNED_OUT'));
  assert.equal(auth.user(), null);
  assert.equal(storage.getItem(AUTH_KEY), null);
});

test('refresh token trocado pelo servidor é guardado e avisado (o app Android usa o mesmo)', async () => {
  const auth = create();
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  const seen = [];
  auth.subscribe((state) => seen.push(state));

  firebase.rotate = true;
  clock += HOUR;
  assert.equal(await auth.getIdToken(), 'jwt-2');
  assert.equal(saved().refreshToken, 'refresh-novo-2');
  assert.equal(auth.nativeSession().refreshToken, 'refresh-novo-2');
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].user, { uid: 'uid-1', email: 'eu@exemplo.com' });
});

test('outra aba que entra ou sai muda esta aba pelo evento storage', async () => {
  const auth = create();
  const seen = [];
  auth.subscribe((state) => seen.push(state.user));
  const storageEvent = (key) => Object.assign(new Event('storage'), { key });

  // A outra aba entrou.
  storage.setItem(AUTH_KEY, JSON.stringify({ uid: 'uid-1', email: 'eu@exemplo.com', refreshToken: 'refresh-uid-1' }));
  tabs.dispatchEvent(storageEvent(AUTH_KEY));
  assert.deepEqual(auth.user(), { uid: 'uid-1', email: 'eu@exemplo.com' });
  assert.equal(await auth.getIdToken(), 'jwt-1'); // renova com o refresh token da outra aba

  // Mudança em outra chave, ou sem mudança na sessão: nada acontece.
  tabs.dispatchEvent(storageEvent('diet-entries'));
  tabs.dispatchEvent(storageEvent(AUTH_KEY));
  assert.equal(seen.length, 1);

  // A outra aba saiu (ou o armazenamento foi limpo: key null).
  storage.removeItem(AUTH_KEY);
  tabs.dispatchEvent(storageEvent(null));
  assert.equal(auth.user(), null);
  await assert.rejects(auth.getIdToken(), rejectsWith('SIGNED_OUT'));
  assert.deepEqual(seen, [{ uid: 'uid-1', email: 'eu@exemplo.com' }, null]);

  // Depois de destroy, os eventos não chegam mais.
  auth.destroy();
  storage.setItem(AUTH_KEY, JSON.stringify({ uid: 'uid-1', email: 'eu@exemplo.com', refreshToken: 'refresh-uid-1' }));
  tabs.dispatchEvent(storageEvent(AUTH_KEY));
  assert.equal(auth.user(), null);
});

test('armazenamento bloqueado: a sessão vale só na memória', async () => {
  const blocked = {
    getItem: () => null,
    setItem() {
      throw new Error('QuotaExceededError');
    },
    removeItem() {
      throw new Error('SecurityError');
    },
  };
  const auth = create({ storage: blocked });
  await auth.signIn('eu@exemplo.com', 'senha-forte-1');
  assert.equal(await auth.getIdToken(), 'jwt-1');
  assert.doesNotThrow(() => auth.signOut());
  assert.equal(auth.user(), null);
});

test('senhas e tokens não aparecem no console', async () => {
  const original = { ...console };
  const output = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) console[level] = (...args) => output.push(args);
  try {
    const auth = create();
    await assert.rejects(auth.signIn('eu@exemplo.com', 'errada'));
    await auth.signIn('eu@exemplo.com', 'senha-forte-1');
    clock += HOUR;
    await auth.getIdToken();
    firebase.refreshFail = { status: 400, body: { error: { message: 'TOKEN_EXPIRED' } } };
    clock += HOUR;
    await assert.rejects(auth.getIdToken());
  } finally {
    Object.assign(console, original);
  }
  assert.deepEqual(output, []);
});
