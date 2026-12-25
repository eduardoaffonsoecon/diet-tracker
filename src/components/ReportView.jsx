import { BarChart3, BookOpen, CalendarCheck, Download, Eye, EyeOff, Pizza, Plus, Timer } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { cx } from '../lib/cx.js';
import { EXERCISE_TYPES, RANGE_OPTIONS, SLEEP_OPTIONS, STUDY_OPTIONS } from '../lib/constants.js';
import { entriesToCSV } from '../lib/csv.js';
import { addDays, formatDayMonth, todayISO } from '../lib/dates.js';
import { exerciseName, hasExercise } from '../lib/entries.js';
import { filterByRange, summarize, toChartData, weeklyCheats } from '../lib/stats.js';
import { formatSteps, stepsChartData, summarizeSteps } from '../lib/steps.js';
import { isNativeApp } from '../native/index.js';
import DailyBarChart from './DailyBarChart.jsx';
import { exportCSV as exportCSVFile, exportFailure } from './data-export.js';
import DoctorSummaryCard from './DoctorSummaryCard.jsx';
import HeartCard from './HeartCard.jsx';
import InsightsCard from './InsightsCard.jsx';
import LongHistoryCard from './LongHistoryCard.jsx';
import MeasuresCard from './MeasuresCard.jsx';
import PrivateYearCard from './PrivateYearCard.jsx';
import RoutineIndexCard from './RoutineIndexCard.jsx';
import ShareReport from './ShareReport.jsx';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import {
  BRAND,
  BUTTON,
  CHART,
  EXERCISE_TONES,
  HABITS,
  MISSED,
  SLEEP_TONES,
  STEP_TONES,
  STUDY_TONES,
  tone,
} from './theme.js';
import { ActivityRings, Card, EmptyState, PageTitle, Segmented, StackedBar } from './ui.jsx';
import WeightChart from './WeightChart.jsx';
import WeightGoalCard from './WeightGoalCard.jsx';

const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);
const decimal = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const PRIMARY_BUTTON = cx(BUTTON.primary, 'font-bold');

// Dias corridos de `from` até `to`, contando os dois.
const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

const SLEEP_LABEL = Object.fromEntries(SLEEP_OPTIONS.map((o) => [o.value, o]));

// Textura de cada tipo de exercício no gráfico e na legenda, para a diferença não depender só da cor:
// Caminhada com listras diagonais, Pilates com pontos e Fisioterapia com linhas horizontais. A
// Musculação é lisa.
const SHADE = 'rgba(0, 0, 0, 0.42)';
function ExercisePatterns({ ids }) {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      <defs>
        <pattern id={ids.Caminhada} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={tone(EXERCISE_TONES.Caminhada)} />
          <rect width="2.25" height="6" fill={SHADE} />
        </pattern>
        <pattern id={ids.Pilates} width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill={tone(EXERCISE_TONES.Pilates)} />
          <circle cx="2.5" cy="2.5" r="1.15" fill={SHADE} />
        </pattern>
        <pattern id={ids.Fisioterapia} width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill={tone(EXERCISE_TONES.Fisioterapia)} />
          <rect width="5" height="1.6" fill={SHADE} />
        </pattern>
      </defs>
    </svg>
  );
}

function Swatch({ color }) {
  return (
    <svg width="10" height="10" className="shrink-0 rounded-[3px]" aria-hidden focusable="false">
      <rect width="10" height="10" fill={color} />
    </svg>
  );
}

function Legend({ items }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400" aria-label="Legenda">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <Swatch color={item.color} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function SectionTitle({ children, right }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="font-bold text-zinc-100">{children}</h3>
      {right}
    </div>
  );
}

