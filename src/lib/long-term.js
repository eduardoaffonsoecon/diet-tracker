// Histórico de longo prazo: o mês a mês e o ano contra ano. A retrospectiva do ano fica em
// lib/retrospective.js e o índice de rotina, em lib/routine-index.js; os dois partem dos meses
// calculados aqui.
//
// Tudo é puro: recebe os registros, os passos, as metas e "hoje" e devolve números.
//
// Honestidade com os dados:
// - nada é interpolado nem estimado: um dia sem registro não entra em nenhuma conta, e um mês sem
//   pesagem simplesmente não tem peso;
// - todo período leva a cobertura (dias registrados sobre os dias do período);
// - um período só é comparável com outro (`comparable`) quando tem pelo menos MIN_RECORDED_DAYS
//   dias registrados e MIN_COVERAGE dos dias cobertos. Sem isso, as variações ficam null: a tela
//   mostra os números do período com o aviso de poucos registros, mas não os compara.
//
// As metas valem as de hoje para todo o histórico (a meta de passos de cada mês é a atual), como
// no relatório.
import { SLEEP_OK } from './constants.js';
import { isISODate, todayISO } from './dates.js';
import { exerciseName, hasExercise } from './entries.js';
import { hasWeight } from './weight.js';

// Mínimo para um período entrar em comparações: 10 dias registrados e metade dos dias cobertos.
export const MIN_RECORDED_DAYS = 10;
export const MIN_COVERAGE = 0.5;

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

const DAY_MS = 86_400_000;
const SLEEP_BANDS = ['<6h', '6-8h', '>8h'];
const pad = (n) => String(n).padStart(2, '0');
const sum = (values) => values.reduce((total, v) => total + v, 0);
const round1 = (n) => Math.round(n * 10) / 10;
const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);

// ---- Datas ----

// Dias corridos de `from` até `to`, contando os dois.
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS) + 1;
export const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// Mês como "AAAA-MM".
export const monthKey = (date) => date.slice(0, 7);
export const monthNumber = (key) => Number(key.slice(5, 7));
export const yearOf = (key) => Number(key.slice(0, 4));
export const monthStart = (key) => `${key}-01`;
export const monthEnd = (key) => `${key}-${pad(daysInMonth(yearOf(key), monthNumber(key)))}`;
export const shiftMonth = (key, months) => {
  const total = yearOf(key) * 12 + (monthNumber(key) - 1) + months;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
};

// "dezembro", "dezembro de 2026" e "dez/26".
export const monthName = (key) => MONTH_NAMES[monthNumber(key) - 1];
export const monthLabel = (key) => `${monthName(key)} de ${yearOf(key)}`;
export const monthShortLabel = (key) => `${MONTH_SHORT[monthNumber(key) - 1]}/${key.slice(2, 4)}`;

// A data com o dia limitado ao tamanho do mês: (2027, 2, 31) → "2027-02-28".
const clampedDate = (year, month, day) => `${year}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`;

// ---- Formatação ----

const decimal = (n, digits) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

// "3,4"
export const formatOneDecimal = (n) => decimal(n, 1);
// "82%" ("—" sem dados)
export const formatRate = (rate) => (rate === null ? '—' : `${Math.round(rate)}%`);
// "+0,4", "−1,2" ou "0,0" (com o sinal de menos tipográfico, como no peso).
export function formatSigned(delta, digits = 1) {
  const rounded = Number(delta.toFixed(digits));
  if (rounded === 0) return decimal(0, digits);
  return `${rounded > 0 ? '+' : '−'}${decimal(Math.abs(rounded), digits)}`;
}
// Diferença entre dois percentuais, em pontos percentuais: "+4 p.p.".
export const formatPoints = (points) => `${formatSigned(points, 0)} p.p.`;
// Variação relativa (0,018 → "+1,8%").
export const formatChange = (ratio) => `${formatSigned(ratio * 100, 1)}%`;

// ---- Limpeza ----

