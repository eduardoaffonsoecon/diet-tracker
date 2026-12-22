import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  AUTH_ERROR_CODES,
  DRIVE_SCOPE,
  DriveAuthError,
  createGisLoader,
  createNativeDriveAuth,
  createWebDriveAuth,
  isAuthError,
} from './drive-auth.js';

const code = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => {
      assert.ok(isAuthError(error), String(error));
      return error.code;
    },
  );

// Google Identity Services falso: cada pedido de token recebe a próxima resposta da fila.
function fakeGis(answers = []) {
  const requests = [];
  let serial = 0;
  const oauth2 = {
    initTokenClient(config) {
      return {
        requestAccessToken() {
          requests.push({ client_id: config.client_id, scope: config.scope, prompt: config.prompt });
          const answer = answers.length ? answers.shift() : 'grant';
          queueMicrotask(() => {
            if (answer === 'grant') {
              config.callback({ access_token: `token-${++serial}`, expires_in: 3599, scope: config.scope });
            } else if (answer.error_type) config.error_callback({ type: answer.error_type });
            else config.callback(answer);
          });
        },
      };
    },
    hasGrantedAllScopes: (response, scope) =>
      String(response.scope ?? '')
        .split(' ')
        .includes(scope),
  };
  return { oauth2, requests, loadGis: async () => oauth2 };
}

test('site sem ID de cliente: o recurso não existe e nada é carregado', async () => {
  let loaded = 0;
  const auth = createWebDriveAuth({
    clientId: '',
    loadGis: async () => {
      loaded += 1;
      throw new Error('não deveria carregar');
    },
  });
  assert.equal(auth.available, false);
  auth.prepare();
  assert.equal(await code(auth.getAccessToken({ interactive: true })), 'unavailable');
  assert.equal(loaded, 0);
});

test('site: o token só vem com um toque, fica na memória e é reaproveitado até perto de vencer', async () => {
  const gis = fakeGis();
  let clock = 1_000_000;
  const auth = createWebDriveAuth({ clientId: 'cliente.apps.teste', loadGis: gis.loadGis, now: () => clock });
  assert.equal(auth.available, true);
  // Ao abrir o app (sem toque) não há como: a tela mostra "Toque para reconectar".
  assert.equal(await code(auth.getAccessToken()), 'needs_auth');
  assert.equal(gis.requests.length, 0);

  assert.equal(await auth.getAccessToken({ interactive: true }), 'token-1');
  assert.deepEqual(gis.requests, [{ client_id: 'cliente.apps.teste', scope: DRIVE_SCOPE, prompt: '' }]);
  assert.equal(await auth.getAccessToken(), 'token-1');
  assert.equal(await auth.getAccessToken({ interactive: true }), 'token-1');
  assert.equal(gis.requests.length, 1);

  // O Drive recusou este token: ele não serve mais, e sem toque não há outro.
  assert.equal(await code(auth.getAccessToken({ staleToken: 'token-1' })), 'needs_auth');
  assert.equal(await auth.getAccessToken({ interactive: true }), 'token-2');

  // Um minuto antes de vencer ele já não é usado.
  clock += (3599 - 61) * 1000;
  assert.equal(await auth.getAccessToken(), 'token-2');
  clock += 2000;
  assert.equal(await code(auth.getAccessToken()), 'needs_auth');

  assert.equal(await auth.getAccessToken({ interactive: true }), 'token-3');
  await auth.disconnect();
  assert.equal(await code(auth.getAccessToken()), 'needs_auth');
});

test('site: recusa, janela fechada, pop-up bloqueado e escopo desmarcado viram códigos', async () => {
  const gis = fakeGis([
    { error: 'access_denied' },
    { error_type: 'popup_closed' },
    { error_type: 'popup_failed_to_open' },
    { error_type: 'outro' },
    { access_token: 'sem-escopo', expires_in: 3599, scope: 'openid' },
    { access_token: '' },
    { error: 'invalid_client' },
  ]);
  const auth = createWebDriveAuth({ clientId: 'cliente', loadGis: gis.loadGis });
  const results = [];
  for (let attempt = 0; attempt < 7; attempt += 1) results.push(await code(auth.getAccessToken({ interactive: true })));
  assert.deepEqual(results, ['denied', 'cancelled', 'popup_blocked', 'error', 'denied', 'error', 'error']);
  // Nenhuma falha deixa um token para trás.
  assert.equal(await code(auth.getAccessToken()), 'needs_auth');
});

test('site: dois toques seguidos fazem um pedido só', async () => {
  const gis = fakeGis();
  const auth = createWebDriveAuth({ clientId: 'cliente', loadGis: gis.loadGis });
  const [a, b] = await Promise.all([
    auth.getAccessToken({ interactive: true }),
    auth.getAccessToken({ interactive: true }),
  ]);
  assert.deepEqual([a, b], ['token-1', 'token-1']);
  assert.equal(gis.requests.length, 1);
});

