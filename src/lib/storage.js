// Persistência dos registros: Firebase Realtime Database (API REST) + cópia no localStorage.
//
// Cada registro é gravado ou excluído individualmente em /users/{userId}/entries/{id}.json.
// Antes, a coleção inteira era regravada a cada alteração, e uma cópia desatualizada
// (aparelho offline ou duas abas abertas) podia apagar registros da nuvem.
//
// Toda alteração entra primeiro na fila do localStorage ('diet-pending') e só depois é enviada;
// sai da fila quando o Firebase confirma. Assim, nada se perde se a página recarregar (ou o
// sistema fechar o app) com o envio em andamento: a fila é reenviada na próxima sincronização.
// Só falhas de rede, tempo esgotado e erros 5xx ficam na fila. Um 4xx (o servidor recusou os
// dados) sai da fila e volta como `rejected`, para a interface avisar; não trava os outros envios.
// Com o login ligado, um 401/403 não é recusa dos dados: é o banco negando o acesso à conta. A
// alteração continua na fila e o resultado traz `denied: true` (veja lib/database.js).
//
// Tudo o que é lido (nuvem, cópia local, fila) passa por normalizeEntry: um campo com tipo
// errado vindo de outro aparelho ou de um backup antigo não pode derrubar a interface.
//
// Um registro por dia: registros novos usam a própria data como id. Se a nuvem tiver mais de um
// registro na mesma data (duas abas, dois aparelhos ou o app antigo), a interface mostra só o
// mais recente; os outros são excluídos quando aquele dia é salvo ou excluído, nunca só por carregar.
//
// O que some da nuvem não some do aparelho sem perguntar: se um load traz o banco vazio (ou sem a maior
// parte dos registros que havia aqui), os que faltam ficam retidos em 'diet-held', continuam na tela e
// a pessoa decide entre enviá-los de novo (restoreHeld) ou aceitar a exclusão (discardHeld).
import { createDatabase, isAccessDenied } from './database.js';
import { dedupeByDate, normalizeEntries, normalizeEntry } from './entries.js';
import { isRetryable } from './http.js';

const CACHE_KEY = 'diet-entries'; // mesmo nome usado pelas versões anteriores
const PENDING_KEY = 'diet-pending';
const HELD_KEY = 'diet-held';

// Quantos registros precisam sumir de uma vez para parecer um acidente, e não exclusões feitas em
// outro aparelho. O banco vazio sempre conta.
const MASS_LOSS_MIN = 5;

const readCache = (storage) => {
  try {
    return normalizeEntries(JSON.parse(storage.getItem(CACHE_KEY)));
  } catch {
    return [];
  }
};

// Registros guardados no aparelho, para exportar quando o app não consegue abrir (tela de erro).
export const readCachedEntries = (storage = globalThis.localStorage) => readCache(storage);

export const sortByDate = (entries) => [...entries].sort((a, b) => a.date.localeCompare(b.date));

