// Resumo do período do relatório para compartilhar com o(a) nutricionista: os números da imagem
// (lib/share-card.js), o texto para o WhatsApp e as linhas da versão para imprimir.
// Tudo aqui é puro e reaproveita as contas do relatório (stats, insights, steps e weight).
import { SLEEP_OPTIONS, STUDY_OPTIONS } from './constants.js';
import { addDays, formatDayMonth, formatFull, parseISODate, todayISO } from './dates.js';
import { exerciseName, hasExercise } from './entries.js';
import { summarizeHeart } from './heart.js';
import { bestStreak, buildInsights, formatDayRange } from './insights.js';
import { dietStreak, filterByRange, summarize, weeklyCheats } from './stats.js';
import { formatSteps, stepsOf, summarizeSteps } from './steps.js';
import { formatMeasure, formatMeasureChange, measureHistory } from './measures.js';
import { formatWeight, formatWeightChange, hasWeight, weightReport } from './weight.js';

// Destaques que entram na imagem (o texto e a versão para imprimir levam todos).
export const CARD_INSIGHTS = 2;

const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);
export const formatDecimal = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
export const formatInteger = (n) => Math.round(n).toLocaleString('pt-BR');
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const days = (n) => plural(n, 'dia', 'dias');

const SLEEP_LABEL = Object.fromEntries(SLEEP_OPTIONS.map((o) => [o.value, o.label]));
const STUDY_LABEL = Object.fromEntries(STUDY_OPTIONS.map((o) => [o.value, o.label]));

// Dias corridos de `from` até `to`, contando os dois.
const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

// Período do relatório: os últimos `range` dias até hoje ou, em "Tudo", do primeiro registro até hoje.
export function reportPeriod(entries, range, today = todayISO()) {
  const first = entries.reduce((min, e) => (e.date < min ? e.date : min), today);
  const from = range === 'all' ? first : addDays(today, -(range - 1));
  const label = formatDayRange(from, today, today);
  return {
    from,
    to: today,
    days: daysBetween(from, today),
    // "7 a 20 de dezembro" e, para imprimir, sempre com o ano: "7 a 20 de dezembro de 2026".
    label,
    fullLabel: /\d{4}$/.test(label) ? label : `${label} de ${today.slice(0, 4)}`,
  };
}

// Todos os números do resumo. `entries` são todos os registros (a sequência, o recorde, as semanas
// inteiras de refeições livres e a média móvel do peso olham para trás); `steps` e `heart` são os
// passos e os batimentos por dia.
export function buildReportSummary({ entries, steps = {}, heart = {}, settings = {}, range, today = todayISO() }) {
  const { cheatLimitPerWeek: cheatLimit = 2, stepGoal = 0 } = settings;
  const period = reportPeriod(entries, range, today);
  const filtered = filterByRange(entries, range, today);
  const stats = summarize(filtered);
  const cheats = weeklyCheats(filtered, cheatLimit, entries);
  const record = bestStreak(entries);
  const stepSummary = summarizeSteps(steps, period.from, today, stepGoal);
  const weight = weightReport(entries, filtered).summary;
  const exerciseMinutes = filtered.filter(hasExercise).reduce((sum, e) => sum + e.exerciseMinutes, 0);
  // Medidas corporais do período: a última de cada medida e a variação desde a primeira do período.
  const measures = measureHistory(filtered).map(({ key, label, latest, first, points, sinceFirst }) => ({
    key,
    label,
    value: latest.value,
    date: latest.date,
    change: sinceFirst,
    since: sinceFirst === null ? null : first.date,
    count: points.length,
  }));

  const habit = (key, label, count) => ({ key, label, days: count, percent: percent(count, stats.total) });
  const insights = buildInsights(filtered, today, { steps, stepGoal }).map((insight) => insight.text);
  // Sem padrões automáticos suficientes, a imagem completa os destaques com fatos do período.
  const facts = [];
  if (record.length >= 2) {
    facts.push(
      `Recorde de ${record.length} dias seguidos na dieta, de ${formatDayRange(record.start, record.end, today)}.`,
    );
  }
  if (cheats.totalWeeks) {
    facts.push(
      `${cheats.weeksOk} de ${plural(cheats.totalWeeks, 'semana', 'semanas')} dentro do limite de ${plural(cheatLimit, 'refeição livre', 'refeições livres')} por semana.`,
    );
  }

  return {
    period,
    generatedOn: today,
    recorded: stats.total,
    adherence: [
      habit('diet', 'Dieta', stats.dietDays),
      habit('sleep', 'Sono ≥ 6 h', stats.sleepOkDays),
      habit('exercise', 'Exercício', stats.exerciseDays),
      habit('study', 'Estudo', stats.studyDays),
    ],
    streak: {
      current: dietStreak(entries, today),
      record: record.length,
      recordLabel: record.length ? formatDayRange(record.start, record.end, today) : null,
    },
    cheats: {
      total: filtered.filter((e) => e.cheatMeal).length,
      limit: cheatLimit,
      weeks: cheats.totalWeeks,
      weeksOk: cheats.weeksOk,
      avgPerWeek: cheats.avgPerWeek,
    },
    exercise: { days: stats.exerciseDays, minutes: exerciseMinutes, avgMinutes: stats.avgExerciseMinutes },
    study: { days: stats.studyDays, avgHours: stats.avgStudyHours },
    steps: stepSummary.days ? { ...stepSummary, goal: stepGoal } : null,
    heart: summarizeHeart(heart, period.from, today),
    weight: weight
      ? { count: weight.count, first: weight.first.weight, current: weight.current.weight, change: weight.change }
      : null,
    measures: measures.length ? measures : null,
    insights,
    facts,
    highlights: [...insights, ...facts].slice(0, CARD_INSIGHTS),
  };
}

