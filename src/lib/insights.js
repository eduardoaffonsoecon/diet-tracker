// Destaques do relatório: recorde de dias na dieta, padrão por dia da semana e
// relações simples entre os hábitos (e os passos) e a dieta, descritas em frases curtas.
// Tudo aqui é puro: quem precisa de "hoje" recebe a data por parâmetro.
import { addDays, parseISODate, todayISO } from './dates.js';
import { hasExercise } from './entries.js';

// Só vira destaque uma comparação com amostra razoável e diferença que importa.
export const MIN_GROUP_DAYS = 5;
// Cada dia da semana aparece uma vez por semana: 4 ocorrências pedem cerca de um mês de registros.
export const MIN_WEEKDAY_DAYS = 4;
export const MIN_DIFF_POINTS = 10;
export const MAX_INSIGHTS = 4;
// Tendência: últimas 2 semanas contra as 2 anteriores.
export const TREND_DAYS = 14;

export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const percent = (part, total) => Math.round((part / total) * 100);
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Maior sequência de dias seguidos (de calendário) com a dieta cumprida.
// Um dia sem registro quebra a sequência. Em caso de empate, vale a mais recente.
export function bestStreak(entries) {
  const days = [...new Set(entries.filter((e) => e.diet === true).map((e) => e.date))].sort();
  let best = { length: 0, start: null, end: null };
  let start = null;
  let length = 0;
  days.forEach((day, i) => {
    if (i > 0 && addDays(days[i - 1], 1) === day) length++;
    else {
      start = day;
      length = 1;
    }
    if (length >= best.length) best = { length, start, end: day };
  });
  return best;
}

// Percentual de dias com a dieta cumprida em cada dia da semana (0 = domingo).
// `rate` fica null nos dias da semana sem nenhum registro.
export function weekdayPattern(entries) {
  const days = WEEKDAY_NAMES.map((name, weekday) => ({ weekday, name, total: 0, dietDays: 0, rate: null }));
  for (const entry of entries) {
    const day = days[parseISODate(entry.date).getDay()];
    day.total++;
    if (entry.diet) day.dietDays++;
  }
  for (const day of days) day.rate = day.total ? percent(day.dietDays, day.total) : null;
  return days;
}

