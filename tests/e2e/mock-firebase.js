// Firebase Realtime Database falso (subconjunto da API REST) para os testes de ponta a ponta.
// Nunca aponte os testes para o banco real: o Playwright sobe este servidor e o app
// é compilado com VITE_FIREBASE_DATABASE_URL apontando para ele.
//
// Rotas de controle:
//   POST /__reset          volta aos dados de exemplo
//   POST /__offline?v=1|0  simula queda de conexão (derruba as requisições)
//   POST /__hold?v=1|0     segura as gravações (PUT/PATCH/DELETE) sem responder nem gravar, como
//                          uma requisição em andamento; com v=0, processa as que ainda estão
//                          abertas (as que o navegador cancelou, ao recarregar, são descartadas)
//   POST /__reject?status=400&match=texto
//                          recusa com esse status as gravações cujo caminho contém o texto
//                          (sem status, volta a aceitar tudo)
//   GET  /__db             estado atual do banco
//   GET  /__log            requisições recebidas
//
// Dados: /users/teste/entries (registros), /users/teste/steps (passos por dia, como o app
// Android grava) e /users/teste/settings (ajustes, que começam vazios). Qualquer caminho .json
// aceita GET, PUT, PATCH e DELETE, como no Firebase.
//
// Login (Firebase Authentication falso, para os testes de auth*.spec.js). Serviços:
//   POST /identitytoolkit/v1/accounts:signInWithPassword?key=…  entrar
//   POST /identitytoolkit/v1/accounts:signUp?key=…              criar conta
//   POST /identitytoolkit/v1/accounts:sendOobCode?key=…         e-mail de nova senha
//   POST /securetoken/v1/token?key=…                            renovar o ID token
// Já existe uma conta (ACCOUNT, em auth-constants.js). O banco começa aberto, como hoje: sem
// `auth` na requisição, nada muda. Com `auth`, o token precisa ser um dos emitidos e estar no
// prazo (senão 401, como no Firebase).
//
// Rotas de controle do login:
//   POST /__lock?v=1|0&uid=…  tranca o banco com as regras do app: só /users/teste, e só com o
//                             token da conta desse UID (padrão: a conta ACCOUNT); o resto recebe
//                             401 {"error":"Permission denied"}
//   POST /__expire            vence os ID tokens já emitidos (o app precisa renovar)
//   POST /__expire?refresh=CÓDIGO
//                             além disso, a renovação passa a ser recusada com esse código
//                             (TOKEN_EXPIRED, USER_DISABLED…)
//   POST /__ttl?seconds=N     validade dos próximos ID tokens (padrão: 3600)
//   POST /__signups?v=1|0     aceita ou recusa novos cadastros (ADMIN_ONLY_OPERATION)
//   GET  /__auth              contas, e-mails de nova senha pedidos, chamadas aos serviços de
//                             login e as requisições ao banco com o estado do token de cada uma
//
// Backup no Google Drive (Drive e Google Identity Services falsos, de mock-drive.js, para os
// testes de drive*.spec.js), sob os caminhos de drive-constants.js:
//   /google-drive/…        a API do Drive (só a pasta appDataFolder), com Authorization: Bearer
//   GET  /google-gsi/client  o script que o app carrega no lugar do Google Identity Services
//   POST /google-gsi/token   o pedido de token desse script (e do app Android simulado)
// Rotas de controle do Drive:
//   GET  /__drive           arquivos (com o conteúdo em base64), requisições recebidas (sem os
//                           tokens) e pedidos de token
//   POST /__drive/seed      põe arquivos na pasta: { files: [{ name, base64 | text, appProperties }] }
//   POST /__drive/set       muda o comportamento (veja set() em mock-drive.js): { quotaFull,
//                           apiDisabled, consent, pageSize, fail }
//   POST /__drive/expire    invalida os tokens já emitidos
import http from 'node:http';
import { ACCOUNT, API_KEY, AUTH_PATH, TOKEN_PATH } from './auth-constants.js';
import { CLIENT_ID, DRIVE_PATH, GSI_PATH, GSI_TOKEN_PATH } from './drive-constants.js';
import { createDriveMock, gisAnswer, gisScript } from './mock-drive.js';

const port = Number(process.argv[2] || 9400);
export const USER_ID = 'teste';

const pad = (n) => String(n).padStart(2, '0');
// "Hoje" no fuso de Brasília, o mesmo usado pelo navegador nos testes.
const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

