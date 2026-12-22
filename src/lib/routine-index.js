// Índice de rotina, base 100: um número só para dizer como a rotina vai, montado como um índice
// econômico. Mede a rotina (o que a pessoa faz), não o resultado: o peso não entra.
//
// Em três frases (o mesmo texto de "Como é calculado", na tela):
// 1. A cada mês, cinco percentuais: dias com a dieta cumprida, com exercício, com sono de 6 h ou
//    mais, com a meta de passos batida e com estudo.
// 2. A nota do mês (0 a 100) é a média ponderada deles, com pesos fixos (INDEX_COMPONENTS).
// 3. O índice é a nota do mês dividida pela nota média do período-base, vezes 100: 100 é o nível
//    do período-base, 105 é uma rotina 5% melhor que a dele.
//
// Detalhes que mantêm o índice honesto:
// - Só entram meses comparáveis (lib/long-term.js: pelo menos 10 dias registrados e metade dos
//   dias cobertos). Um mês com poucos registros fica sem índice: nada é interpolado.
// - O mês corrente entra como prévia (`inProgress`), com os dias até hoje, e não faz parte do
//   período-base enquanto não fecha (a menos que seja o único mês com índice).
// - Período-base: os 3 primeiros meses fechados com índice. Com menos de 3, a base é provisória
//   (os que houver) e a série é revista quando o terceiro fecha.
// - Um componente sem dados no mês (por exemplo, passos antes do app Android: menos de 10 dias com
//   a informação) fica de fora daquele mês, e os pesos dos demais são redistribuídos. Para a
//   entrada ou a saída de um componente não mexer no nível do índice, a série é encadeada: a
//   variação de um mês para o seguinte usa só os componentes presentes nos dois. Com todos os
//   componentes sempre presentes, o encadeamento dá exatamente a razão entre as notas.
import { MIN_RECORDED_DAYS, shiftMonth, yearOf } from './long-term.js';

// Componentes e pesos (somam 100). `basis` diz sobre quais dias o percentual é calculado.
export const INDEX_COMPONENTS = [
  { key: 'diet', label: 'Dieta', weight: 40, measure: 'dias com a dieta cumprida', basis: 'dias registrados' },
  { key: 'exercise', label: 'Exercício', weight: 20, measure: 'dias com exercício', basis: 'dias registrados' },
  {
    key: 'sleep',
    label: 'Sono',
    weight: 20,
    measure: 'dias com 6 h ou mais de sono',
    basis: 'dias com sono informado',
  },
  { key: 'steps', label: 'Passos', weight: 10, measure: 'dias com a meta de passos batida', basis: 'dias com passos' },
  { key: 'study', label: 'Estudo', weight: 10, measure: 'dias com estudo', basis: 'dias registrados' },
];
export const INDEX_BASE_MONTHS = 3;

const mean = (values) => values.reduce((total, v) => total + v, 0) / values.length;

// Percentual de cada componente no mês (0 a 100), ou null quando o mês não tem base para ele.
export function componentScores(month) {
  const enough = (days) => days >= MIN_RECORDED_DAYS;
  return {
    diet: month.diet.rate,
    exercise: month.exercise.rate,
    sleep: enough(month.sleep.informed) ? month.sleep.rate : null,
    steps: month.steps.goal > 0 && enough(month.steps.days) ? month.steps.rate : null,
    study: month.study.rate,
  };
}

// Média ponderada dos componentes dados (os pesos são redistribuídos entre eles).
function weightedMean(scores, keys) {
  const parts = INDEX_COMPONENTS.filter((c) => keys.includes(c.key));
  const total = parts.reduce((sum, c) => sum + c.weight, 0);
  return total > 0 ? parts.reduce((sum, c) => sum + c.weight * scores[c.key], 0) / total : 0;
}

