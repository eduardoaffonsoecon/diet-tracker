// Peso (kg) e anotação do dia: campos opcionais do registro, `weight` (number) e `note` (string).
// Registros antigos não têm esses campos; aqui a ausência sempre significa "sem informação".
// A pesagem é semanal por padrão (lib/weighin.js), mas quem quiser pode se pesar todo dia: o
// relatório olha o intervalo entre as pesagens do período para decidir o que mostrar.

export const WEIGHT_MIN = 30;
export const WEIGHT_MAX = 300;
export const NOTE_MAX_LENGTH = 280;
export const MOVING_AVERAGE_DAYS = 7;
// Pesagens "quase diárias": a mediana do intervalo entre elas é de até 2 dias. Só então a média
// móvel de 7 dias tem pesagens suficientes na janela para dizer alguma coisa.
export const DAILY_MAX_GAP_DAYS = 2;
// Tendência e ritmo: pelo menos 3 pesagens, com 2 semanas ou mais entre a primeira e a última.
export const TREND_MIN_POINTS = 3;
export const TREND_MIN_SPAN_DAYS = 14;

const DAY_MS = 86_400_000;
const pad = (n) => String(n).padStart(2, '0');
const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

// Só conta como peso um número dentro da faixa válida (ignora dados corrompidos ou de outros apps).
export const hasWeight = (entry) =>
  typeof entry?.weight === 'number' && entry.weight >= WEIGHT_MIN && entry.weight <= WEIGHT_MAX;

// "82,4". Sempre com uma casa decimal, como no visor de uma balança.
export const formatWeight = (kg) => kg.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// "−1,8", "+0,6" ou "0,0" (com o sinal de menos tipográfico).
export function formatWeightChange(delta) {
  const rounded = round(delta);
  if (rounded === 0) return '0,0';
  return `${rounded > 0 ? '+' : '−'}${formatWeight(Math.abs(rounded))}`;
}

// Valor gravado de volta no campo de texto, do jeito que foi digitado: 82 → "82", 82.4 → "82,4".
export const weightToInput = (kg) => (typeof kg === 'number' ? String(kg).replace('.', ',') : '');

// Máscara do campo: só dígitos e um separador (vírgula ou ponto, exibido como vírgula),
// até 3 dígitos inteiros e 1 casa decimal. Também limpa o que for colado ("82.45 kg" → "82,4").
export function sanitizeWeightInput(text) {
  const cleaned = String(text ?? '').replace(/[^\d.,]/g, '');
  const separator = cleaned.search(/[.,]/);
  if (separator === -1) return cleaned.slice(0, 3);
  const integer = cleaned.slice(0, separator).slice(0, 3);
  const decimal = cleaned
    .slice(separator + 1)
    .replace(/[.,]/g, '')
    .slice(0, 1);
  return `${integer},${decimal}`;
}

// Texto do campo → kg com uma casa decimal. Vazio → null; texto que não é número → NaN.
export function parseWeightInput(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return null;
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(trimmed)) return NaN;
  return round(Number(trimmed.replace(',', '.')));
}

// Mensagem de validação do campo de peso, ou null quando está vazio ou válido.
export function weightError(text) {
  const kg = parseWeightInput(text);
  if (kg === null) return null;
  if (Number.isNaN(kg) || kg < WEIGHT_MIN || kg > WEIGHT_MAX) {
    return `O peso deve ficar entre ${WEIGHT_MIN} e ${WEIGHT_MAX} kg.`;
  }
  return null;
}

// Último peso registrado antes da data (exclusive), para servir de referência no formulário.
export function lastWeightBefore(entries, date) {
  let last = null;
  for (const entry of entries) {
    if (hasWeight(entry) && entry.date < date && (!last || entry.date > last.date)) {
      last = { date: entry.date, weight: entry.weight };
    }
  }
  return last;
}

// Dia como número inteiro (dias desde 1970-01-01), para o eixo de tempo do gráfico.
export const dayNumber = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};