// `db` é o cliente do banco (lib/database.js), que o app cria uma vez só e divide entre os stores.
// Sem ele, o store cria o seu a partir de baseUrl, userId, fetchImpl, timeoutMs e auth.
export function createEntryStore({
  baseUrl,
  userId,
  storage = globalThis.localStorage,
  fetchImpl,
  timeoutMs,
  auth,
  db = createDatabase({ baseUrl, userId, auth, fetchImpl, timeoutMs }),
}) {
  let current = []; // todos os registros conhecidos, inclusive mais de um no mesmo dia
  let view = []; // um por dia (o mais recente), em ordem de data: o que a interface mostra
  let seq = 0;
  const chains = new Map(); // id → envio em andamento daquele registro

  // Alterações locais feitas enquanto um load espera o GET: o retrato da nuvem pode ser anterior
  // a elas (mesmo às que já terminaram), então são aplicadas de novo por cima dele.
  let generation = 0; // conta as alterações locais
  const recent = new Map(); // id → { generation, op }: última alteração local de cada registro
  const activeLoads = []; // generation no início de cada load em andamento

  const readJSON = (key, fallback) => {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const writeJSON = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      // Armazenamento cheio ou bloqueado (modo privado): segue só com a memória.
    }
  };

  const readHeld = () => normalizeEntries(readJSON(HELD_KEY, []));
  const writeHeld = (entries) => writeJSON(HELD_KEY, entries);

  // Os registros retidos depois deste load: os que já estavam retidos e continuam fora da nuvem e,
  // se sumiu muita coisa de uma vez, os que havia neste aparelho e não vieram. `changed`: o que mudou
  // aqui durante o load, que o retrato da nuvem pode ainda não mostrar.
  const holdMissing = (remote, changed) => {
    const present = new Set([...remote.map((e) => e.id), ...changed.map(([id]) => id)]);
    const pending = readPending();
    const missing = (entries) => entries.filter((e) => !present.has(e.id) && !pending[e.id]);
    const before = readHeld();
    const held = missing(before);
    const known = new Set(before.map((e) => e.id));
    const cached = readCache(storage).filter((e) => !known.has(e.id));
    const lost = missing(cached);
    const suspicious =
      lost.length > 0 && (!remote.length || (lost.length >= MASS_LOSS_MIN && lost.length > cached.length / 2));
    const next = suspicious ? [...held, ...lost] : held;
    if (next.length || before.length) writeHeld(next);
    return next;
  };

  const readPending = () => readJSON(PENDING_KEY, {});
  const writePending = (pending) => writeJSON(PENDING_KEY, pending);
  const setCurrent = (entries) => {
    current = sortByDate(entries);
    view = dedupeByDate(current);
    writeJSON(CACHE_KEY, current);
    return view;
  };

  const send = (id, op) =>
    op.type === 'delete'
      ? db.request(['entries', id], { method: 'DELETE' })
      : db.request(['entries', id], {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(op.entry),
        });

  // Grava a operação na fila antes de qualquer envio. Uma operação nova do mesmo registro
  // substitui a anterior (só o estado final importa).
  const enqueue = (id, op) => {
    const pending = readPending();
    const queuedAt = `${Date.now()}-${seq++}`;
    pending[id] = { ...op, queuedAt };
    writePending(pending);
    return queuedAt;
  };

  // Remove da fila a operação enviada, a menos que outra mais nova do mesmo registro
  // tenha entrado enquanto o envio acontecia.
  const dequeue = (id, queuedAt) => {
    const pending = readPending();
    if (pending[id] && pending[id].queuedAt === queuedAt) {
      delete pending[id];
      writePending(pending);
    }
  };

  // Envios do mesmo registro saem um de cada vez, na ordem das alterações: um PUT nunca
  // chega ao Firebase antes do DELETE que veio antes dele (ex.: excluir e desfazer).
  const serialize = (id, task) => {
    const next = (chains.get(id) ?? Promise.resolve()).then(task, task);
    chains.set(id, next);
    const cleanup = () => chains.get(id) === next && chains.delete(id);
    next.then(cleanup, cleanup);
    return next;
  };

  // Envia a operação que estiver na fila para o registro (sempre a mais recente).
  // Resultado: 'sent' (confirmado, ou nada mais a enviar), 'retry' (continua na fila; com
  // `denied` quando foi o banco que negou o acesso à conta) ou 'rejected' (o servidor recusou os
  // dados: sai da fila, com os dados para o aviso na tela).
  const sendQueued = (id) =>
    serialize(id, async () => {
      const op = readPending()[id];
      if (!op) return { outcome: 'sent' };
      try {
        await send(id, op);
        dequeue(id, op.queuedAt);
        return { outcome: 'sent' };
      } catch (error) {
        // Sem conexão, tempo esgotado, 5xx, acesso negado à conta ou sessão encerrada: fica na fila.
        if (isRetryable(error)) return { outcome: 'retry', denied: isAccessDenied(error) };
        dequeue(id, op.queuedAt);
        if (recent.get(id)?.queuedAt === op.queuedAt) recent.delete(id); // um load não deve reaplicá-la
        const date = op.entry?.date ?? op.date ?? null;
        return { outcome: 'rejected', rejection: { id, type: op.type, date, status: error.status } };
      }
    });

  // Envia a fila inteira. Um envio recusado (4xx) não impede os seguintes; sem conexão (ou com o
  // acesso negado), para no primeiro erro e tenta de novo na próxima sincronização. Devolve os
  // envios recusados e se o banco negou o acesso.
  async function flushPending() {
    const rejected = [];
    for (const id of Object.keys(readPending())) {
      const { outcome, rejection, denied } = await sendQueued(id);
      if (outcome === 'retry') return { rejected, denied };
      if (outcome === 'rejected') rejected.push(rejection);
    }
    return { rejected, denied: false };
  }

  const applyPending = (entries) => {
    const byId = new Map(entries.map((e) => [e.id, e]));
    for (const [id, op] of Object.entries(readPending())) {
      if (op?.type === 'delete') byId.delete(id);
      else {
        const entry = normalizeEntry(op?.entry, id);
        if (entry) byId.set(id, entry);
      }
    }
    return [...byId.values()];
  };

  const pendingCount = () => Object.keys(readPending()).length;
  const status = () => (pendingCount() ? 'pending' : 'synced');

  const applyOps = (entries, ops) => {
    const byId = new Map(entries.map((e) => [e.id, e]));
    for (const [id, op] of ops) {
      if (op.type === 'delete') byId.delete(id);
      else byId.set(id, op.entry);
    }
    return [...byId.values()];
  };

  // Aplica as operações na memória e na fila (parte síncrona, antes de qualquer envio).
  function commit(ops) {
    for (const [id, op] of ops) {
      const queuedAt = enqueue(id, op);
      recent.set(id, { generation: ++generation, op, queuedAt });
    }
    // Um registro retido que a pessoa gravou ou excluiu agora já não está à espera de decisão.
    const held = readHeld();
    const waiting = held.filter((e) => !ops.some(([id]) => id === e.id));
    if (waiting.length !== held.length) writeHeld(waiting);
    setCurrent(applyOps(current, ops));
  }

  // Alterações locais feitas depois de `since`.
  const changesSince = (since) =>
    [...recent].filter(([, change]) => change.generation > since).map(([id, change]) => [id, change.op]);

  // Sem load em andamento, nenhuma alteração antiga precisa ser reaplicada.
  const pruneRecent = () => {
    const oldest = activeLoads.length ? Math.min(...activeLoads) : generation;
    for (const [id, change] of recent) if (change.generation <= oldest) recent.delete(id);
  };

  // synced: tudo confirmado; rejected: envios recusados pelo servidor (fora da fila);
  // denied: o banco negou o acesso à conta (login ligado) e os envios continuam na fila.
  const summarize = (results) => {
    const rejected = results.filter((r) => r.outcome === 'rejected').map((r) => r.rejection);
    const waiting = results.some((r) => r.outcome === 'retry');
    return {
      entries: view,
      synced: !waiting && !rejected.length,
      rejected,
      status: waiting ? 'pending' : status(),
      ...(results.some((r) => r.denied) && { denied: true }),
    };
  };

  async function commitAndSend(ops) {
    commit(ops);
    return summarize(await Promise.all(ops.map(([id]) => sendQueued(id))));
  }

  // Gravar um dia também exclui as outras cópias dessa data: a pessoa acabou de confirmar o
  // conteúdo do dia. O PUT vem primeiro, para que o dia nunca fique sem registro na nuvem.
  const saveOps = (entry) => [
    [entry.id, { type: 'upsert', entry }],
    ...current
      .filter((e) => e.date === entry.date && e.id !== entry.id)
      .map((e) => [e.id, { type: 'delete', date: e.date }]),
  ];

  return {
    pendingCount,

    // Registros atuais (memória, um por dia), já com as alterações locais.
    entries: () => view,

    // Envia o que estiver na fila e baixa a versão da nuvem.
    // Sem conexão, devolve a cópia local. Com o login ligado, `denied: true` diz que o banco negou
    // o acesso à conta (no envio da fila ou na leitura); a fila continua como está.
    //
    // O que mudar no aparelho durante o load (gravações e exclusões, terminadas ou não) prevalece
    // sobre o retrato da nuvem: as pendentes pela fila, as já confirmadas pelo contador de geração.
    async load() {
      const startedAt = generation;
      activeLoads.push(startedAt);
      let rejected = [];
      let denied = false;
      try {
        ({ rejected, denied } = await flushPending());
        const data = await db.request(['entries'], { json: true });
        const remote = Object.entries(data && typeof data === 'object' ? data : {})
          .map(([key, entry]) => normalizeEntry(entry, key))
          .filter(Boolean);
        const changed = changesSince(startedAt);
        const merged = applyOps(applyPending([...remote, ...holdMissing(remote, changed)]), changed);
        return { entries: setCurrent(merged), status: status(), rejected, ...(denied && { denied }) };
      } catch (error) {
        denied ||= isAccessDenied(error);
        const entries = setCurrent(applyPending(readCache(storage)));
        return { entries, status: 'offline', rejected, ...(denied && { denied }) };
      } finally {
        activeLoads.splice(activeLoads.indexOf(startedAt), 1);
        pruneRecent();
      }
    },

    // Registros que sumiram da nuvem e continuam só neste aparelho, à espera de uma decisão.
    heldCount: () => readHeld().length,

    // Envia de novo os registros retidos (pela fila, como qualquer gravação).
    restoreHeld() {
      return commitAndSend(readHeld().map((entry) => [entry.id, { type: 'upsert', entry }]));
    },

    // Aceita a exclusão: os retidos saem também deste aparelho.
    discardHeld() {
      const gone = new Set(readHeld().map((e) => e.id));
      writeHeld([]);
      return setCurrent(current.filter((e) => !gone.has(e.id)));
    },

    // A memória e a fila mudam na hora (antes do primeiro await); o envio acontece em seguida.
    save(entry) {
      return commitAndSend(saveOps(entry));
    },

    // Exclui o registro e as outras cópias do mesmo dia (senão uma delas apareceria no lugar).
    remove(id) {
      const date = current.find((e) => e.id === id)?.date;
      const copies = date ? current.filter((e) => e.date === date && e.id !== id).map((e) => e.id) : [];
      return commitAndSend([id, ...copies].map((key) => [key, { type: 'delete', ...(date && { date }) }]));
    },

    // Importação: todos os registros entram na fila antes do primeiro envio e são enviados um
    // a um. Sem conexão, para no primeiro erro (o resto continua na fila); um registro recusado
    // pelo servidor não impede os seguintes.
    async saveMany(entries, onProgress = () => {}) {
      const groups = entries.map(saveOps);
      commit(groups.flat());
      const results = [];
      let done = 0;
      for (const ops of groups) {
        for (const [id] of ops) {
          if (results.some((r) => r.outcome === 'retry')) break;
          results.push(await sendQueued(id));
        }
        onProgress(++done);
      }
      return { ...summarize(results), unsynced: entries.filter((e) => readPending()[e.id]).length };
    },
  };
}
