import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup, parseBackup, planImport } from './backup.js';
import { entriesToCSV } from './csv.js';
import { normalizeEntry } from './entries.js';
import {
  HABIT_COUNT_MAX,
  HABIT_GOAL_MAX,
  HABIT_ICONS,
  HABIT_SUGGESTIONS,
  MAX_ACTIVE_HABITS,
  MAX_STORED_HABITS,
  activeHabits,
  archivedHabits,
  canAddHabit,
  createHabit,
  dayHabitItems,
  describeHabit,
  formatHabitProgress,
  habitColumns,
  habitCount,
  habitDone,
  habitDraftError,
  habitValuesProblem,
  habitsCovered,
  isHabitId,
  mergeHabits,
  newHabitId,
  newHabitsPatch,
  normalizeHabit,
  normalizeHabitValues,
  normalizeHabits,
  pendingSuggestions,
  summarizeHabits,
  tapHabit,
  untapHabit,
  updateHabit,
} from './habits.js';
import { DEFAULT_SETTINGS, normalizeSettings, pickSettings } from './settings.js';

const WATER = { name: 'Água', icon: 'water', type: 'count', goal: 8, step: 1, unit: 'copos', order: 1 };
const CALM = { name: 'Meditação', icon: 'lotus', type: 'check', order: 2 };
const HABITS = { hagua0001: WATER, hmedita02: CALM };

// Gerador previsível para os ids dos testes.
const sequence = (...values) => {
  let i = 0;
  return () => values[i++ % values.length];
};

const entry = (date, habits, extra = {}) => ({ id: date, date, diet: true, ...(habits && { habits }), ...extra });

// ---- Definições ----

test('normalizeHabit valida o nome, o tipo, o ícone e os números de uma contagem', () => {
  assert.deepEqual(normalizeHabit(WATER), WATER);
  assert.deepEqual(normalizeHabit(CALM), CALM);
  // As chaves saem sempre na mesma ordem, e o que não é do tipo fica de fora.
  assert.deepEqual(Object.keys(normalizeHabit({ ...WATER, since: '2026-01-05', archived: true })), [
    'name',
    'icon',
    'type',
    'goal',
    'step',
    'unit',
    'order',
    'since',
    'archived',
  ]);
  assert.deepEqual(normalizeHabit({ ...CALM, goal: 3, unit: 'x', step: 2 }), CALM);

  assert.equal(normalizeHabit(null), null);
  assert.equal(normalizeHabit('Água'), null);
  assert.equal(normalizeHabit({ ...WATER, name: '   ' }), null);
  assert.equal(normalizeHabit({ ...WATER, name: 42 }), null);
  assert.equal(normalizeHabit({ ...WATER, type: 'tempo' }), null); // tipo de uma versão mais nova

  // Nome de uma linha, sem espaços repetidos, até 20 caracteres.
  assert.equal(normalizeHabit({ ...CALM, name: '  Ler \n um   livro  ' }).name, 'Ler um livro');
  assert.equal(normalizeHabit({ ...CALM, name: 'x'.repeat(50) }).name.length, 20);
  assert.equal(normalizeHabit({ ...CALM, icon: 'foguete' }).icon, 'target');
  assert.equal(normalizeHabit({ ...CALM, icon: undefined }).icon, 'target');

  // Meta e passo: inteiros na faixa; lixo vira 1.
  assert.equal(normalizeHabit({ ...WATER, goal: '12' }).goal, 12);
  assert.equal(normalizeHabit({ ...WATER, goal: 2.6 }).goal, 3);
  assert.equal(normalizeHabit({ ...WATER, goal: 0 }).goal, 1);
  assert.equal(normalizeHabit({ ...WATER, goal: 1e9 }).goal, HABIT_GOAL_MAX);
  assert.equal(normalizeHabit({ ...WATER, goal: 'muito' }).goal, 1);
  assert.equal(normalizeHabit({ ...WATER, step: -3 }).step, 1);
  assert.equal(normalizeHabit({ ...WATER, step: null }).step, 1);
  assert.equal('unit' in normalizeHabit({ ...WATER, unit: '  ' }), false);
  assert.equal(normalizeHabit({ ...WATER, unit: 'mililitros de água' }).unit, 'mililitros');

  assert.equal(normalizeHabit({ ...CALM, order: 'x' }).order, 0);
  assert.equal('since' in normalizeHabit({ ...CALM, since: '05/01/2026' }), false);
  assert.equal('archived' in normalizeHabit({ ...CALM, archived: 'sim' }), false);
});

