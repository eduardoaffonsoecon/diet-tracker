// Medidas diárias lidas do Health Connect pelo app Android e guardadas no Firebase, para aparecerem
// também no site: a base dos stores dos passos (steps.js) e dos batimentos (heart.js).
//
// Cada dia fica em /users/{userId}/{node}/{AAAA-MM-DD}.json, com { …, updatedAt }, fora de /entries:
// não depende de haver registro no dia e nunca passa pela fila dos registros (lib/storage.js). Uma
// cópia fica no localStorage (a chave `key`).
//
// Só o app Android grava, e só os dias que mudaram desde a última leitura. Os dias ainda não
// confirmados pela nuvem ficam em '{key}-unsent' e são reenviados no próximo load (ou na próxima
// leitura). Como o Health Connect continua sendo a fonte, perder um envio nunca perde a medida: a
// leitura seguinte manda de novo o que estiver diferente. Com o login ligado, um 401/403 (o banco
// negou o acesso à conta) deixa os dias pendentes, com `denied: true` no resultado.
import { createDatabase, isAccessDenied } from './database.js';
import { addDays, isNewer, toISODate } from './dates.js';
import { isRetryable } from './http.js';

// Até onde a leitura volta para cobrir o tempo em que o app ficou fechado.
export const MAX_SYNC_DAYS = 366;

// O primeiro dia a ler no Health Connect: normalmente os últimos `days` (com hoje); se a última leitura
// neste aparelho (`checkedAt`) é mais antiga que isso, desde a véspera dela. Assim, passar meses sem abrir
// o app não deixa um buraco no histórico.
export function syncStart(checkedAt, today, days) {
  const usual = addDays(today, -(days - 1));
  const last = checkedAt ? new Date(checkedAt) : null;
  if (!last || Number.isNaN(last.getTime())) return usual;
  const since = addDays(toISODate(last), -1);
  const oldest = addDays(today, -(MAX_SYNC_DAYS - 1));
  if (since >= usual) return usual;
  return since < oldest ? oldest : since;
}

// Plano de importação dos dias de um backup, pela data: novo, diferente do atual ou igual. Um dia lido
// aqui depois do backup não volta atrás (conta como igual: nada a fazer). `equal(dia, atual)` compara
// só os números.
export function planDaysImport(incoming, current, equal) {
  const added = [];
  const replaced = [];
  const same = [];
  for (const [date, day] of Object.entries(incoming).sort(([a], [b]) => a.localeCompare(b))) {
    const existing = current[date];
    if (!existing) added.push(date);
    else if (!equal(day, existing) && !isNewer(existing.updatedAt, day.updatedAt)) replaced.push(date);
    else same.push(date);
  }
  const writes = Object.fromEntries([...added, ...replaced].map((date) => [date, incoming[date]]));
  return { total: added.length + replaced.length + same.length, added, replaced, same, writes };
}

