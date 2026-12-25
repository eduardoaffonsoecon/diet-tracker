import { useId, useMemo } from 'react';
import { EXERCISE_TYPES, SLEEP_OPTIONS, STUDY_OPTIONS } from '../../lib/constants.js';
import { addDays } from '../../lib/dates.js';
import { summarize, toChartData } from '../../lib/stats.js';
import { formatSteps, stepsChartData, summarizeSteps } from '../../lib/steps.js';
import DailyBarChart from '../DailyBarChart.jsx';
import HabitsReport from '../habits/HabitsReport.jsx';
import SleepWatchCard from '../SleepWatchCard.jsx';
import { useSettings } from '../settings-context.js';
import { useSteps } from '../steps-context.js';
import { BRAND, CHART, EXERCISE_TONES, SLEEP_TONES, STEP_TONES, STUDY_TONES, tone } from '../theme.js';
import { Card } from '../ui.jsx';
import { CardTitle, Distribution, EmptyPeriod, Legend } from './report-ui.jsx';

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

// Número em branco com a unidade em dourado. `spoken`: unidade que o título do cartão já diz, só para
// leitores de tela.
function InlineStat({ label, value, unit, spoken }) {
  return (
    <div className="flex flex-col-reverse rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="text-2xl font-extrabold tabular-nums tracking-tight text-zinc-50">
        {value}
        {unit && <span className="ml-1 text-sm font-bold tracking-normal text-gold-200/70">{unit}</span>}
        {spoken && <span className="sr-only"> {spoken}</span>}
      </dd>
    </div>
  );
}

// Passos do período (Samsung Health, sincronizados pelo app Android): média por dia com dado,
// dias com a meta batida e as barras de cada dia. A linha tracejada é a meta. Sem passos, não aparece.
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
        aside={
          <span className="flex items-center gap-1.5 text-xs text-zinc-400">
            <svg width="16" height="2" className="shrink-0" aria-hidden focusable="false">
              <line
                x1="0"
                y1="1"
                x2="16"
                y2="1"
                stroke={tone(BRAND.goldLight)}
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
            </svg>
            meta: {formatSteps(goal)}
          </span>
        }
        valueHeader="Passos"
        data={data}
        dataKey="steps"
        colorFor={(d) => (d.reached ? tone(STEP_TONES.reached) : tone(STEP_TONES.below))}
        describe={(d) => `${formatSteps(d.steps)} passos${d.reached ? ' · meta atingida' : ''}`}
        domain={[0, Math.ceil(top * 1.08)]}
        reference={{ value: goal, color: tone(BRAND.goldLight) }}
        emptyLabel="Sem dados de passos"
        intro={
          <dl className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(6.5rem,40%)),1fr))] gap-2">
            <InlineStat label="Média por dia" value={formatSteps(summary.average)} spoken="passos" />
            <InlineStat label="Dias na meta" value={summary.atGoal} unit={`de ${summary.days}`} />
          </dl>
        }
      >
        <Legend
          items={[
            { label: 'Meta atingida', color: tone(STEP_TONES.reached) },
            { label: 'Abaixo da meta', color: tone(STEP_TONES.below) },
          ]}
        />
      </DailyBarChart>
    </Card>
  );
}

// Aba Dia a dia: o que aconteceu em cada dia do período.
export default function DaysTab({ periodEntries, range, today }) {
  const stats = useMemo(() => summarize(periodEntries), [periodEntries]);
  const chartData = useMemo(() => toChartData(periodEntries), [periodEntries]);
  const patternBase = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const patternIds = {
    Caminhada: `walk-${patternBase}`,
    Pilates: `pilates-${patternBase}`,
    Fisioterapia: `physio-${patternBase}`,
  };
  // Preenchimento de cada tipo; um exercício sem tipo ("Outro") leva o tom liso da Musculação.
  const exerciseFill = {
    Caminhada: `url(#${patternIds.Caminhada})`,
    Musculação: tone(EXERCISE_TONES.Musculação),
    Pilates: `url(#${patternIds.Pilates})`,
    Fisioterapia: `url(#${patternIds.Fisioterapia})`,
  };

  return (
    <>
      {periodEntries.length === 0 ? (
        <EmptyPeriod />
      ) : (
        <>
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
              {/* Quantos dias em cada faixa; as cores são as das barras, então serve de legenda. */}
              <div className="mt-4">
                <Distribution
                  title="Sono"
                  options={SLEEP_OPTIONS}
                  counts={stats.sleepByCategory}
                  tones={SLEEP_TONES}
                  total={stats.total}
                />
              </div>
            </DailyBarChart>
          </Card>

          <Card>
            <CardTitle
              right={
                <span className="text-xs text-zinc-400">
                  {stats.studyDays} de {stats.total} dias
                </span>
              }
            >
              Estudo
            </CardTitle>
            <Distribution title="Estudo" options={STUDY_OPTIONS} counts={stats.studyByCategory} tones={STUDY_TONES} />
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

          {/* Hábitos personalizados: em quantos dias do período cada um foi cumprido. */}
          <HabitsReport periodEntries={periodEntries} />
        </>
      )}
      {/* O sono do relógio e os passos vêm do celular e não dependem de haver registro no período. */}
      <SleepWatchCard range={range} today={today} />
      <StepsReport range={range} today={today} />
    </>
  );
}