// Dados de exemplo determinísticos: 44 dias até ontem, com alguns buracos.
function seed() {
  let s = 7;
  const rand = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const foods = ['Pizza', 'Hambúrguer', 'Sushi', 'Sorvete', 'Churrasco', 'Açaí'];
  const entries = {};
  const today = todaySP();
  for (let i = 44; i >= 1; i--) {
    if (i % 9 === 4) continue;
    const date = addDays(today, -i);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const ex = rand();
    const exercise = ex < 0.35 ? null : ex < 0.6 ? 'Caminhada' : 'Musculação';
    const minutes = exercise ? [30, 45, 60][Math.floor(rand() * 3)] : 0;
    const sr = rand();
    const sleep = sr < 0.2 ? '<6h' : sr < 0.8 ? '6-8h' : sr < 0.93 ? '>8h' : '';
    const studied = rand() < 0.6;
    const cheat = weekday === 6 || (weekday === 3 && rand() < 0.4);
    const id = `${date}-${1700000000000 + i}`;
    entries[id] = {
      id,
      date,
      diet: rand() < 0.8,
      exercise,
      exerciseMinutes: minutes,
      sleepCategory: sleep,
      sleepOk: sleep === '6-8h' || sleep === '>8h',
      cheatMeal: cheat,
      cheatMealDesc: cheat ? foods[Math.floor(rand() * foods.length)] : null,
      studied,
      studyHours: studied ? ['<2h', '2-4h', '>4h'][Math.floor(rand() * 3)] : null,
      updatedAt: `${date}T22:00:00.000Z`,
    };
  }
  addWeightsAndNotes(entries, today);
  return { users: { [USER_ID]: { entries, steps: seedSteps(entries, today) } } };
}

// Passos de cada dia, de 44 dias atrás até hoje (também nos dias sem registro), como o app Android
// grava. Gerador próprio, como o do peso: os registros acima não mudam. Caminhadas e dias na
// dieta tendem a ter mais passos; hoje tem só a parte do dia que já passou.
function seedSteps(entries, today) {
  let s = 4242;
  const rand = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const byDate = new Map(Object.values(entries).map((e) => [e.date, e]));
  const steps = {};
  for (let i = 44; i >= 1; i--) {
    const date = addDays(today, -i);
    const entry = byDate.get(date);
    // Caminhada e dieta cumprida rendem mais passos: o destaque de passos aparece em 30 dias ou mais.
    const bonus = (entry?.exercise === 'Caminhada' ? 2800 : 0) + (entry?.diet ? 2800 : 0);
    steps[date] = {
      count: Math.round(3200 + rand() * 5200 + bonus),
      source: 'health-connect',
      updatedAt: `${addDays(date, 1)}T02:15:00.000Z`,
    };
  }
  steps[today] = { count: 4870, source: 'health-connect', updatedAt: new Date().toISOString() };
  return steps;
}

// Peso (leve tendência de queda, com ruído) em parte dos dias e anotações em alguns.
// Usa um gerador próprio, depois do laço principal, para não mexer na sequência de rand()
// acima: todos os outros campos continuam iguais, e os outros testes dependem deles.
const NOTES = {
  1: 'Treino de pernas pesado, mas rendeu. Dormi tarde por causa do trabalho e acordei com fome; segurei bem até o almoço. Amanhã: levar marmita e beber mais água.',
  3: 'Jantar fora com a família, escolhi grelhado com salada.',
  6: 'Reunião longa, "beliscadas" no café, mas sem doce.',
  10: 'Dia de descanso.',
  17: 'Comecei a medir a água: 2,5 L hoje.',
};

function addWeightsAndNotes(entries, today) {
  let s = 2026;
  const rand = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const daysAgo = (date) => Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  for (const entry of Object.values(entries).sort((a, b) => a.date.localeCompare(b.date))) {
    const ago = daysAgo(entry.date);
    if (rand() < 0.75) entry.weight = Math.round((82.6 + ago * 0.055 + (rand() - 0.5) * 0.9) * 10) / 10;
    if (NOTES[ago]) entry.note = NOTES[ago];
  }
}

let db = seed();
let offline = false;
let hold = false;
let held = [];
let reject = null; // { status, match }
let log = [];

// --- Login falso ---
const DEFAULT_TTL = 3600;
let authState = seedAuth();

