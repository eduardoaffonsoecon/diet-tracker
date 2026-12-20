import { CHEAT_LIMIT_PER_WEEK, SLEEP_OK, SLEEP_OPTIONS, STUDY_OPTIONS } from './constants.js';
import { addDays, startOfWeek, todayISO } from './dates.js';
import { exerciseName, hasExercise } from './entries.js';

const sum = (values) => values.reduce((total, v) => total + v, 0);

const countBy = (entries, key, options) =>
  Object.fromEntries(options.map(({ value }) => [value, entries.filter((e) => e[key] === value).length]));

// "Últimos N dias" inclui hoje: 7 dias = hoje e os 6 anteriores.
export function filterByRange(entries, range, today = todayISO()) {
  if (range === 'all') return entries;
  const from = addDays(today, -(range - 1));
  return entries.filter((e) => e.date >= from && e.date <= today);
}

export function summarize(entries) {
  const exerciseEntries = entries.filter(hasExercise);
  const studyHours = Object.fromEntries(STUDY_OPTIONS.map((o) => [o.value, o.hours]));
  const studyEntries = entries.filter((e) => e.studied && studyHours[e.studyHours]);
  const sleepByCategory = countBy(entries, 'sleepCategory', SLEEP_OPTIONS);

  return {
    total: entries.length,
    dietDays: entries.filter((e) => e.diet).length,
    exerciseDays: exerciseEntries.length,
    avgExerciseMinutes: exerciseEntries.length
      ? Math.round(sum(exerciseEntries.map((e) => e.exerciseMinutes)) / exerciseEntries.length)
      : 0,
    studyDays: entries.filter((e) => e.studied).length,
    avgStudyHours: studyEntries.length
      ? sum(studyEntries.map((e) => studyHours[e.studyHours])) / studyEntries.length
      : 0,
    sleepByCategory,
    sleepOkDays: sum(SLEEP_OK.map((value) => sleepByCategory[value])),
    studyByCategory: countBy(entries, 'studyHours', STUDY_OPTIONS),
  };
}

// Agrupa as refeições livres por semana (domingo a sábado). Entram as semanas com algum registro
// em `entries` (o período do relatório), mas cada semana é contada inteira, com os registros de
// `allEntries`: a semana cortada pelo início do período não parece ter menos refeições livres.
export function weeklyCheats(entries, limit = CHEAT_LIMIT_PER_WEEK, allEntries = entries) {
  const weeks = new Map();
  for (const entry of entries) {
    const weekStart = startOfWeek(entry.date);
    if (!weeks.has(weekStart)) {
      weeks.set(weekStart, { weekStart, weekEnd: addDays(weekStart, 6), cheats: 0, details: [] });
    }
  }
  const byDate = [...allEntries].sort((a, b) => a.date.localeCompare(b.date));
  for (const entry of byDate) {
    const week = entry.cheatMeal && weeks.get(startOfWeek(entry.date));
    if (!week) continue;
    week.cheats++;
    if (entry.cheatMealDesc) week.details.push(entry.cheatMealDesc);
  }

  const list = [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  return {
    weeks: list,
    avgPerWeek: list.length ? sum(list.map((w) => w.cheats)) / list.length : 0,
    weeksOk: list.filter((w) => w.cheats <= limit).length,
    totalWeeks: list.length,
  };
}

// Dias seguidos na dieta. Se hoje ainda não foi registrado, conta a partir de ontem.
export function dietStreak(entries, today = todayISO()) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  let day = byDate.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (byDate.get(day)?.diet) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}

const SLEEP_CHART_VALUE = { '<6h': 5, '6-8h': 7, '>8h': 9 };

// Um ponto por dia, do primeiro ao último registro, em ordem. Dias sem registro entram com
// valores null (recorded: false) para o eixo não pular datas.
// Dias sem sono informado ficam sem barra (null), em vez de aparecer como "> 8h".
export function toChartData(entries) {
  if (entries.length === 0) return [];
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const dates = [...byDate.keys()].sort();
  const last = dates.at(-1);
  const data = [];
  for (let date = dates[0]; date <= last; date = addDays(date, 1)) {
    const e = byDate.get(date);
    data.push(
      e
        ? {
            date,
            recorded: true,
            exercise: hasExercise(e) ? exerciseName(e) : null,
            exerciseMinutes: hasExercise(e) ? e.exerciseMinutes : 0,
            sleepCategory: e.sleepCategory,
            sleepValue: SLEEP_CHART_VALUE[e.sleepCategory] ?? null,
          }
        : { date, recorded: false, exercise: null, exerciseMinutes: null, sleepCategory: '', sleepValue: null },
    );
  }
  return data;
}
