// Bloqueio do app (só no app Android): antes de mostrar o conteúdo, a pessoa confirma quem é com a
// digital, o rosto ou o bloqueio de tela do celular. Quem confere é o Android; aqui ficam só as
// regras de quando bloquear. A tela é components/AppLock.jsx e os ajustes, SecuritySettings.jsx.
//
// Preferências só deste aparelho (localStorage, nunca vão para a nuvem):
//   enabled        bloquear o app (padrão: desligado);
//   relock         depois de quanto tempo fora o app bloqueia de novo: 'immediate', '1m' (padrão) ou '5m';
//   hideInRecents  esconder o conteúdo nos apps recentes e bloquear capturas de tela (padrão: ligado;
//                  só vale com o bloqueio ligado).
//
// Regras:
// - Ao abrir o app com o bloqueio ligado, ele começa bloqueado e o aviso do sistema abre sozinho.
// - Ao voltar para o app, bloqueia de novo se ele ficou fora por pelo menos o tempo escolhido. O
//   tempo é a diferença entre a hora da pausa e a da volta (não um timer, que o WebView congela).
//   Relógio que andou para trás também bloqueia.
// - Sem laço de bloqueio: o aviso do sistema, a câmera, o seletor de arquivos, o compartilhar e as
//   telas do Health Connect também pausam e retomam o app. A volta que fecha uma pausa começada
//   antes de uma confirmação dar certo, até AUTH_GRACE_MS depois dela, é do próprio aviso e não
//   bloqueia; o mesmo vale para qualquer volta nos AUTH_SETTLE_MS seguintes ao fechamento do aviso
//   (há aparelhos que ainda pausam e retomam o app nesse instante). O resto fica por conta do tempo
//   escolhido: com "Imediatamente", cada saída pede a confirmação de novo, uma vez só.
// - Uma confirmação em andamento não segura o bloqueio: se o tempo fora já passou do escolhido, o app
//   bloqueia mesmo assim (uma resposta perdida não pode deixar o conteúdo aberto), e a confirmação
//   que der certo logo depois desbloqueia.
// - Voltar para o app com a tela de bloqueio aberta mostra o aviso de novo, menos quando a volta é
//   do aviso que acabou de fechar (cancelar não reabre o aviso sozinho: fica o botão).
// - Com o bloqueio ligado, o conteúdo é coberto assim que o app sai da tela (shielded), antes de se
//   saber se ele vai bloquear: ao voltar, a tela nunca mostra por um instante o que estava aberto.
// - Se o celular ficou sem bloqueio de tela, não há como confirmar: o bloqueio do app é desligado e
//   a pessoa é avisada uma vez (notice), em vez de ficar trancada do lado de fora.

export const LOCK_PREFS_KEY = 'diet-app-lock';

export const RELOCK_DELAYS = [
  { value: 'immediate', label: 'Imediatamente', ms: 0 },
  { value: '1m', label: '1 minuto', ms: 60_000 },
  { value: '5m', label: '5 minutos', ms: 5 * 60_000 },
];

export const DEFAULT_LOCK_PREFS = Object.freeze({ enabled: false, relock: '1m', hideInRecents: true });

// Até quanto tempo depois de o aviso do sistema fechar a volta ao app ainda pode ser a dele (só vale
// para a pausa que começou antes de o aviso fechar).
export const AUTH_GRACE_MS = 10_000;
// Logo depois de o aviso fechar, qualquer volta ao app ainda é tratada como a dele.
export const AUTH_SETTLE_MS = 2000;

// Textos do aviso do sistema.
export const LOCK_PROMPTS = {
  unlock: {
    title: 'Desbloquear o Diet Tracker',
    subtitle: 'Use sua digital, seu rosto ou o bloqueio de tela do celular',
  },
  enable: { title: 'Ativar o bloqueio do app', subtitle: 'Confirme que é você para ativar' },
  disable: { title: 'Desativar o bloqueio do app', subtitle: 'Confirme que é você para desativar' },
};

export const relockMs = (value) =>
  (RELOCK_DELAYS.find((delay) => delay.value === value) ?? RELOCK_DELAYS.find((d) => d.value === '1m')).ms;

// Aceita o texto guardado (JSON) ou o objeto; o que faltar ou vier estranho fica no padrão.
export function parseLockPrefs(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ...DEFAULT_LOCK_PREFS };
  return {
    enabled: data.enabled === true,
    relock: RELOCK_DELAYS.some((delay) => delay.value === data.relock) ? data.relock : DEFAULT_LOCK_PREFS.relock,
    hideInRecents: data.hideInRecents !== false,
  };
}

