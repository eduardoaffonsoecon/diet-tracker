import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BACKUP_MIME,
  backupFileText,
  backupFilename,
  createBackup,
  parseBackup,
  planImport,
  sameEntry,
} from './backup.js';
import { DEFAULT_SETTINGS } from './settings.js';

const entry = (date, fields = {}) => ({
  id: `${date}-1700000000000`,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  cheatMealDesc: null,
  studied: false,
  studyHours: null,
  updatedAt: `${date}T22:00:00.000Z`,
  ...fields,
});

const file = (data) => JSON.stringify({ app: 'diet-tracker', version: 1, entries: [], ...data });
const errorOf = (text) => {
  const result = parseBackup(text);
  assert.equal(result.ok, false);
  return result.error;
};

test('createBackup monta o arquivo com registros e ajustes validados', () => {
  const entries = [entry('2026-01-01')];
  const backup = createBackup(entries, { cheatLimitPerWeek: 3, lixo: 1 }, new Date('2026-02-03T10:00:00.000Z'));
  assert.deepEqual(backup, {
    app: 'diet-tracker',
    version: 1,
    exportedAt: '2026-02-03T10:00:00.000Z',
    entries,
    settings: { ...DEFAULT_SETTINGS, cheatLimitPerWeek: 3, exerciseDaysPerWeek: 0 },
  });
  assert.equal(backupFilename('2026-02-03'), 'diet-tracker-backup-2026-02-03.json');
});

test('batimentos: vão no backup, voltam validados, e um arquivo antigo sem eles continua valendo', () => {
  const heart = { '2026-01-01': { avg: 72, min: 50, max: 140, updatedAt: '2026-01-01T23:00:00.000Z' } };
  const backup = createBackup([], {}, new Date('2026-02-03T10:00:00.000Z'), {}, null, heart);
  assert.deepEqual(backup.heart, heart);
  assert.equal(backup.version, 1);
  assert.equal('heart' in createBackup([], {}, new Date(), {}, null, {}), false);
  assert.deepEqual(parseBackup(JSON.stringify(backup)).backup.heart, heart);
  assert.deepEqual(parseBackup(file({})).backup.heart, {});

  assert.equal(errorOf(file({ heart: [1] })), 'Os batimentos do backup não estão no formato esperado.');
  // O sono medido pelo relógio, do mesmo jeito.
  const sleep = { '2026-01-01': { minutes: 430, from: '23:40', to: '07:05', deep: 80 } };
  const rested = createBackup([], {}, new Date(), {}, null, {}, sleep);
  assert.deepEqual(parseBackup(JSON.stringify(rested)).backup.sleep, sleep);
  assert.equal('sleep' in backup, false);
  assert.match(errorOf(file({ sleep: { '2026-01-01': { minutes: 0 } } })), /^Dados de sono inválidos/);
  assert.equal(
    errorOf(file({ heart: { '2026-01-01': { avg: 20, min: 10, max: 30 } } })),
    'Batimentos inválidos em "2026-01-01".',
  );
  assert.equal(errorOf(file({ heart: { ontem: heart['2026-01-01'] } })), 'Batimentos inválidos em "ontem".');
});

test('createBackup inclui os passos quando há algum dia com passos', () => {
  const steps = { '2026-01-01': { count: 8240, source: 'health-connect', updatedAt: '2026-01-01T23:00:00.000Z' } };
  const backup = createBackup([], {}, new Date('2026-02-03T10:00:00.000Z'), steps);
  assert.deepEqual(backup.steps, steps);
  assert.equal('steps' in createBackup([], {}, new Date(), {}), false);

  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.backup.steps, steps);
});

