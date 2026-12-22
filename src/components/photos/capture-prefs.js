// Preferências da câmera das fotos de progresso: valem só para este aparelho (localStorage), como
// a vibração em lib/haptics.js. Não vão para o Firebase.
const KEY = 'diet-photo-prefs';

export const TIMER_OPTIONS = [0, 3, 10];
// 10 s por padrão: dá tempo de apoiar o celular e se afastar para o corpo inteiro caber.
const DEFAULTS = { timer: 10, ghost: false, sound: true, guideSeen: false };

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

let memory = {}; // vale quando o armazenamento está bloqueado (modo privado)

export function readCapturePrefs(storage = defaultStorage()) {
  let stored = {};
  try {
    const parsed = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed;
  } catch {
    // Valor ilegível: usa os padrões.
  }
  const prefs = { ...DEFAULTS, ...stored, ...memory };
  return {
    timer: TIMER_OPTIONS.includes(prefs.timer) ? prefs.timer : DEFAULTS.timer,
    ghost: prefs.ghost === true,
    sound: prefs.sound !== false,
    guideSeen: prefs.guideSeen === true,
  };
}

export function saveCapturePrefs(patch, storage = defaultStorage()) {
  memory = { ...memory, ...patch };
  const next = { ...readCapturePrefs(storage), ...patch };
  try {
    storage?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Só na memória.
  }
  return next;
}