test('normalizeHabits descarta o que não é hábito e ordena pela criação', () => {
  assert.deepEqual(normalizeHabits(undefined), {});
  assert.deepEqual(normalizeHabits('lixo'), {});
  assert.deepEqual(normalizeHabits([WATER]), {});
  const habits = normalizeHabits({
    hmedita02: CALM,
    hagua0001: WATER,
    'id ruim': WATER,
    1: WATER,
    hquebrado: { name: 'Sem tipo' },
    hnulo0001: null,
  });
  assert.deepEqual(Object.keys(habits), ['hagua0001', 'hmedita02']);
  assert.deepEqual(habits, HABITS);
  assert.deepEqual(DEFAULT_SETTINGS.habits, {});
  assert.deepEqual(normalizeSettings({ habits: HABITS }).habits, HABITS);
  assert.deepEqual(normalizeSettings({ habits: 7 }).habits, {});
});

test('no máximo 6 hábitos ativos: o que passar disso fica arquivado, não some', () => {
  const many = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`hab${i}`, { name: `Hábito ${i}`, type: 'check', order: i }]),
  );
  const habits = normalizeHabits(many);
  assert.equal(Object.keys(habits).length, 9);
  assert.equal(activeHabits(habits).length, MAX_ACTIVE_HABITS);
  assert.deepEqual(
    archivedHabits(habits).map((habit) => habit.id),
    ['hab6', 'hab7', 'hab8'],
  );
  // Teto de segurança para o que vem de fora.
  const flood = Object.fromEntries(
    Array.from({ length: 70 }, (_, i) => [`hx${i}`, { name: `H ${i}`, type: 'check', order: i, archived: true }]),
  );
  assert.equal(Object.keys(normalizeHabits(flood)).length, MAX_STORED_HABITS);
});

test('isHabitId e newHabitId: letras minúsculas e números, sem repetir', () => {
  assert.equal(isHabitId('hagua0001'), true);
  assert.equal(isHabitId('h1'), true);
  for (const bad of ['', 'h', '1abc', 'Hagua', 'h-1', 'h.1', 'a/b', 42, null, 'x'.repeat(40)]) {
    assert.equal(isHabitId(bad), false, String(bad));
  }
  const id = newHabitId();
  assert.match(id, /^h[a-z0-9]{8}$/);
  assert.equal(isHabitId(id), true);
  // O primeiro id sorteado já existe: sorteia outro.
  const random = sequence(...Array(8).fill(0), ...Array(8).fill(0.5));
  assert.equal(newHabitId({ h00000000: CALM }, random), 'hiiiiiiii');
});