// O que cada medida define:
//   node: o nó do usuário no banco; key: a chave da cópia local (as da fila e das horas derivam dela);
//   normalize(valor): { 'AAAA-MM-DD': dia } só com dias válidos (nuvem, cópia local e backup);
//   fromReadings(leituras): os dias lidos do Health Connect, sem a hora;
//   unchanged(dia, atual): nada a gravar? (`atual` é undefined num dia novo);
//   partial(dia, atual): a leitura parece trazer só uma parte do que já estava gravado?
// `db` é o cliente do banco (lib/database.js), dividido com os outros stores; sem ele, o store
// cria o seu a partir de baseUrl, userId, fetchImpl, timeoutMs e auth.
export function createDayStore({
  node,
  key,
  normalize,
  fromReadings,
  unchanged,
  partial,
  baseUrl,
  userId,
  storage = globalThis.localStorage,
  fetchImpl,
  now = () => new Date(),
  timeoutMs,
  auth,
  db = createDatabase({ baseUrl, userId, auth, fetchImpl, timeoutMs }),
}) {
  const unsentKey = `${key}-unsent`;
  const checkedKey = `${key}-checked`; // última leitura do Health Connect (ISO)
  const sinceKey = `${key}-since`; // primeira leitura neste aparelho (ISO)

  const readText = (name) => {
    try {
      return storage.getItem(name);
    } catch {
      return null;
    }
  };
  const readJSON = (name, fallback) => {
    try {
      const raw = storage.getItem(name);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const write = (name, value) => {
    try {
      if (value === null) storage.removeItem(name);
      else storage.setItem(name, typeof value === 'string' ? value : JSON.stringify(value));
    } catch {
      // Armazenamento cheio ou bloqueado (modo privado): segue só com a memória.
    }
  };

  let days = normalize(readJSON(key, {}));
  const savedUnsent = readJSON(unsentKey, []);
  const unsent = new Set(Array.isArray(savedUnsent) ? savedUnsent.filter((date) => days[date]) : []);
  let checkedAt = readText(checkedKey);
  let since = readText(sinceKey);
  let cloudSeen = false; // a nuvem já respondeu desde que o app abriu
  let cloudUnknown = false; // ainda não respondeu, e a última tentativa falhou por falta de conexão

  const persist = () => {
    write(key, days);
    write(unsentKey, unsent.size ? [...unsent] : null);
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
        await db.request([node, date], {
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
      if (unchanged(day, days[date])) continue;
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
    // Dias conhecidos: { 'AAAA-MM-DD': { …, updatedAt } }.
    get: () => days,
    // Quando o Health Connect foi lido pela última vez neste aparelho (ISO), ou null.
    checkedAt: () => checkedAt,
    pendingCount: () => unsent.size,

    // Envia o que ficou pendente e baixa os dias da nuvem. Sem conexão (ou com o acesso negado
    // pelo banco: `denied: true`), fica com a cópia local.
    load: () =>
      exclusive(async () => {
        const sent = unsent.size ? await flush() : null;
        const denied = sent?.denied && { denied: true };
        try {
          const remote = normalize(await db.request([node], { json: true }));
          cloudSeen = true;
          cloudUnknown = false;
          for (const date of unsent) remote[date] = days[date]; // o que ainda não subiu vale mais
          // O app nunca exclui estes dias: um dia que falta na nuvem se perdeu lá (o banco foi
          // apagado). Fica o daqui, que volta para a nuvem.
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
          const refused = denied || isAccessDenied(error);
          cloudUnknown = !refused && !cloudSeen;
          return { days, status: 'offline', ...(refused && { denied: true }) };
        }
      }),

    // Leituras do Health Connect, por dia: grava só os dias que mudaram.
    saveReadings: (readings) =>
      exclusive(async () => {
        // Aparelho novo que ainda não conseguiu ler a nuvem: gravar agora passaria por cima dos dias completos
        // que o celular antigo deixou lá. A próxima leitura, com a nuvem à vista, traz os mesmos dados.
        if (cloudUnknown && !checkedAt && !Object.keys(days).length) return { changed: [] };
        const at = now().toISOString();
        // Celular novo: uma leitura parcial de um dia gravado antes da primeira leitura daqui é
        // ignorada; sobre um dia lido aqui, a correção para menos vale.
        if (!checkedAt) {
          since = at;
          write(sinceKey, since);
        }
        checkedAt = at;
        write(checkedKey, at);
        const incoming = Object.fromEntries(
          Object.entries(fromReadings(readings))
            .filter(([date, day]) => !(days[date] && partial(day, days[date]) && isNewer(since, days[date].updatedAt)))
            .map(([date, day]) => [date, { ...day, updatedAt: at }]),
        );
        return apply(incoming);
      }),

    // Importação de backup: os dias do arquivo (já comparados pelo plano da importação).
    saveMany: (incoming) => exclusive(() => apply(normalize(incoming))),
  };
}