test('parseBackup valida os passos e aceita backup sem passos', () => {
  assert.deepEqual(parseBackup(file({})).backup.steps, {});
  // Só o número também vale; campos estranhos são descartados.
  assert.deepEqual(
    parseBackup(file({ steps: { '2026-01-02': 4100, '2026-01-03': { count: '7000', x: 1 } } })).backup.steps,
    {
      '2026-01-02': { count: 4100 },
      '2026-01-03': { count: 7000 },
    },
  );
  assert.equal(errorOf(file({ steps: [1, 2] })), 'Os passos do backup não estão no formato esperado.');
  assert.equal(errorOf(file({ steps: { ontem: 5000 } })), 'Passos inválidos em "ontem".');
  assert.equal(errorOf(file({ steps: { '2026-01-02': -10 } })), 'Passos inválidos em "2026-01-02".');
});

test('parseBackup fica só com os ajustes que o arquivo traz', () => {
  // Backup de antes da meta de passos: não a devolve ao padrão.
  const old = parseBackup(file({ settings: { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 0 } }));
  assert.deepEqual(old.backup.settings, { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 0 });
  const plan = parseBackup(
    file({ settings: { stepGoal: 9000, walkPlan: { enabled: true, days: [2], time: '7:00' } } }),
  );
  assert.deepEqual(plan.backup.settings, {
    stepGoal: 9000,
    walkPlan: { enabled: true, days: [2], time: '07:00', onlyIfBelowGoal: true },
  });
  assert.equal(parseBackup(file({ settings: {} })).backup.settings, null);
});