function seedAuth() {
  return {
    accounts: new Map([[ACCOUNT.email, { uid: ACCOUNT.uid, password: ACCOUNT.password }]]),
    idTokens: new Map(), // token → { uid, expiresAt }
    refreshTokens: new Map(), // token → uid
    serial: 0,
    ttl: DEFAULT_TTL,
    lock: null, // { uid }: o banco só aceita o token dessa conta, e só em /users/teste
    refuseRefresh: null, // código com que a renovação é recusada
    signups: true,
    resets: [], // e-mails que pediram nova senha
    calls: [], // 'signIn', 'signUp', 'reset', 'refresh' (e 'refresh:CÓDIGO' quando recusada)
    requests: [], // { method, path, token: 'none' | 'valid' | 'expired' | 'unknown', status }
  };
}

function issueSession(uid) {
  const n = ++authState.serial;
  const idToken = `id-${n}.${uid}`;
  const refreshToken = `refresh-${n}.${uid}`;
  authState.idTokens.set(idToken, { uid, expiresAt: Date.now() + authState.ttl * 1000 });
  // Como no Firebase, o refresh token anterior da conta continua valendo.
  authState.refreshTokens.set(refreshToken, uid);
  return { idToken, refreshToken, expiresIn: String(authState.ttl) };
}

// Estado do token que veio em ?auth=: 'none', 'valid', 'expired' ou 'unknown'.
function tokenState(token) {
  if (!token) return { state: 'none', uid: null };
  const known = authState.idTokens.get(token);
  if (!known) return { state: 'unknown', uid: null };
  return { state: known.expiresAt > Date.now() ? 'valid' : 'expired', uid: known.uid };
}

// O banco aceita esta requisição? Devolve null (aceita) ou a mensagem do 401.
function denial(parts, token) {
  // Um token que o Firebase não consegue validar é recusado mesmo com o banco aberto.
  if (token.state === 'expired') return 'Auth token is expired';
  if (token.state === 'unknown') return 'Could not parse auth token.';
  if (!authState.lock) return null;
  const inUserNode = parts[0] === 'users' && parts[1] === USER_ID;
  return inUserNode && token.state === 'valid' && token.uid === authState.lock.uid ? null : 'Permission denied';
}

const authError = (res, message, status = 400) => {
  res.statusCode = status;
  json(res, { error: { code: status, message, errors: [{ message, domain: 'global', reason: 'invalid' }] } });
};

// Serviços de login. Os corpos têm o formato do Firebase; senhas e tokens não vão para o log.
function handleAuth(req, res, url, body) {
  if (url.searchParams.get('key') !== API_KEY) {
    return authError(res, 'API key not valid. Please pass a valid API key.');
  }
  if (req.method !== 'POST') return authError(res, 'Method not allowed', 405);

  if (url.pathname === TOKEN_PATH) {
    const form = new URLSearchParams(body);
    const uid = authState.refreshTokens.get(form.get('refresh_token'));
    const refused =
      authState.refuseRefresh ??
      (form.get('grant_type') !== 'refresh_token' ? 'INVALID_GRANT_TYPE' : !uid ? 'INVALID_REFRESH_TOKEN' : null);
    authState.calls.push(refused ? `refresh:${refused}` : 'refresh');
    if (refused) return authError(res, refused);
    const session = issueSession(uid);
    return json(res, {
      access_token: session.idToken,
      expires_in: session.expiresIn,
      token_type: 'Bearer',
      refresh_token: session.refreshToken,
      id_token: session.idToken,
      user_id: uid,
      project_id: '000000000000',
    });
  }

  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return authError(res, 'INVALID_JSON');
  }
  const email = String(data.email ?? '')
    .trim()
    .toLowerCase();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const action = url.pathname.slice(AUTH_PATH.length);

  if (action === '/accounts:signInWithPassword') {
    authState.calls.push('signIn');
    if (!validEmail) return authError(res, 'INVALID_EMAIL');
    const account = authState.accounts.get(email);
    // Projetos atuais não dizem se o que está errado é o e-mail ou a senha.
    if (!account || account.password !== data.password) return authError(res, 'INVALID_LOGIN_CREDENTIALS');
    return json(res, {
      kind: 'identitytoolkit#VerifyPasswordResponse',
      localId: account.uid,
      email,
      registered: true,
      ...issueSession(account.uid),
    });
  }
  if (action === '/accounts:signUp') {
    authState.calls.push('signUp');
    if (!authState.signups) return authError(res, 'ADMIN_ONLY_OPERATION');
    if (!validEmail) return authError(res, 'INVALID_EMAIL');
    if (authState.accounts.has(email)) return authError(res, 'EMAIL_EXISTS');
    if (String(data.password ?? '').length < 6) {
      return authError(res, 'WEAK_PASSWORD : Password should be at least 6 characters');
    }
    const uid = `uidNovo${String(authState.accounts.size).padStart(4, '0')}`;
    authState.accounts.set(email, { uid, password: data.password });
    return json(res, { kind: 'identitytoolkit#SignupNewUserResponse', localId: uid, email, ...issueSession(uid) });
  }
  if (action === '/accounts:sendOobCode') {
    authState.calls.push('reset');
    if (data.requestType !== 'PASSWORD_RESET') return authError(res, 'INVALID_REQ_TYPE');
    if (!validEmail) return authError(res, 'INVALID_EMAIL');
    // Com a proteção contra enumeração de e-mails, o Firebase responde igual para contas que não existem.
    authState.resets.push(email);
    return json(res, { kind: 'identitytoolkit#GetOobConfirmationCodeResponse', email });
  }
  return authError(res, 'NOT_FOUND', 404);
}

