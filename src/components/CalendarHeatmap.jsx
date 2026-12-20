import { Check, ChevronLeft, ChevronRight, MessageSquareText, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { formatWeight, hasWeight } from '../lib/weight.js';
import { BODY, EXERCISE_ICONS, HABITS, SLEEP_TONES } from './theme.js';
import { Card, IconBadge, StackedBar } from './ui.jsx';

const WEEKDAYS = [
  { short: 'Dom', name: 'domingo' },
  { short: 'Seg', name: 'segunda-feira' },
  { short: 'Ter', name: 'terça-feira' },
  { short: 'Qua', name: 'quarta-feira' },
  { short: 'Qui', name: 'quinta-feira' },
  { short: 'Sex', name: 'sexta-feira' },
  { short: 'Sáb', name: 'sábado' },
];

// Cores de cada estado do dia, nos tons dos hábitos de theme.js (dieta em verde, escapada em rosa).
const DAY_STYLES = {
  diet: {
    idle: 'bg-emerald-400/25 text-emerald-100 hover:bg-emerald-400/35',
    selected: 'bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-500/30',
  },
  missed: {
    idle: 'bg-rose-400/30 text-rose-100 hover:bg-rose-400/40',
    selected: 'bg-rose-400 text-zinc-950 shadow-lg shadow-rose-500/30',
  },
  empty: {
    idle: 'bg-white/4 text-zinc-400 hover:bg-white/8',
    selected: 'bg-zinc-100 text-zinc-950 shadow-lg shadow-black/30',
  },
  future: { idle: 'text-zinc-600', selected: 'text-zinc-600' },
};

const LEGEND = [
  { label: 'Dieta cumprida', swatch: 'h-3 w-3 rounded-[4px] bg-emerald-400/50' },
  { label: 'Não cumprida', swatch: 'h-3 w-3 rounded-[4px] bg-rose-400/55' },
  { label: 'Refeição livre', swatch: 'h-1.5 w-1.5 rounded-full bg-amber-400' },
  { label: 'Sem registro', swatch: 'h-3 w-3 rounded-[4px] bg-white/10' },
];

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function DetailRow({ habit, Icon, label, value, valueClass, muted }) {
  return (
    <li className={cx('flex min-h-12 items-center gap-3 px-3 py-2', muted && 'opacity-55')}>
      <IconBadge habit={habit} Icon={Icon} size="sm" />
      <span className="flex-1 text-sm text-zinc-400">{label}</span>
      <span className={cx('min-w-0 truncate text-right text-sm font-semibold', valueClass ?? 'text-zinc-100')}>
        {value}
      </span>
    </li>
  );
}

function DayDetail({ day, entry, today, onEdit, onClose, ref }) {
  const relative = relativeDayLabel(day, today);
  const sleep = SLEEP_OPTIONS.find((o) => o.value === entry?.sleepCategory);
  const study = STUDY_OPTIONS.find((o) => o.value === entry?.studyHours);
  const buttonClass =
    'mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98]';

  return (
    <Card
      ref={ref}
      aria-label={`Detalhes de ${formatDayMonthLong(day, today)}`}
      className="scroll-mb-28 motion-safe:animate-fade-up"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 pt-1">
          <p className="text-xs font-bold uppercase tracking-widest text-zinc-400">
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
              habit={entry.diet ? HABITS.diet : HABITS.cheat}
              Icon={entry.diet ? Check : X}
              label="Dieta"
              value={entry.diet ? 'Cumprida' : 'Não cumprida'}
              valueClass={entry.diet ? 'text-emerald-300' : 'text-rose-300'}
            />
            <DetailRow
              habit={HABITS.exercise}
              Icon={EXERCISE_ICONS[entry.exercise] ?? HABITS.exercise.Icon}
              label="Exercício"
              value={
                entry.exerciseMinutes > 0 ? `${entry.exercise ?? 'Exercício'} · ${entry.exerciseMinutes} min` : 'Nenhum'
              }
              valueClass={entry.exerciseMinutes > 0 ? 'text-sky-300' : 'text-zinc-400'}
              muted={!(entry.exerciseMinutes > 0)}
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
              valueClass={entry.studied ? 'text-amber-300' : 'text-zinc-400'}
              muted={!entry.studied}
            />
            <DetailRow
              habit={HABITS.cheat}
              label="Refeição livre"
              value={entry.cheatMeal ? entry.cheatMealDesc || 'Sim' : 'Nenhuma'}
              valueClass={entry.cheatMeal ? 'text-rose-300' : 'text-zinc-400'}
              muted={!entry.cheatMeal}
            />
            {hasWeight(entry) && (
              <DetailRow
                habit={BODY}
                label="Peso"
                value={`${formatWeight(entry.weight)} kg`}
                valueClass="text-fuchsia-300"
              />
            )}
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
          <button
            type="button"
            onClick={() => onEdit(day)}
            className={cx(buttonClass, 'bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25')}
          >
            <Pencil size={17} strokeWidth={2.4} aria-hidden /> Editar
          </button>
        </>
      ) : (
        <>
          <p className="mt-3 rounded-2xl bg-white/4 px-4 py-3 text-sm text-zinc-400">
            Nenhum registro neste dia. Que tal registrar agora?
          </p>
          <button
            type="button"
            onClick={() => onEdit(day)}
            className={cx(
              buttonClass,
              'bg-linear-to-r from-emerald-400 to-teal-400 text-zinc-950 shadow-lg shadow-emerald-500/20',
            )}
          >
            <Plus size={18} strokeWidth={2.6} aria-hidden /> Registrar este dia
          </button>
        </>
      )}
    </Card>
  );
}

