// Firebase Realtime Database falso (subconjunto da API REST) para os testes de ponta a ponta.
// Nunca aponte os testes para o banco real: o Playwright sobe este servidor e o app
// é compilado com VITE_FIREBASE_DATABASE_URL apontando para ele.
//
// Rotas de controle:
//   POST /__reset          volta aos dados de exemplo
//   POST /__offline?v=1|0  simula queda de conexão (derruba as requisições)
//   GET  /__db             estado atual do banco
//   GET  /__log            requisições recebidas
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
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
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
  return { users: { [USER_ID]: { entries } } };
}

let db = seed();
let offline = false;
let log = [];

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
      log = [];
      return json(res, { ok: true });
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
      let node = db;
      for (const part of parts.slice(0, -1)) node = node[part] ??= {};
      const key = parts[parts.length - 1];
      if (req.method === 'GET') return json(res, key === undefined ? db : node[key] ?? null);
      if (req.method === 'PUT') {
        node[key] = JSON.parse(body);
        return json(res, node[key]);
      }
      if (req.method === 'PATCH') {
        node[key] = { ...(node[key] ?? {}), ...JSON.parse(body) };
        return json(res, node[key]);
      }
      if (req.method === 'DELETE') {
        delete node[key];
        return json(res, null);
      }
      res.statusCode = 405;
      res.end();
    });
  })
  .listen(port, () => console.log(`mock firebase em http://localhost:${port}`));
