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
import http from 'node:http';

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

const releaseHeld = () => {
  for (const { res, run } of held.splice(0)) if (!res.destroyed && !res.socket?.destroyed) run();
};

const json = (res, data) => {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
};

http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,PATCH,DELETE,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.end();

    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__reset') {
      db = seed();
      offline = false;
      hold = false;
      reject = null;
      for (const { res } of held.splice(0)) res.socket?.destroy();
      log = [];
      return json(res, { ok: true });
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
    if (!url.pathname.endsWith('.json')) {
      res.statusCode = 404;
      return res.end();
    }

    log.push(`${req.method} ${url.pathname}`);
    const parts = decodeURIComponent(url.pathname.slice(0, -'.json'.length)).split('/').filter(Boolean);
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (reject && req.method !== 'GET' && url.pathname.includes(reject.match)) {
        res.statusCode = reject.status;
        return json(res, { error: 'Permission denied' }); // como as regras do Firebase recusam
      }
      if (hold && req.method !== 'GET') {
        held.push({ res, run: () => handle(req, res, parts, body) });
        return;
      }
      handle(req, res, parts, body);
    });
  })
  .listen(port, () => console.log(`mock firebase em http://localhost:${port}`));

function handle(req, res, parts, body) {
  let node = db;
  for (const part of parts.slice(0, -1)) node = node[part] ??= {};
  const key = parts[parts.length - 1];
  if (req.method === 'GET') return json(res, key === undefined ? db : (node[key] ?? null));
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
