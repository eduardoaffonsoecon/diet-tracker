import { useId, useMemo } from 'react';
import { addDays, formatDayMonth, todayISO } from '../lib/dates.js';
import { typicalDay, workoutPeaks } from '../lib/heart-day.js';
import HeartHours from './HeartHours.jsx';
import { useHeart } from './steps-context.js';
import { Card } from './ui.jsx';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const between = (hour) => `entre ${hour}h e ${hour + 1}h`;

// O costume do período: como os batimentos andam ao longo de um dia típico e o pico em cada tipo de exercício
// que o relógio registrou. Cada parte só aparece com dias suficientes (lib/heart-day.js).
export default function HeartPatternCard({ range, today = todayISO() }) {
  const titleId = useId();
  const heart = useHeart();
  const from = range === 'all' ? null : addDays(today, -(range - 1));
  const typical = useMemo(() => typicalDay(heart, from, today), [heart, from, today]);
  const workouts = useMemo(() => workoutPeaks(heart, from, today), [heart, from, today]);
  if (!typical && !workouts.length) return null;
  return (
    <Card aria-labelledby={titleId} data-heart-pattern>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id={titleId} className="font-bold text-zinc-100">
          Quando o coração acelera
        </h3>
        {typical && <span className="shrink-0 text-xs text-zinc-400">{plural(typical.days, 'dia', 'dias')}</span>}
      </div>
      {typical && (
        <>
          {typical.busy && (
            <p className="mb-3 text-sm leading-snug text-zinc-300">
              Costuma acelerar <span className="font-semibold text-zinc-100">{between(typical.busy.hour)}</span> (média
              de {typical.busy.avg}) e sossegar{' '}
              <span className="font-semibold text-zinc-100">{between(typical.calm.hour)}</span> (média de{' '}
              {typical.calm.avg}).
            </p>
          )}
          <HeartHours
            hours={typical.hours}
            caption={`Um dia típico, hora a hora, pela média de ${plural(typical.days, 'dia', 'dias')}.`}
          />
        </>
      )}
      {workouts.length > 0 && (
        <div className={typical ? 'mt-4 border-t border-white/6 pt-3' : ''}>
          <h4 className="text-sm font-semibold text-zinc-300">Pico nos exercícios</h4>
          <ul className="divide-y divide-white/6">
            {workouts.map(({ label, count, average, top }) => (
              <li key={label} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold text-zinc-100">{label}</span>{' '}
                  <span className="block text-xs tabular-nums text-zinc-400">
                    {plural(count, 'vez', 'vezes')} · maior: {top.max} em {formatDayMonth(top.date)}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-zinc-400">
                  <span className="text-lg font-bold tabular-nums text-zinc-100">{average}</span> bpm{' '}
                  <span className="block">pico médio</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