export const fromDayNumber = (day) => {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

// Pesos em ordem de data, cada um com a média móvel dos pesos registrados nos últimos
// `windowDays` dias corridos (o próprio dia e os anteriores). Dias sem pesagem não entram na média.
export function weightSeries(entries, windowDays = MOVING_AVERAGE_DAYS) {
  const points = entries
    .filter(hasWeight)
    .map((e) => ({ date: e.date, day: dayNumber(e.date), weight: e.weight }))
    .sort((a, b) => a.day - b.day);

  let start = 0;
  return points.map((point, i) => {
    while (points[start].day <= point.day - windowDays) start++;
    const window = points.slice(start, i + 1);
    const average = window.reduce((sum, p) => sum + p.weight, 0) / window.length;
    return { ...point, average: round(average, 2) };
  });
}

// Cadência das pesagens (pontos em ordem de data): 'daily' quando a mediana do intervalo entre
// pesagens seguidas é de até 2 dias; senão 'sparse' (semanal ou espaçada). Com menos de duas
// pesagens não há intervalo: vale 'sparse'. `medianGap` é a mediana, em dias (ou null).
export function weightCadence(points) {
  if (points.length < 2) return { kind: 'sparse', medianGap: null };
  const gaps = points
    .slice(1)
    .map((p, i) => p.day - points[i].day)
    .sort((a, b) => a - b);
  const middle = gaps.length / 2;
  const medianGap = gaps.length % 2 ? gaps[Math.floor(middle)] : (gaps[middle - 1] + gaps[middle]) / 2;
  return { kind: medianGap <= DAILY_MAX_GAP_DAYS ? 'daily' : 'sparse', medianGap };
}

// Tendência linear (mínimos quadrados) das pesagens: `at(day)` é o peso na reta e `perWeek`, a
// inclinação em kg por semana (o "ritmo"). Uma pesagem fora da curva pesa menos do que na conta
// "última menos primeira". Devolve null com menos de 3 pesagens ou menos de 2 semanas entre a
// primeira e a última: pouco para falar em ritmo.
export function weightTrend(points) {
  if (points.length < TREND_MIN_POINTS) return null;
  const firstDay = points[0].day;
  if (points[points.length - 1].day - firstDay < TREND_MIN_SPAN_DAYS) return null;
  const n = points.length;
  const meanX = points.reduce((sum, p) => sum + (p.day - firstDay), 0) / n;
  const meanY = points.reduce((sum, p) => sum + p.weight, 0) / n;
  let covariance = 0;
  let variance = 0;
  for (const p of points) {
    const dx = p.day - firstDay - meanX;
    covariance += dx * (p.weight - meanY);
    variance += dx * dx;
  }
  const slope = covariance / variance; // kg por dia
  return {
    perDay: slope,
    perWeek: round(slope * 7),
    at: (day) => round(meanY + slope * (day - firstDay - meanX), 2),
  };
}

// Peso atual (o mais recente), variação desde a primeira pesagem, mínimo e máximo.
// Em empates de mínimo ou máximo, vale a pesagem mais recente.
export function weightSummary(points) {
  if (!points.length) return null;
  const first = points[0];
  const current = points[points.length - 1];
  let min = first;
  let max = first;
  for (const p of points) {
    if (p.weight <= min.weight) min = p;
    if (p.weight >= max.weight) max = p;
  }
  return { count: points.length, first, current, change: round(current.weight - first.weight), min, max };
}

// Série e resumo do período. A média móvel usa todos os registros, para que os primeiros
// dias do período também considerem as pesagens da semana anterior.
//
// Além do resumo, devolve a cadência do período e o que acompanha cada uma:
// - `previous` e `sincePrevious`: a pesagem anterior à atual (mesmo de antes do período) e a
//   variação desde ela, que é o número da semana para quem se pesa uma vez por semana;
// - `pace`: o ritmo em kg por semana (null sem pesagens suficientes: ver weightTrend), e
//   `paceNeeds`, o que falta quando ele é null: 'period' (o histórico já tem pesagens para um
//   ritmo, mas não neste período), 'count' (menos de 3 pesagens) ou 'span' (menos de 2 semanas);
// - `points[].trend`: o peso na reta de tendência, só com cadência 'sparse' e ritmo calculado.
//   Com pesagens quase diárias, o contexto da linha continua sendo a média móvel (`average`).
export function weightReport(allEntries, periodEntries) {
  const dates = new Set(periodEntries.map((e) => e.date));
  const series = weightSeries(allEntries);
  let points = series.filter((p) => dates.has(p.date));
  const summary = weightSummary(points);
  if (!summary) return { points, summary, cadence: weightCadence(points) };

  const cadence = weightCadence(points);
  const trend = weightTrend(points);
  if (trend && cadence.kind === 'sparse') points = points.map((p) => ({ ...p, trend: trend.at(p.day) }));
  const previous = series.findLast((p) => p.day < summary.current.day) ?? null;
  return {
    points,
    cadence,
    summary: {
      ...summary,
      previous,
      sincePrevious: previous ? round(summary.current.weight - previous.weight) : null,
      pace: trend ? trend.perWeek : null,
      paceNeeds: trend ? null : weightTrend(series) ? 'period' : points.length < TREND_MIN_POINTS ? 'count' : 'span',
    },
  };
}

// Eixo Y em kg inteiros, com passo "redondo" (1, 2, 5…) e no máximo 5 intervalos.
// `keys`: as séries desenhadas (o peso e a média móvel ou a tendência).
export function weightAxis(points, keys = ['weight', 'average']) {
  const values = points.flatMap((p) => keys.map((key) => p[key] ?? p.weight));
  const low = Math.min(...values) - 0.2;
  const high = Math.max(...values) + 0.2;
  const step = [1, 2, 5, 10, 20, 50].find((s) => Math.ceil(high / s) - Math.floor(low / s) <= 5) ?? 100;
  const from = Math.floor(low / step) * step;
  const to = Math.ceil(high / step) * step;
  const ticks = Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
  return { domain: [from, to], ticks };
}

// Até `count` marcas de data distribuídas por igual entre o primeiro e o último dia.
export function dayTicks(firstDay, lastDay, count = 4) {
  if (lastDay <= firstDay) return [firstDay];
  const intervals = Math.min(count, lastDay - firstDay + 1) - 1;
  return [
    ...new Set(
      Array.from({ length: intervals + 1 }, (_, i) => Math.round(firstDay + ((lastDay - firstDay) * i) / intervals)),
    ),
  ];
}
