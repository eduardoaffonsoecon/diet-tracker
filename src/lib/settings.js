// Ajustes do app (metas), sincronizados entre aparelhos.
//
// Ficam em /users/{userId}/settings.json no Firebase, fora de /entries: o app antigo só escreve
// em /entries.json e não apaga este nó. Uma cópia fica no localStorage ('diet-settings'), então
// o app abre já com os ajustes certos, mesmo offline.
//
// Sem conexão, a alteração fica marcada como pendente ('diet-settings-pending') e é reenviada
// na próxima sincronização. Enquanto houver alteração pendente, a versão local prevalece sobre
// a da nuvem.
//
// Preferências do aparelho (como a vibração) não ficam aqui: veja haptics.js.
import { CHEAT_LIMIT_PER_WEEK } from './constants.js';

export const SETTINGS_KEY = 'diet-settings';
export const SETTINGS_PENDING_KEY = 'diet-settings-pending';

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
}) {
  const url = `${baseUrl}/users/${encodeURIComponent(userId)}/settings.json`;

  const readCache = () => {
    try {
      const raw = storage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const readPending = () => {
    try {
      return storage.getItem(SETTINGS_PENDING_KEY) === '1';
    } catch {
      return false;
    }
  };

  const cached = readCache();
  let settings = normalizeSettings(cached);
  let updatedAt = typeof cached?.updatedAt === 'string' ? cached.updatedAt : null;
  let pending = readPending();
  let version = 0; // muda a cada alteração local, para saber se o envio levou a versão mais nova
  let flushing = null;
  let again = false;

  const persist = () => {
    try {
      storage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, ...(updatedAt && { updatedAt }) }));
    } catch {
      // Armazenamento cheio ou bloqueado (modo privado): segue só com a memória.
    }
  };
  const setPending = (value) => {
    pending = value;
    try {
      if (value) storage.setItem(SETTINGS_PENDING_KEY, '1');
      else storage.removeItem(SETTINGS_PENDING_KEY);
    } catch {
      // idem
    }
  };

  async function request(options) {
    const response = await fetchImpl(url, options);
    if (!response.ok) throw new Error(`Firebase respondeu ${response.status}`);
    return response;
  }

  // Envia a versão local. Um envio por vez: alterações feitas durante o envio (toques seguidos
  // no +/−) saem logo depois, e a nuvem termina sempre com a última versão.
  function push() {
    if (flushing) {
      again = true;
      return flushing;
    }
    flushing = (async () => {
      try {
        do {
          again = false;
          const sent = version;
          await request({
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...settings, updatedAt }),
          });
          if (sent === version) setPending(false);
        } while (again);
        return true;
      } catch {
        return false; // sem conexão: continua pendente
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  }

  const status = () => (pending ? 'pending' : 'synced');

  return {
    get: () => settings,
    pendingCount: () => (pending ? 1 : 0),

    // Envia o que estiver pendente e baixa a versão da nuvem. Sem conexão, fica com a cópia local.
    async load() {
      if (pending && !(await push())) return { settings, status: 'offline' };
      try {
        const data = await (await request()).json();
        // Uma alteração feita durante o download é mais nova que ele.
        if (!pending) {
          settings = normalizeSettings(data);
          updatedAt = typeof data?.updatedAt === 'string' ? data.updatedAt : null;
          persist();
        }
        return { settings, status: status() };
      } catch {
        return { settings, status: 'offline' };
      }
    },

    // A cópia local muda na hora (antes do primeiro await); o envio acontece em seguida.
    save(patch) {
      const next = normalizeSettings({ ...settings, ...patch });
      if (sameSettings(next, settings)) return Promise.resolve({ settings, synced: !pending });
      settings = next;
      updatedAt = now().toISOString();
      version++;
      persist();
      setPending(true);
      return push().then((synced) => ({ settings, synced }));
    },
  };
}