// Um registro por data (o último da lista vence), só datas válidas até hoje, em ordem.
function cleanEntries(entries, today) {
  const byDate = new Map();
  for (const entry of entries ?? []) {
    if (entry && isISODate(entry.date) && entry.date <= today) byDate.set(entry.date, entry);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// [{ date, count }] dos dias com passos até hoje, em ordem.
function cleanSteps(steps, today) {
  return Object.entries(steps ?? {})
    .filter(([date, day]) => isISODate(date) && date <= today && typeof day?.count === 'number' && day.count >= 0)
    .map(([date, day]) => ({ date, count: day.count }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const inRange = (list, from, to) => list.filter((item) => item.date >= from && item.date <= to);

// ---- Números de um período ----

const rate = (part, total) => (total > 0 ? (part / total) * 100 : null);

// Todos os números de um período, a partir dos registros e dos dias de passos que caem nele.
// Os percentuais (`rate`, de 0 a 100) usam como base os dias com a informação: dias registrados
// para dieta, exercício e estudo; dias com sono informado para o sono; dias com passos para a meta
// de passos. Ficam null quando não há base.
export function periodStats(entries, stepDays, { from, to, stepGoal = 0 }) {
  const days = daysBetween(from, to);
  const recorded = entries.length;
  const coverage = days > 0 ? recorded / days : 0;

  const exerciseEntries = entries.filter(hasExercise);
  const minutes = sum(exerciseEntries.map((e) => e.exerciseMinutes));
  const types = new Map();
  for (const entry of exerciseEntries) {
    const name = exerciseName(entry);
    const type = types.get(name) ?? { name, days: 0, minutes: 0 };
    type.days++;
    type.minutes += entry.exerciseMinutes;
    types.set(name, type);
  }

  const bands = Object.fromEntries(
    SLEEP_BANDS.map((band) => [band, entries.filter((e) => e.sleepCategory === band).length]),
  );
  const informed = sum(Object.values(bands));
  const okDays = sum(SLEEP_OK.map((band) => bands[band]));

  const dietDays = entries.filter((e) => e.diet === true).length;
  const studyDays = entries.filter((e) => e.studied === true).length;
  const cheatCount = entries.filter((e) => e.cheatMeal === true).length;

  const counts = stepDays.map((day) => day.count);
  const atGoal = stepGoal > 0 ? counts.filter((count) => count >= stepGoal).length : 0;
  const bestSteps = stepDays.reduce((best, day) => (!best || day.count > best.count ? day : best), null);

  const weights = entries.filter(hasWeight).map((e) => ({ date: e.date, weight: e.weight }));
  let weight = null;
  if (weights.length) {
    let min = weights[0];
    let max = weights[0];
    for (const point of weights) {
      if (point.weight <= min.weight) min = point;
      if (point.weight >= max.weight) max = point;
    }
    const first = weights[0];
    const last = weights[weights.length - 1];
    weight = {
      count: weights.length,
      average: sum(weights.map((p) => p.weight)) / weights.length,
      first,
      last,
      min,
      max,
      change: round1(last.weight - first.weight),
    };
  }

  return {
    from,
    to,
    days,
    recorded,
    coverage,
    comparable: recorded >= MIN_RECORDED_DAYS && coverage >= MIN_COVERAGE,
    diet: { days: dietDays, rate: rate(dietDays, recorded) },
    exercise: {
      days: exerciseEntries.length,
      rate: rate(exerciseEntries.length, recorded),
      // Dias de exercício por semana, na proporção dos dias registrados (não supõe nada dos outros).
      perWeek: recorded > 0 ? (exerciseEntries.length / recorded) * 7 : null,
      minutes,
      avgMinutes: exerciseEntries.length ? Math.round(minutes / exerciseEntries.length) : 0,
      types: [...types.values()].sort((a, b) => b.days - a.days || b.minutes - a.minutes),
    },
    sleep: { informed, okDays, shortDays: bands['<6h'], bands, rate: rate(okDays, informed) },
    study: { days: studyDays, rate: rate(studyDays, recorded) },
    cheats: { count: cheatCount, perWeek: recorded > 0 ? (cheatCount / recorded) * 7 : null },
    steps: {
      days: counts.length,
      total: sum(counts),
      average: counts.length ? Math.round(sum(counts) / counts.length) : null,
      goal: stepGoal,
      atGoal,
      rate: stepGoal > 0 ? rate(atGoal, counts.length) : null,
      best: bestSteps,
    },
    weight,
  };
}

// Variação de um período para o anterior. Cada número só existe quando os dois lados têm base:
// - dieta, exercício, sono, estudo e refeições livres: os dois períodos comparáveis (e, no sono,
//   pelo menos MIN_RECORDED_DAYS dias com sono informado em cada um);
// - passos: pelo menos MIN_RECORDED_DAYS dias com passos em cada um;
// - peso: alguma pesagem em cada um (diferença entre os pesos médios).
// Percentuais variam em pontos percentuais, calculados sobre os valores arredondados que a tela
// mostra (82% contra 78% são +4 p.p.).
export function changeBetween(current, previous) {
  const both = current.comparable && previous.comparable;
  const enough = (a, b) => a >= MIN_RECORDED_DAYS && b >= MIN_RECORDED_DAYS;
  const points = (a, b) => (a === null || b === null ? null : Math.round(a) - Math.round(b));
  const tenths = (a, b) => (a === null || b === null ? null : round1(round1(a) - round1(b)));
  return {
    comparable: both,
    diet: both ? points(current.diet.rate, previous.diet.rate) : null,
    exercise: both ? tenths(current.exercise.perWeek, previous.exercise.perWeek) : null,
    sleep:
      both && enough(current.sleep.informed, previous.sleep.informed)
        ? points(current.sleep.rate, previous.sleep.rate)
        : null,
    study: both ? points(current.study.rate, previous.study.rate) : null,
    cheats: both ? tenths(current.cheats.perWeek, previous.cheats.perWeek) : null,
    steps: enough(current.steps.days, previous.steps.days) ? current.steps.average - previous.steps.average : null,
    weight: current.weight && previous.weight ? tenths(current.weight.average, previous.weight.average) : null,
  };
}

// ---- Mês a mês ----

// Um item por mês, do mês do primeiro registro até o mês de hoje, em ordem. Meses sem nenhum
// registro também entram (com cobertura zero): o buraco aparece, não some.
//
// Cada mês traz os números de periodStats e:
// - `inProgress`: é o mês corrente (conta só os dias até hoje e fecha na virada do mês);
// - `startedOn`: no primeiro mês, a data do primeiro registro, quando não é o dia 1º;
// - `change`: a variação contra o mês anterior (changeBetween), ou null no primeiro mês.
export function buildMonths({ entries = [], steps = {}, settings = {}, today = todayISO() }) {
  const list = cleanEntries(entries, today);
  if (!list.length) return [];
  const stepList = cleanSteps(steps, today);
  const stepGoal = settings?.stepGoal > 0 ? settings.stepGoal : 0;

  const group = (items) => {
    const byMonth = new Map();
    for (const item of items) {
      const key = monthKey(item.date);
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key).push(item);
    }
    return byMonth;
  };
  const entriesByMonth = group(list);
  const stepsByMonth = group(stepList);

  const firstDate = list[0].date;
  const currentKey = monthKey(today);
  const months = [];
  for (let key = monthKey(firstDate); key <= currentKey; key = shiftMonth(key, 1)) {
    const inProgress = key === currentKey;
    const from = monthStart(key);
    const to = inProgress ? today : monthEnd(key);
    const previous = months[months.length - 1] ?? null;
    const month = {
      key,
      year: yearOf(key),
      month: monthNumber(key),
      daysInMonth: daysInMonth(yearOf(key), monthNumber(key)),
      inProgress,
      startedOn: !previous && firstDate > from ? firstDate : null,
      ...periodStats(entriesByMonth.get(key) ?? [], stepsByMonth.get(key) ?? [], { from, to, stepGoal }),
    };
    month.change = previous ? changeBetween(month, previous) : null;
    months.push(month);
  }
  return months;
}

// ---- Ano contra ano ----

export const YEAR_PERIODS = [
  { value: 'month', label: 'Mês' },
  { value: 'quarter', label: '3 meses' },
  { value: 'ytd', label: 'Ano até aqui' },
];

// O mesmo período em cada ano, para comparar um ano com outro:
// - 'month': o mês `month` (1 a 12) de cada ano;
// - 'quarter': os 3 meses terminados em `month`;
// - 'ytd': de 1º de janeiro até o dia de hoje de cada ano.
// Quando o período termina no mês corrente, todos os anos são cortados no mesmo dia do mês
// (1 a 22 de dezembro contra 1 a 22 de dezembro), para comparar períodos do mesmo tamanho.
//
// Devolve as linhas por ano (as que já começaram e não são anteriores ao primeiro registro), em
// ordem, e a comparação do ano mais recente com o anterior (`latest`, `previous`, `change`);
// `ready` só quando os dois anos têm algum registro no período.
export function compareYears({
  entries = [],
  steps = {},
  settings = {},
  today = todayISO(),
  kind = 'month',
  month = null,
}) {
  const list = cleanEntries(entries, today);
  const todayMonth = monthNumber(today);
  const todayDay = Number(today.slice(8, 10));
  const anchor = kind === 'ytd' ? todayMonth : (month ?? todayMonth);
  // Corta no dia de hoje quando o período termina no mês corrente.
  const cut = anchor === todayMonth;
  const result = { kind, month: anchor, cut: cut ? todayDay : null, rows: [], latest: null, previous: null };
  if (!list.length) return { ...result, change: null, ready: false };

  const stepList = cleanSteps(steps, today);
  const stepGoal = settings?.stepGoal > 0 ? settings.stepGoal : 0;
  const firstDate = list[0].date;
  const rows = [];
  for (let year = yearOf(firstDate); year <= yearOf(today); year++) {
    const endKey = `${year}-${pad(anchor)}`;
    const to = cut ? clampedDate(year, anchor, todayDay) : monthEnd(endKey);
    const from =
      kind === 'ytd' ? `${year}-01-01` : kind === 'quarter' ? monthStart(shiftMonth(endKey, -2)) : monthStart(endKey);
    // Período que ainda não chegou (o mês escolhido é futuro neste ano) ou anterior aos registros.
    if (to > today || to < firstDate) continue;
    rows.push({ year, ...periodStats(inRange(list, from, to), inRange(stepList, from, to), { from, to, stepGoal }) });
  }
  const latest = rows[rows.length - 1] ?? null;
  const previous = latest ? (rows.find((row) => row.year === latest.year - 1) ?? null) : null;
  const ready = Boolean(latest && previous && latest.recorded > 0 && previous.recorded > 0);
  return { ...result, rows, latest, previous, change: ready ? changeBetween(latest, previous) : null, ready };
}

// Meses (1 a 12) com registros em pelo menos dois anos, do mais recente (a partir do mês de hoje,
// voltando) para o mais antigo: os que podem ser comparados ano contra ano.
export function monthsInTwoYears(months, today = todayISO()) {
  const years = new Map();
  for (const month of months) {
    if (month.recorded === 0) continue;
    if (!years.has(month.month)) years.set(month.month, new Set());
    years.get(month.month).add(month.year);
  }
  const current = monthNumber(today);
  return Array.from({ length: 12 }, (_, i) => ((current - 1 - i + 12) % 12) + 1).filter(
    (month) => (years.get(month)?.size ?? 0) >= 2,
  );
}

// Quando a comparação entre anos passa a existir: o mês do primeiro registro, um ano depois.
export const yearComparisonStart = (months) => (months.length ? shiftMonth(months[0].key, 12) : null);

// "dezembro", "1 a 22 de dezembro", "outubro a dezembro", "1º de janeiro a 22 de dezembro".
export function yearPeriodLabel({ kind, month, cut }) {
  const end = MONTH_NAMES[month - 1];
  const until = cut ? `${cut === 1 ? '1º' : cut} de ${end}` : end;
  if (kind === 'ytd') return month === 1 && cut === 1 ? until : `1º de janeiro a ${until}`;
  if (kind === 'quarter') {
    const start = MONTH_NAMES[(month - 3 + 12) % 12];
    return cut ? `${start} a ${until}` : `${start} a ${end}`;
  }
  if (cut === 1) return until;
  return cut ? `1 a ${until}` : end;
}
