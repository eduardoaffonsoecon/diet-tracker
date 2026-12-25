import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import { addDays, formatDayMonth, formatWeekdayName, todayISO } from '../lib/dates.js';
import { formatSleep } from '../lib/health.js';
import { compareDay, extremesOf, hoursOf, neighborsOf, workoutsOf } from '../lib/heart-day.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import HeartHours from './HeartHours.jsx';
import { useHeart, useSteps } from './steps-context.js';
import { EXERCISE_ICONS, HABITS, HEART } from './theme.js';
import { Card } from './ui.jsx';

const dayName = (date, today) =>
  date === today
    ? 'Hoje'
    : date === addDays(today, -1)
      ? 'Ontem'
      : `${formatWeekdayName(date)}, ${formatDayMonth(date)}`.replace(/^./, (letter) => letter.toUpperCase());

function Stat({ label, value, detail, highlight }) {
  return (
    <div className="min-w-0 flex-1 basis-24 rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd>
        <span
          className={cx(
            'text-2xl font-extrabold tracking-tight tabular-nums',
            highlight ? 'text-gold-200' : 'text-zinc-50',
          )}
        >
          {value}
        </span>
        <span className="text-xs font-semibold text-zinc-400"> bpm</span>{' '}
        <span className="block text-xs tabular-nums text-zinc-400">{detail}</span>
      </dd>
    </div>
  );
}

function Workout({ workout }) {
  const Icon = EXERCISE_ICONS[workout.label] ?? HABITS.exercise.Icon;
  return (
    <li className="flex items-center gap-3 py-2.5" data-workout={workout.type}>
      <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', HABITS.exercise.badge)}>
        <Icon size={17} strokeWidth={2.2} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-semibold leading-tight text-zinc-100">{workout.label}</span>{' '}
        <span className="mt-0.5 block text-xs tabular-nums text-zinc-400">
          {workout.at} às {workout.endsAt} · {formatSleep(workout.minutes)}
        </span>
      </span>
      {workout.max ? (
        <span className="shrink-0 text-right text-xs tabular-nums text-zinc-400">
          <span className="block">
            pico{' '}
            <span className={cx('text-base font-bold', workout.dayPeak ? 'text-gold-200' : 'text-zinc-100')}>
              {workout.max}
            </span>
            {workout.maxAt && ` às ${workout.maxAt}`}
          </span>{' '}
          <span className="block">média {workout.avg}</span>
        </span>
      ) : (
        <span className="shrink-0 text-xs text-zinc-400">sem batimentos</span>
      )}
    </li>
  );
}

const compareText = ({ diff }) =>
  diff === 0
    ? 'Igual à média das duas semanas anteriores.'
    : `${Math.abs(diff)} bpm ${diff > 0 ? 'acima' : 'abaixo'} da média das duas semanas anteriores.`;

// O coração em um dia: a média, o pico e a hora mais calma, a curva das 24 horas e os exercícios que o relógio
// registrou, com o pico de cada um. As setas vão ao dia medido anterior e ao seguinte. O detalhe por hora falta
// nos dias lidos antes de ele existir: ficam os números.
export function HeartDayPanel({ heart, date, today, onDate, titleId, title }) {
  const day = heart[date];
  const { previous, next } = neighborsOf(heart, date, today);
  const hours = hoursOf(day);
  const extremes = extremesOf(hours);
  const workouts = workoutsOf(day);
  const change = compareDay(heart, date);
  const arrow = (target, label, Icon) => (
    <button
      type="button"
      onClick={() => target && onDate(target)}
      aria-label={label}
      aria-disabled={!target || undefined}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-300 hover:bg-white/5 aria-disabled:text-zinc-700"
    >
      <Icon size={20} strokeWidth={2.4} aria-hidden />
    </button>
  );
  return (
    <div data-heart-day={date}>
      <div className="-mx-1 mb-2 flex items-center justify-between gap-1">
        {arrow(previous, 'Dia anterior com medida', ChevronLeft)}
        <div className="min-w-0 text-center" aria-live="polite">
          {title && (
            <h3 id={titleId} className="text-xs font-semibold text-zinc-400">
              {title}
            </h3>
          )}
          <p className="font-bold leading-tight text-zinc-100">{dayName(date, today)}</p>
        </div>
        {arrow(next, 'Dia seguinte com medida', ChevronRight)}
      </div>

      <dl className="flex flex-wrap gap-2">
        <Stat label="Média" value={day.avg} detail={`mínima de ${day.min}`} />
        <Stat label="Pico" value={day.max} detail={day.maxAt ? `às ${day.maxAt}` : 'sem a hora'} highlight />
        {extremes && (
          <Stat
            label="Mais calmo"
            value={extremes.calm.avg}
            detail={`das ${extremes.calm.hour}h às ${extremes.calm.hour + 1}h`}
          />
        )}
      </dl>
      {change && <p className="mt-2.5 text-xs text-zinc-400">{compareText(change)}</p>}

      <div className="mt-4">
        {hours ? (
          <HeartHours
            hours={hours}
            workouts={workouts}
            peak={{ max: day.max, at: day.maxAt }}
            caption={`Batimentos por hora: média de ${day.avg}, de ${day.min} a ${day.max} bpm.`}
          />
        ) : (
          <p className="rounded-2xl bg-white/4 px-4 py-5 text-center text-sm text-zinc-400">
            Sem o detalhe por hora neste dia.
          </p>
        )}
      </div>

      {workouts.length > 0 && (
        <ul className="mt-3 divide-y divide-white/6 border-t border-white/6" aria-label="Exercícios do dia">
          {workouts.map((workout) => (
            <Workout key={`${workout.at}|${workout.type}`} workout={workout} />
          ))}
        </ul>
      )}
    </div>
  );
}

// O painel no relatório (aba Corpo), aberto no último dia com medida.
export default function HeartDayCard({ today = todayISO() }) {
  const titleId = useId();
  const heart = useHeart();
  const [chosen, setChosen] = useState(null);
  const latest = heart[today] ? today : neighborsOf(heart, today, today).previous;
  const date = heart[chosen] ? chosen : latest;
  if (!date) return null;
  return (
    <Card aria-labelledby={titleId} data-heart-day-card>
      <HeartDayPanel
        heart={heart}
        date={date}
        today={today}
        onDate={setChosen}
        titleId={titleId}
        title="Batimentos do dia"
      />
    </Card>
  );
}

// O mesmo painel em uma folha, aberto pela linha dos batimentos no Registrar.
export function HeartDayDialog({ date: first, today, onClose }) {
  const { heart } = useSteps();
  const [date, setDate] = useState(first);
  return (
    <ConfirmDialog
      open
      title="Batimentos do dia"
      description="Medidos pelo relógio"
      Icon={HEART.Icon}
      cancelLabel="Fechar"
      onCancel={onClose}
    >
      <HeartDayPanel heart={heart} date={date} today={today} onDate={setDate} />
    </ConfirmDialog>
  );
}