// "3 a 16 de outubro", "28 de setembro a 5 de outubro", com o ano quando não é o corrente.
export function formatDayRange(start, end, today = todayISO()) {
  const a = parseISODate(start);
  const b = parseISODate(end);
  const month = (d) => d.toLocaleDateString('pt-BR', { month: 'long' });
  const year = (d) => (d.getFullYear() === parseISODate(today).getFullYear() ? '' : ` de ${d.getFullYear()}`);
  if (start === end) return `${a.getDate()} de ${month(a)}${year(a)}`;
  if (a.getFullYear() !== b.getFullYear()) {
    return `${a.getDate()} de ${month(a)} de ${a.getFullYear()} a ${b.getDate()} de ${month(b)} de ${b.getFullYear()}`;
  }
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} a ${b.getDate()} de ${month(b)}${year(b)}`;
  return `${a.getDate()} de ${month(a)} a ${b.getDate()} de ${month(b)}${year(b)}`;
}

// Dieta cumprida nos dias com e sem o hábito. Dias que não entram em nenhum grupo
// (por exemplo, sono não informado) ficam de fora da comparação.
function compareGroups(entries, inGroup, inOther) {
  const group = entries.filter(inGroup);
  const other = entries.filter(inOther);
  if (group.length < MIN_GROUP_DAYS || other.length < MIN_GROUP_DAYS) return null;
  const a = percent(group.filter((e) => e.diet).length, group.length);
  const b = percent(other.filter((e) => e.diet).length, other.length);
  return Math.abs(a - b) >= MIN_DIFF_POINTS ? { a, b, groupDays: group.length, otherDays: other.length } : null;
}

// O sono registrado num dia é o da noite anterior: as frases falam em "depois de dormir".
const RELATIONS = [
  {
    id: 'exercise',
    inGroup: hasExercise,
    inOther: (e) => !hasExercise(e),
    better: ({ a, b }) => `Nos dias com exercício você cumpre a dieta ${a}% das vezes, contra ${b}% sem.`,
    worse: ({ a, b }) =>
      `Nos dias de treino a dieta fica em ${a}%, contra ${b}% nos outros. Planejar a refeição pós-treino pode ajudar.`,
  },
  {
    id: 'sleep',
    inGroup: (e) => e.sleepOk === true,
    inOther: (e) => e.sleepOk !== true && Boolean(e.sleepCategory),
    better: ({ a, b }) =>
      `Depois de uma noite bem dormida (6h ou mais), você cumpre a dieta ${a}% das vezes, contra ${b}% após noites curtas.`,
    worse: ({ a, b }) =>
      `Mesmo depois de noites curtas você cumpre a dieta ${b}% das vezes, contra ${a}% após dormir 6h ou mais.`,
  },
  {
    id: 'study',
    inGroup: (e) => e.studied === true,
    inOther: (e) => !e.studied,
    better: ({ a, b }) => `Nos dias com estudo você cumpre a dieta ${a}% das vezes, contra ${b}% sem.`,
    worse: ({ a, b }) =>
      `Nos dias de estudo a dieta fica em ${a}%, contra ${b}% nos outros. Deixar lanches prontos pode ajudar.`,
  },
];

// Dieta nos dias com a meta de passos batida contra os outros. Só entram os dias registrados
// que têm passos (de `steps`, { 'AAAA-MM-DD': { count } }); sem meta, não há comparação.
function stepsInsight(entries, steps, stepGoal) {
  if (!steps || !(stepGoal > 0)) return [];
  const count = (e) => steps[e.date]?.count;
  const withSteps = entries.filter((e) => typeof count(e) === 'number');
  const result = compareGroups(
    withSteps,
    (e) => count(e) >= stepGoal,
    (e) => count(e) < stepGoal,
  );
  if (!result) return [];
  const positive = result.a > result.b;
  return [
    {
      id: 'steps',
      tone: positive ? 'positive' : 'attention',
      text: positive
        ? `Nos dias em que você bate a meta de passos, cumpre a dieta ${result.a}% das vezes, contra ${result.b}% nos outros.`
        : `Mesmo nos dias abaixo da meta de passos você cumpre a dieta ${result.b}% das vezes, contra ${result.a}% quando bate a meta.`,
      score: Math.abs(result.a - result.b),
    },
  ];
}

function relationInsights(entries) {
  return RELATIONS.flatMap((relation) => {
    const result = compareGroups(entries, relation.inGroup, relation.inOther);
    if (!result) return [];
    const positive = result.a > result.b;
    return [
      {
        id: relation.id,
        tone: positive ? 'positive' : 'attention',
        text: positive ? relation.better(result) : relation.worse(result),
        score: Math.abs(result.a - result.b),
      },
    ];
  });
}

// Melhor e pior dia da semana, entre os que têm amostra suficiente.
// Empates ficam com o dia com mais registros e, depois, com o primeiro da semana.
function weekdayInsight(entries) {
  const days = weekdayPattern(entries).filter((d) => d.total >= MIN_WEEKDAY_DAYS);
  if (days.length < 2) return [];
  const pick = (better) =>
    days.reduce((chosen, d) =>
      better(d.rate, chosen.rate) || (d.rate === chosen.rate && d.total > chosen.total) ? d : chosen,
    );
  const best = pick((x, y) => x > y);
  const worst = pick((x, y) => x < y);
  const score = best.rate - worst.rate;
  if (score < MIN_DIFF_POINTS) return [];
  return [
    {
      id: 'weekday',
      tone: 'neutral',
      text: `${capitalize(best.name)} é o seu melhor dia, com ${best.rate}% de dieta cumprida; ${worst.name} é o mais desafiador, com ${worst.rate}%.`,
      score,
      best: best.weekday,
      worst: worst.weekday,
    },
  ];
}

// Últimas 2 semanas (hoje e os 13 dias anteriores) contra as 2 semanas antes delas.
function trendInsight(entries, today) {
  const recentFrom = addDays(today, -(TREND_DAYS - 1));
  const previousFrom = addDays(recentFrom, -TREND_DAYS);
  const recent = entries.filter((e) => e.date >= recentFrom && e.date <= today);
  const previous = entries.filter((e) => e.date >= previousFrom && e.date < recentFrom);
  if (recent.length < MIN_GROUP_DAYS || previous.length < MIN_GROUP_DAYS) return [];
  const a = percent(recent.filter((e) => e.diet).length, recent.length);
  const b = percent(previous.filter((e) => e.diet).length, previous.length);
  if (Math.abs(a - b) < MIN_DIFF_POINTS) return [];
  const up = a > b;
  return [
    {
      id: 'trend',
      tone: up ? 'positive' : 'attention',
      text: up
        ? `Nas últimas 2 semanas você cumpriu a dieta em ${a}% dos dias, contra ${b}% nas 2 anteriores. Continue assim!`
        : `Nas últimas 2 semanas a dieta ficou em ${a}% dos dias, contra ${b}% nas 2 anteriores. Dá para retomar o ritmo!`,
      score: Math.abs(a - b),
      direction: up ? 'up' : 'down',
    },
  ];
}

const ORDER = ['trend', 'exercise', 'steps', 'sleep', 'study', 'weekday'];

// Destaques automáticos, do mais relevante (maior diferença) para o menos, no máximo 4.
// Com `steps` e `stepGoal`, compara também a dieta nos dias com e sem a meta de passos.
export function buildInsights(entries, today = todayISO(), { steps = null, stepGoal = 0 } = {}) {
  return [
    ...trendInsight(entries, today),
    ...relationInsights(entries),
    ...stepsInsight(entries, steps, stepGoal),
    ...weekdayInsight(entries),
  ]
    .sort((x, y) => y.score - x.score || ORDER.indexOf(x.id) - ORDER.indexOf(y.id))
    .slice(0, MAX_INSIGHTS);
}