const habitOf = (summary, key) => summary.adherence.find((h) => h.key === key);

// Frases curtas reaproveitadas no texto, na descrição da imagem e na versão para imprimir.
export function summaryParts(summary) {
  const { cheats, exercise, study, steps, heart, weight, measures, streak } = summary;
  return {
    recorded: `${summary.recorded} de ${days(summary.period.days)} registrados`,
    exercise: exercise.days
      ? `${days(exercise.days)} · ${formatInteger(exercise.minutes)} min no total (média de ${exercise.avgMinutes} min)`
      : 'nenhum dia no período',
    study: study.days
      ? `${days(study.days)}${study.avgHours > 0 ? ` (média de ${formatDecimal(study.avgHours)} h)` : ''}`
      : 'nenhum dia no período',
    streak: `${days(streak.current)} seguidos na dieta (recorde: ${days(streak.record)})`,
    cheats: `${
      cheats.total
        ? `${cheats.total} no período · média de ${formatDecimal(cheats.avgPerWeek)} por semana`
        : 'nenhuma no período'
    } (limite: ${cheats.limit} por semana)`,
    cheatWeeks: cheats.weeks ? `${cheats.weeksOk} de ${plural(cheats.weeks, 'semana', 'semanas')} no limite` : null,
    steps: steps
      ? `média de ${formatSteps(steps.average)} por dia · meta de ${formatSteps(steps.goal)} batida em ${steps.atGoal} de ${days(steps.days)}`
      : null,
    heart: heart ? `média de ${heart.average} bpm em ${days(heart.days)}, medida pelo relógio` : null,
    // Pesagens são semanais (ou avulsas): variação entre a primeira e a última do período.
    weight: weight
      ? weight.count > 1
        ? `${formatWeight(weight.first)} → ${formatWeight(weight.current)} kg (${formatWeightChange(weight.change)} kg em ${weight.count} pesagens)`
        : `${formatWeight(weight.current)} kg (1 pesagem)`
      : null,
    // Medidas em cm: a última do período e, entre parênteses, a variação desde a primeira dele.
    measures: measures
      ? measures
          .map(
            (m) =>
              `${m.label.toLowerCase()} ${formatMeasure(m.value)} cm${m.change === null ? '' : ` (${formatMeasureChange(m.change)})`}`,
          )
          .join(' · ')
      : null,
  };
}

