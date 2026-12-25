import { Check, ChevronLeft, ChevronRight, Footprints, MessageSquareText, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  addMonths,
  clampDay,
  dayLabel,
  dayStatus,
  daysInMonth,
  firstDayOf,
  keyTarget,
  monthBounds,
  monthGrid,
  monthOf,
  monthSummary,
} from '../lib/calendar.js';
import { SLEEP_OPTIONS, STUDY_OPTIONS } from '../lib/constants.js';
import { cx } from '../lib/cx.js';
import { formatDayMonthLong, formatMonth, formatWeekdayName, relativeDayLabel, todayISO } from '../lib/dates.js';
import { exerciseName, hasExercise } from '../lib/entries.js';
import { dayHabitItems } from '../lib/habits.js';
import { formatSteps, stepsOf } from '../lib/steps.js';
import { formatWeight, hasWeight } from '../lib/weight.js';
import { HABIT_TONE, habitIcon } from './habits/habit-icons.js';
import { PrivateDayMark, PrivateDetailRow, PrivateLegendItem } from './PrivateCalendar.jsx';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BODY, BUTTON, EXERCISE_ICONS, HABITS, MISSED, SLEEP_TONES } from './theme.js';
import { Card, IconBadge, StackedBar } from './ui.jsx';
import { usePrivateDays } from './use-private-log.js';

const WEEKDAYS = [
  { short: 'Dom', name: 'domingo' },
  { short: 'Seg', name: 'segunda-feira' },
  { short: 'Ter', name: 'terça-feira' },
  { short: 'Qua', name: 'quarta-feira' },
  { short: 'Qui', name: 'quinta-feira' },
  { short: 'Sex', name: 'sexta-feira' },
  { short: 'Sáb', name: 'sábado' },
];

// Cores de cada estado do dia, nos tons de theme.js (dieta cumprida em dourado translúcido, não
// cumprida em rosa). Dourado e rosa se aproximam com daltonismo: os dias não cumpridos também
// levam um X no canto (MissedMark), repetido na legenda.
const DAY_STYLES = {
  diet: {
    idle: 'bg-gold-400/25 text-gold-50 hover:bg-gold-400/35',
    // Fio dourado na borda: o translúcido lê como ouro, e não como marrom, sobre o preto.
    edge: 'ring-1 ring-inset ring-gold-300/25',
    selected: 'bg-gold-400 text-zinc-950 shadow-lg shadow-gold-500/30',
  },
  missed: {
    idle: 'bg-rose-400/30 text-rose-100 hover:bg-rose-400/40',
    edge: 'ring-1 ring-inset ring-rose-300/15',
    selected: 'bg-rose-400 text-zinc-950 shadow-lg shadow-rose-500/30',
  },
  empty: {
    idle: 'bg-white/5 text-zinc-400 hover:bg-white/10',
    selected: 'bg-zinc-700 text-zinc-50 shadow-lg shadow-black/30',
  },
  future: { idle: 'text-zinc-600', selected: 'text-zinc-600' },
};

const TILE_SWATCH = 'relative grid h-4 w-4 place-items-center rounded-[5px]';
const LEGEND = [
  { label: 'Dieta cumprida', swatch: cx(TILE_SWATCH, 'bg-gold-400/25', DAY_STYLES.diet.edge) },
  { label: 'Não cumprida', swatch: cx(TILE_SWATCH, 'bg-rose-400/30', DAY_STYLES.missed.edge), mark: true },
  { label: 'Refeição livre', swatch: 'mx-[5px] h-1.5 w-1.5 rounded-full bg-coral-400' },
  { label: 'Sem registro', swatch: cx(TILE_SWATCH, 'bg-white/5') },
];

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// Marca de "dieta não cumprida" que não depende de cor.
function MissedMark({ className }) {
  return (
    <X size={10} strokeWidth={3.2} className={cx('pointer-events-none', className)} aria-hidden data-missed-mark />
  );
}

// Linhas sem registro do hábito ("Exercício — Nenhum") ficam apagadas só no ícone:
// o texto continua em zinc-400, sem opacidade, para manter o contraste.
function DetailRow({ habit, Icon, label, value, valueClass, muted }) {
  return (
    <li className="flex min-h-12 items-center gap-3 px-3 py-2">
      <span className={cx('shrink-0', muted && 'opacity-50')}>
        <IconBadge habit={habit} Icon={Icon} size="sm" />
      </span>
      <span className="flex-1 text-sm text-zinc-400">{label}</span>
      <span className={cx('min-w-0 break-words text-right text-sm font-semibold', valueClass ?? 'text-zinc-100')}>
        {value}
      </span>
    </li>
  );
}

