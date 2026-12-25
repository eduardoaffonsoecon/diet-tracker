import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXERCISE_TYPES, GENERIC_EXERCISE } from './constants.js';
import {
  EXERCISE_KINDS,
  describeHealthTypes,
  exerciseLabelFor,
  exerciseTypeFor,
  autoFillHealth,
  describeAutoFill,
  formatSleep,
  healthFieldValues,
  healthKeysOf,
  healthSuggestion,
  roundWeightKg,
  sleepCategoryFor,
  sleepFieldsFor,
  summarizeExercises,
  totalMinutes,
  withoutAutoFill,
} from './health.js';

const EMPTY_FORM = { sleepCategory: '', exercise: '', exerciseMinutes: 0, weight: '' };

test('sono: faixas do app nos limites de 6 h e 8 h', () => {
  assert.equal(sleepCategoryFor(359), '<6h');
  assert.equal(sleepCategoryFor(359.6), '6-8h'); // arredonda para 360
  assert.equal(sleepCategoryFor(360), '6-8h');
  assert.equal(sleepCategoryFor(432), '6-8h');
  assert.equal(sleepCategoryFor(480), '6-8h');
  assert.equal(sleepCategoryFor(481), '>8h');
  assert.equal(sleepCategoryFor(45), '<6h');
  for (const invalid of [0, -10, null, undefined, NaN, '420']) assert.equal(sleepCategoryFor(invalid), '');
});

test('sono: campos do registro, com sleepOk como o formulário grava', () => {
  assert.deepEqual(sleepFieldsFor(300), { sleepCategory: '<6h', sleepOk: false });
  assert.deepEqual(sleepFieldsFor(420), { sleepCategory: '6-8h', sleepOk: true });
  assert.deepEqual(sleepFieldsFor(540), { sleepCategory: '>8h', sleepOk: true });
  assert.equal(sleepFieldsFor(null), null);
});

test('formatSleep: horas e minutos com dois dígitos', () => {
  assert.equal(formatSleep(432), '7 h 12');
  assert.equal(formatSleep(425), '7 h 05');
  assert.equal(formatSleep(480), '8 h');
  assert.equal(formatSleep(45), '45 min');
  assert.equal(formatSleep(59.6), '1 h');
});

test('exercício: tipos do Health Connect viram os do app, com "Outro" para o resto', () => {
  assert.equal(exerciseTypeFor('walking'), 'Caminhada');
  assert.equal(exerciseTypeFor('hiking'), 'Caminhada');
  assert.equal(exerciseTypeFor('strength_training'), 'Musculação');
  assert.equal(exerciseTypeFor('weightlifting'), 'Musculação');
  assert.equal(exerciseTypeFor('calisthenics'), 'Musculação');
  assert.equal(exerciseTypeFor('pilates'), 'Pilates');
  assert.equal(exerciseTypeFor('running'), null);
  assert.equal(exerciseTypeFor('yoga'), null);
  assert.equal(exerciseTypeFor('desconhecido'), null);
  assert.equal(exerciseLabelFor('running'), 'corrida');
  assert.equal(exerciseLabelFor('desconhecido'), 'exercício');
  // Todos os tipos do app que aparecem no mapa existem no formulário.
  const formTypes = EXERCISE_TYPES.map((t) => t.value);
  for (const { type } of Object.values(EXERCISE_KINDS)) assert.ok(type === null || formTypes.includes(type), type);
});

test('exercício: total de minutos e o tipo com mais minutos no dia', () => {
  assert.equal(totalMinutes([{ minutes: 35 }, { minutes: 50 }, { minutes: -3 }, {}]), 85);
  assert.equal(totalMinutes(null), 0);
  assert.equal(summarizeExercises([]), null);
  assert.equal(summarizeExercises(undefined), null);

  assert.deepEqual(summarizeExercises([{ type: 'walking', minutes: 35 }]), {
    type: 'Caminhada',
    minutes: 35,
    parts: [{ key: 'walking', label: 'caminhada', minutes: 35 }],
  });

  // Duas caminhadas (20 + 25) somam mais que 40 min de musculação: o dia é de Caminhada, 85 min.
  const day = summarizeExercises([
    { type: 'walking', minutes: 20 },
    { type: 'strength_training', minutes: 40 },
    { type: 'walking', minutes: 25 },
  ]);
  assert.equal(day.type, 'Caminhada');
  assert.equal(day.minutes, 85);
  assert.deepEqual(
    day.parts.map((p) => `${p.label} ${p.minutes}`),
    ['caminhada 45', 'musculação 40'],
  );

  // Trilha e caminhada contam juntas como Caminhada contra a corrida (sem tipo no app).
  const mixed = summarizeExercises([
    { type: 'running', minutes: 30 },
    { type: 'hiking', minutes: 20 },
    { type: 'walking', minutes: 15 },
  ]);
  assert.equal(mixed.type, 'Caminhada');
  assert.equal(mixed.minutes, 65);
  assert.equal(summarizeExercises([{ type: 'running', minutes: 30 }]).type, null);
});

