import { useId, useMemo } from 'react';
import { addDays, formatDayMonth } from '../lib/dates.js';
import { SLEEP_SHORT_MINUTES, formatSleep, sleepCategoryFor } from '../lib/health.js';
import { sleepAndHeart, sleepStages, summarizeSleep } from '../lib/sleep.js';
import { dayNumber, fromDayNumber } from '../lib/weight.js';
import DailyBarChart from './DailyBarChart.jsx';
import { useHeart, useSleep } from './steps-context.js';
import { HABITS, SLEEP_TONES, tone } from './theme.js';
import { Card, StackedBar } from './ui.jsx';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Um violeta por fase, do mais fechado (sono profundo) ao mais claro.
const STAGE_COLORS = { deep: '#7c3aed', rem: '#a78bfa', light: '#ddd6fe' };

function Stat({ label, value, detail }) {
  return (
    <div className="min-w-0 flex-1 basis-24 rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd>
        <span className="text-xl font-extrabold tracking-tight tabular-nums text-zinc-50">{value}</span>{' '}
        <span className="block text-xs text-zinc-400">{detail}</span>
      </dd>
    </div>
  );
}

// Uma barra por dia, da primeira à última noite medida do período; sem medida, fica só a trilha.
function nightsData(sleep, from, to) {
  const dates = Object.keys(sleep)
    .filter((date) => (!from || date >= from) && date <= to)
    .sort();
  if (!dates.length) return [];
  const [first, last] = [dayNumber(dates[0]), dayNumber(dates.at(-1))];
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const date = fromDayNumber(first + i);
    const night = sleep[date];
    return { date, recorded: Boolean(night), hours: night ? night.minutes / 60 : null, night };
  });
}

const describe = ({ night }) => `${formatSleep(night.minutes)}, das ${night.from} às ${night.to}`;

// O sono que o relógio mediu: quanto, a que horas, as fases da última noite e o coração dormindo. É separado do
// sono do registro (a faixa que a pessoa confirma no Registrar). Sem noite medida no período, não aparece.
export default function SleepWatchCard({ range, today }) {
  const lastId = useId();
  const sleep = useSleep();
  const heart = useHeart();
  const from = range === 'all' ? null : addDays(today, -(range - 1));
  const summary = useMemo(() => summarizeSleep(sleep, from, today), [sleep, from, today]);
  const data = useMemo(() => nightsData(sleep, from, today), [sleep, from, today]);
  const beats = useMemo(() => sleepAndHeart(sleep, heart, from, today), [sleep, heart, from, today]);
  if (!summary) return null;

  const { last } = summary;
  const stages = sleepStages(last);
  const top = Math.max(9, ...data.map(({ hours }) => hours ?? 0));
  return (
    <Card data-sleep-card>
      <DailyBarChart
        title="Sono medido pelo relógio"
        aside={<span className="text-xs text-zinc-400">{plural(summary.nights, 'noite', 'noites')}</span>}
        valueHeader="Sono"
        data={data}
        dataKey="hours"
        colorFor={({ night }) => tone(SLEEP_TONES[sleepCategoryFor(night?.minutes)]?.hex ?? HABITS.sleep.hex)}
        describe={describe}
        domain={[0, Math.ceil(top)]}
        reference={{ value: SLEEP_SHORT_MINUTES / 60, color: 'var(--chart-axis)' }}
        emptyLabel="Sem sono medido"
        intro={
          <dl className="mb-4 flex flex-wrap gap-2">
            <Stat label="Por noite" value={formatSleep(summary.average)} detail="em média" />
            <Stat
              label="Dorme às"
              value={summary.bed}
              detail={summary.drift === null ? 'em média' : `varia ${summary.drift} min`}
            />
            <Stat label="Acorda às" value={summary.wake} detail="em média" />
          </dl>
        }
      >
        <p className="mt-3 text-xs text-zinc-400">A linha tracejada marca 6 horas.</p>
      </DailyBarChart>

      <div className="mt-4 border-t border-white/6 pt-3.5" data-last-night>
        <p id={lastId} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          <span className="font-semibold text-zinc-100">
            {last.date === today ? 'Esta noite' : `Noite de ${formatDayMonth(last.date)}`}
          </span>{' '}
          <span className="tabular-nums text-zinc-400">
            {formatSleep(last.minutes)} · {last.from} às {last.to}
          </span>
        </p>
        {stages.length > 1 && (
          <>
            <div className="mt-2.5">
              <StackedBar
                label={`Fases do sono: ${stages.map(({ label, minutes }) => `${label} ${formatSleep(minutes)}`).join(', ')}`}
                segments={stages.map(({ key, minutes }) => ({ key, value: minutes, color: STAGE_COLORS[key] }))}
              />
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
              {stages.map(({ key, label, minutes }) => (
                <li key={key} className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: tone(STAGE_COLORS[key]) }}
                    aria-hidden
                  />
                  {label} <span className="font-semibold tabular-nums text-zinc-200">{formatSleep(minutes)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {(beats.asleep !== null || beats.shortDiff !== null) && (
        <p className="mt-3.5 border-t border-white/6 pt-3 text-sm leading-snug text-zinc-300" data-sleep-heart>
          {beats.asleep !== null && (
            <>
              Dormindo, o coração fica em{' '}
              <span className="font-semibold tabular-nums text-zinc-100">{beats.asleep} bpm</span> em média.{' '}
            </>
          )}
          {beats.shortDiff !== null && beats.shortDiff !== 0 && (
            <>
              Depois de uma noite com menos de 6 h, a média do dia fica{' '}
              <span className="font-semibold tabular-nums text-zinc-100">{Math.abs(beats.shortDiff)} bpm</span>{' '}
              {beats.shortDiff > 0 ? 'acima' : 'abaixo'} da dos outros dias.
            </>
          )}
        </p>
      )}
    </Card>
  );
}
