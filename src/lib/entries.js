// Regras sobre o registro do dia que valem para o app inteiro.
//
// Os dados da nuvem podem vir de versões antigas do app, de backups importados ou de outros
// aparelhos. normalizeEntry é aplicada na leitura (Firebase, cópia local e fila) para que um
// campo com tipo errado nunca derrube a interface. Ela não grava nada: o formato na nuvem só
// muda quando o registro é salvo de novo.
import { isISODate } from './dates.js';
import { normalizeHabitValues } from './habits.js';
import { normalizeMeasures } from './measures.js';
import { WEIGHT_MAX, WEIGHT_MIN } from './weight.js';

const BOOLEAN_FIELDS = ['diet', 'sleepOk', 'cheatMeal', 'studied'];
const TEXT_FIELDS = ['exercise', 'sleepCategory', 'cheatMealDesc', 'studyHours', 'updatedAt'];

// Exercício conta pelos minutos: um registro com minutos e sem tipo (exercise vazio ou null,
// como gravavam versões antigas e outros aparelhos) também é dia de exercício.
export const hasExercise = (entry) => typeof entry?.exerciseMinutes === 'number' && entry.exerciseMinutes > 0;

// Nome do exercício para exibir; sem tipo, "Exercício".
export const exerciseName = (entry) => (typeof entry?.exercise === 'string' && entry.exercise.trim()) || 'Exercício';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isValidWeight = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= WEIGHT_MIN && value <= WEIGHT_MAX;

// Devolve uma cópia com tipos seguros, ou null se não for um registro (sem data válida).
// - booleanos que vierem com outro tipo viram booleanos;
// - textos que não são texto (número, objeto, lista) são descartados;
// - minutos de exercício viram número (≥ 0) ou são descartados;
// - peso fora da faixa ou que não é número e anotação que não é texto são descartados;
// - das medidas corporais (lib/measures.js) ficam só as válidas; sem nenhuma, o campo some;
// - dos hábitos personalizados (lib/habits.js) ficam só os valores válidos; sem nenhum, o campo some.
// null continua null (o Firebase trata null como ausência); campos desconhecidos são mantidos.
export function normalizeEntry(raw, id = raw?.id) {
  if (!isPlainObject(raw) || typeof id !== 'string' || id === '' || !isISODate(raw.date)) return null;
  const entry = { ...raw, id };
  for (const field of BOOLEAN_FIELDS) {
    if (entry[field] != null && typeof entry[field] !== 'boolean') entry[field] = Boolean(entry[field]);
  }
  for (const field of TEXT_FIELDS) {
    if (entry[field] != null && typeof entry[field] !== 'string') delete entry[field];
  }
  if (entry.exerciseMinutes != null) {
    const minutes = typeof entry.exerciseMinutes === 'string' ? Number(entry.exerciseMinutes) : entry.exerciseMinutes;
    if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0) entry.exerciseMinutes = minutes;
    else delete entry.exerciseMinutes;
  }
  if ('weight' in entry && !isValidWeight(entry.weight)) delete entry.weight;
  if ('note' in entry && typeof entry.note !== 'string') delete entry.note;
  if ('measures' in entry) {
    const measures = normalizeMeasures(entry.measures);
    if (measures) entry.measures = measures;
    else delete entry.measures;
  }
  if ('habits' in entry) {
    const habits = normalizeHabitValues(entry.habits);
    if (habits) entry.habits = habits;
    else delete entry.habits;
  }
  return entry;
}

export const normalizeEntries = (list) =>
  Array.isArray(list) ? list.map((entry) => normalizeEntry(entry)).filter(Boolean) : [];

// Um registro por dia. Duas abas, dois aparelhos ou o app antigo (que cria ids com a hora)
// podem deixar mais de um registro na mesma data; para a interface, vale o mais recente.
const updatedTime = (entry) => {
  const time = Date.parse(entry.updatedAt);
  return Number.isFinite(time) ? time : null;
};

// `a` é mais recente que `b`? Sem updatedAt perde para quem tem; em empate, vale o id maior.
export function isNewer(a, b) {
  const ta = updatedTime(a);
  const tb = updatedTime(b);
  if ((ta === null) !== (tb === null)) return ta !== null;
  if (ta !== tb) return ta > tb;
  return a.id > b.id;
}

// Um registro por data (o mais recente), em ordem de data.
export function dedupeByDate(entries) {
  const byDate = new Map();
  for (const entry of entries) {
    const kept = byDate.get(entry.date);
    if (!kept || isNewer(entry, kept)) byDate.set(entry.date, entry);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
