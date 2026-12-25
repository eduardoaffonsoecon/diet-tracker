import { BookOpen, CalendarCheck, Pizza, Timer } from 'lucide-react';
import { useMemo } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonth } from '../../lib/dates.js';
import { summarize, weeklyCheats } from '../../lib/stats.js';
import CountUp from '../CountUp.jsx';
import InsightsCard from '../InsightsCard.jsx';
import { useSettings } from '../settings-context.js';
import { HABITS, MISSED } from '../theme.js';
import { ActivityRings, Card } from '../ui.jsx';
import { CardTitle, EmptyPeriod } from './report-ui.jsx';
import TakeAwayCard from './TakeAwayCard.jsx';

const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);

// Dias corridos de `from` até `to`, contando os dois.
const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

// Anéis com o percentual de dias em que cada meta foi cumprida.
function AdherenceCard({ stats }) {
  const goals = [
    { key: 'diet', habit: HABITS.diet, label: 'Dieta', days: stats.dietDays },
    { key: 'sleep', habit: HABITS.sleep, label: 'Sono ≥ 6 h', days: stats.sleepOkDays },
    { key: 'exercise', habit: HABITS.exercise, label: 'Exercício', days: stats.exerciseDays },
    { key: 'study', habit: HABITS.study, label: 'Estudo', days: stats.studyDays },
  ];

  return (
    <Card highlight>
      <CardTitle>Aderência às metas</CardTitle>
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
                <CountUp value={percent(stats.dietDays, stats.total)} id="report:diet" align="end" />
                <span className="text-sm font-bold text-gold-200/70">%</span>
              </p>
              <p className="mt-1 text-[11px] font-medium text-zinc-400">dieta</p>
            </div>
          </ActivityRings>
          <ul className="w-full min-w-0 flex-1 space-y-2.5">
            {goals.map((g) => (
              <li key={g.key} className="flex flex-wrap items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundImage: `linear-gradient(135deg, ${g.habit.gradient.join(', ')})` }}
                />
                <div className="flex-1">
                  <p className="text-xs font-medium text-zinc-300">{g.label}</p>
                  <p className="text-[11px] tabular-nums text-zinc-400">
                    {g.days}/{stats.total} dias
                  </p>
                </div>
                <span className={cx('text-lg font-extrabold tabular-nums', g.habit.text)}>
                  <CountUp value={percent(g.days, stats.total)} id={`report:goal:${g.key}`} align="end" />%
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}

// Um número do período, em branco, com a unidade em dourado. Sem dados, mostra "—" e a dica diz por quê.
// `decimals`: casas depois da vírgula (a média de 2 h aparece como "2", a de 1,5 h como "1,5").
function Metric({ Icon, iconClass, label, value, decimals = 0, unit, hint }) {
  return (
    <div className="px-3.5 py-3.5 min-[22.5rem]:px-4">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">
        <Icon size={14} strokeWidth={2.4} className={cx('shrink-0', iconClass)} aria-hidden />
        {label}
      </dt>
      <dd>
        <span className="mt-1 block text-2xl font-extrabold tabular-nums tracking-tight text-zinc-50">
          {value === null ? (
            <>
              <span aria-hidden>—</span>
              <span className="sr-only">sem dados</span>
            </>
          ) : (
            <>
              <CountUp value={value} decimals={decimals} id={`report:metric:${label}`} />
              <span
                className={cx(
                  'inline-block text-sm font-bold tracking-normal text-gold-200/70',
                  unit.startsWith('/') ? 'ml-0.5' : 'ml-1',
                )}
              >
                {unit}
              </span>
            </>
          )}
        </span>
        <span className="block text-balance text-xs text-zinc-400">{hint}</span>
      </dd>
    </div>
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

// Aba Resumo: aderência, destaques, os quatro números, as refeições livres e o que dá para levar do app.
export default function SummaryTab({ entries, periodEntries, range, today, userId, notify }) {
  const { cheatLimitPerWeek: cheatLimit } = useSettings();
  const stats = useMemo(() => summarize(periodEntries), [periodEntries]);
  // Semanas inteiras, mesmo a cortada pelo início do período (por isso todos os registros).
  const cheats = useMemo(() => weeklyCheats(periodEntries, cheatLimit, entries), [periodEntries, cheatLimit, entries]);
  const takeAway = (
    <TakeAwayCard entries={entries} periodEntries={periodEntries} today={today} userId={userId} notify={notify} />
  );

  if (periodEntries.length === 0) {
    return (
      <>
        <EmptyPeriod />
        {takeAway}
      </>
    );
  }

  // Dias do período; em "Tudo", desde o primeiro registro até hoje.
  const firstDate = entries.reduce((min, e) => (e.date < min ? e.date : min), today);
  const periodDays = range === 'all' ? daysBetween(firstDate, today) : range;

  return (
    <>
      <AdherenceCard stats={stats} />
      <InsightsCard entries={periodEntries} allEntries={entries} today={today} />

      <Card className="px-0 py-0">
        {/* Dois a dois; com texto muito ampliado, um embaixo do outro. */}
        <div className="@container">
          <dl
            aria-label="Números do período"
            className="grid *:border-white/6 *:not-last:border-b @[14rem]:grid-cols-2 @[14rem]:*:odd:border-r @[14rem]:*:nth-[n+3]:border-b-0"
          >
            <Metric
              Icon={CalendarCheck}
              iconClass={HABITS.diet.light}
              label="Dias registrados"
              value={periodEntries.length}
              unit={`de ${periodDays}`}
              hint="no período"
            />
            <Metric
              Icon={Timer}
              iconClass={HABITS.exercise.light}
              label="Exercício médio"
              value={stats.exerciseDays > 0 ? stats.avgExerciseMinutes : null}
              unit="min"
              hint={stats.exerciseDays > 0 ? 'nos dias com treino' : 'sem treino no período'}
            />
            <Metric
              Icon={BookOpen}
              iconClass={HABITS.study.light}
              label="Estudo médio"
              value={stats.avgStudyHours > 0 ? stats.avgStudyHours : null}
              decimals={1}
              unit="h"
              hint={stats.avgStudyHours > 0 ? 'nos dias com estudo' : 'sem estudo no período'}
            />
            <Metric
              Icon={Pizza}
              iconClass={HABITS.cheat.light}
              label="Refeições livres"
              value={cheats.totalWeeks > 0 ? cheats.avgPerWeek : null}
              decimals={1}
              unit="/sem"
              hint={
                cheats.totalWeeks > 0
                  ? `${cheats.weeksOk} de ${cheats.totalWeeks} ${cheats.totalWeeks === 1 ? 'semana' : 'semanas'} no limite`
                  : 'sem semanas para comparar'
              }
            />
          </dl>
        </div>
      </Card>

      {cheats.weeks.length > 0 && (
        <Card>
          <CardTitle right={<span className="text-xs text-zinc-400">limite: {cheatLimit} por semana</span>}>
            Refeições livres
          </CardTitle>
          <CheatWeeks weeks={cheats.weeks.slice(-6).reverse()} limit={cheatLimit} />
        </Card>
      )}

      {takeAway}
    </>
  );
}