test('peso: uma casa decimal e só de 30 a 300 kg', () => {
  assert.equal(roundWeightKg(82.44), 82.4);
  assert.equal(roundWeightKg(82.45), 82.5);
  assert.equal(roundWeightKg(82), 82);
  assert.equal(roundWeightKg(29.9), null);
  assert.equal(roundWeightKg(300.04), 300);
  assert.equal(roundWeightKg(301), null);
  assert.equal(roundWeightKg(NaN), null);
  assert.equal(roundWeightKg('82'), null);
});

test('healthSuggestion: valores do app e os textos do cartão', () => {
  assert.equal(healthSuggestion(null), null);
  assert.equal(healthSuggestion({ sleepMinutes: null, exercises: [], weightKg: null }), null);
  assert.equal(healthSuggestion({ sleepMinutes: null, exercises: [], weightKg: 12 }), null);

  const full = healthSuggestion({
    sleepMinutes: 432,
    exercises: [
      { type: 'walking', minutes: 35 },
      { type: 'running', minutes: 10 },
    ],
    weightKg: 82.44,
  });
  assert.equal(full.sleepCategory, '6-8h');
  assert.equal(full.sleepMinutes, 432);
  assert.equal(full.exercise.type, 'Caminhada');
  assert.equal(full.exercise.minutes, 45);
  assert.equal(full.weight, 82.4);
  assert.deepEqual(full.items, [
    { key: 'sleep', text: 'sono 7 h 12' },
    { key: 'exercise', text: 'caminhada 35 min + corrida 10 min' },
    { key: 'weight', text: '82,4 kg' },
  ]);

  const weightOnly = healthSuggestion({ sleepMinutes: null, exercises: [], weightKg: 79 });
  assert.deepEqual(weightOnly, { weight: 79, items: [{ key: 'weight', text: '79,0 kg' }] });
});

const WATCH = healthSuggestion({
  sleepMinutes: 432,
  exercises: [{ type: 'walking', minutes: 35 }],
  weightKg: 82.4,
});
const ALL_AUTO = {
  sleep: { sleepCategory: '6-8h' },
  exercise: { exercise: 'Caminhada', exerciseMinutes: 35 },
  weight: { weight: '82,4' },
};

test('healthFieldValues: valores do formulário para cada dado', () => {
  assert.deepEqual(healthFieldValues(WATCH), ALL_AUTO);
  // Exercício sem tipo no app: "Outro" com os minutos. Sem peso, sem a chave.
  const running = healthSuggestion({
    sleepMinutes: null,
    exercises: [{ type: 'running', minutes: 28 }],
    weightKg: null,
  });
  assert.deepEqual(healthFieldValues(running), { exercise: { exercise: GENERIC_EXERCISE, exerciseMinutes: 28 } });
  assert.deepEqual(healthFieldValues(null), {});
});

test('autoFillHealth preenche sozinho os campos vazios', () => {
  assert.deepEqual(autoFillHealth({ fields: EMPTY_FORM, saved: EMPTY_FORM, suggestion: WATCH }), {
    fields: { sleepCategory: '6-8h', exercise: 'Caminhada', exerciseMinutes: 35, weight: '82,4' },
    auto: ALL_AUTO,
  });
  // Sem dados: nada muda.
  assert.deepEqual(autoFillHealth({ fields: EMPTY_FORM, saved: EMPTY_FORM, suggestion: null }), {
    fields: EMPTY_FORM,
    auto: {},
  });
  // Peso só com espaços conta como vazio.
  const spaces = autoFillHealth({ fields: { ...EMPTY_FORM, weight: '  ' }, saved: EMPTY_FORM, suggestion: WATCH });
  assert.equal(spaces.fields.weight, '82,4');
});