test('o script do Google é carregado sob demanda, uma vez; se falhar, a próxima tentativa carrega de novo', async () => {
  const scripts = [];
  const win = {
    document: {
      createElement: () => {
        const script = { remove: () => (script.removed = true) };
        scripts.push(script);
        return script;
      },
      head: { append: () => {} },
    },
  };
  const load = createGisLoader({ scriptUrl: 'http://localhost:1/gsi/client', win });
  assert.equal(scripts.length, 0);
  const first = load();
  assert.equal(load(), first);
  assert.deepEqual([scripts.length, scripts[0].src, scripts[0].async], [1, 'http://localhost:1/gsi/client', true]);
  scripts[0].onerror();
  assert.equal(await code(first), 'offline');
  assert.equal(scripts[0].removed, true);

  const second = load();
  assert.equal(scripts.length, 2);
  win.google = { accounts: { oauth2: { initTokenClient() {} } } };
  scripts[1].onload();
  assert.equal(await second, win.google.accounts.oauth2);
  // Já carregado: nenhuma tag nova.
  assert.equal(await createGisLoader({ win })(), win.google.accounts.oauth2);
  assert.equal(scripts.length, 2);

  // O script carregou, mas não trouxe o que se esperava.
  const empty = { document: win.document };
  const broken = createGisLoader({ win: empty })();
  scripts[2].onload();
  assert.equal(await code(broken), 'error');
});

// Plugin nativo falso: responde cada pedido com o próximo item da fila.
function fakeNative(answers = []) {
  const calls = [];
  let serial = 0;
  return {
    calls,
    authorize: async ({ interactive }) => {
      calls.push(interactive ? 'authorize:tela' : 'authorize:silencioso');
      const answer = answers.length ? answers.shift() : 'granted';
      return answer === 'granted' ? { status: 'granted', accessToken: `nativo-${++serial}` } : answer;
    },
    clearToken: async () => {
      calls.push('clearToken');
    },
  };
}

test('app Android: o sistema entrega o token; ele é reaproveitado por pouco tempo', async () => {
  const native = fakeNative();
  let clock = 0;
  const auth = createNativeDriveAuth({ ...native, now: () => clock });
  assert.equal(auth.available, true);
  assert.equal(await auth.getAccessToken(), 'nativo-1');
  assert.equal(await auth.getAccessToken({ interactive: true }), 'nativo-1');
  clock += 5 * 60_000 - 1;
  assert.equal(await auth.getAccessToken(), 'nativo-1');
  clock += 1;
  assert.equal(await auth.getAccessToken(), 'nativo-2');
  assert.deepEqual(native.calls, ['authorize:silencioso', 'authorize:silencioso']);

  // O Drive recusou o token: ele sai do sistema antes do novo pedido, senão viria o mesmo.
  assert.equal(await auth.getAccessToken({ staleToken: 'nativo-2' }), 'nativo-3');
  assert.deepEqual(native.calls.slice(2), ['clearToken', 'authorize:silencioso']);

  await auth.disconnect();
  assert.equal(native.calls.at(-1), 'clearToken');
  assert.equal(await auth.getAccessToken({ interactive: true }), 'nativo-4');
  assert.equal(native.calls.at(-1), 'authorize:tela');
});

test('app Android: cada resposta do sistema vira o código certo', async () => {
  const cases = [
    [{ status: 'needs_consent' }, 'needs_auth'],
    [{ status: 'cancelled' }, 'cancelled'],
    [{ status: 'denied' }, 'denied'],
    [{ status: 'unavailable' }, 'unavailable'],
    [{ status: 'offline' }, 'offline'],
    [{ status: 'misconfigured' }, 'misconfigured'],
    [{ status: 'error' }, 'error'],
    [{ status: 'novidade' }, 'error'],
    [{ status: 'granted' }, 'error'], // concedido, mas sem token
    [{ status: 'granted', accessToken: 42 }, 'error'],
  ];
  const native = fakeNative(cases.map(([answer]) => answer));
  const auth = createNativeDriveAuth(native);
  for (const [answer, expected] of cases) {
    assert.equal(await code(auth.getAccessToken()), expected, JSON.stringify(answer));
  }
});

test('app Android: um pedido silencioso em andamento não responde por um toque', async () => {
  let release;
  const calls = [];
  const auth = createNativeDriveAuth({
    authorize: ({ interactive }) => {
      calls.push(interactive);
      if (interactive) return Promise.resolve({ status: 'granted', accessToken: 'com-tela' });
      return new Promise((resolve) => (release = () => resolve({ status: 'needs_consent' })));
    },
    clearToken: async () => {},
  });
  const silent = code(auth.getAccessToken());
  const alsoSilent = code(auth.getAccessToken());
  await Promise.resolve();
  assert.equal(await auth.getAccessToken({ interactive: true }), 'com-tela');
  release();
  assert.deepEqual([await silent, await alsoSilent], ['needs_auth', 'needs_auth']);
  assert.deepEqual(calls, [false, true]);
});

test('erros de autorização: só códigos conhecidos, e nunca o token na mensagem', () => {
  assert.equal(new DriveAuthError('inventado').code, 'error');
  for (const known of AUTH_ERROR_CODES) assert.equal(new DriveAuthError(known).code, known);
  assert.equal(isAuthError(new Error('x')), false);
});

test('o token não é guardado em lugar nenhum fora da memória', () => {
  // Nem este módulo nem o cliente do Drive tocam em armazenamento ou em logs.
  for (const file of ['drive-auth.js', 'drive-api.js', 'drive-sync.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1');
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie|console\./, file);
  }
});