// Passos do dia no detalhe do calendário. Só aparece quando há passos sincronizados em algum dia
// (quem não usa o app Android não vê a linha).
function StepsRow({ day }) {
  const { steps, hasSteps } = useSteps();
  const { stepGoal } = useSettings();
  if (!hasSteps) return null;
  const count = stepsOf(steps, day);
  const reached = count !== null && count >= stepGoal;
  return (
    <DetailRow
      habit={HABITS.exercise}
      Icon={reached ? Check : Footprints}
      label="Passos"
      value={
        count === null
          ? 'Sem dados'
          : reached
            ? `${formatSteps(count)} · meta atingida`
            : `${formatSteps(count)} de ${formatSteps(stepGoal)}`
      }
      valueClass={count === null ? 'text-zinc-400' : HABITS.exercise.light}
      muted={count === null}
    />
  );
}

// Os hábitos personalizados que o dia tem (lib/habits.js), uma linha para cada.
function HabitRows({ entry }) {
  const { habits } = useSettings();
  return dayHabitItems(habits, entry).map((item) => (
    <DetailRow
      key={item.id}
      habit={HABIT_TONE}
      Icon={habitIcon(item.icon)}
      label={item.name}
      value={item.reached ? `${item.value} · meta atingida` : item.value}
      valueClass={HABIT_TONE.icon}
    />
  ));
}

function DayDetail({ id, day, entry, today, onEdit, onClose, ref }) {
  const { steps } = useSteps();
  const relative = relativeDayLabel(day, today);
  const sleep = SLEEP_OPTIONS.find((o) => o.value === entry?.sleepCategory);
  const study = STUDY_OPTIONS.find((o) => o.value === entry?.studyHours);
  const buttonClass =
    'mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98]';

  return (
    <Card
      highlight
      ref={ref}
      id={id}
      aria-label={`Detalhes de ${formatDayMonthLong(day, today)}`}
      className="scroll-mb-28 motion-safe:animate-fade-up"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 pt-1">
          <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">
            {relative ?? formatWeekdayName(day)}
          </p>
          <h3 className="text-lg font-bold leading-tight text-zinc-50">
            {relative ? `${formatWeekdayName(day)}, ${formatDayMonthLong(day, today)}` : formatDayMonthLong(day, today)}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar detalhes"
          className="-mr-1 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-100"
        >
          <X size={18} aria-hidden />
        </button>
      </div>

      {entry ? (
        <>
          <ul className="mt-3 divide-y divide-white/5 overflow-hidden rounded-2xl bg-white/4">
            <DetailRow
              habit={entry.diet ? HABITS.diet : MISSED}
              Icon={entry.diet ? Check : X}
              label="Dieta"
              value={entry.diet ? 'Cumprida' : 'Não cumprida'}
              valueClass={entry.diet ? HABITS.diet.light : MISSED.light}
            />
            <DetailRow
              habit={HABITS.exercise}
              Icon={EXERCISE_ICONS[entry.exercise] ?? HABITS.exercise.Icon}
              label="Exercício"
              value={hasExercise(entry) ? `${exerciseName(entry)} · ${entry.exerciseMinutes} min` : 'Nenhum'}
              valueClass={hasExercise(entry) ? HABITS.exercise.light : 'text-zinc-400'}
              muted={!hasExercise(entry)}
            />
            <DetailRow
              habit={HABITS.sleep}
              label="Sono"
              value={sleep ? `${sleep.label} · ${sleep.hint.replace('Sono ', '')}` : 'Não informado'}
              valueClass={sleep ? SLEEP_TONES[sleep.value].text : 'text-zinc-400'}
              muted={!sleep}
            />
            <DetailRow
              habit={HABITS.study}
              label="Estudo"
              value={entry.studied ? (study?.label ?? 'Sim') : 'Não estudou'}
              valueClass={entry.studied ? HABITS.study.light : 'text-zinc-400'}
              muted={!entry.studied}
            />
            <DetailRow
              habit={HABITS.cheat}
              label="Refeição livre"
              value={entry.cheatMeal ? entry.cheatMealDesc || 'Sim' : 'Nenhuma'}
              valueClass={entry.cheatMeal ? HABITS.cheat.light : 'text-zinc-400'}
              muted={!entry.cheatMeal}
            />
            <StepsRow day={day} />
            <HabitRows entry={entry} />
            {hasWeight(entry) && (
              <DetailRow habit={BODY} label="Peso" value={`${formatWeight(entry.weight)} kg`} valueClass={BODY.light} />
            )}
            <PrivateDetailRow day={day} />
          </ul>
          {entry.note && (
            <p className="mt-3 flex gap-2.5 rounded-2xl bg-white/4 px-4 py-3 text-sm leading-relaxed text-zinc-300">
              <MessageSquareText size={16} strokeWidth={2.2} className={cx('mt-0.5 shrink-0', BODY.text)} aria-hidden />
              <span className="min-w-0 break-words">
                <span className="sr-only">Anotação: </span>
                {entry.note}
              </span>
            </p>
          )}
          <button type="button" onClick={() => onEdit(day)} className={cx(buttonClass, BUTTON.secondary)}>
            <Pencil size={17} strokeWidth={2.4} aria-hidden /> Editar
          </button>
        </>
      ) : (
        <>
          <p className="mt-3 rounded-2xl bg-white/4 px-4 py-3 text-sm text-zinc-400">
            Nenhum registro neste dia. Que tal registrar agora?
          </p>
          {stepsOf(steps, day) !== null && (
            <ul className="mt-2 overflow-hidden rounded-2xl bg-white/4">
              <StepsRow day={day} />
            </ul>
          )}
          <PrivateDetailRow day={day} standalone />
          <button type="button" onClick={() => onEdit(day)} className={cx(buttonClass, BUTTON.primary)}>
            <Plus size={18} strokeWidth={2.6} aria-hidden /> Registrar este dia
          </button>
        </>
      )}
    </Card>
  );
}