test('autoFillHealth nunca muda o que a pessoa escolheu ou o que está gravado', () => {
  // Escolhido no formulário (sem registro gravado).
  const typed = { sleepCategory: '<6h', exercise: 'Musculação', exerciseMinutes: 60, weight: '81' };
  assert.deepEqual(autoFillHealth({ fields: typed, saved: EMPTY_FORM, suggestion: WATCH }), {
    fields: typed,
    auto: {},
  });

  // Gravado no registro do dia: o formulário começa com ele.
  const saved = { ...EMPTY_FORM, sleepCategory: '>8h' };
  const result = autoFillHealth({ fields: saved, saved, suggestion: WATCH });
  assert.equal(result.fields.sleepCategory, '>8h');
  assert.deepEqual(Object.keys(result.auto), ['exercise', 'weight']);

  // Apagado pela pessoa nesta sessão (edited): continua vazio.
  const cleared = autoFillHealth({ fields: EMPTY_FORM, saved: EMPTY_FORM, edited: ['exercise'], suggestion: WATCH });
  assert.equal(cleared.fields.exercise, '');
  assert.equal(cleared.fields.exerciseMinutes, 0);
  assert.deepEqual(Object.keys(cleared.auto), ['sleep', 'weight']);
});

test('autoFillHealth acompanha dados novos só nos campos ainda preenchidos por ele', () => {
  const first = autoFillHealth({ fields: EMPTY_FORM, saved: EMPTY_FORM, suggestion: WATCH });
  // Depois de um treino: mais minutos de caminhada e uma corrida (o tipo dominante continua caminhada).
  const later = healthSuggestion({
    sleepMinutes: 432,
    exercises: [
      { type: 'walking', minutes: 50 },
      { type: 'running', minutes: 20 },
    ],
    weightKg: null,
  });
  // A pessoa trocou o sono no meio tempo: ele fica.
  const fields = { ...first.fields, sleepCategory: '>8h' };
  const result = autoFillHealth({ fields, saved: EMPTY_FORM, auto: first.auto, suggestion: later });
  assert.deepEqual(result.fields, { sleepCategory: '>8h', exercise: 'Caminhada', exerciseMinutes: 70, weight: '' });
  // O peso sumiu do Samsung Health: o campo volta a ficar vazio e deixa de ser "preenchido".
  assert.deepEqual(result.auto, { exercise: { exercise: 'Caminhada', exerciseMinutes: 70 } });
});

test('healthKeysOf e withoutAutoFill', () => {
  assert.deepEqual(healthKeysOf({ exerciseMinutes: 45 }), ['exercise']);
  assert.deepEqual(healthKeysOf({ diet: false, weight: '80' }), ['weight']);
  assert.deepEqual(healthKeysOf({ note: 'oi' }), []);

  // O formulário sem o que foi preenchido sozinho: igual ao gravado (não há alteração da pessoa).
  const filled = { ...EMPTY_FORM, diet: true, sleepCategory: '6-8h', exercise: 'Caminhada', exerciseMinutes: 35 };
  const saved = { ...EMPTY_FORM, diet: true };
  const auto = { sleep: ALL_AUTO.sleep, exercise: ALL_AUTO.exercise };
  assert.deepEqual(withoutAutoFill(filled, auto, saved), saved);
  // A pessoa mudou a dieta: essa alteração continua.
  assert.deepEqual(withoutAutoFill({ ...filled, diet: false }, auto, saved), { ...saved, diet: false });
});

test('describeAutoFill', () => {
  assert.equal(describeAutoFill(['sleep', 'exercise']), 'Sono e exercício preenchidos pelo Samsung Health');
  assert.equal(describeAutoFill(['sleep']), 'Sono preenchido pelo Samsung Health');
  assert.equal(
    describeAutoFill(['weight', 'sleep', 'exercise']),
    'Sono, exercício e peso preenchidos pelo Samsung Health',
  );
  assert.equal(describeAutoFill([]), '');
});

test('describeHealthTypes lista os tipos permitidos na ordem do app', () => {
  assert.equal(
    describeHealthTypes({ steps: true, sleep: true, exercise: true, weight: true }),
    'passos, sono, exercício e peso',
  );
  assert.equal(describeHealthTypes({ steps: true, heart: true, sleep: true }), 'passos, sono e batimentos');
  assert.equal(describeHealthTypes({ steps: true, weight: true }), 'passos e peso');
  assert.equal(describeHealthTypes({ sleep: true }), 'sono');
  assert.equal(describeHealthTypes(null), '');
});