// Calendário do mês com a dieta de cada dia. Tocar num dia mostra os hábitos registrados
// e leva à edição (o mesmo caminho do histórico em lista: onEdit(data)).
export default function CalendarHeatmap({ entries, onEdit }) {
  const today = todayISO();
  const entriesByDate = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const bounds = useMemo(() => monthBounds(entries, today), [entries, today]);
  const [month, setMonth] = useState(bounds.max);
  const [selected, setSelected] = useState(null);
  const [focusDay, setFocusDay] = useState(today);
  const gridRef = useRef(null);
  const detailRef = useRef(null);
  const pendingFocus = useRef(false);
  const pendingScroll = useRef(false);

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

  const onGridKeyDown = (event) => {
    const from = event.target.dataset?.day;
    const target = from && keyTarget(event.key, from);
    if (!target) return;
    event.preventDefault();
    const day = clampDay(target, bounds, today);
    setFocusDay(day);
    if (monthOf(day) !== month) setMonth(monthOf(day));
    pendingFocus.current = true;
  };

  const navButton =
    'grid h-11 w-11 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent';

  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className="flex items-center justify-between gap-2 pl-1">
          <h3 className="min-w-0 truncate whitespace-nowrap font-bold text-zinc-100" aria-live="polite">
            {formatMonth(firstDayOf(month))}
          </h3>
          <div className="flex items-center">
            {month !== bounds.max && (
              <button
                type="button"
                onClick={() => goToMonth(bounds.max)}
                className="flex h-11 items-center rounded-full px-1 text-xs font-semibold text-emerald-300"
              >
                <span className="rounded-full bg-emerald-400/15 px-3 py-1 hover:bg-emerald-400/25">Hoje</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => goToMonth(addMonths(month, -1))}
              disabled={month <= bounds.min}
              aria-label="Mês anterior"
              className={navButton}
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => goToMonth(addMonths(month, 1))}
              disabled={month >= bounds.max}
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
                className="text-center text-[0.68rem] font-semibold uppercase tracking-wide text-zinc-400"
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
                        aria-label={dayLabel(day, entry, today)}
                        aria-current={day === today ? 'date' : undefined}
                        className={cx(
                          'relative flex aspect-square min-h-11 w-full items-center justify-center rounded-xl text-sm font-bold tabular-nums transition-all duration-150 motion-safe:active:scale-95',
                          DAY_STYLES[status][isSelected ? 'selected' : 'idle'],
                          day === today && 'ring-2 ring-inset ring-zinc-50/85',
                        )}
                      >
                        {Number(day.slice(8))}
                        {entry?.cheatMeal && (
                          <span
                            data-cheat
                            aria-hidden
                            className={cx(
                              'absolute bottom-1.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full',
                              isSelected ? 'bg-zinc-950/70' : 'bg-amber-400',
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
              <span className={cx('shrink-0', item.swatch)} aria-hidden />
              {item.label}
            </li>
          ))}
        </ul>

        <div className="mt-3 rounded-2xl bg-white/4 p-3">
          {summary.recorded > 0 ? (
            <>
              <p className="text-sm text-zinc-300">
                <span className="font-bold text-emerald-300">{summary.dietDays}</span> de{' '}
                {plural(summary.recorded, 'dia registrado', 'dias registrados')} com dieta cumprida
              </p>
              <div className="mt-2">
                <StackedBar
                  label={`${summary.dietDays} com dieta cumprida e ${summary.missedDays} sem cumprir`}
                  segments={[
                    { key: 'diet', value: summary.dietDays, color: HABITS.diet.hex },
                    { key: 'missed', value: summary.missedDays, color: HABITS.cheat.hex },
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
          day={selected}
          entry={entriesByDate.get(selected)}
          today={today}
          onEdit={onEdit}
          onClose={() => {
            setSelected(null);
            pendingFocus.current = true; // o foco volta para o dia
          }}
        />
      )}
    </div>
  );
}
