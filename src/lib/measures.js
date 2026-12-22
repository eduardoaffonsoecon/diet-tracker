// Medidas corporais (cm, uma casa decimal): campo opcional do registro do dia, `measures`:
//   { waist: 84.5, hip: 101, chest: 98.2, arm: 33, thigh: 58 }
// Só entram as medidas preenchidas; um registro sem nenhuma não tem o campo. Como o peso, as
// medidas viajam com o registro: sincronizam pela fila dos registros (lib/storage.js), entram no
// backup e no CSV, e registros antigos (sem o campo) continuam valendo.
//
// O convite para medir aparece no dia da pesagem, mas qualquer dia aceita medidas.
import { dayNumber, parseWeightInput, sanitizeWeightInput } from './weight.js';

export const MEASURE_MIN = 10;
export const MEASURE_MAX = 300;

// A ordem daqui é a da tela e a das chaves gravadas. `where`: onde passar a fita.
export const MEASURES = [
  {
    key: 'waist',
    label: 'Cintura',
    where:
      'Na parte mais estreita do tronco, entre as costelas e o osso do quadril. Solte o ar normalmente antes de ler.',
  },
  { key: 'hip', label: 'Quadril', where: 'Na parte mais larga dos glúteos, com os pés juntos.' },
  {
    key: 'chest',
    label: 'Peito',
    where: 'Na altura dos mamilos, com a fita reta nas costas e os braços soltos ao lado do corpo.',
  },
  {
    key: 'arm',
    label: 'Braço',
    where: 'No meio do braço, entre o ombro e o cotovelo, com o braço solto. Sempre do mesmo lado.',
  },
  {
    key: 'thigh',
    label: 'Coxa',
    where: 'No meio da coxa, entre a virilha e o joelho, em pé e com o peso nas duas pernas. Sempre do mesmo lado.',
  },
];

// Vale para todas as medidas.
export const MEASURE_TIPS = [
  'Fita justa, sem apertar a pele, e paralela ao chão.',
  'Sempre no mesmo horário (de manhã, antes de comer) e do mesmo jeito.',
  'Medir sempre igual importa mais que acertar o milímetro: o que conta é a mudança.',
];

export const MEASURE_KEYS = MEASURES.map((measure) => measure.key);

const round = (n) => Math.round(n * 10) / 10;
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isValidMeasure = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= MEASURE_MIN && value <= MEASURE_MAX;

// Medidas com tipos seguros, na ordem de MEASURES, ou null quando não sobra nenhuma. Valores fora
// da faixa ou que não são número e chaves desconhecidas são descartados.
export function normalizeMeasures(raw) {
  if (!isPlainObject(raw)) return null;
  const measures = {};
  for (const key of MEASURE_KEYS) {
    if (isValidMeasure(raw[key])) measures[key] = round(raw[key]);
  }
  return Object.keys(measures).length ? measures : null;
}

// O que há de errado com o campo `measures` de um registro de backup, ou null. Mais estrito que
// normalizeMeasures: num arquivo, um valor inválido é um erro a mostrar, não algo a ignorar.
export function measuresProblem(raw) {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) return 'campo "measures" deve ser um objeto com as medidas em centímetros';
  for (const [key, value] of Object.entries(raw)) {
    if (value !== null && !isValidMeasure(value)) {
      return `medida "${key.length > 30 ? `${key.slice(0, 30)}…` : key}" deve ser um número de ${MEASURE_MIN} a ${MEASURE_MAX}`;
    }
  }
  return null;
}

export const hasMeasures = (entry) => normalizeMeasures(entry?.measures) !== null;

// "84,5". Sempre com uma casa decimal, como o peso.
export const formatMeasure = (cm) => cm.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// "−1,5", "+0,5" ou "0,0" (com o sinal de menos tipográfico).
export function formatMeasureChange(delta) {
  const rounded = round(delta);
  if (rounded === 0) return '0,0';
  return `${rounded > 0 ? '+' : '−'}${formatMeasure(Math.abs(rounded))}`;
}

