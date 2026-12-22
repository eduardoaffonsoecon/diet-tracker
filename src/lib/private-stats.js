// Contas do registro privado (lib/private-log.js): totais por ano e por mês, por dia da semana,
// ritmo, sequências de semanas, intervalos e comparação com o ano anterior.
//
// Tudo aqui é puro. `dates` é sempre a lista que o registro guarda: datas locais 'AAAA-MM-DD',
// sem repetição e em ordem crescente (privateLog.list()). Nenhuma função lê o relógio nem o
// armazenamento: "hoje" entra como parâmetro.
//
// As datas são texto local. Ano, mês e dia saem do próprio texto e as contas de dias usam o
// calendário (Date.UTC só como calculadora), então o fuso do aparelho nunca muda o resultado.
// As semanas começam no domingo, como no resto do app (dates.js → startOfWeek).

export const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
export const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const WEEKDAY_NAMES = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];
export const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const DAY_MS = 86_400_000;
// Duração média de um mês (ano gregoriano médio ÷ 12): transforma dias corridos em meses.
export const DAYS_PER_MONTH = 365.2425 / 12;

const pad = (n, size = 2) => String(n).padStart(size, '0');
const yearOf = (date) => Number(date.slice(0, 4));
const monthOf = (date) => Number(date.slice(5, 7));
const dayOf = (date) => Number(date.slice(8, 10));
const yearPrefix = (year) => `${pad(year, 4)}-`;

// Número do dia no calendário (dias desde 1970-01-01) e a volta.
const dayNumber = (date) => Math.round(Date.UTC(yearOf(date), monthOf(date) - 1, dayOf(date)) / DAY_MS);
const fromDayNumber = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

export const shiftDays = (date, days) => fromDayNumber(dayNumber(date) + days);

// Dias corridos de `a` até `b` (b − a): 0 no mesmo dia, 1 no dia seguinte.
export const daysApart = (a, b) => dayNumber(b) - dayNumber(a);

// 0 = domingo … 6 = sábado (1970-01-01 foi uma quinta-feira).
export const weekdayOf = (date) => (((dayNumber(date) + 4) % 7) + 7) % 7;