test('createHabit cria com a ordem seguinte e o dia de criação; valida o formulário', () => {
  const first = createHabit({}, HABIT_SUGGESTIONS[0], { today: '2026-03-10', random: sequence(0) });
  assert.deepEqual(first, {
    id: 'h00000000',
    habit: {
      name: 'Água',
      icon: 'water',
      type: 'count',
      goal: 8,
      step: 1,
      unit: 'copos',
      order: 1,
      since: '2026-03-10',
    },
  });
  const second = createHabit({ [first.id]: first.habit }, { name: ' Meditação ', icon: 'lotus', type: 'check' });
  assert.equal(second.habit.order, 2);
  assert.equal(second.habit.name, 'Meditação');
  assert.equal('since' in second.habit, false);

  assert.equal(createHabit({}, { name: '', type: 'check' }).error, 'Dê um nome ao hábito.');
  assert.equal(habitDraftError({ name: 'água', type: 'check' }, HABITS), 'Já existe um hábito com esse nome.');
  assert.equal(habitDraftError({ name: 'AGUA', type: 'check' }, HABITS), 'Já existe um hábito com esse nome.');
  // Editando o próprio hábito, o nome dele não conta; um nome arquivado também não.
  assert.equal(habitDraftError({ ...WATER }, HABITS, 'hagua0001'), null);
  assert.equal(habitDraftError({ name: 'Água', type: 'check' }, { hagua0001: { ...WATER, archived: true } }), null);
  assert.match(habitDraftError({ name: 'Passos', type: 'count', goal: '0' }, {}), /meta do dia vai de 1 a 10\.000/);
  assert.match(habitDraftError({ name: 'Passos', type: 'count', goal: '' }, {}), /meta do dia/);
  assert.match(habitDraftError({ name: 'Passos', type: 'count', goal: 2.5 }, {}), /meta do dia/);
  assert.match(
    habitDraftError({ name: 'Passos', type: 'count', goal: 10, step: 0 }, {}),
    /Cada toque soma de 1 a 1\.000/,
  );
  assert.equal(habitDraftError({ name: 'Passos', type: 'count', goal: '2000', step: '250' }, {}), null);
});

test('com 6 ativos não dá para criar outro, só depois de arquivar', () => {
  let habits = {};
  for (let i = 0; i < MAX_ACTIVE_HABITS; i++) {
    const { id, habit } = createHabit(habits, { name: `Hábito ${i}`, type: 'check' });
    habits = mergeHabits(habits, { [id]: habit });
  }
  assert.equal(activeHabits(habits).length, 6);
  assert.equal(canAddHabit(habits), false);
  assert.match(createHabit(habits, { name: 'Sétimo', type: 'check' }).error, /já tem 6 hábitos ativos/);
  // Editar um dos seis continua valendo.
  const [firstId] = Object.keys(habits);
  assert.equal(habitDraftError({ name: 'Outro nome', type: 'check' }, habits, firstId), null);

  habits = mergeHabits(habits, { [firstId]: { ...habits[firstId], archived: true } });
  assert.equal(canAddHabit(habits), true);
  const seventh = createHabit(habits, { name: 'Sétimo', type: 'check' });
  assert.equal(seventh.error, undefined);
  assert.equal(seventh.habit.order, 7);
});

test('updateHabit muda nome, ícone, meta e unidade, mas não o tipo, a ordem nem a criação', () => {
  const habit = { ...WATER, since: '2026-01-05' };
  assert.deepEqual(
    updateHabit(habit, {
      name: 'Água com gás',
      icon: 'leaf',
      type: 'check',
      goal: '10',
      unit: 'ml',
      step: 2,
      order: 99,
    }),
    { name: 'Água com gás', icon: 'leaf', type: 'count', goal: 10, step: 2, unit: 'ml', order: 1, since: '2026-01-05' },
  );
});

test('mergeHabits junta por id, sem remover, e respeita o limite de ativos', () => {
  const merged = mergeHabits({ hagua0001: WATER }, { hmedita02: CALM });
  assert.deepEqual(merged, HABITS);
  // O que chega substitui o de mesmo id; o que é lixo (ou null) é ignorado, nada é apagado.
  const edited = mergeHabits(HABITS, { hagua0001: { ...WATER, goal: 10 }, hmedita02: null, 'id ruim': CALM });
  assert.equal(edited.hagua0001.goal, 10);
  assert.deepEqual(edited.hmedita02, CALM);
  assert.equal(Object.keys(edited).length, 2);
  assert.deepEqual(mergeHabits(HABITS, undefined), HABITS);

  // Seis ativos aqui: um hábito novo que chega ativo (de um backup) entra arquivado.
  let full = {};
  for (let i = 0; i < 6; i++) full[`hab${i}`] = { name: `Hábito ${i}`, type: 'check', order: i };
  full = normalizeHabits(full);
  const more = mergeHabits(full, { hnovo0001: { name: 'Novo', type: 'check', order: -1 } });
  assert.equal(more.hnovo0001.archived, true);
  assert.equal(activeHabits(more).length, 6);
  assert.deepEqual(
    activeHabits(more).map((habit) => habit.id),
    Object.keys(full),
  );
  // Reativar um arquivado com os seis ocupados não passa.
  assert.equal(mergeHabits(more, { hnovo0001: { ...more.hnovo0001, archived: false } }).hnovo0001.archived, true);
  // Um dos ativos pode ser salvo de novo (edição) sem virar arquivado.
  assert.equal('archived' in mergeHabits(full, { hab0: { ...full.hab0, name: 'Renomeado' } }).hab0, false);
});

