// Resumo para o médico: 3, 6 ou 12 meses em um texto curto, para mostrar na consulta ou mandar.
//
// Só números, sem interpretação: o que foi registrado, sobre quantos dias, e o que ficou sem
// registro. O que nunca entra:
// - o registro privado e as fotos: este módulo não os importa (private-privacy.test.js e
//   photos-privacy.test.js conferem);
// - as anotações dos dias e a descrição das refeições livres: são texto livre e podem ter algo que
//   a pessoa não quer mostrar.
//
// Tudo aqui é puro (datas locais "AAAA-MM-DD"): quem chama informa `today`.
import { addDays, formatFull, isISODate, toISODate } from './dates.js';
import { daysBetween, formatOneDecimal, periodStats } from './long-term.js';
import { formatSleep } from './health.js';
import { summarizeHeart } from './heart.js';
import { summarizeSleep } from './sleep.js';
import { MEASURES, formatMeasure, formatMeasureChange, normalizeMeasures } from './measures.js';
import { formatSteps } from './steps.js';
import { formatWeight, formatWeightChange } from './weight.js';

export const DOCTOR_PERIODS = [
  { value: 3, label: '3 meses' },
  { value: 6, label: '6 meses' },
  { value: 12, label: '12 meses' },
];

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const percent = (rate) => `${Math.round(rate)}%`;

// O mesmo dia, `months` meses antes, mais um: 3 meses até 22/12 começam em 23/09. Num mês mais
// curto, vale o último dia dele.
function periodStart(today, months) {
  const [year, month, day] = today.split('-').map(Number);
  const last = new Date(year, month - months, 0, 12).getDate();
  return addDays(toISODate(new Date(year, month - 1 - months, Math.min(day, last), 12)), 1);
}

// Primeira e última vez que cada medida corporal aparece no período.
function measureLines(entries) {
  const lines = [];
  for (const { key, label } of MEASURES) {
    const taken = entries
      .map((entry) => ({ date: entry.date, value: normalizeMeasures(entry.measures)?.[key] }))
      .filter((item) => item.value !== undefined);
    if (!taken.length) continue;
    const first = taken[0];
    const last = taken[taken.length - 1];
    lines.push(
      taken.length === 1
        ? `${label}: ${formatMeasure(last.value)} cm (${formatFull(last.date)})`
        : `${label}: ${formatMeasure(first.value)} → ${formatMeasure(last.value)} cm (${formatMeasureChange(last.value - first.value)})`,
    );
  }
  return lines;
}

// Devolve null sem registros no período. Senão { months, from, to, recorded, days, sections }, em
// que cada seção é { title, lines } e só existe quando há dados para ela.
export function buildDoctorSummary({ entries = [], steps = {}, heart = {}, sleep: measured = {}, today, months = 3 }) {
  const byDate = new Map();
  for (const entry of entries) if (isISODate(entry?.date) && entry.date <= today) byDate.set(entry.date, entry);
  const all = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const start = periodStart(today, months);
  const list = all.filter((entry) => entry.date >= start);
  if (!list.length) return null;
  // Quem começou a registrar no meio do período é medido desde o primeiro registro.
  const from = all[0].date > start ? all[0].date : start;
  const stepDays = Object.entries(steps ?? {})
    .filter(([date, day]) => isISODate(date) && date >= from && date <= today && typeof day?.count === 'number')
    .map(([date, day]) => ({ date, count: day.count }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const stats = periodStats(list, stepDays, { from, to: today });

  const sections = [];
  const add = (title, lines) => lines.length && sections.push({ title, lines });

  const { weight, exercise, sleep, steps: walked } = stats;
  add(
    'Peso',
    weight
      ? weight.count === 1
        ? [`${formatWeight(weight.last.weight)} kg em ${formatFull(weight.last.date)} (1 pesagem)`]
        : [
            `${formatWeight(weight.first.weight)} kg (${formatFull(weight.first.date)}) → ${formatWeight(weight.last.weight)} kg (${formatFull(weight.last.date)})`,
            `Variação: ${formatWeightChange(weight.change)} kg · mínimo ${formatWeight(weight.min.weight)} · máximo ${formatWeight(weight.max.weight)} · ${weight.count} pesagens`,
          ]
      : [],
  );
  add('Medidas', measureLines(list));
  add(
    'Atividade física',
    exercise.days
      ? [
          `${plural(exercise.days, 'dia', 'dias')} com exercício em ${stats.recorded} registrados (${formatOneDecimal(exercise.perWeek)} por semana)`,
          `Duração média: ${exercise.avgMinutes} min`,
          ...exercise.types.map((type) => `${type.name}: ${plural(type.days, 'dia', 'dias')}`),
        ]
      : [`Nenhum dia com exercício em ${stats.recorded} registrados`],
  );
  add(
    'Passos',
    walked.days
      ? [`Média de ${formatSteps(walked.average)} por dia (${plural(walked.days, 'dia', 'dias')} com dado)`]
      : [],
  );
  const beats = summarizeHeart(heart, from, today);
  add(
    'Batimentos',
    beats
      ? [
          `Média de ${beats.average} bpm, medida pelo relógio (${plural(beats.days, 'dia', 'dias')} com dado)`,
          `Maior pico: ${beats.peak.max} bpm em ${formatFull(beats.peak.date)}${beats.peak.at ? `, às ${beats.peak.at}` : ''}`,
        ]
      : [],
  );
  const slept = summarizeSleep(measured, from, today);
  add('Sono', [
    ...(slept
      ? [
          `Média de ${formatSleep(slept.average)} por noite, medida pelo relógio (${plural(slept.nights, 'noite', 'noites')})`,
          `Horários médios: dorme às ${slept.bed} e acorda às ${slept.wake}`,
        ]
      : []),
    ...(sleep.informed
      ? [
          `Menos de 6 h: ${percent((sleep.bands['<6h'] / sleep.informed) * 100)}`,
          `De 6 a 8 h: ${percent((sleep.bands['6-8h'] / sleep.informed) * 100)}`,
          `Mais de 8 h: ${percent((sleep.bands['>8h'] / sleep.informed) * 100)}`,
          `Base: ${plural(sleep.informed, 'noite informada', 'noites informadas')}`,
        ]
      : []),
  ]);
  add('Alimentação', [
    `Dieta seguida em ${stats.diet.days} de ${plural(stats.recorded, 'dia registrado', 'dias registrados')} (${percent(stats.diet.rate)})`,
    `Refeições livres: ${stats.cheats.count} (${formatOneDecimal(stats.cheats.perWeek)} por semana)`,
  ]);

  return { months, from, to: today, days: daysBetween(from, today), recorded: stats.recorded, sections };
}

// O texto para compartilhar.
export function formatDoctorSummary(summary) {
  const head = [
    'Resumo para consulta',
    `Período: ${formatFull(summary.from)} a ${formatFull(summary.to)} (${summary.recorded} de ${plural(summary.days, 'dia', 'dias')} com registro)`,
  ];
  const body = summary.sections.map(({ title, lines }) =>
    [title.toUpperCase(), ...lines.map((l) => `- ${l}`)].join('\n'),
  );
  return [head.join('\n'), ...body, 'Dados registrados pela própria pessoa.'].join('\n\n');
}
