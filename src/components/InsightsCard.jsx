import {
  BookOpen,
  CalendarDays,
  Dumbbell,
  Flame,
  Footprints,
  Moon,
  PartyPopper,
  Sparkles,
  Sprout,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { useId, useMemo } from 'react';
import { cx } from '../lib/cx.js';
import { todayISO } from '../lib/dates.js';
import { bestStreak, buildInsights, formatDayRange, weekdayPattern } from '../lib/insights.js';
import { dietStreak } from '../lib/stats.js';
import CountUp from './CountUp.jsx';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { HABITS, MISSED } from './theme.js';
import { Card } from './ui.jsx';

const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
// Com menos de duas semanas de registros, cada dia da semana teria uma ou duas amostras.
const MIN_DAYS_FOR_PATTERN = 14;

const INSIGHT_STYLES = {
  exercise: { Icon: Dumbbell, className: HABITS.exercise.badge },
  steps: { Icon: Footprints, className: HABITS.exercise.badge },
  sleep: { Icon: Moon, className: HABITS.sleep.badge },
  study: { Icon: BookOpen, className: HABITS.study.badge },
  weekday: { Icon: CalendarDays, className: HABITS.diet.badge },
  trendUp: { Icon: TrendingUp, className: HABITS.diet.badge },
  trendDown: { Icon: TrendingDown, className: MISSED.badge },
};

const days = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

function emptyMessage(entries, allEntries) {
  if (entries.length >= MIN_DAYS_FOR_PATTERN && entries.every((e) => e.diet)) {
    return 'Dieta cumprida em todos os dias do período. Que fase!';
  }
  return entries.length < allEntries.length
    ? 'Registre mais alguns dias ou escolha um período maior para ver padrões.'
    : 'Registre mais alguns dias para ver padrões.';
}

function StreakStat({ Icon, iconClass, label, value, hint }) {
  return (
    <div className="min-w-0" aria-hidden>
      <div className="flex items-center gap-2">
        <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-xl', iconClass)}>
          <Icon size={16} strokeWidth={2.2} />
        </span>
        <span className="min-w-0 text-xs font-medium leading-tight text-zinc-400">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-zinc-50">
        <CountUp value={value} id={`streak:${label}`} />
        <span className="ml-1 text-sm font-bold text-gold-200/70">{value === 1 ? 'dia' : 'dias'}</span>
      </p>
      {hint && <p className="mt-0.5 text-balance text-xs leading-snug text-zinc-400">{hint}</p>}
    </div>
  );
}

function WeekdayBars({ pattern }) {
  const best = Math.max(...pattern.map((d) => d.rate ?? -1));
  return (
    <div>
      <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-zinc-400">Dieta por dia da semana</p>
      <ul className="grid grid-cols-7 gap-1.5">
        {pattern.map((d) => (
          <li key={d.weekday} className="flex flex-col items-center gap-1">
            <span className="sr-only">
              {d.rate === null
                ? `${d.name}: sem registros`
                : `${d.name}: ${d.rate}% (${d.dietDays} de ${days(d.total)})`}
            </span>
            <span
              aria-hidden
              className={cx(
                'text-[11px] font-semibold tabular-nums',
                d.rate === best ? HABITS.diet.light : 'text-zinc-400',
              )}
            >
              {d.rate === null ? '–' : `${d.rate}%`}
            </span>
            <span aria-hidden className="relative h-14 w-3 overflow-hidden rounded-full bg-white/6">
              <span
                className="absolute inset-x-0 bottom-0 origin-bottom rounded-full transition-[height] duration-300 ease-out motion-safe:animate-grow-y motion-reduce:transition-none"
                style={{
                  height: `${d.rate ?? 0}%`,
                  backgroundColor: HABITS.diet.hex,
                  opacity: d.rate === best ? 1 : 0.55,
                }}
              />
            </span>
            <span aria-hidden className="text-[11px] font-semibold text-zinc-400">
              {WEEKDAY_INITIALS[d.weekday]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Destaques do relatório: sequência atual x recorde (todos os registros) e
// padrões do período escolhido (entries).
export default function InsightsCard({ entries, allEntries, today = todayISO() }) {
  const titleId = useId();
  const record = useMemo(() => bestStreak(allEntries), [allEntries]);
  const current = useMemo(() => dietStreak(allEntries, today), [allEntries, today]);
  const { steps } = useSteps();
  const { stepGoal } = useSettings();
  const insights = useMemo(() => buildInsights(entries, today, { steps, stepGoal }), [entries, today, steps, stepGoal]);
  const pattern = useMemo(() => weekdayPattern(entries), [entries]);

  const atRecord = current > 0 && current >= record.length;
  const recordRange = record.length > 0 ? formatDayRange(record.start, record.end, today) : null;
  const progress = record.length > 0 ? Math.min(current / record.length, 1) : 0;

  return (
    <Card highlight aria-labelledby={titleId}>
      <div className="mb-3 flex items-center justify-between">
        <h3 id={titleId} className="font-bold text-zinc-100">
          Destaques
        </h3>
        <Sparkles size={18} className="text-gold-300" aria-hidden />
      </div>

      {/* Sequência atual x recorde */}
      <div
        className={cx(
          'rounded-2xl p-3',
          atRecord
            ? 'bg-linear-to-br from-gold-400/20 via-gold-400/8 to-transparent ring-1 ring-inset ring-gold-300/30'
            : 'bg-white/4',
        )}
      >
        <p className="sr-only">
          Sequência atual: {days(current)}.{' '}
          {recordRange ? `Recorde: ${days(record.length)} — ${recordRange}.` : 'Ainda sem recorde.'}
        </p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(6.5rem,40%)),1fr))] gap-3">
          <StreakStat
            Icon={Flame}
            iconClass={HABITS.diet.badge}
            label="Sequência atual"
            value={current}
            hint="seguidos na dieta"
          />
          <StreakStat
            Icon={Trophy}
            iconClass={cx(
              'bg-gold-300/10 text-gold-200 ring-1 ring-inset ring-gold-300/25',
              atRecord && 'shadow-lg shadow-gold-400/30 motion-safe:animate-toast-in',
            )}
            label="Recorde"
            value={record.length}
            hint={recordRange ?? 'ainda sem sequência'}
          />
        </div>

        {record.length > 0 && (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/6" aria-hidden>
            <div
              className="h-full origin-left rounded-full bg-linear-to-r from-gold-600 via-gold-400 to-gold-200 transition-[width] duration-300 ease-out motion-safe:animate-grow-x motion-reduce:transition-none"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
        )}

        {atRecord ? (
          <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-gold-100 motion-safe:animate-toast-in">
            <PartyPopper size={18} className="shrink-0 text-gold-300" aria-hidden />
            Você está no seu recorde! Cada dia a mais na dieta é uma nova marca.
          </p>
        ) : (
          <p className="mt-2 text-xs text-zinc-400">
            {current > 0
              ? `Faltam ${days(record.length - current)} para igualar o recorde. Continue!`
              : 'Um dia na dieta já começa uma nova sequência.'}
          </p>
        )}
      </div>

      {entries.length >= MIN_DAYS_FOR_PATTERN && (
        <div className="mt-4">
          <WeekdayBars pattern={pattern} />
        </div>
      )}

      {/* Padrões automáticos do período */}
      {insights.length > 0 ? (
        <ul className="mt-4 space-y-3" aria-label="Padrões do período">
          {insights.map((insight) => {
            const meta =
              INSIGHT_STYLES[
                insight.id === 'trend' ? (insight.direction === 'up' ? 'trendUp' : 'trendDown') : insight.id
              ];
            return (
              <li key={insight.id} className="flex items-start gap-3">
                <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', meta.className)}>
                  <meta.Icon size={17} strokeWidth={2.2} aria-hidden />
                </span>
                <p className="pt-0.5 text-sm leading-snug text-zinc-200">{insight.text}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 flex items-center gap-3 rounded-2xl bg-white/4 p-3 text-sm text-zinc-400">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold-400/10 text-gold-300">
            <Sprout size={17} aria-hidden />
          </span>
          {emptyMessage(entries, allEntries)}
        </p>
      )}
    </Card>
  );
}
