// Os números do PDF para o(a) nutricionista: o que foi bem, onde mais escapou, o que veio junto dos dias
// fora da dieta e o que se repete nas anotações. Tudo puro; o desenho fica em nutrition-pages.js.
//
// Só entra o que ajuda na consulta: dieta, refeições livres, peso, medidas, sono, exercício, passos,
// batimentos e as anotações do dia (que a pessoa pode deixar de fora). Estudo, hábitos personalizados,
// fotos e o registro privado não entram.
//
// O tom é de quem ajuda, não de quem cobra: os fatos com a base ("3 de 4 sábados"), sem nota nem bronca.
// Com poucos dias, as comparações somem em vez de virar conclusão.
import { SLEEP_OK, SLEEP_OPTIONS } from './constants.js';
import { addDays, formatDayMonth, parseISODate, startOfWeek, todayISO } from './dates.js';
import { hasExercise } from './entries.js';
import { typicalDay, workoutPeaks } from './heart-day.js';
import { peakPattern, summarizeHeart } from './heart.js';
import { MIN_GROUP_DAYS, bestStreak, formatDayRange, weekdayPattern } from './insights.js';
import { MONTH_SHORT, changeBetween, monthKey, monthNumber, periodStats } from './long-term.js';
import { measureHistory } from './measures.js';
import { commonFoods, noteThemes } from './note-themes.js';
import { buildDayRows, formatDecimal, plural, reportPeriod } from './report-summary.js';
import { filterByRange, weeklyCheats } from './stats.js';
import { formatSteps } from './steps.js';
import { hasWeightGoal } from './weight-goal.js';
import { formatWeight, weightReport } from './weight.js';

export const PDF_RANGES = [14, 30, 60, 90, 'all'];
// Até aqui a tabela do fim é dia a dia; acima disso, um mês por linha.
export const MAX_DAILY_ROWS = 92;
// Semanas no gráfico das refeições livres e no mapa dos dias: as mais recentes.
export const MAX_CHEAT_WEEKS = 16;
export const MAX_MAP_WEEKS = 53;
const MIN_ENTRIES = 7;
const MAX_FINDINGS = 4;

const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);
const days = (n) => plural(n, 'dia', 'dias');
const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WEEKDAY_PLURAL = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];

// O período sugerido: o menor a partir de 30 dias que tenha pelo menos uma semana de registros.
export function defaultPdfRange(entries, today = todayISO()) {
  return PDF_RANGES.find((r) => r !== 14 && (r === 'all' || filterByRange(entries, r, today).length >= MIN_ENTRIES));
}

// Sequência mais longa de dias seguidos fora da dieta ({ length, start, end }).
const longestOff = (entries) =>
  bestStreak(entries.filter((e) => e.diet !== true).map(({ date }) => ({ date, diet: true })));

// ---- O que veio junto ----

// Compara os dias fora da dieta com os dias na dieta. Cada linha só existe com pelo menos 5 dias
// informados de cada lado.
function buildCompanions(entries, steps, stepGoal) {
  const off = entries.filter((e) => e.diet !== true);
  const kept = entries.filter((e) => e.diet === true);
  const count = (e) => steps[e.date]?.count;
  const rows = [
    {
      key: 'sleep',
      label: 'Dormiu menos de 6 h',
      known: (e) => Boolean(e.sleepCategory),
      is: (e) => e.sleepCategory === '<6h',
    },
    { key: 'exercise', label: 'Sem exercício', known: () => true, is: (e) => !hasExercise(e) },
    { key: 'cheat', label: 'Teve refeição livre', known: () => true, is: (e) => e.cheatMeal === true },
    stepGoal > 0 && {
      key: 'steps',
      label: 'Passos abaixo da meta',
      known: (e) => typeof count(e) === 'number',
      is: (e) => count(e) < stepGoal,
    },
  ].filter(Boolean);
  return rows.flatMap(({ key, label, known, is }) => {
    const a = off.filter(known);
    const b = kept.filter(known);
    if (a.length < MIN_GROUP_DAYS || b.length < MIN_GROUP_DAYS) return [];
    const offRate = percent(a.filter(is).length, a.length);
    const keptRate = percent(b.filter(is).length, b.length);
    if (!offRate && !keptRate) return [];
    return [{ key, label, offRate, keptRate, offDays: a.length, keptDays: b.length, gap: offRate - keptRate }];
  });
}

// ---- Dias e semanas ----

