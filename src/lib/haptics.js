// Vibração curta ao tocar em ações (salvar, excluir, alternar opções).
// Só funciona onde o navegador oferece navigator.vibrate (Android); nos outros, não faz nada.
//
// É uma preferência do aparelho, não da conta: fica no localStorage e não vai para o Firebase.
const KEY = 'diet-haptics';

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

let memory = null; // vale quando o armazenamento está bloqueado (modo privado)

export function hapticsEnabled(storage = defaultStorage()) {
  try {
    const stored = storage?.getItem(KEY);
    if (stored) return stored !== 'off';
  } catch {
    // segue para a memória
  }
  return memory ?? true; // ligado por padrão
}

export function setHapticsEnabled(enabled, storage = defaultStorage()) {
  memory = enabled;
  try {
    storage?.setItem(KEY, enabled ? 'on' : 'off');
  } catch {
    // só na memória
  }
}

export function tap({ storage = defaultStorage(), navigator = globalThis.navigator } = {}) {
  if (!hapticsEnabled(storage)) return;
  try {
    navigator?.vibrate?.(10);
  } catch {
    // Alguns navegadores lançam erro sem interação recente; a vibração é só um detalhe.
  }
}

// Para o onClick (fase de bolha) do <main> em App.jsx: vibra ao alternar um switch ou um botão
// de escolha (aria-pressed). Na bolha, o handler do próprio botão já rodou, então vale a
// preferência recém-alterada (desligar a vibração não vibra; ligar, sim).
export function tapOnToggle(event) {
  if (event.target?.closest?.('[role="switch"], button[aria-pressed]')) tap();
}
