// Retrospectiva do ano: os totais de um ano inteiro (ou do ano corrente até hoje) e os destaques,
// com as mesmas contas do mês a mês (lib/long-term.js) e do índice de rotina (lib/routine-index.js).
// Tudo puro. Um destaque sem base suficiente fica null: a tela diz o que falta, em vez de eleger
// um "melhor mês" entre meses que não dá para comparar.
import { addDays, isISODate, todayISO } from './dates.js';
import { buildMonths, periodStats } from './long-term.js';
import { buildRoutineIndex, indexPoint } from './routine-index.js';

// Melhor mês e mês mais difícil: só com pelo menos 2 meses fechados e comparáveis no ano.
export const MIN_RANKED_MONTHS = 2;

// A maior sequência de dias seguidos (de calendário) numa lista de datas em ordem.
// Em empate, vale a mais recente.
function longestRun(dates) {
  let best = { length: 0, start: null, end: null };
  let start = null;
  let length = 0;
  dates.forEach((date, i) => {
    if (i > 0 && addDays(dates[i - 1], 1) === date) length++;
    else {
      start = date;
      length = 1;
    }
    if (length >= best.length) best = { length, start, end: date };
  });
  return best;
}

// Anos com algum registro, do mais antigo ao mais recente (o ano corrente entra sempre que já
// houve algum registro, mesmo sem registros nele).
export function retrospectiveYears(months, today = todayISO()) {
  if (!months.length) return [];
  const years = [];
  for (let year = months[0].year; year <= Number(today.slice(0, 4)); year++) years.push(year);
  return years;
}

// Retrospectiva de `year`. `months` e `index` (de buildMonths e buildRoutineIndex) podem vir
// prontos, para não refazer a conta.
//
// Devolve:
// - `inProgress`: é o ano corrente (os totais vão até hoje);
// - `firstDate`: o primeiro registro do ano (os registros podem ter começado no meio dele);
// - `stats`: os números do ano (periodStats), com a cobertura;
// - `months`: os meses do ano, cada um com `nota` e `index` (null sem índice);
// - `bestMonth` e `hardestMonth`: a maior e a menor nota entre os meses fechados e comparáveis
//   (null com menos de MIN_RANKED_MONTHS); `rankedMonths` é quantos entraram na disputa;
// - `dietStreak`: a maior sequência de dias seguidos na dieta dentro do ano;
// - `recordStreak`: a maior sequência de dias seguidos com registro;
// - `topExercise`: o tipo de exercício com mais dias;
// - `weight`: primeira e última pesagem do ano, variação, mínimo e máximo (null sem pesagem);
// - `index`: o índice no fim do ano e a variação no ano: contra dezembro do ano anterior
//   (`kind: 'year'`) ou, sem ele, desde o primeiro mês do ano com índice (`kind: 'since'`).
export function buildRetrospective({
  entries = [],
  steps = {},
  settings = {},
  today = todayISO(),
  year,
  months,
  index,
}) {
  const allMonths = months ?? buildMonths({ entries, steps, settings, today });
  const series = index ?? buildRoutineIndex(allMonths);
  const currentYear = Number(today.slice(0, 4));
  const inProgress = year === currentYear;
  const from = `${year}-01-01`;
  const to = inProgress ? today : `${year}-12-31`;
  const stepGoal = settings?.stepGoal > 0 ? settings.stepGoal : 0;

  const byDate = new Map();
  for (const entry of entries) {
    if (entry && isISODate(entry.date) && entry.date >= from && entry.date <= to) byDate.set(entry.date, entry);
  }
  const yearEntries = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const stepDays = Object.entries(steps ?? {})
    .filter(([date, day]) => isISODate(date) && date >= from && date <= to && typeof day?.count === 'number')
    .map(([date, day]) => ({ date, count: day.count }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const stats = periodStats(yearEntries, stepDays, { from, to, stepGoal });

  const yearMonths = allMonths
    .filter((month) => month.year === year)
    .map((month) => {
      const point = indexPoint(series, month.key);
      return { ...month, nota: point?.nota ?? null, index: point?.index ?? null };
    });

  // Disputam o melhor mês só os fechados e comparáveis: o mês corrente ainda pode mudar.
  const ranked = yearMonths.filter((month) => month.nota !== null && !month.inProgress);
  const pick = (better) => ranked.reduce((chosen, month) => (better(month.nota, chosen.nota) ? month : chosen));
  const enough = ranked.length >= MIN_RANKED_MONTHS;

  const indexed = yearMonths.filter((month) => month.index !== null);
  let indexSummary = null;
  if (indexed.length) {
    const end = indexed[indexed.length - 1];
    const december = indexPoint(series, `${year - 1}-12`);
    const start = december?.index > 0 ? december : indexed[0];
    indexSummary = {
      end: { key: end.key, value: end.index, inProgress: end.inProgress },
      start: { key: start.key, value: start.index },
      kind: december?.index > 0 ? 'year' : 'since',
      change: start.key !== end.key && start.index > 0 ? end.index / start.index - 1 : null,
    };
  }

  const topExercise = stats.exercise.types[0] ?? null;
  return {
    year,
    inProgress,
    from,
    to,
    firstDate: yearEntries[0]?.date ?? null,
    stats,
    months: yearMonths,
    rankedMonths: ranked.length,
    bestMonth: enough ? pick((a, b) => a >= b) : null,
    hardestMonth: enough ? pick((a, b) => a < b) : null,
    dietStreak: longestRun(yearEntries.filter((e) => e.diet === true).map((e) => e.date)),
    recordStreak: longestRun(yearEntries.map((e) => e.date)),
    topExercise,
    weight: stats.weight,
    index: indexSummary,
  };
}