function dayStatus(entry) {
  if (!entry) return 'none';
  return entry.diet === true ? 'kept' : 'off';
}

function buildCalendar(byDate, { from, to }) {
  const weeks = [];
  for (let week = startOfWeek(from); week <= to; week = addDays(week, 7)) {
    const cells = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(week, i);
      const entry = byDate.get(date);
      const inside = date >= from && date <= to;
      cells.push({
        date,
        inside,
        status: dayStatus(inside ? entry : null),
        cheat: inside && entry?.cheatMeal === true,
      });
    }
    weeks.push({ start: week, cells });
  }
  return weeks;
}

// Dieta cumprida por semana (até uns três meses) ou por mês, para ver a direção. Uma semana com menos de
// 3 registros, ou um mês com menos de 7, fica sem coluna.
function buildEvolution(entries, { from, to, days: length }) {
  const monthly = length > MAX_DAILY_ROWS;
  const keyOf = monthly ? monthKey : startOfWeek;
  const groups = new Map();
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (!groups.has(keyOf(date))) groups.set(keyOf(date), { recorded: 0, kept: 0 });
  }
  for (const entry of entries) {
    const group = groups.get(keyOf(entry.date));
    group.recorded++;
    if (entry.diet === true) group.kept++;
  }
  const points = [...groups].map(([key, { recorded, kept }]) => ({
    key,
    label: monthly ? MONTH_SHORT[monthNumber(key) - 1] : formatDayMonth(key < from ? from : key),
    year: key.slice(0, 4),
    recorded,
    kept,
    rate: recorded >= (monthly ? MIN_ENTRIES : 3) ? percent(kept, recorded) : null,
  }));
  return { unit: monthly ? 'month' : 'week', points: points.slice(-24) };
}

// ---- Frases ----

function buildWins(ctx) {
  const { stats, change, streak, cheats, weekdays, goal, weight, today } = ctx;
  const { diet, sleep, steps } = stats;
  const wins = [];
  if (diet.rate >= 60) {
    const better = change?.diet >= 5 ? ` São ${change.diet} pontos a mais que no período anterior.` : '';
    wins.push(`Dieta cumprida em ${diet.days} de ${days(stats.recorded)} com registro.${better}`);
  } else if (change?.diet >= 5) {
    wins.push(`A dieta subiu ${change.diet} pontos em relação ao período anterior.`);
  }
  if (goal && weight?.summary.count > 1) {
    const before = Math.abs(weight.summary.first.weight - goal.target);
    const now = Math.abs(weight.summary.current.weight - goal.target);
    if (before - now >= 0.3) {
      wins.push(`O peso ficou ${formatWeight(before - now)} kg mais perto da meta de ${formatWeight(goal.target)} kg.`);
    }
  }
  if (streak.length >= 4) {
    wins.push(
      `Melhor sequência: ${days(streak.length)} seguidos na dieta, de ${formatDayRange(streak.start, streak.end, today)}.`,
    );
  }
  if (cheats.totalWeeks >= 2 && cheats.weeksOk / cheats.totalWeeks >= 0.7) {
    wins.push(`Refeições livres dentro do limite em ${cheats.weeksOk} de ${cheats.totalWeeks} semanas.`);
  }
  const perfect = weekdays.filter((d) => d.total >= 4 && d.missed === 0);
  if (perfect.length && perfect.length <= 3) {
    const names = perfect.map((d) => WEEKDAY_PLURAL[d.weekday]);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0];
    wins.push(`Nenhum dia fora da dieta em ${list}.`);
  }
  if (sleep.informed >= MIN_ENTRIES && sleep.rate >= 75) {
    wins.push(`Dormiu 6 horas ou mais em ${sleep.okDays} de ${days(sleep.informed)}.`);
  }
  if (steps.days >= MIN_ENTRIES && steps.rate >= 60) {
    wins.push(`Meta de passos batida em ${steps.atGoal} de ${days(steps.days)}.`);
  }
  if (stats.recorded >= MIN_ENTRIES && stats.exercise.perWeek >= 3) {
    wins.push(`Exercício em ${formatDecimal(stats.exercise.perWeek)} dias por semana, em média.`);
  }
  return wins.slice(0, MAX_FINDINGS);
}