// A série do índice a partir dos meses de buildMonths (lib/long-term.js).
//
// Devolve:
// - `points`: um ponto por mês com índice, em ordem: { key, year, month, inProgress, scores,
//   available, missing, nota, index, isBase };
// - `base`: { keys, provisional, remaining } (os meses do período-base; `remaining` é quantos
//   meses fechados faltam para a base ficar definitiva);
// - `status`: 'empty' (nenhum mês com índice), 'single' (um só: ainda sem variação) ou 'ready';
// - `latest`: o último ponto, ou null.
export function buildRoutineIndex(months) {
  const points = [];
  for (const month of months.filter((m) => m.comparable)) {
    const scores = componentScores(month);
    const available = INDEX_COMPONENTS.map((c) => c.key).filter((key) => scores[key] !== null);
    const nota = weightedMean(scores, available);
    const previous = points[points.length - 1];
    let linked = nota;
    if (previous) {
      // Encadeamento: a variação usa só os componentes presentes nos dois meses.
      const common = available.filter((key) => previous.available.includes(key));
      const before = weightedMean(previous.scores, common);
      const after = weightedMean(scores, common);
      // Nota anterior zerada (um mês inteiro sem nada cumprido): não há razão a calcular, então
      // o elo é feito pela diferença, e a série volta a andar.
      linked = before > 0 ? previous.linked * (after / before) : previous.linked + (after - before);
    }
    points.push({
      key: month.key,
      year: month.year,
      month: month.month,
      inProgress: month.inProgress,
      scores,
      available,
      missing: INDEX_COMPONENTS.map((c) => c.key).filter((key) => scores[key] === null),
      nota,
      linked,
    });
  }

  const closed = points.filter((point) => !point.inProgress);
  const baseMonths = (closed.length ? closed : points).slice(0, INDEX_BASE_MONTHS);
  const baseValue = baseMonths.length ? mean(baseMonths.map((point) => point.linked)) : 0;
  const baseKeys = baseMonths.map((point) => point.key);
  for (const point of points) {
    point.index = baseValue > 0 ? (point.linked / baseValue) * 100 : null;
    point.isBase = baseKeys.includes(point.key);
  }

  return {
    points,
    base: {
      keys: baseKeys,
      provisional: closed.length < INDEX_BASE_MONTHS,
      remaining: Math.max(0, INDEX_BASE_MONTHS - closed.length),
    },
    status: points.length === 0 ? 'empty' : points.length === 1 ? 'single' : 'ready',
    latest: points[points.length - 1] ?? null,
  };
}

export const indexPoint = (series, key) => series.points.find((point) => point.key === key) ?? null;

// Uma leitura do índice: a variação do mês `key` contra o mês de referência `against`.
// Sem a referência, `value` é null e `reason` diz por quê: 'early' (a série ainda não chegou lá;
// `availableFrom` é o primeiro mês em que a leitura vai existir) ou 'gap' (o mês de referência
// teve poucos registros e ficou sem índice).
function reading(series, point, against, availableFrom) {
  const reference = indexPoint(series, against);
  if (reference && reference.index > 0 && point.index !== null) {
    return { value: point.index / reference.index - 1, against, reason: null, availableFrom: null };
  }
  const first = series.points[0].key;
  return against < first
    ? { value: null, against, reason: 'early', availableFrom }
    : { value: null, against, reason: 'gap', availableFrom: null };
}

// As três leituras de sempre para o mês `key` (por padrão, o último com índice):
// - `month`: variação no mês, contra o mês anterior;
// - `year`: acumulado no ano, contra dezembro do ano anterior;
// - `twelve`: acumulado em 12 meses, contra o mesmo mês do ano anterior.
export function indexReadings(series, key = series.latest?.key) {
  const point = key ? indexPoint(series, key) : null;
  if (!point) return null;
  const first = series.points[0].key;
  return {
    key,
    month: reading(series, point, shiftMonth(key, -1), shiftMonth(first, 1)),
    year: reading(series, point, `${point.year - 1}-12`, `${yearOf(first) + 1}-01`),
    twelve: reading(series, point, shiftMonth(key, -12), shiftMonth(first, 12)),
  };
}

// Contribuição de cada componente para a variação do índice no mês, em pontos do índice: somadas,
// dão a diferença entre o índice do mês e o do mês anterior. Só existe quando o mês anterior
// (de calendário) tem índice. Um componente fora de um dos dois meses fica com `points` null.
export function monthContributions(series, key = series.latest?.key) {
  const at = series.points.findIndex((point) => point.key === key);
  if (at < 1) return null;
  const point = series.points[at];
  const previous = series.points[at - 1];
  if (previous.key !== shiftMonth(key, -1) || point.index === null) return null;
  const common = point.available.filter((k) => previous.available.includes(k));
  const totalWeight = INDEX_COMPONENTS.filter((c) => common.includes(c.key)).reduce((sum, c) => sum + c.weight, 0);
  const before = weightedMean(previous.scores, common);
  // Pontos do índice por ponto da nota, no elo entre os dois meses.
  const scale = before > 0 ? previous.index / before : 0;
  return INDEX_COMPONENTS.map((component) => {
    const score = point.scores[component.key];
    const previousScore = previous.scores[component.key];
    const inBoth = common.includes(component.key);
    return {
      key: component.key,
      label: component.label,
      weight: component.weight,
      score,
      previousScore,
      points: inBoth && before > 0 ? ((component.weight * (score - previousScore)) / totalWeight) * scale : null,
    };
  });
}
