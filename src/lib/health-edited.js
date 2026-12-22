// Campos do Registrar em que a pessoa mexeu ({ 'AAAA-MM-DD': ['sleep' | 'exercise' | 'weight'] }): o
// preenchimento pelo Samsung Health não volta a eles. Fica no aparelho, para valer também depois que o
// Android encerra o app; os dias antigos saem sozinhos.
import { isISODate } from './dates.js';

export const HEALTH_EDITED_KEY = 'diet-health-edited';
const KEEP_DAYS = 45; // mais que os dias que o Health Connect deixa ler
const KEYS = ['sleep', 'exercise', 'weight'];

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function addHealthEdited(all, date, keys) {
  const known = all[date] ?? [];
  const added = keys.filter((key) => KEYS.includes(key) && !known.includes(key));
  return added.length ? { ...all, [date]: [...known, ...added] } : all;
}

export function loadHealthEdited(storage = defaultStorage()) {
  try {
    const stored = JSON.parse(storage?.getItem(HEALTH_EDITED_KEY) ?? '{}');
    return Object.entries(stored).reduce(
      (all, [date, keys]) => (isISODate(date) && Array.isArray(keys) ? addHealthEdited(all, date, keys) : all),
      {},
    );
  } catch {
    return {};
  }
}

// Só os dias mais recentes: a lista não cresce para sempre.
export function saveHealthEdited(all, storage = defaultStorage()) {
  const recent = Object.keys(all).sort().slice(-KEEP_DAYS);
  if (!recent.length) return;
  try {
    storage?.setItem(HEALTH_EDITED_KEY, JSON.stringify(Object.fromEntries(recent.map((date) => [date, all[date]]))));
  } catch {
    // sem armazenamento: vale até fechar o app
  }
}
