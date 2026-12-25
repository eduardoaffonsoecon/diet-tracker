// Dados do dia vindos do Samsung Health (gravados no Health Connect e lidos pelo app Android):
// sono, exercício e peso. Aqui ficam as regras que transformam esses dados nos campos do
// registro. No app Android, o Registrar preenche sozinho os campos vazios com esses dados
// (autoFillHealth); o registro só é gravado quando a pessoa toca em Salvar.
//
// O resumo de um dia chega de src/native/index.js (readDaySummary) já validado:
// { sleepMinutes: number | null, exercises: [{ type, minutes }], weightKg: number | null }.
import { GENERIC_EXERCISE, SLEEP_OK } from './constants.js';
import { WEIGHT_MAX, WEIGHT_MIN, formatWeight, weightToInput } from './weight.js';

// ---- Sono -------------------------------------------------------------------------------------

// As faixas do app (SLEEP_OPTIONS): menos de 6 h, de 6 h a 8 h (inclusive) e mais de 8 h.
export const SLEEP_SHORT_MINUTES = 6 * 60;
export const SLEEP_LONG_MINUTES = 8 * 60;

// Faixa de sono ('<6h', '6-8h' ou '>8h') para os minutos dormidos, ou '' sem dado.
export function sleepCategoryFor(minutes) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return '';
  const rounded = Math.round(minutes);
  if (rounded < SLEEP_SHORT_MINUTES) return '<6h';
  if (rounded <= SLEEP_LONG_MINUTES) return '6-8h';
  return '>8h';
}

// Campos do registro para o sono: { sleepCategory, sleepOk }, ou null sem dado.
export function sleepFieldsFor(minutes) {
  const sleepCategory = sleepCategoryFor(minutes);
  return sleepCategory ? { sleepCategory, sleepOk: SLEEP_OK.includes(sleepCategory) } : null;
}

