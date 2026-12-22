// O que a tela do histórico mostra de cada mês e de cada ano (components/LongHistoryCard.jsx), a
// partir dos números de lib/long-term.js. Puro: só escolhe e formata.
import { formatOneDecimal, formatPoints, formatRate, formatSigned, MIN_RECORDED_DAYS } from './long-term.js';
import { formatSteps } from './steps.js';

const perWeek = (n) => (n === null ? '—' : `${formatOneDecimal(n)}/sem`);
const kilos = (n) => `${formatOneDecimal(n)} kg`;

// `value` é o número de um período (null sem base), `format` o texto dele, `change` a chave em
// changeBetween e `formatChange` o texto da variação. `full` é o valor que enche a barra (100 nos
// percentuais, 7 nos dias por semana); sem ele, a barra é relativa ao maior mês. O peso não tem
// barra: a diferença entre 82 e 84 kg sumiria em uma barra que começa no zero.
export const HISTORY_METRICS = [
  {
    key: 'diet',
    label: 'Dieta',
    note: 'Dias na dieta, entre os registrados',
    value: (period) => period.diet.rate,
    format: formatRate,
    formatChange: formatPoints,
    full: 100,
  },
  {
    key: 'exercise',
    label: 'Exercício',
    note: 'Dias com exercício por semana',
    value: (period) => period.exercise.perWeek,
    format: perWeek,
    formatChange: (delta) => formatSigned(delta),
    full: 7,
  },
  {
    key: 'sleep',
    label: 'Sono',
    note: 'Noites de 6 horas ou mais, entre as informadas',
    value: (period) => period.sleep.rate,
    format: formatRate,
    formatChange: formatPoints,
    full: 100,
  },
  {
    key: 'steps',
    label: 'Passos',
    note: 'Média de passos por dia',
    value: (period) => period.steps.average,
    format: (n) => (n === null ? '—' : formatSteps(n)),
    formatChange: (delta) => formatSigned(delta, 0),
  },
  {
    key: 'study',
    label: 'Estudo',
    note: 'Dias com estudo, entre os registrados',
    value: (period) => period.study.rate,
    format: formatRate,
    formatChange: formatPoints,
    full: 100,
  },
  {
    key: 'cheats',
    label: 'Refeições livres',
    note: 'Refeições livres por semana',
    value: (period) => period.cheats.perWeek,
    format: perWeek,
    formatChange: (delta) => formatSigned(delta),
  },
  {
    key: 'weight',
    label: 'Peso',
    note: 'Peso médio do mês',
    value: (period) => period.weight?.average ?? null,
    format: (n) => (n === null ? '—' : kilos(n)),
    formatChange: (delta) => `${formatSigned(delta)} kg`,
    bar: false,
  },
];

export const historyMetric = (key) => HISTORY_METRICS.find((metric) => metric.key === key);

// Só as medidas que têm algum valor no histórico: sem passos no banco, "Passos" não aparece.
export const availableMetrics = (periods) =>
  HISTORY_METRICS.filter((metric) => periods.some((period) => metric.value(period) !== null));

// O número tem base suficiente? O peso vale com uma pesagem; os passos dependem dos dias com
// passos; o resto, da cobertura dos registros.
function isSolid(metric, month) {
  if (metric.key === 'weight') return true;
  if (metric.key === 'steps') return month.steps.days >= MIN_RECORDED_DAYS;
  return month.comparable;
}

// Uma linha por mês, do mais recente para o mais antigo: { key, text, fill, change, solid,
// inProgress, recorded, days }. `fill` vai de 0 a 1 (null sem barra) e `change` é o texto da
// variação contra o mês anterior (null quando um dos dois não tem base).
export function monthRows(months, metric) {
  const values = months.map((month) => metric.value(month));
  const full = metric.full ?? Math.max(0, ...values.filter((value) => value !== null));
  return months
    .map((month, i) => {
      const value = values[i];
      const delta = month.change?.[metric.key] ?? null;
      return {
        key: month.key,
        text: metric.format(value),
        fill: metric.bar === false || value === null ? null : full > 0 ? Math.min(1, value / full) : 0,
        change: delta === null ? null : metric.formatChange(delta),
        solid: value !== null && isSolid(metric, month),
        inProgress: month.inProgress,
        recorded: month.recorded,
        days: month.days,
      };
    })
    .reverse();
}

// Junta meses seguidos sem nenhum registro em uma linha só ({ gap: true, from, to, count }), para um
// intervalo longo sem uso não virar uma tela de linhas vazias. `rows` vem de monthRows.
export function collapseEmpty(rows) {
  const result = [];
  for (const row of rows) {
    if (row.recorded > 0 || row.fill !== null || row.solid) {
      result.push(row);
      continue;
    }
    const last = result.at(-1);
    // Do mais recente para o mais antigo: cada mês novo recua o começo do intervalo.
    if (last?.gap) Object.assign(last, { from: row.key, count: last.count + 1 });
    else result.push({ gap: true, key: row.key, from: row.key, to: row.key, count: 1 });
  }
  return result;
}

// Linhas da tabela ano contra ano: { key, label, previous, latest, change }. Só as medidas com valor
// em algum dos dois anos.
export function yearRows({ previous, latest, change }) {
  return availableMetrics([previous, latest]).map((metric) => {
    const delta = change?.[metric.key] ?? null;
    return {
      key: metric.key,
      label: metric.key === 'weight' ? 'Peso médio' : metric.label,
      previous: metric.format(metric.value(previous)),
      latest: metric.format(metric.value(latest)),
      change: delta === null ? null : metric.formatChange(delta),
    };
  });
}

// "148 h" ou "45 min".
export const formatHours = (minutes) =>
  minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60).toLocaleString('pt-BR')} h`;
