// Resumo da semana, mostrado no Registrar no dia da pesagem (lib/weighin.js).
//
// A semana resumida são os 7 dias completos antes de hoje: no domingo, de domingo a sábado. Hoje
// fica de fora, porque ainda está acontecendo; só o peso de hoje entra, comparado com a pesagem
// anterior.
//
// Cada linha traz o número da semana e, ao lado, o da semana anterior, sem dizer se "melhorou":
// duas semanas com quantidades diferentes de dias registrados não se comparam por uma seta. Os
// totais são sempre "de N dias registrados", para um dia sem registro não virar falta.
//
// Tudo aqui é puro (datas locais "AAAA-MM-DD", sem relógio): quem chama informa `today`.
import { SLEEP_OK } from './constants.js';
import { addDays } from './dates.js';
import { hasExercise } from './entries.js';
import { formatSleep } from './health.js';
import { summarizeHeart } from './heart.js';
import { summarizeSleep } from './sleep.js';
import { formatSteps, summarizeSteps } from './steps.js';
import { formatWeight, formatWeightChange, hasWeight, lastWeightBefore } from './weight.js';
import { isWeighInDay } from './weighin.js';

// Com menos dias registrados que isto, não há semana para resumir.
export const WEEK_SUMMARY_MIN_DAYS = 3;
// Dia de pesagem (AAAA-MM-DD) cujo resumo foi dispensado neste aparelho.
export const WEEK_SUMMARY_DISMISSED_KEY = 'diet-week-summary-dismissed';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const sum = (values) => values.reduce((total, value) => total + value, 0);

// Os números de 7 dias, de `from` a `from` + 6. measured: o que o relógio mediu ({ heart, sleep }).
function weekNumbers(entriesByDate, steps, measured, stepGoal, from) {
  const entries = Array.from({ length: 7 }, (_, i) => entriesByDate.get(addDays(from, i))).filter(Boolean);
  const exercise = entries.filter(hasExercise);
  const nights = entries.filter((entry) => entry.sleepCategory);
  return {
    recorded: entries.length,
    dietDays: entries.filter((entry) => entry.diet).length,
    exerciseDays: exercise.length,
    exerciseMinutes: sum(exercise.map((entry) => entry.exerciseMinutes)),
    nights: nights.length,
    goodNights: nights.filter((entry) => SLEEP_OK.includes(entry.sleepCategory)).length,
    cheats: entries.filter((entry) => entry.cheatMeal).length,
    steps: summarizeSteps(steps, from, addDays(from, 6), stepGoal),
    beats: summarizeHeart(measured.heart, from, addDays(from, 6)),
    slept: summarizeSleep(measured.sleep, from, addDays(from, 6)),
  };
}

const exerciseText = (week) =>
  week.exerciseDays === 0
    ? 'nenhum dia'
    : `${plural(week.exerciseDays, 'dia', 'dias')} · ${Math.round(week.exerciseMinutes)} min`;

// Devolve null fora do dia da pesagem ou com poucos registros na semana. Senão:
// - from, to: o período; recorded: quantos dos 7 dias têm registro;
// - rows: [{ id, label, value, previous, reached }], só com o que tem dado na semana. `previous` é
//   o mesmo texto para a semana anterior, ou null se ela tem poucos registros; `reached` diz se a
//   meta dos Ajustes foi cumprida (null quando não há meta).
export function buildWeekSummary({ entriesByDate, steps = {}, heart = {}, sleep = {}, settings, today }) {
  if (!isWeighInDay(today, settings.weighInDay)) return null;
  const from = addDays(today, -7);
  const measured = { heart, sleep };
  const week = weekNumbers(entriesByDate, steps, measured, settings.stepGoal, from);
  if (week.recorded < WEEK_SUMMARY_MIN_DAYS) return null;
  const before = weekNumbers(entriesByDate, steps, measured, settings.stepGoal, addDays(from, -7));
  const comparable = before.recorded >= WEEK_SUMMARY_MIN_DAYS;

  const rows = [];
  const add = (id, label, text, { show = true, had = comparable, reached = null } = {}) => {
    if (show) rows.push({ id, label, value: text(week), previous: had ? text(before) : null, reached });
  };

  const weight = entriesByDate.get(today);
  if (hasWeight(weight)) {
    const last = lastWeightBefore([...entriesByDate.values()], today);
    rows.push({
      id: 'weight',
      label: 'Peso',
      value: `${formatWeight(weight.weight)} kg`,
      change: last ? { text: `${formatWeightChange(weight.weight - last.weight)} kg`, since: last.date } : null,
      previous: null,
      reached: null,
    });
  }
  add('diet', 'Dieta', (w) => `${w.dietDays} de ${plural(w.recorded, 'dia', 'dias')}`);
  add('exercise', 'Exercício', exerciseText, {
    reached: settings.exerciseDaysPerWeek > 0 ? week.exerciseDays >= settings.exerciseDaysPerWeek : null,
  });
  add('sleep', 'Sono de 6 h ou mais', (w) => `${w.goodNights} de ${plural(w.nights, 'noite', 'noites')}`, {
    // Com a maior parte das noites medida pelo relógio, fica só a média delas, na linha de baixo.
    show: week.nights > 0 && !(week.slept?.nights >= 4),
    had: comparable && before.nights > 0,
  });
  // Com o relógio: a média das noites medidas, e não só a faixa informada.
  add('slept', 'Sono por noite', (w) => formatSleep(w.slept.average), {
    show: week.slept !== null,
    had: before.slept !== null,
  });
  add('cheat', 'Refeições livres', (w) => String(w.cheats), {
    reached: week.cheats <= settings.cheatLimitPerWeek,
  });
  add('steps', 'Passos por dia', (w) => formatSteps(w.steps.average), {
    show: week.steps.days > 0,
    had: before.steps.days > 0,
    reached: settings.stepGoal > 0 ? week.steps.average >= settings.stepGoal : null,
  });
  add('heart', 'Batimentos', (w) => `${w.beats.average} bpm`, {
    show: week.beats !== null,
    had: before.beats !== null,
  });

  return { from, to: addDays(today, -1), recorded: week.recorded, rows };
}