function buildSlips(ctx) {
  const { stats, period, change, off, cheats, worstWeekday, companions, themes, today } = ctx;
  const missed = stats.recorded - stats.diet.days;
  const slips = [];
  if (missed > 0) {
    const worse = change?.diet <= -5 ? ` São ${-change.diet} pontos a menos de dieta que no período anterior.` : '';
    slips.push(`${days(missed)} fora da dieta, em ${stats.recorded} com registro.${worse}`);
  }
  if (worstWeekday) {
    const { weekday, missed: count, total } = worstWeekday;
    slips.push(`O ponto mais difícil da semana: fora da dieta em ${count} de ${total} ${WEEKDAY_PLURAL[weekday]}.`);
  }
  const over = cheats.totalWeeks - cheats.weeksOk;
  if (over > 0) {
    slips.push(`Refeições livres acima do limite em ${over} de ${plural(cheats.totalWeeks, 'semana', 'semanas')}.`);
  }
  const strongest = companions.filter((c) => c.key !== 'cheat' && c.gap >= 20).sort((a, b) => b.gap - a.gap)[0];
  if (strongest) {
    slips.push(
      `${strongest.label}: ${strongest.offRate}% dos dias fora da dieta, contra ${strongest.keptRate}% dos dias na dieta.`,
    );
  }
  const theme = themes.find((t) => t.offDiet >= 2);
  if (theme) {
    const when = theme.offDiet === theme.count ? 'todas' : `${theme.offDiet} delas`;
    slips.push(`“${theme.label}” aparece em ${theme.count} anotações, ${when} em dias fora da dieta.`);
  }
  if (off.length >= 3) {
    slips.push(`Maior sequência fora da dieta: ${days(off.length)}, de ${formatDayRange(off.start, off.end, today)}.`);
  }
  if (stats.sleep.informed >= MIN_ENTRIES && stats.sleep.shortDays / stats.sleep.informed >= 0.25) {
    slips.push(`Menos de 6 horas de sono em ${stats.sleep.shortDays} de ${days(stats.sleep.informed)}.`);
  }
  const empty = period.days - stats.recorded;
  if (empty / period.days >= 0.2) slips.push(`${days(empty)} do período ficaram sem registro.`);
  return slips.slice(0, MAX_FINDINGS);
}

// ---- O relatório ----

// Um mês por linha, para os períodos longos.
function buildMonthRows(entries, steps, stepGoal, { from, to }) {
  const months = new Map();
  for (const entry of entries) {
    const key = monthKey(entry.date);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(entry);
  }
  return [...months].map(([key, list]) => {
    const stepDays = Object.entries(steps)
      .filter(([date]) => monthKey(date) === key && date >= from && date <= to)
      .map(([date, { count }]) => ({ date, count }));
    const stats = periodStats(list, stepDays, { from: list[0].date, to: list.at(-1).date, stepGoal });
    return { key, label: `${MONTH_SHORT[monthNumber(key) - 1]} ${key.slice(0, 4)}`, stats };
  });
}

