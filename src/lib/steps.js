// Passos diários: lidos do Samsung Health (pelo Health Connect) no app Android e guardados no
// Firebase, para aparecerem também no site.
//
// Cada dia fica em /users/{userId}/steps/{AAAA-MM-DD}.json = { count, source, updatedAt }, fora
// de /entries: os passos não dependem de haver registro no dia e nunca passam pela fila dos
// registros (lib/storage.js). Uma cópia fica no localStorage ('diet-steps').
//
// Só o app Android grava, e só os dias cuja contagem mudou desde a última leitura. Os dias ainda
// não confirmados pela nuvem ficam em 'diet-steps-unsent' e são reenviados no próximo load (ou
// na próxima leitura). Como o Health Connect continua sendo a fonte, perder um envio nunca perde
// passos: a leitura seguinte manda de novo o que estiver diferente. Com o login ligado, um 401/403
// (o banco negou o acesso à conta) deixa os dias pendentes, com `denied: true` no resultado.
//
// Tudo o que é lido (nuvem, cópia local, backup) passa por normalizeSteps: um valor com tipo
// errado é descartado em vez de derrubar a interface.
import { sanitizeDailySteps } from '../native/plan.js';
import { createDatabase, isAccessDenied } from './database.js';
import { addDays, formatDayMonth, isISODate, isNewer, toISODate, todayISO } from './dates.js';
import { isRetryable } from './http.js';

export const STEPS_KEY = 'diet-steps';
export const STEPS_UNSENT_KEY = 'diet-steps-unsent';
export const STEPS_CHECKED_KEY = 'diet-steps-checked'; // última leitura do Health Connect (ISO)
export const STEPS_SINCE_KEY = 'diet-steps-since'; // primeira leitura neste aparelho (ISO)
export const STEPS_SOURCE = 'health-connect';
// Dias lidos do Health Connect a cada sincronização (hoje e os 29 anteriores).
export const STEPS_SYNC_DAYS = 30;
// Acima disso o valor é claramente um erro (mais de 200 km de caminhada num dia).
export const MAX_DAILY_STEPS = 300_000;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Um dia de passos com tipos seguros, ou null. Aceita também só o número (formato mais simples).
export function normalizeStepDay(raw) {
  const value = typeof raw === 'number' || typeof raw === 'string' ? { count: raw } : raw;
  if (!isPlainObject(value)) return null;
  const count = typeof value.count === 'string' && value.count.trim() !== '' ? Number(value.count) : value.count;
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0 || count > MAX_DAILY_STEPS) return null;
  const day = { count: Math.round(count) };
  if (typeof value.source === 'string' && value.source) day.source = value.source;
  if (typeof value.updatedAt === 'string' && value.updatedAt) day.updatedAt = value.updatedAt;
  return day;
}

// { 'AAAA-MM-DD': { count, source?, updatedAt? } }, só com datas e contagens válidas.
export function normalizeSteps(raw) {
  const days = {};
  if (!isPlainObject(raw)) return days;
  for (const [date, value] of Object.entries(raw)) {
    const day = isISODate(date) ? normalizeStepDay(value) : null;
    if (day) days[date] = day;
  }
  return days;
}

// Passos guardados no aparelho, para o backup da tela de erro.
export function readCachedSteps(storage = globalThis.localStorage) {
  try {
    return normalizeSteps(JSON.parse(storage.getItem(STEPS_KEY)));
  } catch {
    return {};
  }
}

export const stepsOf = (steps, date) => steps?.[date]?.count ?? null;

// "8.240"
export const formatSteps = (count) => Math.round(count).toLocaleString('pt-BR');

const pad = (n) => String(n).padStart(2, '0');

// Hora da última atualização dos passos de um dia, no fuso local: "Atualizado às 15:02",
// "Atualizado ontem às 22:10" ou "Atualizado em 18/12 às 22:10". null se `iso` for inválido.
export function updatedLabel(iso, today = todayISO()) {
  const date = typeof iso === 'string' ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const day = toISODate(date);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (day === today) return `Atualizado às ${time}`;
  if (day === addDays(today, -1)) return `Atualizado ontem às ${time}`;
  return `Atualizado em ${formatDayMonth(day)} às ${time}`;
}

