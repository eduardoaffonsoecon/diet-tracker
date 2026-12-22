// Valor guardado só neste aparelho, numa única chave do localStorage, com aviso para as telas
// abertas (subscribe) e para as outras abas (evento "storage"). Base do registro privado
// (private-log.js) e das preferências dele (private-prefs.js).
//
// Nada aqui fala com a rede. Todo acesso ao armazenamento fica em try/catch: com o localStorage
// bloqueado (modo privado, cota cheia), o valor vale em memória até o app fechar.

// Hora atribuída ao que foi lido de um formato antigo, sem hora: mais velha que qualquer mudança
// real, então a primeira mudança com hora ganha dela.
export const LEGACY_AT = '2000-01-01T00:00:00.000Z';

// Hora válida → ISO em UTC ("2026-01-03T22:10:00.000Z"), que também ordena como texto; senão, null.
export function cleanTimestamp(value) {
  if (typeof value !== 'string' || !value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

// A hora de uma mudança feita agora: `now` (ISO) ou, se o relógio do aparelho andou para trás, um
// milissegundo depois de `previous`. Assim a mudança mais recente sempre ganha da anterior.
export function stampAfter(previous, now) {
  const stamp = cleanTimestamp(now) ?? new Date().toISOString();
  return previous && previous >= stamp ? new Date(Date.parse(previous) + 1).toISOString() : stamp;
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

// Quem emite o evento "storage" (a janela). Fora do navegador (testes), ninguém.
const defaultEvents = () => (typeof globalThis.addEventListener === 'function' ? globalThis : null);

// `parse(texto | null)` devolve sempre um valor válido (o padrão, se o texto for lixo);
// `serialize(valor)` devolve o texto a gravar, ou null para apagar a chave.
export function createDeviceStore({ key, parse, serialize, storage = defaultStorage(), events = defaultEvents() }) {
  let cached; // undefined = ler de novo do armazenamento
  let stale; // último valor interpretado (reaproveitado se o texto não mudou)
  let cachedRaw = null; // o texto que deu origem a `cached`
  let persistent = true;
  const listeners = new Set();

  const readRaw = () => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null; // leitura bloqueada: segue com o padrão
    }
  };

  // Só interpreta de novo se o texto guardado mudou: sem mudança, a referência continua a mesma.
  const read = () => {
    if (cached === undefined) {
      const raw = readRaw();
      if (raw !== cachedRaw || stale === undefined) stale = parse(raw);
      cachedRaw = raw;
      cached = stale;
    }
    return cached;
  };

  const emit = () => {
    for (const listener of [...listeners]) listener();
  };

  // Outra aba gravou (ou limpou tudo, quando `key` é null): relê na próxima consulta.
  const onStorage = (event) => {
    if (event.key !== null && event.key !== key) return;
    if (event.storageArea && storage && event.storageArea !== storage) return;
    if (!persistent) return; // o que vale está só na memória desta aba
    cached = undefined;
    emit();
  };

  return {
    // Mesma referência enquanto nada mudar (serve de snapshot para o useSyncExternalStore).
    get: read,

    // Antes de alterar: descarta a cópia em memória para partir do que está gravado agora
    // (outra aba pode ter gravado sem que o evento "storage" tenha chegado).
    refresh() {
      if (persistent && storage) cached = undefined;
      return read();
    },

    // Grava e avisa quem está ouvindo. Devolve false se o valor ficou só na memória.
    set(value) {
      cached = value;
      stale = value;
      try {
        if (!storage) throw new Error('sem armazenamento');
        const text = serialize(value);
        if (text === null) storage.removeItem(key);
        else storage.setItem(key, text);
        cachedRaw = text;
        persistent = true;
      } catch {
        persistent = false;
      }
      emit();
      return persistent;
    },

    // false depois de uma gravação que não coube ou foi bloqueada.
    persistent: () => persistent,

    subscribe(listener) {
      if (listeners.size === 0) events?.addEventListener('storage', onStorage);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) events?.removeEventListener('storage', onStorage);
      };
    },
  };
}
