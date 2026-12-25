// O banco está aberto ou protegido? A última resposta fica guardada neste aparelho, para o app saber
// disso sem perguntar a cada abertura.
//
// Quem pergunta é cloud.checkOpen (lib/database.js): um GET sem login e sem dados. Dois lugares usam a
// resposta: a conta em Ajustes, que confere sempre que é aberta (check), e os primeiros passos do
// Registrar, que só conferem quando vale a pena (checkIfDue):
// - nunca houve resposta: confere;
// - aberto: confere de novo depois de um dia (as regras podem ter sido publicadas em outro lugar);
// - protegido: não confere mais.
// Uma conferência que falha (sem conexão) não muda a resposta guardada.
//
// No localStorage: { "status": "open" | "locked", "at": "2026-12-25T10:00:00.000Z", "wasOpen": true }.
// wasOpen: o app já viu este banco aberto (é o que diz se fechá-lo foi um passo da pessoa).
import { cleanTimestamp, createDeviceStore } from './device-store.js';

export const BANK_CHECK_KEY = 'diet-bank-check';
export const RECHECK_MS = 24 * 60 * 60 * 1000;

const NONE = Object.freeze({ status: null, at: null, wasOpen: false });

export function parseBankCheck(raw) {
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    // Texto estragado: como se nunca tivesse conferido.
  }
  const at = cleanTimestamp(data?.at);
  if (!at || !['open', 'locked'].includes(data.status)) return NONE;
  return Object.freeze({ status: data.status, at, wasOpen: data.status === 'open' || data.wasOpen === true });
}

export function isBankCheckDue({ status, at }, now) {
  if (status === null) return true;
  if (status === 'locked') return false;
  const age = now - Date.parse(at);
  return age >= RECHECK_MS || age < 0; // relógio que andou para trás: confere
}

// `probe` devolve 'open', 'locked' ou 'unknown' (não deu para conferir).
export function createBankCheck({ probe, now = () => Date.now(), ...device }) {
  const store = createDeviceStore({ key: BANK_CHECK_KEY, parse: parseBankCheck, serialize: JSON.stringify, ...device });
  const listeners = new Set();
  let latest = 0; // só a conferência mais recente vale
  let checking = false;
  let failed = false; // a última conferência não teve resposta
  let settled = false; // nesta abertura do app já se sabe o que dava para saber
  let state = null;

  const snapshot = () => {
    const saved = store.get();
    const next = {
      status: saved.status,
      wasOpen: saved.wasOpen,
      checking,
      failed,
      waiting: !settled && isBankCheckDue(saved, now()),
    };
    if (!state || Object.keys(next).some((key) => next[key] !== state[key])) state = Object.freeze(next);
    return state;
  };
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };

  async function check() {
    const id = ++latest;
    checking = true;
    emit();
    const answer = await Promise.resolve()
      .then(probe)
      .catch(() => 'unknown');
    if (id !== latest) return answer;
    checking = false;
    settled = true;
    failed = answer !== 'open' && answer !== 'locked';
    if (!failed) {
      const wasOpen = answer === 'open' || store.get().wasOpen;
      store.set(Object.freeze({ status: answer, at: new Date(now()).toISOString(), wasOpen }));
    }
    emit();
    return answer;
  }

  return {
    // { status: 'open' | 'locked' | null, wasOpen, checking, failed, waiting }.
    // waiting: a resposta guardada não basta, e a desta abertura ainda não chegou.
    // O objeto só muda quando algo muda.
    getState: snapshot,
    check,
    // canAsk: dá para perguntar agora (com internet). Se não dá, vale o que está guardado.
    checkIfDue(canAsk = true) {
      if (checking) return;
      if (canAsk && isBankCheckDue(store.get(), now())) check();
      else if (!settled) {
        settled = true;
        emit();
      }
    },
    subscribe(listener) {
      const stop = store.subscribe(listener);
      listeners.add(listener);
      return () => {
        stop();
        listeners.delete(listener);
      };
    },
  };
}