// Texto para o WhatsApp: linhas curtas, emojis e *negrito* (sem tabelas nem outro markdown).
export function formatSummaryText(summary) {
  const parts = summaryParts(summary);
  const line = (key, emoji, label) => {
    const h = habitOf(summary, key);
    return `${emoji} ${label}: ${h.percent}% (${h.days} de ${days(summary.recorded)})`;
  };
  const lines = [
    `*Resumo · ${summary.period.label}*`,
    `Áureo · ${parts.recorded}`,
    '',
    line('diet', '✅', 'Dieta'),
    line('sleep', '😴', 'Sono ≥ 6 h'),
    `💪 Exercício: ${parts.exercise}`,
    `📚 Estudo: ${parts.study}`,
    `🔥 Sequência: ${parts.streak}`,
    `🍕 Refeições livres: ${parts.cheats}`,
  ];
  if (parts.steps) lines.push(`👟 Passos: ${parts.steps}`);
  if (parts.heart) lines.push(`Batimentos: ${parts.heart}`);
  if (parts.weight) lines.push(`⚖️ Peso: ${parts.weight}`);
  if (parts.measures) lines.push(`📏 Medidas: ${parts.measures}`);
  if (summary.highlights.length) {
    lines.push('', '💡 *Destaques*', ...summary.highlights.map((text) => `• ${text}`));
  }
  return lines.join('\n');
}

// Descrição da imagem para leitores de tela, com os mesmos números que ela mostra.
export function summaryAltText(summary) {
  const parts = summaryParts(summary);
  const adherence = summary.adherence.map((h) => `${h.label.toLowerCase()} ${h.percent}%`).join(', ');
  const sentences = [
    `Resumo de ${summary.period.label}, ${parts.recorded}`,
    `Aderência: ${adherence}`,
    `Sequência atual de ${days(summary.streak.current)}, recorde de ${days(summary.streak.record)}`,
    `Refeições livres: ${parts.cheats}`,
    `Exercício: ${parts.exercise}`,
  ];
  if (parts.steps) sentences.push(`Passos: ${parts.steps}`);
  if (parts.weight) sentences.push(`Peso: ${parts.weight}`);
  sentences.push(...summary.highlights);
  return sentences.map((s) => s.replace(/\.$/, '')).join('. ') + '.';
}

// "resumo-diet-tracker-2026-12-07-a-2026-12-20.png"
export const summaryFileName = (summary, extension = 'png') =>
  `resumo-diet-tracker-${summary.period.from}-a-${summary.period.to}.${extension}`;

// "seg., 07/12"
const weekdayShort = (date) => parseISODate(date).toLocaleDateString('pt-BR', { weekday: 'short' });
export const formatRowDate = (date) => `${weekdayShort(date)}, ${formatDayMonth(date)}`;

// Uma linha por dia do período (também os dias sem registro), do mais antigo para o mais recente,
// já com os textos da tabela para imprimir. Campo vazio ('') = sem informação.
export function buildPrintRows(entries, steps, period) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const rows = [];
  for (let date = period.from; date <= period.to; date = addDays(date, 1)) {
    const e = byDate.get(date);
    const count = stepsOf(steps, date);
    rows.push({
      date,
      label: formatRowDate(date),
      recorded: Boolean(e),
      diet: e ? e.diet === true : null,
      exercise: e && hasExercise(e) ? `${exerciseName(e)} · ${e.exerciseMinutes} min` : '',
      sleep: (e && SLEEP_LABEL[e.sleepCategory]) || '',
      study: e ? (e.studied ? STUDY_LABEL[e.studyHours] || 'Sim' : 'Não') : '',
      cheat: e?.cheatMeal ? (typeof e.cheatMealDesc === 'string' && e.cheatMealDesc.trim()) || 'Sim' : '',
      weight: e && hasWeight(e) ? formatWeight(e.weight) : '',
      steps: count === null ? '' : formatSteps(count),
      note: (e && typeof e.note === 'string' && e.note.trim()) || '',
    });
  }
  return rows;
}

// "Gerado em 20/12/2026"
export const generatedLabel = (summary) => `Gerado em ${formatFull(summary.generatedOn)}`;