const releaseHeld = () => {
  for (const { res, run } of held.splice(0)) if (!res.destroyed && !res.socket?.destroyed) run();
};

const json = (res, data) => {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
};

// ---- Google Drive falso ----

const drive = createDriveMock();
let tokenRequests = []; // pedidos de token ao Google Identity Services falso: { clientId, scope }

// O corpo inteiro da requisição, em bytes (os envios ao Drive levam o JPEG).
const readBody = (req, done) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => done(Buffer.concat(chunks)));
};

function handleDriveControl(req, res, url) {
  if (url.pathname === '/__drive') {
    return json(res, {
      files: drive.files().map(({ content, ...file }) => ({ ...file, base64: content.toString('base64') })),
      log: drive.log,
      tokenRequests,
    });
  }
  if (url.pathname === '/__drive/expire') {
    drive.expireTokens();
    return json(res, { ok: true });
  }
  return readBody(req, (body) => {
    const data = JSON.parse(body.toString() || '{}');
    if (url.pathname === '/__drive/seed') {
      const ids = drive.seed(
        data.files.map(({ base64, text, ...file }) => ({
          ...file,
          content: base64 !== undefined ? Buffer.from(base64, 'base64') : (text ?? ''),
        })),
      );
      return json(res, { ids });
    }
    if (url.pathname === '/__drive/set') return json(res, drive.set(data));
    res.statusCode = 404;
    return res.end();
  });
}

function handleDrive(req, res, url) {
  readBody(req, (body) => {
    const result = drive.handle({
      method: req.method,
      path: url.pathname.slice(DRIVE_PATH.length),
      query: url.searchParams,
      headers: req.headers,
      body,
      baseUrl: `http://localhost:${port}${DRIVE_PATH}`,
    });
    res.writeHead(result.status, result.headers);
    res.end(result.body ?? undefined);
  });
}

