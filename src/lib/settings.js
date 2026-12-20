// Ajustes do app (metas), sincronizados entre aparelhos.
//
// Ficam em /users/{userId}/settings.json no Firebase, fora de /entries: o app antigo só escreve
// em /entries.json e não apaga este nó. Uma cópia fica no localStorage ('diet-settings'), então
// o app abre já com os ajustes certos, mesmo offline.
//
// O envio é um PATCH só com os campos alterados neste aparelho: mudar uma meta aqui não desfaz
// a outra, alterada em outro aparelho. Os campos ainda não confirmados pela nuvem ficam em
// 'diet-settings-pending' (também offline) e são reenviados na próxima sincronização; enquanto
// estiverem pendentes, o valor local prevalece sobre o da nuvem.
//
// Preferências do aparelho (como a vibração) não ficam aqui: veja haptics.js.
import { CHEAT_LIMIT_PER_WEEK } from './constants.js';
import { REQUEST_TIMEOUT_MS, isRetryable, request } from './http.js';

export const SETTINGS_KEY = 'diet-settings';
export const SETTINGS_PENDING_KEY = 'diet-settings-pending'; // lista dos campos pendentes (JSON)

// Cada ajuste é um inteiro com valor padrão e faixa permitida.
export const SETTINGS_FIELDS = {
  cheatLimitPerWeek: { default: CHEAT_LIMIT_PER_WEEK, min: 0, max: 7 },
  // 0 = sem meta: nada muda na tela até a pessoa definir uma.
  exerciseDaysPerWeek: { default: 0, min: 0, max: 7 },
};

export const DEFAULT_SETTINGS = Object.freeze(
  Object.fromEntries(Object.entries(SETTINGS_FIELDS).map(([key, field]) => [key, field.default])),
);

const toNumber = (value) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
};

// Completa com os padrões o que falta ou é inválido e limita cada valor à sua faixa.
// Chaves desconhecidas são descartadas.
export function normalizeSettings(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const settings = {};
  for (const [key, field] of Object.entries(SETTINGS_FIELDS)) {
    const value = toNumber(source[key]);
    settings[key] = Number.isFinite(value)
      ? Math.min(field.max, Math.max(field.min, Math.round(value)))
      : field.default;
  }
  return settings;
}

export const sameSettings = (a, b) => Object.keys(SETTINGS_FIELDS).every((key) => a[key] === b[key]);

export function createSettingsStore({
  baseUrl,
  userId,
  storage = globalThis.localStorage,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => new Date(),
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const url = `${baseUrl}/users/${encodeURIComponent(userId)}/settings.json`;
  const FIELD_KEYS = Object.keys(SETTINGS_FIELDS);

  const readCache = () => {
    try {
      const raw = storage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  // Versões anteriores guardavam só "há pendência" ('1'): vale para todos os campos.
  const readDirty = () => {
    try {
      const raw = storage.getItem(SETTINGS_PENDING_KEY);
      if (!raw) return new Set();
      const fields = raw === '1' ? FIELD_KEYS : JSON.parse(raw);
      return new Set(Array.isArray(fields) ? fields.filter((key) => key in SETTINGS_FIELDS) : FIELD_KEYS);
    } catch {
      return new Set(FIELD_KEYS);
    }
  };

  const cached = readCache();
  let settings = normalizeSettings(cached);
  let updatedAt = typeof cached?.updatedAt === 'string' ? cached.updatedAt : null;
  const dirty = readDirty(); // campos alterados aqui que a nuvem ainda não confirmou
  // Sobe a cada alteração local do campo, para saber se o envio levou o valor mais novo.
  const versions = Object.fromEntries(FIELD_KEYS.map((key) => [key, 0]));
  let flushing = null;
  let again = false;

  const persist = () => {
    try {
      storage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, ...(updatedAt && { updatedAt }) }));
    } catch {
      // Armazenamento cheio ou bloqueado (modo privado): segue só com a memória.
    }
  };
  const persistDirty = () => {
    try {
      if (dirty.size) storage.setItem(SETTINGS_PENDING_KEY, JSON.stringify([...dirty]));
      else storage.removeItem(SETTINGS_PENDING_KEY);
    } catch {
      // idem
    }
  };

  // Envia os campos pendentes. Um envio por vez: alterações feitas durante o envio (toques
  // seguidos no +/−) saem logo depois, e a nuvem termina sempre com a última versão.
  // Resultado: { synced } ou, se o servidor recusar (4xx), { synced: false, rejected: true }.
  function push() {
    if (flushing) {
      again = true;
      return flushing;
    }
    flushing = (async () => {
      let fields = [];
      try {
        do {
          again = false;
          fields = [...dirty];
          if (!fields.length) break;
          const sent = Object.fromEntries(fields.map((key) => [key, versions[key]]));
          await request(fetchImpl, url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...Object.fromEntries(fields.map((key) => [key, settings[key]])),
              ...(updatedAt && { updatedAt }),
            }),
            timeoutMs,
          });
          for (const key of fields) if (versions[key] === sent[key]) dirty.delete(key);
          persistDirty();
        } while (again);
        return { synced: true };
      } catch (error) {
        if (isRetryable(error)) return { synced: false }; // sem conexão: continua pendente
        // Recusado: reenviar daria o mesmo erro. O próximo load traz a versão da nuvem.
        for (const key of fields) dirty.delete(key);
        persistDirty();
        return { synced: false, rejected: true };
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  }

  const status = () => (dirty.size ? 'pending' : 'synced');

  // Valores da nuvem, menos os campos em que `keepLocal` diz que a versão local é mais nova.
  const applyRemote = (data, keepLocal) => {
    const remote = normalizeSettings(data);
    const kept = FIELD_KEYS.filter(keepLocal);
    const next = Object.fromEntries(FIELD_KEYS.map((key) => [key, kept.includes(key) ? settings[key] : remote[key]]));
    if (!sameSettings(next, settings)) settings = next;
    if (!kept.length) updatedAt = typeof data?.updatedAt === 'string' ? data.updatedAt : null;
    persist();
  };

  return {
    get: () => settings,
    pendingCount: () => (dirty.size ? 1 : 0),

    // Envia o que estiver pendente e baixa a versão da nuvem. Sem conexão, fica com a cópia local.
    async load() {
      if (dirty.size) {
        const pushed = await push();
        if (!pushed.synced && !pushed.rejected) return { settings, status: 'offline' };
      }
      // Versão de cada campo antes do download: um campo alterado durante ele é mais novo que a
      // resposta, mesmo que o envio já tenha terminado (e o campo não esteja mais pendente).
      const before = { ...versions };
      try {
        const data = await request(fetchImpl, url, { json: true, timeoutMs });
        applyRemote(data, (key) => dirty.has(key) || versions[key] !== before[key]);
        return { settings, status: status() };
      } catch {
        return { settings, status: 'offline' };
      }
    },

    // A cópia local muda na hora (antes do primeiro await); o envio acontece em seguida.
    save(patch) {
      const next = normalizeSettings({ ...settings, ...patch });
      const changed = FIELD_KEYS.filter((key) => next[key] !== settings[key]);
      if (!changed.length) return Promise.resolve({ settings, synced: !dirty.size });
      settings = next;
      updatedAt = now().toISOString();
      for (const key of changed) {
        versions[key]++;
        dirty.add(key);
      }
      persist();
      persistDirty();
      return push().then((result) => ({ settings, ...result }));
    },
  };
}