test('habitsCovered e newHabitsPatch: o que um backup traria de novo', () => {
  assert.equal(habitsCovered({}, HABITS), true);
  assert.equal(habitsCovered(undefined, {}), true);
  assert.equal(habitsCovered({ hagua0001: WATER }, HABITS), true);
  assert.equal(habitsCovered(HABITS, { hagua0001: WATER }), false);
  assert.equal(habitsCovered({ hagua0001: { ...WATER, goal: 9 } }, HABITS), false);

  assert.equal(newHabitsPatch(HABITS, HABITS), null);
  assert.equal(newHabitsPatch(undefined, HABITS), null);
  assert.deepEqual(newHabitsPatch(HABITS, { hagua0001: { ...WATER, goal: 3 } }), { habits: { hmedita02: CALM } });
});

test('sugestões prontas: válidas, e somem depois de criadas', () => {
  for (const suggestion of HABIT_SUGGESTIONS) {
    assert.equal(habitDraftError(suggestion, {}), null, suggestion.name);
    assert.ok(HABIT_ICONS.includes(suggestion.icon), suggestion.name);
  }
  assert.deepEqual(
    HABIT_SUGGESTIONS.map((s) => s.name),
    ['Água', 'Leitura', 'Meditação', 'Suplemento'],
  );
  assert.deepEqual(
    pendingSuggestions(HABITS).map((s) => s.name),
    ['Leitura', 'Suplemento'],
  );
  // Arquivado também conta: a pessoa reativa em vez de criar outro igual.
  assert.deepEqual(
    pendingSuggestions({ hagua0001: { ...WATER, archived: true } }).map((s) => s.name),
    ['Leitura', 'Meditação', 'Suplemento'],
  );
});

test('describeHabit resume o tipo e a meta', () => {
  assert.equal(describeHabit(CALM), 'Sim ou não');
  assert.equal(describeHabit(WATER), 'Meta: 8 copos por dia');
  assert.equal(describeHabit({ ...WATER, unit: undefined }), 'Meta: 8 por dia');
  assert.equal(
    describeHabit({ ...WATER, goal: 2000, step: 250, unit: 'ml' }),
    'Meta: 2.000 ml por dia · 250 por toque',
  );
});

// ---- Valores do dia ----

test('normalizeHabitValues fica só com verdadeiro e números positivos, em ordem', () => {
  assert.equal(normalizeHabitValues(undefined), null);
  assert.equal(normalizeHabitValues('lixo'), null);
  assert.equal(normalizeHabitValues([true]), null);
  assert.equal(normalizeHabitValues({}), null);
  assert.equal(normalizeHabitValues({ hagua0001: 0, hmedita02: false }), null);
  assert.deepEqual(
    normalizeHabitValues({
      hmedita02: true,
      hagua0001: 5,
      hlixo0001: 'sim',
      hlixo0002: -2,
      hlixo0003: NaN,
      hlixo0004: { n: 1 },
      hlixo0005: null,
      'id ruim': 3,
      hmeio0001: 2.4,
      hmuito001: 1e12,
    }),
    { hagua0001: 5, hmedita02: true, hmeio0001: 2, hmuito001: HABIT_COUNT_MAX },
  );
  assert.deepEqual(Object.keys(normalizeHabitValues({ hb: true, ha: 1 })), ['ha', 'hb']);
});