http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,PATCH,DELETE,POST,OPTIONS');
    // Authorization e X-Upload-Content-Type: as requisições ao Drive falso. Location: o endereço
    // de continuação de um envio em duas partes, que o app precisa ler.
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Upload-Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'Location');
    if (req.method === 'OPTIONS') return res.end();

    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__reset') {
      db = seed();
      offline = false;
      hold = false;
      reject = null;
      for (const { res } of held.splice(0)) res.socket?.destroy();
      log = [];
      authState = seedAuth();
      drive.reset();
      tokenRequests = [];
      return json(res, { ok: true });
    }
    if (url.pathname === '/__drive' || url.pathname.startsWith('/__drive/')) return handleDriveControl(req, res, url);
    if (url.pathname === '/__lock') {
      authState.lock = url.searchParams.get('v') === '0' ? null : { uid: url.searchParams.get('uid') || ACCOUNT.uid };
      return json(res, { lock: authState.lock });
    }
    if (url.pathname === '/__expire') {
      for (const token of authState.idTokens.values()) token.expiresAt = 0;
      if (url.searchParams.has('refresh')) authState.refuseRefresh = url.searchParams.get('refresh') || 'TOKEN_EXPIRED';
      return json(res, { expired: authState.idTokens.size, refuseRefresh: authState.refuseRefresh });
    }
    if (url.pathname === '/__ttl') {
      authState.ttl = Number(url.searchParams.get('seconds')) || DEFAULT_TTL;
      return json(res, { ttl: authState.ttl });
    }
    if (url.pathname === '/__signups') {
      authState.signups = url.searchParams.get('v') !== '0';
      return json(res, { signups: authState.signups });
    }
    if (url.pathname === '/__auth') {
      return json(res, {
        lock: authState.lock,
        accounts: [...authState.accounts].map(([email, { uid }]) => ({ email, uid })),
        resets: authState.resets,
        calls: authState.calls,
        requests: authState.requests,
      });
    }
    if (url.pathname === '/__hold') {
      hold = url.searchParams.get('v') === '1';
      if (!hold) releaseHeld();
      return json(res, { hold });
    }
    if (url.pathname === '/__reject') {
      const status = Number(url.searchParams.get('status'));
      reject = status ? { status, match: url.searchParams.get('match') ?? '' } : null;
      return json(res, { reject });
    }
    if (url.pathname === '/__offline') {
      offline = url.searchParams.get('v') === '1';
      return json(res, { offline });
    }
    if (url.pathname === '/__db') return json(res, db);
    if (url.pathname === '/__log') return json(res, log);
    if (url.pathname === '/__health') return json(res, { ok: true });

    if (offline) {
      req.socket.destroy();
      return;
    }
    if (url.pathname.startsWith(`${DRIVE_PATH}/`)) return handleDrive(req, res, url);
    if (url.pathname === GSI_PATH) {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      return res.end(gisScript(`http://localhost:${port}${GSI_TOKEN_PATH}`));
    }
    if (url.pathname === GSI_TOKEN_PATH) {
      const request = { clientId: url.searchParams.get('client_id'), scope: url.searchParams.get('scope') };
      tokenRequests.push(request);
      return json(res, gisAnswer(drive, { ...request, expectedClientId: CLIENT_ID }));
    }
    if (url.pathname.startsWith(`${AUTH_PATH}/`) || url.pathname === TOKEN_PATH) {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => handleAuth(req, res, url, body));
      return;
    }
    if (!url.pathname.endsWith('.json')) {
      res.statusCode = 404;
      return res.end();
    }

    log.push(`${req.method} ${url.pathname}`);
    const parts = decodeURIComponent(url.pathname.slice(0, -'.json'.length)).split('/').filter(Boolean);
    const token = tokenState(url.searchParams.get('auth'));
    const shallow = url.searchParams.get('shallow') === 'true';
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const denied = denial(parts, token);
      // Só as requisições com token, ou com o banco trancado, entram na lista do login.
      if (token.state !== 'none' || authState.lock) {
        authState.requests.push({
          method: req.method,
          path: url.pathname,
          token: token.state,
          status: denied ? 401 : 200,
        });
      }
      if (denied) {
        res.statusCode = 401;
        return json(res, { error: denied });
      }
      if (reject && req.method !== 'GET' && url.pathname.includes(reject.match)) {
        res.statusCode = reject.status;
        return json(res, { error: 'Permission denied' }); // como as regras do Firebase recusam
      }
      if (hold && req.method !== 'GET') {
        held.push({ res, run: () => handle(req, res, parts, body, shallow) });
        return;
      }
      handle(req, res, parts, body, shallow);
    });
  })
  .listen(port, () => console.log(`mock firebase em http://localhost:${port}`));

// ?shallow=true: de um objeto, só os nomes das chaves (os valores viram true), como no Firebase.
const shallowOf = (value) =>
  value !== null && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, typeof child === 'object' ? true : child]))
    : value;

function handle(req, res, parts, body, shallow = false) {
  let node = db;
  for (const part of parts.slice(0, -1)) node = node[part] ??= {};
  const key = parts[parts.length - 1];
  if (req.method === 'GET') {
    const value = key === undefined ? db : (node[key] ?? null);
    return json(res, shallow ? shallowOf(value) : value);
  }
  if (req.method === 'PUT') {
    node[key] = JSON.parse(body);
    return json(res, node[key]);
  }
  if (req.method === 'PATCH') {
    // Como no Firebase: uma chave com '/' ('walkPlan/time') altera só aquele caminho; null apaga.
    node[key] ??= {};
    for (const [path, child] of Object.entries(JSON.parse(body))) {
      const steps = path.split('/');
      let target = node[key];
      for (const step of steps.slice(0, -1)) {
        if (target[step] === null || typeof target[step] !== 'object') target[step] = {};
        target = target[step];
      }
      if (child === null) delete target[steps.at(-1)];
      else target[steps.at(-1)] = child;
    }
    return json(res, node[key]);
  }
  if (req.method === 'DELETE') {
    delete node[key];
    return json(res, null);
  }
  res.statusCode = 405;
  res.end();
}