// Domingo da semana da data.
export const weekStart = (date) => shiftDays(date, -weekdayOf(date));

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
export const daysInMonth = (year, month) =>
  [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
export const isoDate = (year, month, day) => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

// ---- Contagens ----

// Datas de `from` a `to`, contando as duas pontas.
export const datesBetween = (dates, from, to) => dates.filter((d) => d >= from && d <= to);

// Quantos dias marcados de `from` a `to` (as duas pontas contam). Com from > to, zero.
export const countBetween = (dates, from, to) => datesBetween(dates, from, to).length;

export const datesInYear = (dates, year) => dates.filter((d) => d.startsWith(yearPrefix(year)));

export const countInYear = (dates, year) => datesInYear(dates, year).length;

// Datas de cada mês do ano: doze listas, de janeiro a dezembro.
export function monthDates(dates, year) {
  const months = Array.from({ length: 12 }, () => []);
  for (const date of datesInYear(dates, year)) months[monthOf(date) - 1].push(date);
  return months;
}

// Dias marcados em cada mês do ano: doze números, de janeiro a dezembro.
export const monthCounts = (dates, year) => monthDates(dates, year).map((list) => list.length);

// Dias marcados em cada dia da semana: sete números, de domingo (0) a sábado (6).
export function weekdayCounts(dates) {
  const counts = Array(7).fill(0);
  for (const date of dates) counts[weekdayOf(date)] += 1;
  return counts;
}

// Anos com algum dia marcado, em ordem crescente.
export const yearsOf = (dates) => [...new Set(dates.map(yearOf))].sort((a, b) => a - b);

export const firstOf = (dates) => dates[0] ?? null;
export const lastOf = (dates) => dates.at(-1) ?? null;

// ---- Sequências de semanas e intervalos ----

// Sequências de semanas seguidas (domingo a sábado) com pelo menos um dia marcado.
// - longest: a maior sequência, { weeks, from, to } (do domingo da primeira semana ao sábado da
//   última); no empate, a mais recente. Sem datas, null.
// - current: a sequência que chega até a semana de `today` ou, se nela ainda não há dia marcado,
//   até a semana anterior (a semana em andamento não quebra a sequência). Sem `today` ou sem
//   sequência em curso, null.
export function weekStreaks(dates, today = null) {
  const weeks = [...new Set(dates.map(weekStart))].sort();
  if (weeks.length === 0) return { longest: null, current: null };

  const runs = [];
  let first = weeks[0];
  let previous = weeks[0];
  for (const week of weeks.slice(1)) {
    if (daysApart(previous, week) !== 7) {
      runs.push({ from: first, last: previous });
      first = week;
    }
    previous = week;
  }
  runs.push({ from: first, last: previous });

  const describe = (run) => ({
    weeks: daysApart(run.from, run.last) / 7 + 1,
    from: run.from,
    to: shiftDays(run.last, 6),
  });
  const longest = runs.map(describe).reduce((best, run) => (run.weeks >= best.weeks ? run : best));

  let current = null;
  if (today) {
    const thisWeek = weekStart(today);
    const lastRun = runs.at(-1);
    if (lastRun.last === thisWeek || lastRun.last === shiftDays(thisWeek, -7)) current = describe(lastRun);
  }
  return { longest, current };
}

// Intervalos entre dias marcados, em dias corridos (de um dia marcado ao seguinte: marcar na
// segunda e na quinta dá um intervalo de 3 dias).
// - longest: o maior intervalo entre dois dias marcados seguidos, { days, from, to }; no empate,
//   o mais recente. Com menos de dois dias marcados, null.
// - current: dias desde o último dia marcado até `today`, { days, since } (0 se hoje está marcado).
//   Datas depois de `today` são ignoradas. Sem `today` ou sem dia marcado até lá, null.
export function gapStats(dates, today = null) {
  const past = today ? dates.filter((d) => d <= today) : dates;
  let longest = null;
  for (let i = 1; i < past.length; i += 1) {
    const days = daysApart(past[i - 1], past[i]);
    if (!longest || days >= longest.days) longest = { days, from: past[i - 1], to: past[i] };
  }
  const last = lastOf(past);
  const current = today && last ? { days: daysApart(last, today), since: last } : null;
  return { longest, current };
}

// Ritmo no intervalo de `from` a `to` (as duas pontas contam): dias marcados, dias corridos e as
// médias por semana e por mês. O intervalo vale no mínimo uma semana (ou um mês) na divisão, para
// um único dia marcado ontem não virar "7 por semana". Com from > to, null.
export function rhythm(dates, from, to) {
  const days = daysApart(from, to) + 1;
  if (days <= 0) return null;
  const count = countBetween(dates, from, to);
  return {
    count,
    days,
    perWeek: count / Math.max(days / 7, 1),
    perMonth: count / Math.max(days / DAYS_PER_MONTH, 1),
  };
}

// ---- Resumos por ano ----

// Mesma data (mês e dia) em outro ano; 29 de fevereiro vira 28 num ano que não é bissexto.
export function sameDayInYear(date, year) {
  const month = monthOf(date);
  return isoDate(year, month, Math.min(dayOf(date), daysInMonth(year, month)));
}

// Compara o ano com o mesmo período do ano anterior: de 1º de janeiro até a mesma data (hoje, no
// ano corrente; 31 de dezembro, num ano que já terminou). Sem nenhum dia marcado no ano anterior
// (ou para um ano futuro), null.
// Devolve { year, previousYear, from, to, previousFrom, previousTo, current, previous, diff, fullYear }.
export function yearOverYear(dates, year, today) {
  const thisYear = yearOf(today);
  if (year > thisYear) return null;
  const previousYear = year - 1;
  if (countInYear(dates, previousYear) === 0) return null;
  const from = isoDate(year, 1, 1);
  const to = year === thisYear ? today : isoDate(year, 12, 31);
  const previousFrom = isoDate(previousYear, 1, 1);
  const previousTo = sameDayInYear(to, previousYear);
  const current = countBetween(dates, from, to);
  const previous = countBetween(dates, previousFrom, previousTo);
  return {
    year,
    previousYear,
    from,
    to,
    previousFrom,
    previousTo,
    current,
    previous,
    diff: current - previous,
    fullYear: year !== thisYear,
  };
}

// Tudo o que já foi marcado até `today`: { total, first, last, years }.
export function allTime(dates, today) {
  const past = dates.filter((d) => d <= today);
  return { total: past.length, first: firstOf(past), last: lastOf(past), years: yearsOf(past) };
}

// Números de um ano do calendário, até `today` (marcações com data futura não contam).
// - months: doze itens { month, name, short, count, dates, state }, com state 'past', 'current'
//   ou 'future' em relação a hoje.
// - from/to: o período em que o ano "vale" para as médias: de 1º de janeiro (ou do primeiro dia
//   marcado de todos, se ele for deste ano: antes dele não havia registro) até hoje (ou até 31 de
//   dezembro, num ano que já terminou). null num ano sem período (futuro, ou anterior ao primeiro
//   dia marcado).
// - rhythm: rhythm(dates, from, to), ou null sem período.
export function yearOverview(dates, year, today) {
  const past = dates.filter((d) => d <= today);
  const thisYear = yearOf(today);
  const thisMonth = monthOf(today);
  const byMonth = monthDates(past, year);
  const months = byMonth.map((list, index) => ({
    month: index + 1,
    name: MONTH_NAMES[index],
    short: MONTH_SHORT[index],
    count: list.length,
    dates: list,
    state:
      year > thisYear || (year === thisYear && index + 1 > thisMonth)
        ? 'future'
        : year === thisYear && index + 1 === thisMonth
          ? 'current'
          : 'past',
  }));
  const inYear = byMonth.flat();

  const first = firstOf(past);
  const tracked = first !== null && yearOf(first) <= year && year <= thisYear;
  const sinceFirst = tracked && yearOf(first) === year;
  const from = tracked ? (sinceFirst ? first : isoDate(year, 1, 1)) : null;
  const to = tracked ? (year === thisYear ? today : isoDate(year, 12, 31)) : null;

  return {
    year,
    isCurrentYear: year === thisYear,
    count: inYear.length,
    dates: inYear,
    months,
    max: Math.max(...months.map((m) => m.count)),
    first: firstOf(inYear),
    last: lastOf(inYear),
    from,
    to,
    sinceFirst,
    rhythm: tracked ? rhythm(past, from, to) : null,
  };
}

// Tudo o que a tela de histórico mostra para um ano: o resumo do ano, a distribuição por dia da
// semana, as sequências de semanas, os intervalos, a comparação com o ano anterior e o total geral.
// A sequência em curso e o intervalo atual só existem no ano corrente.
export function yearHistory(dates, year, today) {
  const overview = yearOverview(dates, year, today);
  const reference = overview.isCurrentYear ? today : null;
  return {
    ...overview,
    weekdays: weekdayCounts(overview.dates),
    streaks: weekStreaks(overview.dates, reference),
    gaps: gapStats(overview.dates, reference),
    yearOverYear: yearOverYear(
      dates.filter((d) => d <= today),
      year,
      today,
    ),
    allTime: allTime(dates, today),
  };
}

// Anos oferecidos pelo seletor: do primeiro ano com dia marcado (até hoje) ao ano atual, sem
// pular os anos vazios do meio. `extraPast` acrescenta anos antes do primeiro (para marcar dias
// antigos pela grade do histórico).
export function selectableYears(dates, today, extraPast = 0) {
  const thisYear = yearOf(today);
  const years = yearsOf(dates.filter((d) => d <= today));
  const firstYear = Math.min(years[0] ?? thisYear, thisYear) - extraPast;
  return Array.from({ length: thisYear - firstYear + 1 }, (_, i) => firstYear + i);
}

// ---- Textos ----

export const pluralDays = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
export const pluralWeeks = (n) => `${n} ${n === 1 ? 'semana' : 'semanas'}`;

// "3,1" (uma casa decimal, com vírgula).
export const formatAverage = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

// "22 de dezembro"; com `withYear`, "22 de dezembro de 2026".
export const formatDay = (date, withYear = false) =>
  `${dayOf(date)} de ${MONTH_NAMES[monthOf(date) - 1]}${withYear ? ` de ${yearOf(date)}` : ''}`;

// "2 a 9 de março", "28 de março a 5 de abril" (com os anos quando o intervalo muda de ano).
export function formatSpan(from, to) {
  if (from === to) return formatDay(from);
  if (yearOf(from) !== yearOf(to)) return `${formatDay(from, true)} a ${formatDay(to, true)}`;
  if (monthOf(from) === monthOf(to)) return `${dayOf(from)} a ${formatDay(to)}`;
  return `${formatDay(from)} a ${formatDay(to)}`;
}

// "2, 9, 16 e 28"
export function formatDayList(dates) {
  const days = dates.map(dayOf);
  if (days.length <= 1) return days.join('');
  return `${days.slice(0, -1).join(', ')} e ${days.at(-1)}`;
}

// Um mês de yearOverview por extenso: "março: 4 dias", "abril: nenhum dia",
// "dezembro: 2 dias até agora", "janeiro: mês futuro".
export function monthText(month) {
  if (month.state === 'future') return `${month.name}: mês futuro`;
  const count = month.count === 0 ? 'nenhum dia' : pluralDays(month.count);
  return `${month.name}: ${count}${month.state === 'current' ? ' até agora' : ''}`;
}

// Um dia da semana por extenso: "sábado: 12 dias", "terça-feira: nenhum dia".
export const weekdayText = (weekday, count) =>
  `${WEEKDAY_NAMES[weekday]}: ${count === 0 ? 'nenhum dia' : pluralDays(count)}`;

// Os dias da semana com mais dias marcados, por extenso: "sábado", "sexta-feira e sábado".
// Sem dias marcados, ou com todos empatados, devolve null.
export function topWeekdaysText(counts) {
  const max = Math.max(...counts);
  const top = counts.flatMap((count, weekday) => (count === max ? [WEEKDAY_NAMES[weekday]] : []));
  if (max === 0 || top.length === counts.length) return null;
  return top.length === 1 ? top[0] : `${top.slice(0, -1).join(', ')} e ${top.at(-1)}`;
}

// "hoje", "ontem" ou "há N dias".
export function relativeDay(date, today) {
  const days = daysApart(date, today);
  if (days <= 0) return 'hoje';
  return days === 1 ? 'ontem' : `há ${days} dias`;
}

// A diferença para o ano anterior, por extenso: "6 dias a mais que no mesmo período de 2025".
export function yearOverYearText(comparison) {
  const { diff, previousYear, fullYear } = comparison;
  const scope = fullYear ? `em ${previousYear}` : `no mesmo período de ${previousYear}`;
  if (diff === 0) return `O mesmo número de dias que ${scope}`;
  return `${pluralDays(Math.abs(diff))} a ${diff > 0 ? 'mais' : 'menos'} que ${scope}`;
}