test('normalizeEntry limpa os hábitos do registro sem derrubar o resto', () => {
  const raw = { id: 'a', date: '2026-03-10', diet: true, habits: { hagua0001: 5, hlixo0001: 'x' } };
  assert.deepEqual(normalizeEntry(raw).habits, { hagua0001: 5 });
  assert.equal('habits' in normalizeEntry({ ...raw, habits: 'lixo' }), false);
  assert.equal('habits' in normalizeEntry({ ...raw, habits: { hlixo0001: [] } }), false);
  assert.equal('habits' in normalizeEntry({ ...raw, habits: null }), false);
  assert.equal(normalizeEntry({ ...raw, habits: [1, 2] }).diet, true);
  // Registro antigo, sem o campo: continua como era.
  assert.deepEqual(normalizeEntry({ id: 'a', date: '2026-03-10', diet: true }), {
    id: 'a',
    date: '2026-03-10',
    diet: true,
  });
});

test('habitCount e habitDone: a contagem só está cumprida com a meta batida', () => {
  assert.equal(habitCount(true), 1);
  assert.equal(habitCount(5), 5);
  for (const empty of [undefined, null, false, 0, -1, 'x', NaN, {}]) assert.equal(habitCount(empty), 0);
  assert.equal(habitDone(CALM, true), true);
  assert.equal(habitDone(CALM, undefined), false);
  assert.equal(habitDone(WATER, 7), false);
  assert.equal(habitDone(WATER, 8), true);
  assert.equal(habitDone(WATER, 12), true);
  assert.equal(formatHabitProgress(WATER, 5), '5/8');
  assert.equal(formatHabitProgress(WATER, undefined), '0/8');
  assert.equal(formatHabitProgress({ ...WATER, goal: 2000 }, 1500), '1.500/2.000');
});

test('tapHabit: o "sim ou não" alterna e a contagem soma; untapHabit desfaz', () => {
  let values = {};
  values = tapHabit(values, 'hmedita02', CALM);
  assert.deepEqual(values, { hmedita02: true });
  values = tapHabit(values, 'hagua0001', WATER);
  values = tapHabit(values, 'hagua0001', WATER);
  assert.deepEqual(values, { hmedita02: true, hagua0001: 2 });
  // Tocar de novo no "sim ou não" desmarca: a chave some.
  assert.deepEqual(tapHabit(values, 'hmedita02', CALM), { hagua0001: 2 });
  assert.deepEqual(untapHabit(values, 'hmedita02', CALM), { hagua0001: 2 });

  values = untapHabit(values, 'hagua0001', WATER);
  assert.deepEqual(values, { hmedita02: true, hagua0001: 1 });
  values = untapHabit(values, 'hagua0001', WATER);
  assert.deepEqual(values, { hmedita02: true });
  assert.deepEqual(untapHabit(values, 'hagua0001', WATER), { hmedita02: true }); // nunca abaixo de zero

  // Passo maior que 1, passando da meta e parando no teto.
  const ml = { ...WATER, goal: 2000, step: 250 };
  assert.deepEqual(tapHabit({ hagua0001: 1900 }, 'hagua0001', ml), { hagua0001: 2150 });
  assert.deepEqual(untapHabit({ hagua0001: 100 }, 'hagua0001', ml), {});
  assert.deepEqual(tapHabit({ hagua0001: HABIT_COUNT_MAX }, 'hagua0001', ml), { hagua0001: HABIT_COUNT_MAX });
  // Os valores dos outros hábitos (inclusive arquivados) não mudam, e a entrada não é alterada.
  const before = { harquivado: 3 };
  assert.deepEqual(tapHabit(before, 'hagua0001', WATER), { harquivado: 3, hagua0001: 1 });
  assert.deepEqual(before, { harquivado: 3 });
  assert.deepEqual(tapHabit(undefined, 'hagua0001', WATER), { hagua0001: 1 });
});

// ---- Histórico, Relatório e CSV ----

