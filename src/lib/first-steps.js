// Primeiros passos: o que falta para o app ficar pronto neste aparelho, um passo por vez.
//
// Regras puras do cartão do Registrar (components/FirstStepsCard.jsx) e da pergunta sobre a digital
// feita logo depois do login (components/LockOffer.jsx).
//
// - bank      fechar o banco. Só entra quando há login e o app viu o banco aberto;
// - lock      abrir com a digital (o bloqueio do app). Só no app Android, num aparelho capaz;
// - reminder  o lembrete diário de registro. Só no app Android.
//
// Cada passo é marcado pelo estado real do app, nunca pelo toque no botão. Enquanto falta saber
// alguma coisa (`ready` falso), o cartão não aparece: assim ele não surge para sumir em seguida.
import { createDeviceStore } from './device-store.js';

export const FIRST_STEPS_KEY = 'diet-first-steps';
// O cartão já se despediu: 'dismissed' (a pessoa dispensou) ou 'finished' (tudo feito). Nos dois casos
// não volta, nem se um passo for desfeito depois nos Ajustes.
const CLOSED = ['dismissed', 'finished'];

export const createFirstStepsStore = (device) =>
  createDeviceStore({
    key: FIRST_STEPS_KEY,
    parse: (raw) => (CLOSED.includes(raw) ? raw : null),
    serialize: (value) => value,
    ...device,
  });

// Cada função devolve true (feito), false (pendente), null (não se aplica) ou undefined (ainda não se sabe).
function bankStep({ signedIn, status, wasOpen, waiting }) {
  if (!signedIn) return null;
  if (waiting) return undefined;
  if (status === 'open') return false;
  return status === 'locked' && wasOpen ? true : null;
}

function lockStep({ supported, enabled, device }) {
  if (!supported) return null;
  if (enabled) return true;
  if (!device) return undefined;
  return device.available ? false : null;
}

// Ligado mas sem a permissão do Android, o lembrete não aparece: o passo continua pendente.
function reminderStep({ isNative, enabled, notifications }) {
  if (!isNative) return null;
  if (!enabled) return false;
  if (notifications === 'checking') return undefined;
  return notifications !== 'prompt' && notifications !== 'denied';
}

// Recebe a situação do app e devolve:
//   ready     dá para mostrar;
//   steps     [{ id, done }] dos passos que se aplicam, em ordem;
//   current   o id do primeiro pendente, ou null;
//   position  em que passo a pessoa está, de 1 a steps.length ("1 de 3");
//   finished  tudo feito, com certeza (não saber do banco não vale como feito).
export function firstSteps({ bank, lock, reminder }) {
  const found = [
    { id: 'bank', done: bankStep(bank) },
    { id: 'lock', done: lockStep(lock) },
    { id: 'reminder', done: reminderStep(reminder) },
  ];
  const ready = found.every((step) => step.done !== undefined);
  const steps = found.filter((step) => typeof step.done === 'boolean');
  const current = steps.find((step) => !step.done)?.id ?? null;
  const bankKnown = !bank.signedIn || bank.status !== null;
  return {
    ready,
    steps,
    current,
    position: Math.min(steps.filter((step) => step.done).length + 1, steps.length),
    finished: ready && bankKnown && steps.length > 0 && current === null,
  };
}

// Marca, só deste aparelho, de que a pergunta sobre a digital já foi feita.
export const LOCK_OFFER_KEY = 'diet-lock-offer';

// "Abrir com a digital?": uma vez por aparelho, logo depois de criar a conta ou entrar (não ao
// restaurar a sessão), se o celular consegue confirmar e o bloqueio está desligado.
export const shouldOfferLock = ({ signedInNow, asked, lock }) =>
  signedInNow && !asked && lock.supported && !lock.enabled && lock.device?.available === true;