// Número principal, em branco, com a unidade em dourado. Sem dados no período, mostra "—" e a dica
// explica o motivo.
function MetricTile({ Icon, iconClass, value, unit, label, hint }) {
  const empty = value === null;
  return (
    <Card className="p-4">
      <span className={cx('mb-3 grid h-9 w-9 place-items-center rounded-xl', iconClass)}>
        <Icon size={18} strokeWidth={2.2} aria-hidden />
      </span>
      <p className="text-3xl font-extrabold tabular-nums tracking-tight text-zinc-50">
        {empty ? (
          <>
            <span aria-hidden>—</span>
            <span className="sr-only">sem dados</span>
          </>
        ) : (
          <>
            {value}
            {unit && (
              <span className={cx('text-base font-bold text-gold-200/70', unit.startsWith('/') ? 'ml-0.5' : 'ml-1')}>
                {unit}
              </span>
            )}
          </>
        )}
      </p>
      <p className="text-sm font-medium text-zinc-300">{label}</p>
      {hint && <p className="mt-0.5 text-balance text-xs text-zinc-400">{hint}</p>}
    </Card>
  );
}

// Número em branco com a unidade em dourado, para os resumos dentro dos cartões.
function InlineStat({ label, value, unit }) {
  return (
    <div className="flex flex-col-reverse rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="text-2xl font-extrabold tabular-nums tracking-tight text-zinc-50">
        {value}
        <span className="ml-1 text-sm font-bold tracking-normal text-gold-200/70">{unit}</span>
      </dd>
    </div>
  );
}

// Passos do período (Samsung Health, sincronizados pelo app Android): média por dia com dado,
// dias com a meta batida e as barras de cada dia com a meta tracejada. Sem passos, não aparece.
function StepsReport({ range, today }) {
  const { steps } = useSteps();
  const { stepGoal: goal } = useSettings();
  const from = range === 'all' ? null : addDays(today, -(range - 1));
  const summary = useMemo(() => summarizeSteps(steps, from, today, goal), [steps, from, today, goal]);
  const data = useMemo(() => stepsChartData(steps, from, today, goal), [steps, from, today, goal]);
  if (summary.days === 0) return null;
  const top = Math.max(summary.best, goal);

  return (
    <Card>
      <DailyBarChart
        title="Passos por dia"
        aside={<span className="text-xs text-zinc-400">meta: {formatSteps(goal)}</span>}
        valueHeader="Passos"
        data={data}
        dataKey="steps"
        colorFor={(d) => (d.reached ? tone(STEP_TONES.reached) : tone(STEP_TONES.below))}
        describe={(d) => `${formatSteps(d.steps)} passos${d.reached ? ' · meta atingida' : ''}`}
        domain={[0, Math.ceil(top * 1.08)]}
        reference={{ value: goal, color: tone(BRAND.goldLight) }}
        emptyLabel="Sem dados de passos"
        intro={
          <dl className="mb-4 grid grid-cols-2 gap-2">
            <InlineStat label="Média por dia" value={formatSteps(summary.average)} unit="passos" />
            <InlineStat label="Dias na meta" value={summary.atGoal} unit={`de ${summary.days}`} />
          </dl>
        }
      >
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400" aria-label="Legenda">
          <li className="flex items-center gap-1.5">
            <Swatch color={tone(STEP_TONES.reached)} />
            Meta atingida
          </li>
          <li className="flex items-center gap-1.5">
            <Swatch color={tone(STEP_TONES.below)} />
            Abaixo da meta
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="16" height="10" className="shrink-0" aria-hidden focusable="false">
              <line
                x1="0"
                y1="5"
                x2="16"
                y2="5"
                stroke={tone(BRAND.goldLight)}
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
            </svg>
            Meta de {formatSteps(goal)}
          </li>
        </ul>
      </DailyBarChart>
    </Card>
  );
}

function Distribution({ title, options, counts, tones, total }) {
  const missing = total - options.reduce((sum, o) => sum + counts[o.value], 0);
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-zinc-300">{title}</p>
      <StackedBar
        label={`${title}: ${options.map((o) => `${o.label}, ${plural(counts[o.value], 'dia', 'dias')}`).join('; ')}`}
        segments={options.map((o) => ({ key: o.value, value: counts[o.value], color: tones[o.value].hex }))}
      />
      <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs" aria-hidden>
        {options.map((o) => (
          <span key={o.value} className="flex items-center gap-1.5 text-zinc-400">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tone(tones[o.value].hex) }} />
            {o.label}
            <span className="font-semibold tabular-nums text-zinc-200">{counts[o.value]}</span>
          </span>
        ))}
      </div>
      {missing > 0 && (
        <p className="mt-1 text-right text-[11px] text-zinc-400">{plural(missing, 'dia', 'dias')} sem informação</p>
      )}
    </div>
  );
}