// Frase curta para a tentativa que não deu certo ({ result, reason } de authenticateWithDevice), ou
// null quando não há o que dizer (cancelado sem aviso na tela).
export function describeLockFailure(failure) {
  if (!failure || failure.result === 'success') return null;
  if (failure.result === 'cancelled') return failure.reason === 'background' ? null : 'Desbloqueio cancelado.';
  return (
    {
      lockout: 'Muitas tentativas. Aguarde alguns segundos e tente de novo.',
      lockout_permanent: 'Muitas tentativas. Use o PIN, o padrão ou a senha do celular.',
      timeout: 'O tempo para confirmar acabou.',
      no_screen_lock: 'O celular está sem bloqueio de tela.',
      unavailable: 'A confirmação do celular não está disponível agora.',
      unsupported: 'Este aparelho não oferece a confirmação por digital ou bloqueio de tela.',
    }[failure.reason] ?? 'Não foi possível confirmar.'
  );
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

// Uma confirmação mais nova tomou o lugar desta (toque em "Desbloquear" com outra em andamento).
const SUPERSEDED = Object.freeze({ result: 'cancelled', reason: 'superseded' });

// `native` são as funções de src/native/index.js (isNativeApp, getDeviceLockStatus,
// authenticateWithDevice, setSecureScreen); `now` devolve a hora em milissegundos.
export function createAppLock({
  native,
  storage = defaultStorage(),
  now = () => Date.now(),
  graceMs = AUTH_GRACE_MS,
  settleMs = AUTH_SETTLE_MS,
}) {
  const supported = native.isNativeApp() === true;
  const listeners = new Set();

  let prefs = { ...DEFAULT_LOCK_PREFS };
  try {
    prefs = parseLockPrefs(storage?.getItem(LOCK_PREFS_KEY));
  } catch {
    // Armazenamento bloqueado: vale o padrão (bloqueio desligado).
  }

  let state = Object.freeze({
    supported,
    ...prefs,
    // Fora do app Android não há o que bloquear, mesmo que a preferência exista.
    locked: supported && prefs.enabled,
    // O app está fora da tela com o bloqueio ligado: o conteúdo fica coberto até ele voltar.
    shielded: false,
    // Há uma confirmação em andamento (o aviso do sistema está, ou vai estar, na tela).
    authenticating: false,
    // Última tentativa de desbloquear que não deu certo: { result: 'cancelled' | 'failed', reason }.
    failure: null,
    // 'no_screen_lock': o bloqueio foi desligado porque o celular ficou sem bloqueio de tela.
    notice: null,
    // Última situação lida do aparelho ({ available, reason }); null enquanto ninguém perguntou.
    device: null,
  });

  let pausedAt = null; // hora em que o app saiu da tela
  let attempt = 0; // confirmação em andamento; uma mais nova invalida as anteriores
  let inFlight = false;
  let lastAuthEndAt = null; // hora em que o último aviso do sistema fechou
  let lastSuccessAt = null; // hora da última confirmação que deu certo
  let appliedSecure; // último valor enviado a setSecureScreen

  function update(patch) {
    const next = { ...state, ...patch };
    if (Object.keys(next).every((key) => next[key] === state[key])) return;
    state = Object.freeze(next);
    for (const listener of [...listeners]) listener();
  }

  function savePrefs(patch) {
    prefs = { ...prefs, ...patch };
    try {
      storage?.setItem(LOCK_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Sem armazenamento: vale só até fechar o app.
    }
    update(patch);
  }

  // A tela protegida acompanha os ajustes: só com o bloqueio ligado.
  function syncSecureScreen() {
    if (!supported) return;
    const secure = state.enabled && state.hideInRecents;
    if (secure === appliedSecure) return;
    appliedSecure = secure;
    Promise.resolve(native.setSecureScreen(secure)).catch(() => {});
  }

  // Confere o aparelho e mostra o aviso do sistema. Devolve { result, reason }, ou SUPERSEDED se
  // outra confirmação começou antes de esta terminar.
  async function confirm(prompt) {
    const id = ++attempt;
    inFlight = true;
    update({ authenticating: true });
    let outcome;
    let prompted = false;
    try {
      const device = await native.getDeviceLockStatus();
      if (id !== attempt) return SUPERSEDED;
      update({ device });
      if (!device.available && device.reason === 'no_screen_lock') {
        outcome = { result: 'failed', reason: 'no_screen_lock' };
      } else {
        prompted = true;
        outcome = await native.authenticateWithDevice(prompt);
      }
    } catch {
      outcome = { result: 'failed', reason: 'error' };
    }
    if (id !== attempt) return SUPERSEDED;
    inFlight = false;
    // Sem aviso na tela (app em segundo plano), não há volta do aviso para ignorar.
    if (prompted && outcome.reason !== 'background') {
      lastAuthEndAt = now();
      if (outcome.result === 'success') lastSuccessAt = lastAuthEndAt;
    }
    update({ authenticating: false });
    return outcome;
  }

  function disableWithoutScreenLock({ notice = true } = {}) {
    savePrefs({ enabled: false });
    update({ locked: false, shielded: false, failure: null, notice: notice ? 'no_screen_lock' : state.notice });
    syncSecureScreen();
  }

  // Pede a confirmação para sair da tela de bloqueio. `manual`: toque em "Desbloquear", que vale
  // mesmo com outra confirmação em andamento (se a resposta dela se perdeu, o botão não fica preso).
  async function unlock({ manual = false } = {}) {
    if (!state.locked) return;
    if (inFlight && !manual) return;
    update({ failure: null });
    const outcome = await confirm(LOCK_PROMPTS.unlock);
    if (outcome === SUPERSEDED || !state.locked) return;
    if (outcome.result === 'success') update({ locked: false, failure: null });
    else if (outcome.reason === 'no_screen_lock') disableWithoutScreenLock();
    else update({ failure: outcome });
  }

  function lock() {
    update({ locked: true, shielded: false, failure: null });
    return unlock();
  }

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // Ao abrir o app: aplica a tela protegida e, se começou bloqueado, mostra o aviso do sistema.
    start() {
      syncSecureScreen();
      return state.locked ? unlock() : Promise.resolve();
    },

    // O app saiu da tela. Vale a primeira pausa até a próxima volta.
    pause() {
      if (pausedAt === null) pausedAt = now();
      if (supported && state.enabled && !state.locked) update({ shielded: true });
    },

    // O app voltou para a tela.
    resume() {
      const at = now();
      const since = pausedAt;
      pausedAt = null;
      // Sem pausa registrada não há tempo fora para medir.
      if (!supported || !state.enabled || since === null) {
        update({ shielded: false });
        return;
      }
      // A volta é do próprio aviso do sistema quando ele acabou de fechar, ou quando a pausa começou
      // antes de ele fechar e ele fechou há pouco.
      const closes = (endedAt) =>
        endedAt !== null && at >= endedAt && (at - endedAt < settleMs || (since <= endedAt && at - endedAt < graceMs));
      if (state.locked) {
        if (!inFlight && !closes(lastAuthEndAt)) unlock();
        return;
      }
      const away = at - since;
      // Bloquear e descobrir acontecem na mesma mudança de estado: o conteúdo não aparece no meio.
      if (!closes(lastSuccessAt) && (away < 0 || away >= relockMs(state.relock))) lock();
      else update({ shielded: false });
    },

    unlock: () => unlock({ manual: true }),

    // Liga ou desliga o bloqueio; nos dois casos, só depois de uma confirmação que deu certo.
    // Devolve { ok: true } ou { ok: false, result, reason } (o mesmo formato de authenticateWithDevice).
    async setEnabled(on) {
      const enabled = on === true;
      if (!supported) return { ok: false, result: 'failed', reason: 'unsupported' };
      if (enabled === state.enabled) return { ok: true };
      if (inFlight) return { ok: false, result: 'cancelled', reason: null };
      const outcome = await confirm(enabled ? LOCK_PROMPTS.enable : LOCK_PROMPTS.disable);
      if (outcome === SUPERSEDED) return { ok: false, result: 'cancelled', reason: null };
      if (outcome.result === 'success') {
        savePrefs({ enabled });
        // Desligado, nada mais fica bloqueado nem coberto (o app pode ter saído da tela, ou
        // bloqueado, enquanto o aviso estava aberto).
        if (!enabled) update({ locked: false, shielded: false, failure: null });
        syncSecureScreen();
        return { ok: true };
      }
      // Sem bloqueio de tela não há com o que confirmar: desligar é só registrar o que já é fato.
      if (!enabled && outcome.reason === 'no_screen_lock') {
        disableWithoutScreenLock({ notice: false });
        return { ok: true };
      }
      return { ok: false, ...outcome };
    },

    setRelock(value) {
      if (RELOCK_DELAYS.some((delay) => delay.value === value)) savePrefs({ relock: value });
    },

    setHideInRecents(on) {
      savePrefs({ hideInRecents: on === true });
      syncSecureScreen();
    },

    // Situação do aparelho, para os Ajustes. Se o bloqueio de tela sumiu com o app aberto, o
    // bloqueio do app é desligado aqui mesmo.
    async refreshDevice() {
      if (!supported) return null;
      let device;
      try {
        device = await native.getDeviceLockStatus();
      } catch {
        device = { available: false, reason: 'unavailable' };
      }
      update({ device });
      if (state.enabled && !state.locked && !inFlight && !device.available && device.reason === 'no_screen_lock') {
        disableWithoutScreenLock();
      }
      return device;
    },

    dismissNotice() {
      update({ notice: null });
    },
  };
}