// `db` é o cliente do banco (lib/database.js), dividido com os outros stores; sem ele, o store
// cria o seu a partir de baseUrl, userId, fetchImpl, timeoutMs e auth.
export function createStepsStore({
  baseUrl,
  userId,
  storage = globalThis.localStorage,
  fetchImpl,
  now = () => new Date(),
  timeoutMs,
  auth,
  db = createDatabase({ baseUrl, userId, auth, fetchImpl, timeoutMs }),
}) {
  const readJSON = (key, fallback) => {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => {
    try {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    } catch {
      // Armazenamento cheio ou bloqueado (modo privado): segue só com a memória.
    }
  };

  let days = normalizeSteps(readJSON(STEPS_KEY, {}));
  const savedUnsent = readJSON(STEPS_UNSENT_KEY, []);
  const unsent = new Set(Array.isArray(savedUnsent) ? savedUnsent.filter((date) => days[date]) : []);
  let checkedAt = (() => {
    try {
      return storage.getItem(STEPS_CHECKED_KEY);
    } catch {
      return null;
    }
  })();

  let since = (() => {
    try {
      return storage.getItem(STEPS_SINCE_KEY);
    } catch {
      return null;
    }
  })();

  const persist = () => {
    write(STEPS_KEY, days);
    write(STEPS_UNSENT_KEY, unsent.size ? [...unsent] : null);
  };

  // Uma operação por vez (load, leitura do Health Connect, importação): a comparação com o que
  // já está gravado nunca usa um retrato antigo.
  let chain = Promise.resolve();
  const exclusive = (task) => {
    const next = chain.then(task, task);
    chain = next.catch(() => {});
    return next;
  };

  // Envia os dias pendentes, um a um. Sem conexão (ou com erro 5xx), para no primeiro erro e os
  // dias continuam pendentes; um dia recusado pelo servidor (4xx) sai da fila. Com o login ligado,
  // o banco negar o acesso à conta também para o envio, com `denied: true`, sem tirar nada da fila.
  async function flush() {
    let rejected = 0;
    for (const date of [...unsent].sort()) {
      try {
        await db.request(['steps', date], {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(days[date]),
        });
        unsent.delete(date);
      } catch (error) {
        if (isRetryable(error)) {
          persist();
          return { synced: false, rejected, ...(isAccessDenied(error) && { denied: true }) };
        }
        unsent.delete(date);
        rejected++;
      }
    }
    persist();
    return { synced: true, rejected };
  }

  // Grava na memória (e na fila) os dias dados e envia. Só entram os que mudaram.
  async function apply(incoming) {
    const changed = [];
    const next = { ...days };
    for (const [date, day] of Object.entries(incoming)) {
      const current = days[date];
      if (current ? current.count === day.count : day.count === 0) continue;
      next[date] = day;
      unsent.add(date);
      changed.push(date);
    }
    if (changed.length) {
      days = next;
      persist();
    }
    const sent = unsent.size ? await flush() : { synced: true, rejected: 0 };
    return { changed: changed.sort(), ...sent };
  }

  return {
    // Passos conhecidos: { 'AAAA-MM-DD': { count, source, updatedAt } }.
    get: () => days,
    // Quando o Health Connect foi lido pela última vez neste aparelho (ISO), ou null.
    checkedAt: () => checkedAt,
    pendingCount: () => unsent.size,

    // Envia o que ficou pendente e baixa os passos da nuvem. Sem conexão (ou com o acesso negado
    // pelo banco: `denied: true`), fica com a cópia local.
    load: () =>
      exclusive(async () => {
        const sent = unsent.size ? await flush() : null;
        const denied = sent?.denied && { denied: true };
        try {
          const remote = normalizeSteps(await db.request(['steps'], { json: true }));
          for (const date of unsent) remote[date] = days[date]; // o que ainda não subiu vale mais
          // O app nunca exclui passos: um dia que falta na nuvem se perdeu lá (o banco foi apagado).
          // Fica o daqui, que volta para a nuvem.
          const lost = Object.keys(days).filter((date) => !remote[date]);
          for (const date of lost) {
            remote[date] = days[date];
            unsent.add(date);
          }
          days = remote;
          persist();
          const resent = lost.length ? await flush() : null;
          return {
            days,
            status: unsent.size ? 'pending' : 'synced',
            ...(denied || (resent?.denied && { denied: true })),
          };
        } catch (error) {
          return { days, status: 'offline', ...((denied || isAccessDenied(error)) && { denied: true }) };
        }
      }),

    // Totais lidos do Health Connect ({ 'AAAA-MM-DD': passos }): grava só os dias que mudaram.
    // Um dia com 0 passos que ainda não existe não é gravado.
    saveReadings: (readings) =>
      exclusive(async () => {
        const at = now().toISOString();
        // Celular novo: ele só conhece parte dos passos dos dias que o antigo já gravou. Um total menor que o
        // gravado antes da primeira leitura daqui é ignorado; sobre um total daqui, a correção para menos vale.
        if (!checkedAt) {
          since = at;
          write(STEPS_SINCE_KEY, since);
        }
        checkedAt = at;
        write(STEPS_CHECKED_KEY, at);
        const incoming = Object.fromEntries(
          Object.entries(sanitizeDailySteps(readings))
            .filter(([, count]) => count <= MAX_DAILY_STEPS)
            .filter(([date, count]) => !(count < days[date]?.count && isNewer(since, days[date].updatedAt)))
            .map(([date, count]) => [date, { count, source: STEPS_SOURCE, updatedAt: at }]),
        );
        return apply(incoming);
      }),

    // Importação de backup: os dias do arquivo (já comparados por planStepsImport).
    saveMany: (incoming) => exclusive(() => apply(normalizeSteps(incoming))),
  };
}

// Lê os passos dos últimos dias no Health Connect e grava os que mudaram. `native` traz as funções
// de src/native/index.js (injetadas, para os testes). Fora do app Android, ou sem permissão, não
// lê nada. Devolve { health, changed, synced?, error? }.
export async function syncHealthSteps({ store, native, today = todayISO(), days = STEPS_SYNC_DAYS }) {
  if (!native.isNativeApp()) return { health: 'unavailable', changed: [] };
  const health = await native.getHealthStatus();
  if (health !== 'granted') return { health, changed: [] };
  let readings;
  try {
    readings = await native.readDailySteps(addDays(today, -(days - 1)), today);
  } catch (error) {
    return { health, changed: [], error }; // ex.: limite de consultas do Health Connect
  }
  return { health, ...(await store.saveReadings(readings)) };
}

// Plano de importação dos passos de um backup, pela data: novo, diferente do atual ou igual. Um total
// lido aqui depois do backup não volta atrás (conta como igual: nada a fazer).
export function planStepsImport(incoming, current) {
  const added = [];
  const replaced = [];
  const same = [];
  for (const [date, day] of Object.entries(normalizeSteps(incoming)).sort(([a], [b]) => a.localeCompare(b))) {
    const existing = current[date];
    if (!existing) added.push(date);
    else if (existing.count !== day.count && !isNewer(existing.updatedAt, day.updatedAt)) replaced.push(date);
    else same.push(date);
  }
  const writes = Object.fromEntries([...added, ...replaced].map((date) => [date, normalizeStepDay(incoming[date])]));
  return { total: added.length + replaced.length + same.length, added, replaced, same, writes };
}

// Resumo dos passos de um período (de `from` a `to`, inclusivos): dias com dado, média por dia
// com dado e dias com a meta batida.
export function summarizeSteps(steps, from, to, goal) {
  const counts = Object.entries(steps)
    .filter(([date]) => (!from || date >= from) && date <= to)
    .map(([, day]) => day.count);
  const total = counts.reduce((sum, count) => sum + count, 0);
  return {
    days: counts.length,
    average: counts.length ? Math.round(total / counts.length) : 0,
    atGoal: goal > 0 ? counts.filter((count) => count >= goal).length : 0,
    best: counts.length ? Math.max(...counts) : 0,
  };
}

// Um ponto por dia, do primeiro ao último dia com passos dentro do período, para o gráfico.
// Dias sem dado entram com steps null (recorded: false), para o eixo não pular datas.
export function stepsChartData(steps, from, to, goal) {
  const dates = Object.keys(steps)
    .filter((date) => (!from || date >= from) && date <= to)
    .sort();
  if (dates.length === 0) return [];
  const data = [];
  for (let date = dates[0]; date <= dates.at(-1); date = addDays(date, 1)) {
    const count = stepsOf(steps, date);
    data.push({ date, recorded: count !== null, steps: count, reached: count !== null && goal > 0 && count >= goal });
  }
  return data;
}