// Os campos de medida usam a mesma máscara do peso: até 3 dígitos e uma casa decimal, com vírgula.
export const sanitizeMeasureInput = sanitizeWeightInput;
export const parseMeasureInput = parseWeightInput;

// Mensagem de validação de um campo de medida, ou null quando está vazio ou válido.
export function measureError(text) {
  const cm = parseMeasureInput(text);
  if (cm === null) return null;
  return isValidMeasure(cm) ? null : `Entre ${MEASURE_MIN} e ${MEASURE_MAX} cm`;
}

// Medidas gravadas → textos dos campos do formulário ({ waist: '84,5', hip: '', … }).
export function measuresToInputs(measures) {
  const valid = normalizeMeasures(measures) ?? {};
  return Object.fromEntries(MEASURE_KEYS.map((key) => [key, key in valid ? String(valid[key]).replace('.', ',') : '']));
}

// Textos dos campos → medidas a gravar (só as preenchidas e válidas), ou undefined sem nenhuma.
export function inputsToMeasures(inputs) {
  const measures = {};
  for (const key of MEASURE_KEYS) {
    const cm = parseMeasureInput(inputs?.[key]);
    if (isValidMeasure(cm)) measures[key] = cm;
  }
  return Object.keys(measures).length ? measures : undefined;
}

export const hasMeasureInput = (inputs) => MEASURE_KEYS.some((key) => Boolean(inputs?.[key]));

// Primeira medida com valor inválido nos campos (a mensagem para o rodapé do formulário), ou null.
export function measuresError(inputs) {
  const bad = MEASURES.find((measure) => measureError(inputs?.[measure.key]));
  return bad ? `${bad.label}: ${measureError(inputs[bad.key]).toLowerCase()}.` : null;
}

// Dias com medidas, em ordem de data: [{ date, day, measures }].
export function measureRecords(entries) {
  const records = [];
  for (const entry of entries) {
    const measures = normalizeMeasures(entry?.measures);
    if (measures) records.push({ date: entry.date, day: dayNumber(entry.date), measures });
  }
  return records.sort((a, b) => a.day - b.day);
}

// Última vez que cada medida foi registrada antes da data (exclusive): { waist: { date, value }, … }.
// Cada medida tem a sua: quem mediu só a cintura na semana passada ainda vê o quadril de antes.
export function lastMeasuresBefore(entries, date) {
  const last = {};
  for (const record of measureRecords(entries)) {
    if (record.date >= date) break;
    for (const [key, value] of Object.entries(record.measures)) last[key] = { date: record.date, value };
  }
  return last;
}

// Histórico de cada medida, na ordem de MEASURES, só das que têm algum registro:
// - points: [{ date, day, value }] em ordem de data;
// - latest, previous (null com um registro só) e first;
// - sincePrevious e sinceFirst: variação em cm (null sem outro registro para comparar).
export function measureHistory(entries) {
  const records = measureRecords(entries);
  const history = [];
  for (const measure of MEASURES) {
    const points = records
      .filter((record) => measure.key in record.measures)
      .map((record) => ({ date: record.date, day: record.day, value: record.measures[measure.key] }));
    if (!points.length) continue;
    const latest = points.at(-1);
    const previous = points.at(-2) ?? null;
    const first = points[0];
    history.push({
      ...measure,
      points,
      latest,
      previous,
      first,
      sincePrevious: previous ? round(latest.value - previous.value) : null,
      sinceFirst: points.length > 1 ? round(latest.value - first.value) : null,
    });
  }
  return history;
}

// Eixo Y em cm inteiros, com passo "redondo" e no máximo 4 intervalos (gráfico de uma medida).
export function measureAxis(points) {
  const values = points.map((point) => point.value);
  const low = Math.min(...values) - 0.3;
  const high = Math.max(...values) + 0.3;
  const step = [1, 2, 5, 10, 20, 50].find((s) => Math.ceil(high / s) - Math.floor(low / s) <= 4) ?? 100;
  const from = Math.floor(low / step) * step;
  const to = Math.ceil(high / step) * step;
  return { domain: [from, to], ticks: Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step) };
}
