// Peso (kg) e anotação do dia: campos opcionais do registro, `weight` (number) e `note` (string).
// Registros antigos não têm esses campos; aqui a ausência sempre significa "sem informação".

export const WEIGHT_MIN = 30;
export const WEIGHT_MAX = 300;
export const NOTE_MAX_LENGTH = 280;
export const MOVING_AVERAGE_DAYS = 7;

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
export function weightReport(allEntries, periodEntries) {
  const dates = new Set(periodEntries.map((e) => e.date));
  const points = weightSeries(allEntries).filter((p) => dates.has(p.date));
  return { points, summary: weightSummary(points) };
}

// Eixo Y em kg inteiros, com passo "redondo" (1, 2, 5…) e no máximo 5 intervalos.
export function weightAxis(points) {
  const values = points.flatMap((p) => [p.weight, p.average ?? p.weight]);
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