test('dayHabitItems lista o que o dia tem, inclusive de hábitos arquivados', () => {
  const habits = { ...HABITS, hantigo03: { name: 'Alongar', icon: 'smile', type: 'check', order: 3, archived: true } };
  assert.deepEqual(dayHabitItems(habits, entry('2026-03-10')), []);
  assert.deepEqual(dayHabitItems(habits, undefined), []);
  assert.deepEqual(dayHabitItems(habits, entry('2026-03-10', { hagua0001: 5, hantigo03: true, hsumiu001: 2 })), [
    {
      id: 'hagua0001',
      icon: 'water',
      name: 'Água',
      value: '5 de 8 copos',
      reached: false,
      text: 'Água 5/8',
      spoken: 'Água: 5 de 8 copos',
    },
    { id: 'hantigo03', icon: 'smile', name: 'Alongar', value: 'Feito', text: 'Alongar', spoken: 'Alongar: feito' },
  ]);
  assert.deepEqual(dayHabitItems(habits, entry('2026-03-10', { hagua0001: 9 }))[0], {
    id: 'hagua0001',
    icon: 'water',
    name: 'Água',
    value: '9 de 8 copos',
    reached: true,
    text: 'Água 9/8',
    spoken: 'Água: 9 de 8 copos, meta atingida',
  });
});

test('summarizeHabits: dias feitos, média e dias na meta, a partir da criação do hábito', () => {
  const habits = {
    hagua0001: { ...WATER, since: '2026-03-03' },
    hmedita02: CALM,
    hantigo03: { name: 'Alongar', icon: 'smile', type: 'check', order: 3, archived: true },
  };
  const entries = [
    entry('2026-03-01', { hmedita02: true }),
    entry('2026-03-02', { hagua0001: 4 }), // de antes da criação, mas com valor: conta
    entry('2026-03-03', { hagua0001: 8, hmedita02: true }),
    entry('2026-03-04'),
    entry('2026-03-05', { hagua0001: 10, hantigo03: true }),
  ];
  const [water, calm, ...rest] = summarizeHabits(habits, entries);
  assert.deepEqual(rest, []); // só os ativos
  assert.equal(water.id, 'hagua0001');
  assert.deepEqual(
    { days: water.days, done: water.done, total: water.total, average: water.average },
    { days: 4, done: 2, total: 22, average: 5.5 },
  );
  assert.deepEqual({ days: calm.days, done: calm.done }, { days: 5, done: 2 });
  // Sem registro no período: zero, sem dividir por zero.
  assert.deepEqual(
    summarizeHabits(habits, []).map((h) => [h.days, h.done, h.average]),
    [
      [0, 0, 0],
      [0, 0, 0],
    ],
  );
  assert.deepEqual(summarizeHabits({}, entries), []);
});

test('CSV: uma coluna por hábito com dado, depois das de sempre', () => {
  const entries = [
    entry('2026-03-01', { hagua0001: 5, hmedita02: true }),
    entry('2026-03-02', { hagua0001: 8 }),
    entry('2026-03-03'),
  ];
  const rows = entriesToCSV(entries, {}, {}, HABITS)
    .split('\n')
    .map((row) => row.split(','));
  assert.deepEqual(rows[0].slice(-3), ['"Passos"', '"Água (copos)"', '"Meditação"']);
  assert.deepEqual(rows[1].slice(-2), ['"5"', '"Sim"']);
  assert.deepEqual(rows[2].slice(-2), ['"8"', '"Não"']);
  assert.deepEqual(rows[3].slice(-2), ['"0"', '"Não"']);

  // Sem dado nenhum (ou sem as definições), o arquivo continua igual ao de sempre.
  const plain = entriesToCSV([entry('2026-03-03')]);
  assert.equal(entriesToCSV([entry('2026-03-03')], {}, {}, HABITS), plain);
  assert.equal(entriesToCSV([entry('2026-03-03', { hagua0001: 5 })], {}, {}, {}).split('\n')[0], plain.split('\n')[0]);
  // Os batimentos continuam antes; um hábito arquivado com dado vem por último.
  const habits = { ...HABITS, hmedita02: { ...CALM, archived: true } };
  const header = entriesToCSV(entries, {}, { '2026-03-01': { avg: 70 } }, habits)
    .split('\n')[0]
    .split(',');
  assert.deepEqual(header.slice(-3), ['"Batimentos (média)"', '"Água (copos)"', '"Meditação"']);
  assert.deepEqual(
    habitColumns({ ...HABITS, hagua0001: { ...WATER, archived: true } }, entries).map((c) => c.id),
    ['hmedita02', 'hagua0001'],
  );
  // Nome que começaria uma fórmula na planilha sai neutralizado.
  const formula = { hform0001: { name: '=SOMA(A1)', type: 'check', order: 1 } };
  assert.match(
    entriesToCSV([entry('2026-03-01', { hform0001: true })], {}, {}, formula).split('\n')[0],
    /"'=SOMA\(A1\)"$/,
  );
});