// `entries`: todos os registros, em qualquer ordem; `steps` e `heart`: por dia; `range`: 14, 30, 60, 90
// ou 'all'; `includeNotes: false` tira do relatório tudo que vem das anotações do dia.
export function buildNutritionReport({
  entries,
  steps = {},
  heart = {},
  settings = {},
  range,
  includeNotes = true,
  today = todayISO(),
}) {
  const { cheatLimitPerWeek: cheatLimit = 2, stepGoal = 0, weightGoal } = settings;
  const all = [...entries].filter((e) => e.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const period = reportPeriod(all, range, today);
  const filtered = filterByRange(all, range, today);
  const byDate = new Map(filtered.map((e) => [e.date, e]));

  const stepDays = (from, to) =>
    Object.entries(steps)
      .filter(([date]) => date >= from && date <= to)
      .map(([date, { count }]) => ({ date, count }));
  const statsOf = (list, from, to) => periodStats(list, stepDays(from, to), { from, to, stepGoal });
  const stats = statsOf(filtered, period.from, period.to);
  let change = null;
  if (range !== 'all') {
    const from = addDays(period.from, -range);
    const to = addDays(period.from, -1);
    change = changeBetween(
      stats,
      statsOf(
        all.filter((e) => e.date >= from && e.date <= to),
        from,
        to,
      ),
    );
  }

  const goal = hasWeightGoal(weightGoal) ? weightGoal : null;
  const weightData = weightReport(all, filtered);
  const weight = weightData.summary ? weightData : null;
  const cheats = weeklyCheats(filtered, cheatLimit, all);
  const weekdays = weekdayPattern(filtered).map((day) => ({
    ...day,
    short: WEEKDAY_SHORT[day.weekday],
    missed: day.total - day.dietDays,
    missedRate: day.total ? percent(day.total - day.dietDays, day.total) : null,
  }));
  // O dia mais difícil só é apontado com pelo menos 3 ocorrências, 2 delas fora, e sem empate.
  const ranked = weekdays.filter((d) => d.total >= 3 && d.missed >= 2).sort((a, b) => b.missedRate - a.missedRate);
  const worstWeekday = ranked.length && ranked[0].missedRate !== ranked[1]?.missedRate ? ranked[0] : null;

  const notes = includeNotes
    ? filtered
        .filter((e) => typeof e.note === 'string' && e.note.trim())
        .map((e) => ({ date: e.date, text: e.note.trim(), diet: e.diet === true }))
    : [];
  const themes = noteThemes(notes);
  const companions = buildCompanions(filtered, steps, stepGoal);
  const streak = bestStreak(filtered);

  const missedRow = (key, label, missed, base, unit = 'dias') => ({
    key,
    label,
    missed,
    base,
    unit,
    rate: percent(missed, base),
  });
  const misses = [
    missedRow('diet', 'Fora da dieta', stats.recorded - stats.diet.days, stats.recorded),
    missedRow(
      'cheats',
      'Acima do limite de refeições livres',
      cheats.totalWeeks - cheats.weeksOk,
      cheats.totalWeeks,
      'semanas',
    ),
    missedRow('sleep', 'Menos de 6 h de sono', stats.sleep.shortDays, stats.sleep.informed),
    missedRow('exercise', 'Sem exercício', stats.recorded - stats.exercise.days, stats.recorded),
    ...(stepGoal > 0
      ? [
          missedRow(
            'steps',
            `Menos de ${formatSteps(stepGoal)} passos`,
            stats.steps.days - stats.steps.atGoal,
            stats.steps.days,
          ),
        ]
      : []),
  ]
    .filter((row) => row.base > 0 && row.missed > 0)
    .sort((a, b) => b.rate - a.rate);

  const context = {
    stats,
    period,
    change,
    streak,
    off: longestOff(filtered),
    cheats,
    weekdays,
    worstWeekday,
    companions,
    themes,
    goal,
    weight,
    today,
  };

  const beats = summarizeHeart(heart, period.from, today);
  const longPeriod = period.days > MAX_DAILY_ROWS;
  return {
    period,
    range,
    generatedOn: today,
    includeNotes,
    stats,
    change,
    streak,
    settings: { cheatLimit, stepGoal },
    wins: buildWins(context),
    slips: buildSlips(context),
    weight: weight ? { ...weight, goal } : null,
    misses,
    weekdays,
    worstWeekday,
    companions,
    calendar: buildCalendar(byDate, period).slice(-MAX_MAP_WEEKS),
    evolution: buildEvolution(filtered, period),
    cheats: {
      ...cheats,
      limit: cheatLimit,
      count: stats.cheats.count,
      shown: cheats.weeks.slice(-MAX_CHEAT_WEEKS),
      foods: commonFoods(filtered.filter((e) => e.cheatMeal).map((e) => e.cheatMealDesc)),
    },
    sleepBands: SLEEP_OPTIONS.map(({ value, label }) => ({
      label,
      days: stats.sleep.bands[value],
      ok: SLEEP_OK.includes(value),
    })),
    heart: beats
      ? {
          ...beats,
          pattern: peakPattern(heart, period.from, today),
          typical: typicalDay(heart, period.from, today),
          workouts: workoutPeaks(heart, period.from, today),
        }
      : null,
    measures: measureHistory(filtered),
    themes,
    notes,
    rows: longPeriod
      ? null
      : buildDayRows(filtered, steps, period).map((row) => (includeNotes ? row : { ...row, note: '' })),
    months: longPeriod ? buildMonthRows(filtered, steps, stepGoal, period) : null,
  };
}

// "aureo-nutricionista-2026-11-26-a-2026-12-25.pdf"
export const nutritionFileName = ({ period }) => `aureo-nutricionista-${period.from}-a-${period.to}.pdf`;

// "sáb, 20/12"
export const noteDate = (date) => `${WEEKDAY_SHORT[parseISODate(date).getDay()]}, ${formatDayMonth(date)}`;
