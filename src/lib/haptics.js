// Retorno tátil ao tocar em ações (salvar, excluir, alternar opções).
//
// - No app Android, é o retorno tátil nativo (View.performHapticFeedback, pelo plugin DietNative): não
//   pede permissão e segue o ajuste de vibração do sistema. O navigator.vibrate não serve lá: dentro do
//   app ele só vibra com a permissão VIBRATE, que o app não declara, e falha em silêncio.
// - No site, é o navigator.vibrate, onde o navegador oferece (Android); nos outros, não faz nada.
//
// É uma preferência do aparelho, não da conta: fica no localStorage e não vai para o Firebase.

const KEY = 'diet-haptics';

// A ponte com o app Android. Este módulo não a importa: telas que não podem alcançar código que faz
// requisições usam o retorno tátil. Quem a entrega é a própria ponte, ao carregar (src/native/index.js).
let nativeApp = { isNativeApp: () => false, performHaptic: () => false };

export function setNativeHaptics(native) {
  nativeApp = native;
}

// O que o toque significa. No app, cada um vira uma constante do Android (haptics/Haptics.kt); no site,
// uma duração (ou um padrão) em milissegundos.
const WEB_PATTERNS = {
  tap: 10, // toque leve: excluir, desfazer, disparar a câmera
  toggleOn: 10, // um interruptor ou um botão de escolha ligou
  toggleOff: 10, // …ou desligou
  confirm: 20, // deu certo: o registro foi salvo
  reject: [25, 50, 25], // não deu certo: o servidor recusou
};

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

// kind: 'tap' | 'toggleOn' | 'toggleOff' | 'confirm' | 'reject' (outro valor vale como 'tap').
export function haptic(
  kind = 'tap',
  { storage = defaultStorage(), navigator = globalThis.navigator, native = nativeApp } = {},
) {
  if (!hapticsEnabled(storage)) return;
  const known = Object.hasOwn(WEB_PATTERNS, kind) ? kind : 'tap';
  if (native.isNativeApp()) {
    native.performHaptic(known);
    return;
  }
  try {
    navigator?.vibrate?.(WEB_PATTERNS[known]);
  } catch {
    // Alguns navegadores lançam erro sem interação recente; a vibração é só um detalhe.
  }
}

export const tap = (options) => haptic('tap', options);

// Para o onClick (fase de bolha) do <main> em App.jsx: responde ao toque em um switch ou em um botão
// de escolha (aria-pressed). Na bolha, o handler do próprio botão já rodou, então vale a preferência
// recém-alterada (desligar a vibração não vibra; ligar, sim).
// O que o toque fez só aparece quando a tela se refaz, logo depois: se o controle ligou, 'toggleOn'; se
// desligou, 'toggleOff'; se ficou como estava (a opção já escolhida de um grupo), o toque leve.
const afterRender = (run) => setTimeout(run, 0);

export function tapOnToggle(event, { defer = afterRender, ...options } = {}) {
  const control = event.target?.closest?.('[role="switch"], button[aria-pressed]');
  if (!control) return;
  const state = () => control.getAttribute?.('aria-checked') ?? control.getAttribute?.('aria-pressed') ?? null;
  const before = state();
  defer(() => {
    const after = state();
    haptic(after === before ? 'tap' : after === 'true' ? 'toggleOn' : 'toggleOff', options);
  });
}

// A linha de apoio do interruptor "Vibração ao tocar" (Ajustes): o que este aparelho faz de fato.
export function hapticsHint({ navigator = globalThis.navigator, native = nativeApp } = {}) {
  // No app quem decide é o Android: com a vibração de toque desligada no sistema, nada vibra.
  if (native.isNativeApp()) return 'Segue o ajuste de vibração do celular';
  return typeof navigator?.vibrate === 'function'
    ? 'Ao salvar, excluir e alternar opções'
    : 'Este navegador não oferece vibração';
}
