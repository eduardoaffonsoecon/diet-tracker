// Backup no Google Drive: o que este aparelho lembra entre uma abertura e outra do app.
// Só dois fatos, no localStorage: se a pessoa ligou o backup aqui e quando foi a última
// sincronização completa. Nenhuma credencial fica guardada: o token de acesso vive só na memória
// (lib/drive-auth.js) e nunca passa por este módulo.
//
// Este módulo não fala com a rede e não conhece as fotos nem o registro privado: por isso as
// telas deles podem lê-lo para dizer onde os dados ficam ("neste aparelho e no seu Google Drive").
import { cleanTimestamp, createDeviceStore } from './device-store.js';

export const DRIVE_PREFS_KEY = 'diet-drive';

export const DEFAULT_DRIVE_PREFS = Object.freeze({ connected: false, lastSyncAt: null });

// Só os campos conhecidos, validados; o que não servir volta ao padrão.
export function normalizeDrivePrefs(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const connected = source.connected === true;
  return Object.freeze({ connected, lastSyncAt: connected ? cleanTimestamp(source.lastSyncAt) : null });
}

export function parseDrivePrefs(raw) {
  if (typeof raw !== 'string' || !raw) return DEFAULT_DRIVE_PREFS;
  try {
    const prefs = normalizeDrivePrefs(JSON.parse(raw));
    return prefs.connected ? prefs : DEFAULT_DRIVE_PREFS;
  } catch {
    return DEFAULT_DRIVE_PREFS;
  }
}

// Desligado, a chave some do armazenamento.
const serialize = (prefs) => (prefs.connected ? JSON.stringify(prefs) : null);

// `storage` e `events` são injetados nos testes (no app, o localStorage e a janela).
export function createDrivePrefs(options = {}) {
  const store = createDeviceStore({ key: DRIVE_PREFS_KEY, parse: parseDrivePrefs, serialize, ...options });
  return {
    get: store.get,
    // Altera só os campos informados: { lastSyncAt: '…' }.
    set(patch) {
      const next = normalizeDrivePrefs({ ...store.refresh(), ...patch });
      store.set(next.connected ? next : DEFAULT_DRIVE_PREFS);
      return store.get();
    },
    subscribe: store.subscribe,
  };
}

// As preferências deste aparelho.
export const drivePrefs = createDrivePrefs();
