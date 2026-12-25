import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_STEPS_KEY, createFirstStepsStore, firstSteps, shouldOfferLock } from './first-steps.js';

const AVAILABLE = { available: true, reason: null };
const NO_SCREEN_LOCK = { available: false, reason: 'no_screen_lock' };

// Um celular novo: entrou agora, com o banco aberto e nada configurado.
const situation = ({ bank, lock, reminder } = {}) => ({
  bank: { signedIn: true, status: 'open', wasOpen: true, waiting: false, ...bank },
  lock: { supported: true, enabled: false, device: AVAILABLE, ...lock },
  reminder: { isNative: true, enabled: false, notifications: 'prompt', ...reminder },
});
const steps = (changes) => firstSteps(situation(changes));
const ids = (result) => result.steps.map((step) => (step.done ? `${step.id} ✓` : step.id));

test('celular novo: os três passos, começando pelo banco', () => {
  assert.deepEqual(steps(), {
    ready: true,
    steps: [
      { id: 'bank', done: false },
      { id: 'lock', done: false },
      { id: 'reminder', done: false },
    ],
    current: 'bank',
    position: 1,
    finished: false,
  });
});

test('cada passo é marcado pelo estado do app, em qualquer ordem', () => {
  const closed = steps({ bank: { status: 'locked' } });
  assert.deepEqual(ids(closed), ['bank ✓', 'lock', 'reminder']);
  assert.equal(closed.current, 'lock');
  assert.equal(closed.position, 2);

  const outOfOrder = steps({ lock: { enabled: true } });
  assert.deepEqual(ids(outOfOrder), ['bank', 'lock ✓', 'reminder']);
  assert.equal(outOfOrder.current, 'bank');
  assert.equal(outOfOrder.position, 2);

  const last = steps({ bank: { status: 'locked' }, lock: { enabled: true } });
  assert.equal(last.current, 'reminder');
  assert.equal(last.position, 3);
  assert.equal(last.finished, false);
});

test('tudo feito encerra o cartão', () => {
  const done = steps({
    bank: { status: 'locked' },
    lock: { enabled: true },
    reminder: { enabled: true, notifications: 'granted' },
  });
  assert.deepEqual(ids(done), ['bank ✓', 'lock ✓', 'reminder ✓']);
  assert.equal(done.current, null);
  assert.equal(done.finished, true);
});

test('fechar o banco: só com login, e só se o app o viu aberto', () => {
  assert.deepEqual(ids(steps({ bank: { signedIn: false } })), ['lock', 'reminder']);
  assert.deepEqual(ids(steps({ bank: { status: 'locked', wasOpen: false } })), ['lock', 'reminder']);
  // Não deu para conferir: o passo não aparece.
  const unknown = steps({ bank: { status: null, wasOpen: false } });
  assert.equal(unknown.ready, true);
  assert.deepEqual(ids(unknown), ['lock', 'reminder']);
});

test('sem saber do banco, o resto feito não encerra o cartão (ele pode estar aberto)', () => {
  const rest = { lock: { enabled: true }, reminder: { enabled: true, notifications: 'granted' } };
  assert.equal(steps({ ...rest, bank: { status: null, wasOpen: false } }).finished, false);
  assert.equal(steps({ ...rest, bank: { status: 'locked', wasOpen: false } }).finished, true);
  assert.equal(steps({ ...rest, bank: { signedIn: false, status: null } }).finished, true);
});

test('digital e lembrete: só no app Android, e a digital só num aparelho capaz', () => {
  const site = { lock: { supported: false, device: null }, reminder: { isNative: false } };
  assert.deepEqual(ids(steps(site)), ['bank']);
  assert.deepEqual(steps({ ...site, bank: { signedIn: false } }), {
    ready: true,
    steps: [],
    current: null,
    position: 0,
    finished: false,
  });
  assert.deepEqual(ids(steps({ lock: { device: NO_SCREEN_LOCK } })), ['bank', 'reminder']);
});

test('lembrete ligado sem a permissão do Android continua pendente', () => {
  for (const notifications of ['prompt', 'denied'])
    assert.deepEqual(ids(steps({ reminder: { enabled: true, notifications } })), ['bank', 'lock', 'reminder']);
  for (const notifications of ['granted', 'unavailable'])
    assert.deepEqual(ids(steps({ reminder: { enabled: true, notifications } })), ['bank', 'lock', 'reminder ✓']);
});

test('enquanto falta saber alguma coisa, o cartão espera', () => {
  assert.equal(steps({ bank: { status: null, waiting: true } }).ready, false);
  assert.equal(steps({ bank: { waiting: true } }).ready, false); // resposta antiga, sendo conferida
  assert.equal(steps({ lock: { device: null } }).ready, false);
  assert.equal(steps({ reminder: { enabled: true, notifications: 'checking' } }).ready, false);
  // Já se sabe o bastante: o bloqueio ligado, o lembrete desligado.
  assert.equal(steps({ lock: { enabled: true, device: null } }).ready, true);
  assert.equal(steps({ reminder: { notifications: 'checking' } }).ready, true);
});

test('dispensado ou terminado fica guardado; qualquer outro texto não vale', () => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const open = () => createFirstStepsStore({ storage, events: null });
  assert.equal(open().get(), null);
  open().set('dismissed');
  assert.equal(data.get(FIRST_STEPS_KEY), 'dismissed');
  assert.equal(open().get(), 'dismissed');
  data.set(FIRST_STEPS_KEY, 'outra coisa');
  assert.equal(open().get(), null);
});

test('a pergunta da digital: logo depois de entrar, uma vez, num aparelho capaz e sem bloqueio', () => {
  const yes = { signedInNow: true, asked: false, lock: { supported: true, enabled: false, device: AVAILABLE } };
  assert.equal(shouldOfferLock(yes), true);
  assert.equal(shouldOfferLock({ ...yes, signedInNow: false }), false);
  assert.equal(shouldOfferLock({ ...yes, asked: true }), false);
  for (const lock of [{ supported: false }, { enabled: true }, { device: null }, { device: NO_SCREEN_LOCK }])
    assert.equal(shouldOfferLock({ ...yes, lock: { ...yes.lock, ...lock } }), false, JSON.stringify(lock));
});