// "7 h 12", "8 h" ou "45 min".
export function formatSleep(minutes) {
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${String(rest).padStart(2, '0')}` : `${hours} h`;
}

// ---- Exercício --------------------------------------------------------------------------------

// Tipos de exercício do Health Connect (as chaves que o app Android manda, em health/HealthDay.kt)
// com o nome em português e o tipo do app: caminhada e trilha viram Caminhada; musculação,
// levantamento de peso e calistenia, Musculação; pilates, Pilates. Os outros não têm tipo no app (null): no
// formulário aparecem como "Outro" e contam como exercício pelos minutos.
export const EXERCISE_KINDS = {
  walking: { label: 'caminhada', type: 'Caminhada' },
  hiking: { label: 'trilha', type: 'Caminhada' },
  strength_training: { label: 'musculação', type: 'Musculação' },
  weightlifting: { label: 'levantamento de peso', type: 'Musculação' },
  calisthenics: { label: 'calistenia', type: 'Musculação' },
  running: { label: 'corrida', type: null },
  running_treadmill: { label: 'corrida na esteira', type: null },
  biking: { label: 'ciclismo', type: null },
  biking_stationary: { label: 'bicicleta ergométrica', type: null },
  swimming: { label: 'natação', type: null },
  hiit: { label: 'treino intervalado', type: null },
  elliptical: { label: 'elíptico', type: null },
  rowing: { label: 'remo', type: null },
  stair_climbing: { label: 'escada', type: null },
  yoga: { label: 'ioga', type: null },
  pilates: { label: 'pilates', type: 'Pilates' },
  stretching: { label: 'alongamento', type: null },
  dancing: { label: 'dança', type: null },
  martial_arts: { label: 'artes marciais', type: null },
  boxing: { label: 'boxe', type: null },
  soccer: { label: 'futebol', type: null },
  basketball: { label: 'basquete', type: null },
  volleyball: { label: 'vôlei', type: null },
  tennis: { label: 'tênis', type: null },
  other: { label: 'exercício', type: null },
};

// Tipo do app para um exercício do Health Connect: 'Caminhada', 'Musculação', 'Pilates' ou null (outro).
export const exerciseTypeFor = (key) => EXERCISE_KINDS[key]?.type ?? null;

// Nome do exercício em minúsculas ("caminhada"); um tipo desconhecido é "exercício".
export const exerciseLabelFor = (key) => (EXERCISE_KINDS[key] ?? EXERCISE_KINDS.other).label;

// Soma dos minutos de uma lista de exercícios ({ minutes }).
export const totalMinutes = (exercises) =>
  (Array.isArray(exercises) ? exercises : []).reduce(
    (sum, item) => sum + (Number.isFinite(item?.minutes) && item.minutes > 0 ? item.minutes : 0),
    0,
  );

// O dia de exercício no formato do registro, que guarda um tipo só: o tipo do app com mais
// minutos no dia (no empate, o primeiro da lista) e o total de minutos de todas as sessões.
// `parts` lista cada tipo do Health Connect com o nome e os minutos, do maior para o menor.
// Devolve null sem nenhum minuto de exercício.
export function summarizeExercises(exercises) {
  const minutes = totalMinutes(exercises);
  if (!minutes) return null;
  const byKey = new Map();
  const byType = new Map();
  for (const { type: key, minutes: value } of exercises) {
    if (!(Number.isFinite(value) && value > 0)) continue;
    byKey.set(key, (byKey.get(key) ?? 0) + value);
    const type = exerciseTypeFor(key);
    byType.set(type, (byType.get(type) ?? 0) + value);
  }
  let type = null;
  let best = -1;
  for (const [candidate, value] of byType) {
    if (value > best) [type, best] = [candidate, value];
  }
  const parts = [...byKey]
    .map(([key, value]) => ({ key, label: exerciseLabelFor(key), minutes: value }))
    .sort((a, b) => b.minutes - a.minutes);
  return { type, minutes, parts };
}

// ---- Peso -------------------------------------------------------------------------------------

// Peso com a precisão do app (uma casa decimal), ou null fora da faixa aceita (30 a 300 kg).
export function roundWeightKg(kg) {
  if (typeof kg !== 'number' || !Number.isFinite(kg)) return null;
  const rounded = Math.round(kg * 10) / 10;
  return rounded >= WEIGHT_MIN && rounded <= WEIGHT_MAX ? rounded : null;
}

// ---- Sugestão para o formulário ---------------------------------------------------------------

// O que o Samsung Health tem para o dia, em valores do app (só o que existe e é válido):
// { sleepCategory?, sleepMinutes?, exercise?: { type, minutes, parts }, weight? } e, para a tela,
// `items`: [{ key: 'sleep' | 'exercise' | 'weight', text }]. null quando não há nada.
export function healthSuggestion(summary) {
  const sleepCategory = sleepCategoryFor(summary?.sleepMinutes);
  const exercise = summarizeExercises(summary?.exercises);
  const weight = roundWeightKg(summary?.weightKg);
  const items = [];
  const suggestion = {};
  if (sleepCategory) {
    suggestion.sleepCategory = sleepCategory;
    suggestion.sleepMinutes = Math.round(summary.sleepMinutes);
    items.push({ key: 'sleep', text: `sono ${formatSleep(summary.sleepMinutes)}` });
  }
  if (exercise) {
    suggestion.exercise = exercise;
    items.push({
      key: 'exercise',
      text: exercise.parts.map((part) => `${part.label} ${part.minutes} min`).join(' + '),
    });
  }
  if (weight !== null) {
    suggestion.weight = weight;
    items.push({ key: 'weight', text: `${formatWeight(weight)} kg` });
  }
  return items.length ? { ...suggestion, items } : null;
}

// ---- Preenchimento automático do formulário ---------------------------------------------------

// Os três dados e os campos do formulário (EntryForm) que cada um ocupa.
export const HEALTH_FIELDS = Object.freeze({
  sleep: ['sleepCategory'],
  exercise: ['exercise', 'exerciseMinutes'],
  weight: ['weight'],
});
const EMPTY_VALUES = {
  sleep: { sleepCategory: '' },
  exercise: { exercise: '', exerciseMinutes: 0 },
  weight: { weight: '' },
};

// Valores do formulário para cada dado que o Samsung Health tem:
// { sleep?: { sleepCategory }, exercise?: { exercise, exerciseMinutes }, weight?: { weight } }.
// O exercício entra com o tipo do app (Caminhada, Musculação, Pilates) ou "Outro" e o total de minutos; o
// peso, como texto do campo ("82,4").
export function healthFieldValues(suggestion) {
  const values = {};
  if (suggestion?.sleepCategory) values.sleep = { sleepCategory: suggestion.sleepCategory };
  if (suggestion?.exercise) {
    values.exercise = {
      exercise: suggestion.exercise.type ?? GENERIC_EXERCISE,
      exerciseMinutes: suggestion.exercise.minutes,
    };
  }
  if (suggestion?.weight !== undefined && suggestion?.weight !== null) {
    values.weight = { weight: weightToInput(suggestion.weight) };
  }
  return values;
}

// O dado está vazio nesses campos (formato do formulário)?
export function isHealthFieldEmpty(fields, key) {
  if (key === 'sleep') return !fields?.sleepCategory;
  if (key === 'exercise') return !fields?.exercise;
  return !String(fields?.weight ?? '').trim();
}

const sameValues = (fields, values) => Object.entries(values).every(([field, value]) => fields[field] === value);

// Quais dados (sleep, exercise, weight) uma alteração do formulário mexe.
export function healthKeysOf(patch) {
  return Object.keys(HEALTH_FIELDS).filter((key) => HEALTH_FIELDS[key].some((field) => field in patch));
}

// Preenche o formulário com o Samsung Health. Recebe:
// - fields: o formulário agora; saved: o registro gravado do dia, no mesmo formato (vazio sem registro);
// - auto: o que o preenchimento automático pôs antes ({ sleep: { sleepCategory }, … });
// - edited: os dados que a pessoa já mexeu nesta sessão (nunca mais preenchidos);
// - suggestion: healthSuggestion() do dia (null sem dados).
// Regras: nunca muda um dado que a pessoa escolheu ou que já está gravado. Um campo vazio recebe o
// valor do Samsung Health; um campo que ainda tem o valor posto antes acompanha o dado novo (ou volta
// a ficar vazio se o dado sumiu). Devolve { fields, auto } (auto: o que está preenchido agora).
export function autoFillHealth({ fields, saved, auto = {}, edited = [], suggestion }) {
  const values = healthFieldValues(suggestion);
  const next = { ...fields };
  const nextAuto = {};
  for (const key of Object.keys(HEALTH_FIELDS)) {
    if (edited.includes(key) || !isHealthFieldEmpty(saved, key)) continue;
    const ours = Boolean(auto[key]) && sameValues(fields, auto[key]);
    if (!ours && !isHealthFieldEmpty(fields, key)) continue;
    if (values[key]) {
      Object.assign(next, values[key]);
      nextAuto[key] = values[key];
    } else if (ours) {
      Object.assign(next, EMPTY_VALUES[key]);
    }
  }
  return { fields: next, auto: nextAuto };
}

// O formulário sem o que o preenchimento automático pôs (os campos voltam ao valor gravado): é o
// que a pessoa mudou de fato. Serve para a virada do dia, que só segura alterações dela.
export function withoutAutoFill(fields, auto, saved) {
  const back = { ...fields };
  for (const key of Object.keys(auto)) {
    if (!sameValues(fields, auto[key])) continue;
    for (const field of HEALTH_FIELDS[key]) back[field] = saved[field];
  }
  return back;
}

const FIELD_NAMES = { sleep: 'sono', exercise: 'exercício', weight: 'peso' };

// "Sono e exercício preenchidos pelo Samsung Health" (na ordem da linha com os números).
export function describeAutoFill(keys) {
  const names = ['sleep', 'exercise', 'weight'].filter((key) => keys.includes(key)).map((key) => FIELD_NAMES[key]);
  if (!names.length) return '';
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0];
  const text = `${list} ${names.length > 1 ? 'preenchidos' : 'preenchido'} pelo Samsung Health`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---- Permissões -------------------------------------------------------------------------------

const TYPE_NAMES = { steps: 'passos', sleep: 'sono', exercise: 'exercício', weight: 'peso', heart: 'batimentos' };

// "passos, sono e peso": os tipos com permissão, na ordem do app ('' se nenhum).
export function describeHealthTypes(permissions) {
  const names = Object.keys(TYPE_NAMES)
    .filter((type) => permissions?.[type])
    .map((type) => TYPE_NAMES[type]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : (names[0] ?? '');
}