// Relatório vazio: prévia "fantasma" dos anéis atrás do convite para registrar o primeiro dia.
function EmptyReport({ onRegister }) {
  return (
    <Card className="relative flex flex-col items-center overflow-hidden px-6 pb-8 pt-6 text-center">
      <div className="relative grid place-items-center [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        <ActivityRings
          className="opacity-20 grayscale"
          size={184}
          stroke={12}
          gap={4}
          rings={[HABITS.diet, HABITS.sleep, HABITS.exercise, HABITS.study].map((habit, i) => ({
            key: habit.label,
            value: [0.8, 0.6, 0.5, 0.4][i],
            color: habit.hex,
            gradient: habit.gradient,
          }))}
        />
        <span className="absolute grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/10 text-gold-300 ring-1 ring-inset ring-gold-300/20">
          <BarChart3 size={26} strokeWidth={1.9} aria-hidden />
        </span>
      </div>
      <h3 className="-mt-3 max-w-[18rem] text-balance text-xl font-bold leading-snug text-zinc-100">
        Seu relatório começa no primeiro registro
      </h3>
      <p className="mt-2 max-w-[19rem] text-balance text-sm text-zinc-400">
        Registre seus hábitos de hoje e acompanhe aqui a dieta, o sono, o exercício e o estudo.
      </p>
      {onRegister && (
        <button
          type="button"
          onClick={onRegister}
          className={cx(
            'mt-6 flex h-12 items-center justify-center gap-2 rounded-2xl px-6 transition active:scale-[0.98]',
            PRIMARY_BUTTON,
          )}
        >
          <Plus size={18} strokeWidth={2.6} aria-hidden /> Registrar hoje
        </button>
      )}
    </Card>
  );
}