// Calendário do mês com a dieta de cada dia. Tocar num dia mostra os hábitos registrados
// e leva à edição (o mesmo caminho do histórico em lista: onEdit(data)).
export default function CalendarHeatmap({ entries, today = todayISO(), onEdit }) {
  const entriesByDate = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const bounds = useMemo(() => monthBounds(entries, today), [entries, today]);
  const [month, setMonth] = useState(bounds.max);
  const [selected, setSelected] = useState(null);
  const [focusDay, setFocusDay] = useState(today);
  const gridRef = useRef(null);
  const detailRef = useRef(null);
  const pendingFocus = useRef(false);
  const pendingScroll = useRef(false);
  const detailId = useId();
  const privateDays = usePrivateDays(); // registro privado (só neste aparelho): marca e nome lido

  // Só um dia por vez entra na ordem de tabulação; as setas movem o foco entre os dias.
  const tabDay = monthOf(focusDay) === month ? focusDay : monthOf(today) === month ? today : firstDayOf(month);
  const weeks = monthGrid(month);
  const summary = monthSummary(entries, month);
  const elapsed = month === monthOf(today) ? Number(today.slice(8)) : daysInMonth(month);
  const unrecorded = Math.max(elapsed - summary.recorded, 0);
  const showDetail = selected && monthOf(selected) === month;

  useEffect(() => {
    if (pendingFocus.current) {
      pendingFocus.current = false;
      gridRef.current?.querySelector(`[data-day="${focusDay}"]`)?.focus();
    }
    if (pendingScroll.current) {
      pendingScroll.current = false;
      detailRef.current?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
  });

  const goToMonth = (next) => {
    setMonth(next);
    setSelected(null);
  };

  const select = (day) => {
    setSelected(day);
    setFocusDay(day);
    pendingScroll.current = true;
  };

  const closeDetail = () => {
    setSelected(null);
    pendingFocus.current = true; // o foco volta para o dia
  };

  // "Hoje" some ao chegar no mês atual: o foco vai para o dia de hoje na grade, e não para o body.
  const goToToday = () => {
    goToMonth(bounds.max);
    setFocusDay(today);
    pendingFocus.current = true;
  };

  const onGridKeyDown = (event) => {
    if (event.key === 'Escape' && showDetail) {
      event.preventDefault();
      closeDetail();
      return;
    }
    const from = event.target.dataset?.day;
    const target = from && keyTarget(event.key, from);
    if (!target) return;
    event.preventDefault();
    const day = clampDay(target, bounds, today);
    setFocusDay(day);
    if (monthOf(day) !== month) setMonth(monthOf(day));
    pendingFocus.current = true;
  };

  // Nos limites, as setas ficam aria-disabled (e não disabled) para não perderem o foco.
  const navButton =
    'grid h-11 w-11 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-100 aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-transparent aria-disabled:hover:text-zinc-400';
  const atMin = month <= bounds.min;
  const atMax = month >= bounds.max;

  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className="flex items-center justify-between gap-2 pl-1">
          <h3 className="min-w-0 text-balance font-bold text-zinc-100" aria-live="polite">
            {formatMonth(firstDayOf(month))}
          </h3>
          <div className="flex items-center">
            {month !== bounds.max && (
              <button
                type="button"
                onClick={goToToday}
                className="flex h-11 items-center rounded-full px-1 text-xs font-semibold text-gold-300"
              >
                <span className="rounded-full bg-gold-400/15 px-3 py-1 hover:bg-gold-400/25">Hoje</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => !atMin && goToMonth(addMonths(month, -1))}
              aria-disabled={atMin}
              aria-label="Mês anterior"
              className={navButton}
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => !atMax && goToMonth(addMonths(month, 1))}
              aria-disabled={atMax}
              aria-label="Próximo mês"
              className={navButton}
            >
              <ChevronRight size={20} aria-hidden />
            </button>
          </div>
        </div>

        <div
          ref={gridRef}
          role="grid"
          aria-label={`Dieta em ${formatMonth(firstDayOf(month)).toLowerCase()}`}
          onKeyDown={onGridKeyDown}
          className="mt-2"
        >
          <div role="row" className="grid grid-cols-7 gap-1 pb-1.5">
            {WEEKDAYS.map((w) => (
              <div
                key={w.short}
                role="columnheader"
                aria-label={w.name}
                className="text-center text-[11px] font-semibold uppercase tracking-wide text-zinc-400"
              >
                {w.short}
              </div>
            ))}
          </div>
          <div key={month} className="space-y-1 motion-safe:animate-fade-up">
            {weeks.map((week) => (
              <div key={week.find(Boolean)} role="row" className="grid grid-cols-7 gap-1">
                {week.map((day, i) => {
                  if (!day) return <div key={`blank-${i}`} role="gridcell" />;
                  const entry = entriesByDate.get(day);
                  const status = dayStatus(day, entry, today);
                  const isSelected = day === selected;
                  return (
                    <div key={day} role="gridcell" aria-selected={isSelected}>
                      <button
                        type="button"
                        data-day={day}
                        data-status={status}
                        tabIndex={day === tabDay ? 0 : -1}
                        disabled={status === 'future'}
                        onClick={() => select(day)}
                        aria-label={privateDays.describe(day, dayLabel(day, entry, today))}
                        aria-expanded={status === 'future' ? undefined : isSelected}
                        aria-controls={status === 'future' ? undefined : detailId}
                        aria-current={day === today ? 'date' : undefined}
                        className={cx(
                          'relative flex aspect-square min-h-11 w-full items-center justify-center rounded-xl text-sm font-bold tabular-nums transition-all duration-150 motion-safe:active:scale-95',
                          DAY_STYLES[status][isSelected ? 'selected' : 'idle'],
                          day === today ? 'ring-2 ring-inset ring-zinc-50/85' : !isSelected && DAY_STYLES[status].edge,
                        )}
                      >
                        {Number(day.slice(8))}
                        {status === 'missed' && (
                          <MissedMark
                            className={cx('absolute right-1 top-1', isSelected ? 'text-zinc-950/75' : 'text-rose-200')}
                          />
                        )}
                        {privateDays.has(day) && (
                          <PrivateDayMark icon={privateDays.icon} dark={isSelected && status !== 'empty'} />
                        )}
                        {entry?.cheatMeal && (
                          <span
                            data-cheat
                            aria-hidden
                            className={cx(
                              'absolute bottom-1.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full',
                              isSelected ? 'bg-zinc-950/70' : 'bg-coral-400',
                            )}
                          />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <ul
          className="mx-auto mt-3 grid w-fit grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-zinc-400"
          aria-label="Legenda"
        >
          {LEGEND.map((item) => (
            <li key={item.label} className="flex items-center gap-1.5">
              <span className={cx('shrink-0', item.swatch)} aria-hidden>
                {item.mark && <MissedMark className="text-rose-200" />}
              </span>
              {item.label}
            </li>
          ))}
          {weeks.flat().some((day) => day && privateDays.has(day)) && <PrivateLegendItem icon={privateDays.icon} />}
        </ul>

        <div className="mt-3 rounded-2xl bg-white/4 p-3">
          {summary.recorded > 0 ? (
            <>
              <p className="text-balance text-sm text-zinc-300">
                Dieta cumprida em <b className={HABITS.diet.light}>{summary.dietDays}</b> de{' '}
                {plural(summary.recorded, 'dia', 'dias')}
              </p>
              <div className="mt-2">
                <StackedBar
                  label={`${summary.dietDays} com dieta cumprida e ${summary.missedDays} sem cumprir`}
                  segments={[
                    { key: 'diet', value: summary.dietDays, color: HABITS.diet.hex },
                    { key: 'missed', value: summary.missedDays, color: MISSED.hex },
                  ]}
                />
              </div>
              <p className="mt-2 text-xs text-zinc-400">
                {plural(summary.cheatDays, 'refeição livre', 'refeições livres')}
                {unrecorded > 0 && ` · ${plural(unrecorded, 'dia sem registro', 'dias sem registro')}`}
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-400">Nenhum dia registrado neste mês.</p>
          )}
        </div>
      </Card>

      {showDetail && (
        <DayDetail
          key={selected}
          ref={detailRef}
          id={detailId}
          day={selected}
          entry={entriesByDate.get(selected)}
          today={today}
          onEdit={onEdit}
          onClose={closeDetail}
        />
      )}
    </div>
  );
}
