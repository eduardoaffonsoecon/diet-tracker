import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BANK_CHECK_KEY, RECHECK_MS, createBankCheck, isBankCheckDue, parseBankCheck } from './bank-check.js';

const NOW = Date.parse('2026-12-25T12:00:00.000Z');
const ago = (ms) => new Date(NOW - ms).toISOString();

const memory = (value) => {
  const data = new Map(value === undefined ? [] : [[BANK_CHECK_KEY, JSON.stringify(value)]]);
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, text) => data.set(key, text),
    removeItem: (key) => data.delete(key),
    saved: () => JSON.parse(data.get(BANK_CHECK_KEY) ?? 'null'),
  };
};

// Um banco cujas respostas saem da lista, em ordem; conta as perguntas.
function setup(answers = [], stored) {
  const storage = memory(stored);
  const asked = { count: 0 };
  const probe = () => {
    asked.count++;
    const answer = answers.shift();
    return answer instanceof Error ? Promise.reject(answer) : answer;
  };
  const bank = createBankCheck({ probe, storage, events: null, now: () => NOW });
  return { bank, storage, asked };
}

test('texto estragado ou incompleto vale como nunca conferido', () => {
  const none = { status: null, at: null, wasOpen: false };
  for (const raw of [
    null,
    '',
    '{',
    '[]',
    '"open"',
    '{"status":"open"}',
    '{"status":"outro","at":"2026-12-25T10:00:00Z"}',
  ])
    assert.deepEqual(parseBankCheck(raw), none, String(raw));
  assert.deepEqual(parseBankCheck('{"status":"locked","at":"2026-12-25T10:00:00Z","wasOpen":"sim"}'), {
    status: 'locked',
    at: '2026-12-25T10:00:00.000Z',
    wasOpen: false,
  });
  // Aberto agora é aberto alguma vez, mesmo que o texto não diga.
  assert.equal(parseBankCheck('{"status":"open","at":"2026-12-25T10:00:00Z"}').wasOpen, true);
});

test('quando conferir de novo: nunca conferido, ou aberto há mais de um dia', () => {
  assert.equal(isBankCheckDue({ status: null, at: null }, NOW), true);
  assert.equal(isBankCheckDue({ status: 'open', at: ago(RECHECK_MS - 1) }, NOW), false);
  assert.equal(isBankCheckDue({ status: 'open', at: ago(RECHECK_MS) }, NOW), true);
  assert.equal(isBankCheckDue({ status: 'open', at: ago(-60_000) }, NOW), true); // relógio andou para trás
  assert.equal(isBankCheckDue({ status: 'locked', at: ago(365 * RECHECK_MS) }, NOW), false);
});

test('guarda a resposta e não pergunta de novo a cada abertura', async () => {
  const { bank, storage, asked } = setup(['open', 'locked']);
  assert.deepEqual(bank.getState(), {
    status: null,
    wasOpen: false,
    checking: false,
    failed: false,
    waiting: true,
  });
  assert.equal(await bank.check(), 'open');
  assert.deepEqual(storage.saved(), { status: 'open', at: new Date(NOW).toISOString(), wasOpen: true });

  // Outra abertura do app, com o mesmo armazenamento: a resposta de hoje basta.
  const again = createBankCheck({
    probe: () => assert.fail('não era para perguntar'),
    storage,
    events: null,
    now: () => NOW,
  });
  again.checkIfDue();
  assert.equal(again.getState().status, 'open');
  assert.equal(asked.count, 1);

  // Fechado depois de ter sido visto aberto: lembra disso.
  await bank.check();
  assert.deepEqual(bank.getState(), {
    status: 'locked',
    wasOpen: true,
    checking: false,
    failed: false,
    waiting: false,
  });
});

test('avisa enquanto confere, e checkIfDue não repete a pergunta em andamento', async () => {
  let answer;
  let asked = 0;
  const probe = () => {
    asked++;
    return new Promise((resolve) => (answer = resolve));
  };
  const bank = createBankCheck({ probe, storage: memory(), events: null, now: () => NOW });
  const seen = [];
  bank.subscribe(() => seen.push(bank.getState().checking));
  bank.checkIfDue();
  bank.checkIfDue();
  await Promise.resolve();
  assert.equal(asked, 1);
  assert.equal(bank.getState().checking, true);
  answer('locked');
  await new Promise((resolve) => setTimeout(resolve));
  assert.equal(bank.getState().status, 'locked');
  assert.equal(seen[0], true);
  assert.equal(seen.at(-1), false);
});

test('sem resposta: a última continua valendo, e o estado diz que a conferência falhou', async () => {
  const stored = { status: 'open', at: ago(2 * RECHECK_MS), wasOpen: true };
  const { bank, storage } = setup(['unknown', new Error('sem rede'), 'locked'], stored);
  assert.equal(await bank.check(), 'unknown');
  assert.deepEqual(bank.getState(), { status: 'open', wasOpen: true, checking: false, failed: true, waiting: false });
  assert.equal(await bank.check(), 'unknown');
  assert.deepEqual(storage.saved(), stored);
  await bank.check();
  assert.deepEqual(bank.getState(), {
    status: 'locked',
    wasOpen: true,
    checking: false,
    failed: false,
    waiting: false,
  });
});

test('duas conferências ao mesmo tempo: vale a mais recente, mesmo que a antiga responda depois', async () => {
  const pending = [];
  const bank = createBankCheck({
    probe: () => new Promise((resolve) => pending.push(resolve)),
    storage: memory(),
    events: null,
    now: () => NOW,
  });
  const first = bank.check();
  const second = bank.check();
  await Promise.resolve();
  pending[1]('locked');
  await second;
  pending[0]('open');
  await first;
  assert.deepEqual(bank.getState(), {
    status: 'locked',
    wasOpen: false,
    checking: false,
    failed: false,
    waiting: false,
  });
});

test('waiting: só até a primeira resposta desta abertura, e nunca quando a guardada basta', async () => {
  const old = { status: 'open', at: ago(2 * RECHECK_MS), wasOpen: true };
  const stale = setup(['locked'], old).bank;
  assert.equal(stale.getState().waiting, true);
  stale.checkIfDue();
  assert.equal(stale.getState().waiting, true);
  await new Promise((resolve) => setTimeout(resolve));
  assert.equal(stale.getState().waiting, false);

  const recent = setup([], { ...old, at: ago(60_000) });
  assert.equal(recent.bank.getState().waiting, false);
  recent.bank.checkIfDue();
  assert.equal(recent.asked.count, 0);

  // Sem internet: não pergunta, e vale o que está guardado.
  const offline = setup([], old);
  offline.bank.checkIfDue(false);
  assert.equal(offline.asked.count, 0);
  assert.equal(offline.bank.getState().waiting, false);
  assert.equal(offline.bank.getState().status, 'open');
});

test('o estado mantém a referência enquanto nada muda', () => {
  const { bank } = setup();
  assert.equal(bank.getState(), bank.getState());
});