test('parseBackup aceita o que o próprio app exporta', () => {
  const entries = [entry('2026-01-02'), entry('2026-01-01', { notes: 'campo de versão mais nova' })];
  const result = parseBackup(JSON.stringify(createBackup(entries, { exerciseDaysPerWeek: 4 })));
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.backup.entries.map((e) => e.date),
    ['2026-01-01', '2026-01-02'],
  );
  assert.equal(result.backup.entries[0].notes, 'campo de versão mais nova'); // campos desconhecidos são mantidos
  // Sem meta de peso definida, o arquivo não traz "sem meta" de volta (não apagaria a atual). Sem
  // hábito personalizado, também não traz "nenhum hábito".
  const withoutGoal = Object.fromEntries(
    Object.entries(DEFAULT_SETTINGS).filter(([key]) => key !== 'weightGoal' && key !== 'habits'),
  );
  assert.deepEqual(result.backup.settings, { ...withoutGoal, exerciseDaysPerWeek: 4 });
  assert.match(result.backup.exportedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('parseBackup aceita registros no formato do Firebase e backup sem ajustes', () => {
  const result = parseBackup(file({ entries: { abc: { date: '2026-01-05', diet: false } } }));
  assert.equal(result.ok, true);
  assert.deepEqual(result.backup.entries, [{ id: 'abc', date: '2026-01-05', diet: false }]);
  assert.equal(result.backup.duplicates, 0);
  assert.equal(result.backup.settings, null);
  assert.equal(result.backup.exportedAt, null);
});

test('parseBackup rejeita arquivos que não são backups do app', () => {
  assert.equal(errorOf('{não é json'), 'O arquivo não é um JSON válido.');
  assert.equal(errorOf('[]'), 'Este arquivo não é um backup do Áureo.');
  assert.equal(
    errorOf(JSON.stringify({ app: 'outro', version: 1, entries: [] })),
    'Este arquivo não é um backup do Áureo.',
  );
  assert.equal(errorOf(file({ version: '1' })), 'Versão de backup desconhecida.');
  assert.match(errorOf(file({ version: 2 })), /versão mais nova do app \(v2\)/);
  assert.equal(errorOf(file({ entries: 'nada' })), 'O backup não tem a lista de registros.');
});

test('parseBackup aponta o registro inválido', () => {
  const ok = entry('2026-01-01');
  assert.equal(errorOf(file({ entries: [ok, 'texto'] })), 'Registro 2 inválido: não é um registro.');
  assert.equal(errorOf(file({ entries: [{ ...ok, id: undefined }] })), 'Registro 1 inválido: id ausente ou inválido.');
  assert.equal(errorOf(file({ entries: [{ ...ok, id: 'a/b' }] })), 'Registro 1 inválido: id ausente ou inválido.');
  assert.equal(
    errorOf(file({ entries: [{ ...ok, date: '2026-02-30' }] })),
    'Registro 1 inválido: data ausente ou fora do formato AAAA-MM-DD.',
  );
  assert.equal(
    errorOf(file({ entries: [{ ...ok, diet: 'sim' }] })),
    'Registro 1 inválido: campo "diet" com valor inválido.',
  );
  assert.equal(
    errorOf(file({ entries: [{ ...ok, exerciseMinutes: -5 }] })),
    'Registro 1 inválido: campo "exerciseMinutes" fora da faixa.',
  );
  // Anotação e peso: um tipo errado derrubaria a tela em todos os aparelhos.
  for (const note of [42, true, [], {}, 'x'.repeat(281)]) {
    assert.equal(
      errorOf(file({ entries: [{ ...ok, note }] })),
      'Registro 1 inválido: campo "note" deve ser um texto de até 280 caracteres.',
      JSON.stringify(note).slice(0, 20),
    );
  }
  for (const weight of ['82,4', 29.9, 300.5, {}]) {
    assert.equal(
      errorOf(file({ entries: [{ ...ok, weight }] })),
      'Registro 1 inválido: campo "weight" deve ser um número de 30 a 300.',
      String(weight),
    );
  }
  // 1e400 vira Infinity no JSON.parse.
  assert.match(
    errorOf('{"app":"diet-tracker","version":1,"entries":[{"id":"a","date":"2026-01-01","weight":1e400}]}'),
    /campo "weight"/,
  );
  assert.equal(parseBackup(file({ entries: [{ ...ok, note: 'x'.repeat(280), weight: 82.4 }] })).ok, true);
  assert.equal(
    errorOf(file({ entries: [ok, { ...ok, date: '2026-01-02' }] })),
    `Registro 2 inválido: id repetido (${ok.id}).`,
  );
});

test('parseBackup aceita mais de um registro no mesmo dia e fica com o mais recente', () => {
  const older = entry('2026-01-01', { diet: false });
  const newer = entry('2026-01-01', { id: '2026-01-01', updatedAt: '2026-01-02T09:00:00.000Z' });
  const other = entry('2026-01-02');
  const result = parseBackup(file({ entries: [newer, other, older] }));
  assert.equal(result.ok, true);
  assert.deepEqual(result.backup.entries, [newer, other]);
  assert.equal(result.backup.duplicates, 1);
  assert.equal(parseBackup(file({ entries: [other] })).backup.duplicates, 0);
});

test('parseBackup rejeita chaves que o Firebase recusaria, em qualquer nível', () => {
  const ok = entry('2026-01-01');
  for (const key of ['a.b', 'a$b', 'a#b', 'a[b', 'a]b', 'a/b', 'a\u0001b']) {
    assert.equal(
      errorOf(file({ entries: [{ ...ok, [key]: 1 }] })),
      `Registro 1 inválido: nome de campo inválido ("${key}").`,
      key,
    );
    assert.match(errorOf(file({ entries: [{ ...ok, extra: { ok: [{ [key]: true }] } }] })), /nome de campo inválido/);
  }
  // Ids: até 768 bytes em UTF-8 (não caracteres).
  assert.equal(parseBackup(file({ entries: [{ ...ok, id: 'a'.repeat(768) }] })).ok, true);
  assert.equal(
    errorOf(file({ entries: [{ ...ok, id: 'a'.repeat(769) }] })),
    'Registro 1 inválido: id ausente ou inválido.',
  );
  assert.equal(
    errorOf(file({ entries: [{ ...ok, id: 'á'.repeat(385) }] })),
    'Registro 1 inválido: id ausente ou inválido.',
  );
  assert.match(errorOf(file({ entries: { 'x.y': { date: '2026-01-05' } } })), /id ausente ou inválido/);
});

test('parseBackup descarta campos desconhecidos que não são texto, número ou booleano', () => {
  const result = parseBackup(
    file({
      entries: [entry('2026-01-01', { extraTexto: 'ok', extraNumero: 2, extraObjeto: { a: 1 }, extraLista: [1] })],
    }),
  );
  assert.equal(result.ok, true);
  const [imported] = result.backup.entries;
  assert.equal(imported.extraTexto, 'ok');
  assert.equal(imported.extraNumero, 2);
  assert.equal('extraObjeto' in imported, false);
  assert.equal('extraLista' in imported, false);
  assert.equal(imported.exercise, null); // campos conhecidos continuam, mesmo null
});

test('sameEntry ignora updatedAt e trata null como ausente', () => {
  const a = entry('2026-01-01');
  const fromFirebase = { id: a.id, date: a.date, diet: true, exerciseMinutes: 0, sleepCategory: '6-8h' };
  Object.assign(fromFirebase, { sleepOk: true, cheatMeal: false, studied: false });
  assert.equal(sameEntry(a, { ...fromFirebase, updatedAt: 'outra data' }), true);
  assert.equal(sameEntry(a, { ...a, diet: false }), false);
  assert.equal(sameEntry(a, { ...a, notes: 'nova' }), false);
});

test('planImport separa novos, substituições e iguais, sem nunca excluir', () => {
  const current = [
    entry('2026-01-01'),
    entry('2026-01-02'),
    entry('2026-01-03', { id: 'id-local' }),
    entry('2026-01-04'), // não está no backup: continua como está
  ];
  const incoming = [
    entry('2026-01-01'), // igual
    entry('2026-01-02', { diet: false }), // muda o mesmo id
    entry('2026-01-03', { id: 'id-do-backup', studied: true, studyHours: '<2h' }), // mesmo dia, outro id
    entry('2026-01-05'), // novo
  ];
  const plan = planImport(incoming, current);
  assert.equal(plan.total, 4);
  assert.deepEqual(
    plan.added.map((e) => e.date),
    ['2026-01-05'],
  );
  assert.deepEqual(
    plan.replaced.map((e) => [e.date, e.id]),
    [
      ['2026-01-02', entry('2026-01-02').id],
      ['2026-01-03', 'id-local'], // mantém o id existente: um registro por dia
    ],
  );
  assert.equal(plan.replaced[1].studyHours, '<2h');
  assert.deepEqual(
    plan.same.map((e) => e.date),
    ['2026-01-01'],
  );
  assert.deepEqual(
    plan.writes.map((e) => e.date),
    ['2026-01-05', '2026-01-02', '2026-01-03'],
  );
  assert.ok(!plan.writes.some((e) => e.date === '2026-01-04'));
});

test('planImport: id do arquivo que aqui é de outro dia não move aquele registro', () => {
  const local = entry('2026-01-01', { id: 'x' });
  // No arquivo, o id "x" está em 05/01 (dia sem registro aqui).
  const plan = planImport([entry('2026-01-05', { id: 'x', diet: false })], [local]);
  assert.deepEqual(plan.replaced, []);
  assert.deepEqual(
    plan.added.map((e) => [e.date, e.id, e.diet]),
    [['2026-01-05', '2026-01-05', false]], // id determinístico da data do arquivo
  );
  assert.ok(!plan.writes.some((e) => e.id === 'x'));
});

test('planImport: id de outro dia, mas o dia do arquivo já tem registro aqui', () => {
  const current = [entry('2026-01-01', { id: 'x' }), entry('2026-01-05', { id: 'y' })];
  const plan = planImport([entry('2026-01-05', { id: 'x', studied: true, studyHours: '<2h' })], current);
  assert.deepEqual(plan.added, []);
  // Substitui o registro de 05/01 (com o id dele); o de 01/01 fica como está.
  assert.deepEqual(
    plan.writes.map((e) => [e.date, e.id, e.studied]),
    [['2026-01-05', 'y', true]],
  );
});

test('planImport: no máximo uma gravação por registro e nunca dois no mesmo dia', () => {
  const current = [
    entry('2026-01-01', { id: 'a' }),
    entry('2026-01-02', { id: 'b-velho', updatedAt: '2026-01-02T08:00:00.000Z' }),
    entry('2026-01-02', { id: 'b', updatedAt: '2026-01-02T22:00:00.000Z' }), // cópia mais recente
    entry('2026-01-04', { id: '2026-01-03' }), // id com a data de outro dia (dados antigos)
  ];
  const incoming = [
    entry('2026-01-02', { id: 'a', diet: false }),
    entry('2026-01-03', { id: 'b' }),
    entry('2026-01-01', { id: 'b-velho', cheatMeal: true }),
  ];
  const plan = planImport(incoming, current);
  assert.deepEqual(
    plan.writes.map((e) => [e.date, e.id]),
    [
      ['2026-01-03', '2026-01-03-2'], // "b" é de 02/01 e "2026-01-03" também já existe
      ['2026-01-01', 'a'],
      ['2026-01-02', 'b'],
    ],
  );
  const ids = plan.writes.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  const dates = plan.writes.map((e) => e.date);
  assert.equal(new Set(dates).size, dates.length);
  // Cada id gravado que já existe continua no mesmo dia.
  for (const write of plan.writes) {
    const local = current.find((e) => e.id === write.id);
    if (local) assert.equal(local.date, write.date);
  }
});

test('planImport: dois registros do arquivo no mesmo dia viram uma gravação só (o mais recente)', () => {
  const plan = planImport(
    [
      entry('2026-01-05', { id: 'velho', updatedAt: '2026-01-05T08:00:00.000Z' }),
      entry('2026-01-05', { id: 'novo', updatedAt: '2026-01-05T21:00:00.000Z' }),
    ],
    [],
  );
  assert.deepEqual(
    plan.writes.map((e) => e.id),
    ['novo'],
  );
});

test('planImport de um backup vazio não grava nada', () => {
  const plan = planImport([], [entry('2026-01-01')]);
  assert.deepEqual(plan, { total: 0, added: [], replaced: [], same: [], kept: [], writes: [] });
});

test('backupFileText: o texto do arquivo é um JSON legível que o próprio app importa', () => {
  const entry = { id: 'a', date: '2026-12-22', diet: true, note: 'maçã e pão de queijo' };
  const backup = createBackup([entry], null, new Date('2026-12-22T12:00:00Z'), { '2026-12-22': { count: 8000 } }, null);
  const text = backupFileText(backup);
  assert.ok(text.includes('\n  "app": "diet-tracker"'), 'com recuo, para abrir em um editor');
  assert.deepEqual(JSON.parse(text), backup);
  const parsed = parseBackup(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.backup.entries[0].note, entry.note);
  assert.equal(BACKUP_MIME, 'application/json');
  assert.equal(backupFilename('2026-12-22'), 'diet-tracker-backup-2026-12-22.json');
});

test('planImport: um registro alterado aqui depois do backup não volta atrás', () => {
  const old = { ...entry('2026-11-30'), id: 'a', note: 'meio-dia', updatedAt: '2026-11-30T12:00:00.000Z' };
  const mine = { ...old, note: 'à noite', updatedAt: '2026-11-30T22:00:00.000Z' };
  const kept = planImport([old], [mine]);
  assert.deepEqual([kept.kept.length, kept.replaced.length, kept.writes.length], [1, 0, 0]);
  // O contrário (o arquivo é o mais novo), ou sem a data da gravação: o arquivo entra, como antes.
  assert.equal(planImport([mine], [old]).replaced.length, 1);
  assert.equal(planImport([{ ...old, updatedAt: undefined }], [mine]).replaced.length, 1);
});