function CheatWeeks({ weeks, limit }) {
  return (
    <ul className="space-y-2">
      {weeks.map((week) => {
        const over = week.cheats > limit;
        return (
          <li
            key={week.weekStart}
            className={cx(
              'rounded-2xl px-3 py-2.5',
              over ? 'bg-rose-500/10 ring-1 ring-inset ring-rose-400/40' : 'bg-white/4',
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm tabular-nums text-zinc-300">
                {formatDayMonth(week.weekStart)} – {formatDayMonth(week.weekEnd)}
              </span>
              <span className="flex items-center gap-2">
                <span className="flex gap-1" aria-hidden>
                  {Array.from({ length: Math.max(limit, week.cheats) }, (_, i) => (
                    <span
                      key={i}
                      className={cx(
                        'h-2 w-2 rounded-full',
                        i < week.cheats ? (over ? 'bg-rose-400' : 'bg-coral-400') : 'bg-white/10',
                      )}
                    />
                  ))}
                </span>
                <span
                  className={cx(
                    'text-sm font-bold tabular-nums',
                    over ? MISSED.text : week.cheats === 0 ? HABITS.diet.light : HABITS.cheat.light,
                  )}
                >
                  {week.cheats}
                  <span aria-hidden>/</span>
                  <span className="sr-only"> de </span>
                  {limit}
                  {over && <span className="sr-only">, acima do limite</span>}
                </span>
              </span>
            </div>
            {week.details.length > 0 && (
              <p className="mt-1 break-words text-xs text-zinc-400">{week.details.join(', ')}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function ReportView({ entries, today = todayISO(), userId, onRegister, onSettingsChange, notify }) {
  const [range, setRange] = useState(14);
  const [showPreview, setShowPreview] = useState(false);
  const { cheatLimitPerWeek: cheatLimit } = useSettings();
  const { steps, heart } = useSteps();
  const patternBase = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const patternIds = {
    Caminhada: `walk-${patternBase}`,
    Pilates: `pilates-${patternBase}`,
    Fisioterapia: `physio-${patternBase}`,
  };
  const previewId = useId();

  const filtered = useMemo(() => filterByRange(entries, range, today), [entries, range, today]);
  const stats = useMemo(() => summarize(filtered), [filtered]);
  // Semanas inteiras, mesmo a cortada pelo início do período (por isso todos os registros).
  const cheats = useMemo(() => weeklyCheats(filtered, cheatLimit, entries), [filtered, cheatLimit, entries]);
  const chartData = useMemo(() => toChartData(filtered), [filtered]);

  if (entries.length === 0) {
    return (
      <div className="space-y-3 motion-safe:animate-fade-up">
        <PageTitle title="Relatório" />
        <EmptyReport onRegister={onRegister} />
      </div>
    );
  }

  // Dias do período; em "Tudo", desde o primeiro registro até hoje.
  const firstDate = entries.reduce((min, e) => (e.date < min ? e.date : min), today);
  const periodDays = range === 'all' ? daysBetween(firstDate, today) : range;
  // Preenchimento de cada tipo; um exercício sem tipo ("Outro") leva o tom liso da Musculação.
  const exerciseFill = {
    Caminhada: `url(#${patternIds.Caminhada})`,
    Musculação: tone(EXERCISE_TONES.Musculação),
    Pilates: `url(#${patternIds.Pilates})`,
    Fisioterapia: `url(#${patternIds.Fisioterapia})`,
  };

  const goals = [
    { key: 'diet', habit: HABITS.diet, label: 'Dieta', days: stats.dietDays },
    { key: 'sleep', habit: HABITS.sleep, label: 'Sono ≥ 6 h', days: stats.sleepOkDays },
    { key: 'exercise', habit: HABITS.exercise, label: 'Exercício', days: stats.exerciseDays },
    { key: 'study', habit: HABITS.study, label: 'Estudo', days: stats.studyDays },
  ];

  // No navegador, um download; no app Android, a folha de compartilhamento (a WebView não baixa).
  const exportCSV = async () => {
    try {
      await exportCSVFile(`dieta_${userId}_${todayISO()}.csv`, entriesToCSV(filtered, steps, heart));
    } catch (error) {
      notify?.(exportFailure(error), 'error');
    }
  };

  return (
    <div className="space-y-3 motion-safe:animate-fade-up">
      <PageTitle
        title="Relatório"
        subtitle={`${filtered.length} de ${plural(entries.length, 'registro', 'registros')} no período`}
        right={filtered.length > 0 && <ShareReport entries={entries} range={range} today={today} notify={notify} />}
      />

      <Segmented label="Período" options={RANGE_OPTIONS} value={range} onChange={setRange} />

      {filtered.length === 0 ? (
        <EmptyState
          Icon={BarChart3}
          title="Sem registros no período"
          text="Escolha um período maior ou registre novos dias."
        />
      ) : (
        <>
          {/* Aderência às metas */}
          <Card highlight>
            <SectionTitle>Aderência às metas</SectionTitle>
            {/* Lado a lado quando cabe; em telas estreitas (320px) ou com texto ampliado, empilha. */}
            <div className="@container">
              <div className="flex flex-col items-center gap-4 @[18.5rem]:flex-row">
                <ActivityRings
                  rings={goals.map((g) => ({
                    key: g.key,
                    value: g.days / stats.total,
                    color: g.habit.hex,
                    gradient: g.habit.gradient,
                  }))}
                >
                  <div className="leading-none">
                    <p className="text-2xl font-extrabold tabular-nums tracking-tight text-zinc-50">
                      {percent(stats.dietDays, stats.total)}
                      <span className="text-sm font-bold text-gold-200/70">%</span>
                    </p>
                    <p className="mt-1 text-[11px] font-medium text-zinc-400">dieta</p>
                  </div>
                </ActivityRings>
                <ul className="w-full min-w-0 flex-1 space-y-2.5">
                  {goals.map((g) => (
                    <li key={g.key} className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundImage: `linear-gradient(135deg, ${g.habit.gradient.join(', ')})` }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-zinc-300">{g.label}</p>
                        <p className="text-[11px] tabular-nums text-zinc-400">
                          {g.days}/{stats.total} dias
                        </p>
                      </div>
                      <span className={cx('text-lg font-extrabold tabular-nums', g.habit.text)}>
                        {percent(g.days, stats.total)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>

          <InsightsCard entries={filtered} allEntries={entries} today={today} />

          {/* Números principais */}
          <div className="grid grid-cols-2 gap-3">
            <MetricTile
              Icon={CalendarCheck}
              iconClass={HABITS.diet.badge}
              value={filtered.length}
              unit={`de ${periodDays}`}
              label="Dias registrados"
              hint="no período"
            />
            <MetricTile
              Icon={Timer}
              iconClass={HABITS.exercise.badge}
              value={stats.exerciseDays > 0 ? stats.avgExerciseMinutes : null}
              unit="min"
              label="Exercício médio"
              hint={stats.exerciseDays > 0 ? 'nos dias com treino' : 'sem treino no período'}
            />
            <MetricTile
              Icon={BookOpen}
              iconClass={HABITS.study.badge}
              value={stats.avgStudyHours > 0 ? decimal(stats.avgStudyHours) : null}
              unit="h"
              label="Estudo médio"
              hint={stats.avgStudyHours > 0 ? 'nos dias com estudo' : 'sem estudo no período'}
            />
            <MetricTile
              Icon={Pizza}
              iconClass={HABITS.cheat.badge}
              value={cheats.totalWeeks > 0 ? decimal(cheats.avgPerWeek) : null}
              unit="/sem"
              label="Refeições livres"
              hint={
                cheats.totalWeeks > 0
                  ? `${cheats.weeksOk} de ${plural(cheats.totalWeeks, 'semana', 'semanas')} no limite`
                  : 'sem semanas para comparar'
              }
            />
          </div>

          {/* Distribuições */}
          <Card className="space-y-5">
            <Distribution
              title="Sono"
              options={SLEEP_OPTIONS}
              counts={stats.sleepByCategory}
              tones={SLEEP_TONES}
              total={stats.total}
            />
            <Distribution
              title="Estudo"
              options={STUDY_OPTIONS}
              counts={stats.studyByCategory}
              tones={STUDY_TONES}
              total={0}
            />
          </Card>

          {/* Gráficos diários */}
          <Card>
            <DailyBarChart
              title="Sono por dia"
              valueHeader="Sono"
              data={chartData}
              dataKey="sleepValue"
              colorFor={(d) => (SLEEP_TONES[d.sleepCategory] ? tone(SLEEP_TONES[d.sleepCategory].hex) : CHART.empty)}
              describe={(d) => {
                const option = SLEEP_LABEL[d.sleepCategory];
                return option ? `${option.label} · ${option.hint.replace('Sono ', '')}` : 'Sono não informado';
              }}
              domain={[0, 9]}
            >
              <Legend items={SLEEP_OPTIONS.map((o) => ({ label: o.label, color: tone(SLEEP_TONES[o.value].hex) }))} />
            </DailyBarChart>
          </Card>

          <Card>
            <DailyBarChart
              title="Exercício por dia"
              aside={<span className="text-xs text-zinc-400">em minutos</span>}
              valueHeader="Exercício"
              defs={<ExercisePatterns ids={patternIds} />}
              data={chartData}
              dataKey="exerciseMinutes"
              colorFor={(d) => exerciseFill[d.exercise] ?? tone(EXERCISE_TONES.Musculação)}
              describe={(d) => (d.exercise ? `${d.exercise} · ${d.exerciseMinutes} min` : 'Sem exercício')}
              domain={[0, 60]}
              valueLabel={(v) => (v ? `${v}` : '')}
            >
              <Legend items={EXERCISE_TYPES.map((t) => ({ label: t.label, color: exerciseFill[t.value] }))} />
            </DailyBarChart>
          </Card>

          {/* Passos (só aparece com passos sincronizados no período) */}
          <StepsReport range={range} today={today} />

          {/* Peso (só aparece com alguma pesagem no período) */}
          <WeightChart entries={entries} periodEntries={filtered} today={today} />
          <HeartCard range={range} today={today} />

          {/* Meta de peso: progresso e previsão pelo ritmo recente (todas as pesagens, não só as do período). */}
          <WeightGoalCard entries={entries} today={today} onSettingsChange={onSettingsChange} />

          {/* Medidas corporais (só aparece com alguma medida registrada; também não segue o período). */}
          <MeasuresCard entries={entries} />

          {/* Refeições livres por semana */}
          {cheats.weeks.length > 0 && (
            <Card>
              <SectionTitle right={<span className="text-xs text-zinc-400">limite: {cheatLimit} por semana</span>}>
                Refeições livres
              </SectionTitle>
              <CheatWeeks weeks={cheats.weeks.slice(-6).reverse()} limit={cheatLimit} />
            </Card>
          )}

          {/* Exportação */}
          <Card>
            <SectionTitle>Exportar dados</SectionTitle>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={exportCSV}
                className={cx(
                  'flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl transition active:scale-[0.98]',
                  PRIMARY_BUTTON,
                )}
              >
                <Download size={18} strokeWidth={2.4} aria-hidden /> {isNativeApp() ? 'Exportar CSV' : 'Baixar CSV'}
              </button>
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                aria-expanded={showPreview}
                aria-controls={showPreview ? previewId : undefined}
                className={cx(
                  'flex h-12 items-center justify-center gap-2 rounded-2xl px-4 font-semibold transition-colors',
                  BUTTON.secondary,
                )}
              >
                {showPreview ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />} Prévia
              </button>
            </div>
            {showPreview && (
              <div className="mt-3 overflow-hidden rounded-2xl border border-white/6 motion-safe:animate-fade-up">
                {/* Rolável pelo teclado: a tabela é mais larga que a tela do celular. */}
                <div
                  id={previewId}
                  tabIndex={0}
                  role="region"
                  aria-label="Prévia do CSV"
                  className="thin-scrollbar overflow-x-auto rounded-t-2xl outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-300/85"
                >
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white/5 text-zinc-400">
                      <tr>
                        {['Data', 'Dieta', 'Exercício', 'Min', 'Sono', 'Estudo', 'Livre'].map((h) => (
                          <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="text-zinc-300">
                      {filtered
                        .slice(-5)
                        .reverse()
                        .map((e) => (
                          <tr key={e.id} className="border-t border-white/4">
                            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatDayMonth(e.date)}</td>
                            <td className="px-3 py-2">{e.diet ? 'Sim' : 'Não'}</td>
                            <td className="px-3 py-2">{hasExercise(e) ? exerciseName(e) : '–'}</td>
                            <td className="px-3 py-2 tabular-nums">{hasExercise(e) ? e.exerciseMinutes : 0}</td>
                            <td className="whitespace-nowrap px-3 py-2">{e.sleepCategory || '–'}</td>
                            <td className="whitespace-nowrap px-3 py-2">{e.studied ? e.studyHours || 'Sim' : 'Não'}</td>
                            <td className="px-3 py-2">{e.cheatMeal ? 'Sim' : 'Não'}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                <p className="border-t border-white/4 px-3 py-2 text-[11px] text-zinc-400">
                  Últimos {Math.min(5, filtered.length)} de {plural(filtered.length, 'registro', 'registros')} do
                  período
                </p>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Resumo para o médico: 3, 6 ou 12 meses, sem fotos, anotações nem o que fica só no aparelho.
          Longe do registro privado, para poder ser mostrado na tela durante a consulta. */}
      <DoctorSummaryCard entries={entries} today={today} notify={notify} />

      {/* Índice de rotina, base 100: a série inteira, mês a mês, sem seguir o período. */}
      <RoutineIndexCard entries={entries} today={today} />

      {/* Longo prazo: mês a mês, ano contra ano e a retrospectiva, também com o histórico inteiro. */}
      <LongHistoryCard entries={entries} today={today} />

      {/* Registro privado: ano-calendário, só neste aparelho; fica fora do resumo compartilhado e do CSV */}
      <PrivateYearCard today={today} />
    </div>
  );
}