// ---- Backup ----

test('backup: os valores do dia e as definições vão e voltam', () => {
  const entries = [entry('2026-03-01', { hagua0001: 5, hmedita02: true }), entry('2026-03-02')];
  const settings = normalizeSettings({ habits: { ...HABITS, hmedita02: { ...CALM, archived: true } } });
  const file = JSON.stringify(createBackup(entries, settings, new Date('2026-03-02T12:00:00Z'), {}, null));
  const { ok, backup } = parseBackup(file);
  assert.equal(ok, true);
  assert.deepEqual(backup.entries[0].habits, { hagua0001: 5, hmedita02: true });
  assert.equal('habits' in backup.entries[1], false);
  assert.deepEqual(backup.settings.habits, settings.habits);
  assert.equal(backup.settings.habits.hmedita02.archived, true);
  // Importar num aparelho vazio traz os dois dias como novos; no mesmo aparelho, nada muda.
  assert.equal(planImport(backup.entries, []).added.length, 2);
  assert.equal(planImport(backup.entries, entries).same.length, 2);
  // Um dia cujo hábito mudou depois do backup é um registro diferente (substituído ou mantido).
  const changed = [{ ...entries[0], habits: { hagua0001: 6 } }, entries[1]];
  assert.equal(planImport(backup.entries, changed).replaced.length, 1);
});

test('backup: um arquivo sem hábitos não traz "nenhum hábito" de volta', () => {
  assert.equal(pickSettings({ habits: {} }), null);
  assert.equal(pickSettings({ habits: 'lixo' }), null);
  assert.deepEqual(pickSettings({ stepGoal: 9000, habits: {} }), { stepGoal: 9000 });
  assert.deepEqual(pickSettings({ habits: HABITS }), { habits: HABITS });
});

test('backup: um valor inválido em "habits" recusa o arquivo, com o motivo', () => {
  const file = (habits) =>
    JSON.stringify({ app: 'diet-tracker', version: 1, entries: [{ id: 'a', date: '2026-03-01', diet: true, habits }] });
  assert.equal(parseBackup(file({ hagua0001: 5, hmedita02: true, hzero0001: 0, hnao00001: false })).ok, true);
  assert.equal(parseBackup(file(null)).ok, true);
  assert.match(parseBackup(file('sim')).error, /Registro 1 inválido: campo "habits" deve ser um objeto/);
  assert.match(parseBackup(file([1])).error, /campo "habits" deve ser um objeto/);
  assert.match(parseBackup(file({ hagua0001: 'cinco' })).error, /hábito "hagua0001" deve ser verdadeiro ou um número/);
  assert.match(parseBackup(file({ hagua0001: -1 })).error, /hábito "hagua0001"/);
  assert.match(parseBackup(file({ hagua0001: 2.5 })).error, /hábito "hagua0001"/);
  assert.match(parseBackup(file({ hagua0001: { n: 1 } })).error, /hábito "hagua0001"/);
  assert.match(parseBackup(file({ 'Não é id': 1 })).error, /hábito desconhecido \("Não é id"\)/);
  assert.equal(habitValuesProblem(undefined), null);
  assert.equal(habitValuesProblem({ hagua0001: HABIT_COUNT_MAX + 1 }) !== null, true);
});
