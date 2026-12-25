import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { dayLabel } from '../lib/calendar.js';
import { cx } from '../lib/cx.js';
import { addDays, formatMonth, parseISODate, startOfWeek, todayISO } from '../lib/dates.js';
import { HABITS, MISSED } from './theme.js';
import WeekGoals from './WeekGoals.jsx';

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const DAY_MS = 24 * 60 * 60 * 1000;

// Último dia da faixa que contém `date`. As faixas são blocos de 7 dias contados a partir de hoje
// (hoje e os 6 anteriores, os 7 antes desses…): nunca mostram dias futuros, e escolher um dia
// visível não muda a faixa debaixo do dedo.
function stripEnd(date, today) {
  const daysAgo = Math.max(0, Math.round((parseISODate(today) - parseISODate(date)) / DAY_MS));
  return addDays(today, -7 * Math.floor(daysAgo / 7));
}

// "Dezembro" no ano corrente; "Dezembro de 2025" nos outros (o ano completo fica no rótulo do botão).
const monthLabel = (day, today) =>
  day.slice(0, 4) === today.slice(0, 4)
    ? parseISODate(day)
        .toLocaleDateString('pt-BR', { month: 'long' })
        .replace(/^./, (c) => c.toUpperCase())
    : formatMonth(day);

const longDate = (day) =>
  parseISODate(day).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

// Marca embaixo do dia: ✓ quando seguiu a dieta, ✕ quando não, anel vazio sem registro.
function DayMark({ entry, selected }) {
  if (!entry) {
    return (
      <span
        aria-hidden
        className={cx('h-3 w-3 rounded-full border-[1.5px]', selected ? 'border-zinc-950/35' : 'border-zinc-600')}
      />
    );
  }
  const Icon = entry.diet ? Check : X;
  return (
    <Icon
      aria-hidden
      size={12}
      strokeWidth={3.5}
      className={cx(selected ? 'text-zinc-950' : entry.diet ? HABITS.diet.text : MISSED.text)}
    />
  );
}

// Faixa com 7 dias para escolher a data do registro, com setas para voltar e avançar 7 dias
// e um botão que abre o seletor de data do sistema.
export default function WeekStrip({ date, today = todayISO(), onChange, entriesByDate }) {
  const end = stripEnd(date, today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(end, i - 6));
  const canGoForward = end < today;
  // A meta semanal continua contando a semana do calendário (domingo a sábado) do dia escolhido.
  const weekStart = startOfWeek(date);
  const calendarWeek = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const inputRef = useRef(null);
  const scrollerRef = useRef(null);
  const focusSelected = useRef(false);

  // Com texto grande a faixa rola na horizontal: mantém o dia escolhido à vista.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const selected = scroller?.querySelector('[aria-pressed="true"]');
    if (!selected || scroller.scrollWidth <= scroller.clientWidth) return;
    scroller.scrollLeft = selected.offsetLeft - (scroller.clientWidth - selected.offsetWidth) / 2;
  }, [date]);

  // "Hoje" some quando o dia escolhido passa a ser hoje: o foco vai para o próprio dia.
  useEffect(() => {
    if (!focusSelected.current) return;
    focusSelected.current = false;
    scrollerRef.current?.querySelector('[aria-pressed="true"]')?.focus();
  }, [date]);

  const goToday = (event) => {
    focusSelected.current = event.currentTarget === document.activeElement;
    onChange(today);
  };

  const openPicker = () => {
    const input = inputRef.current;
    try {
      input.showPicker();
    } catch {
      // Sem showPicker (navegadores antigos): o toque no campo abre o seletor.
      input.focus();
      input.click();
    }
  };

  const goForward = () => {
    if (canGoForward) onChange(addDays(date, 7) > today ? today : addDays(date, 7));
  };

  return (
    <div>
      {/* Os botões têm 44 px de toque e ícones pequenos: a margem negativa tira a sobra de cima. */}
      <div className="-mt-2 mb-1 flex flex-wrap items-center justify-between gap-x-2">
        <button
          type="button"
          onClick={openPicker}
          aria-label={`Escolher data, ${longDate(date)}`}
          className="-ml-2 flex min-h-11 max-w-fit min-w-0 flex-[1_1_7rem] items-center gap-2 rounded-full px-2 text-left text-sm font-semibold text-zinc-200 transition-colors hover:bg-white/6"
        >
          <CalendarDays size={16} className="shrink-0 text-gold-400" aria-hidden />
          <span className="truncate">{monthLabel(date, today)}</span>
          <ChevronDown size={14} strokeWidth={2.6} className="shrink-0 text-zinc-400" aria-hidden />
        </button>
        <input
          ref={inputRef}
          type="date"
          value={date}
          max={today}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          tabIndex={-1}
          aria-hidden
          className="sr-only"
        />
        <div className="-mr-2 ml-auto flex shrink-0 items-center">
          {date !== today && (
            <button
              type="button"
              onClick={goToday}
              className="relative mr-1 h-8 rounded-full bg-gold-400/15 px-3 text-xs font-bold text-gold-300 transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] hover:bg-gold-400/25"
            >
              Hoje
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange(addDays(date, -7))}
            aria-label="Semana anterior"
            className="grid h-11 w-11 place-items-center rounded-full text-zinc-300 transition-colors hover:bg-white/6 hover:text-zinc-100"
          >
            <ChevronLeft size={20} aria-hidden />
          </button>
          <button
            type="button"
            onClick={goForward}
            aria-disabled={!canGoForward}
            aria-label="Próxima semana"
            className="grid h-11 w-11 place-items-center rounded-full text-zinc-300 transition-colors hover:bg-white/6 hover:text-zinc-100 aria-disabled:text-zinc-600 aria-disabled:hover:bg-transparent"
          >
            <ChevronRight size={20} aria-hidden />
          </button>
        </div>
      </div>

      {/* Com texto ampliado, a faixa rola em vez de sobrepor os dias. O respiro interno evita cortar o foco. */}
      <div
        ref={scrollerRef}
        role="group"
        aria-label="Escolher dia"
        className="thin-scrollbar -m-1.5 flex gap-1.5 overflow-x-auto p-1.5"
      >
        {days.map((day) => {
          const entry = entriesByDate.get(day);
          const selected = day === date;
          return (
            <button
              key={day}
              type="button"
              onClick={() => onChange(day)}
              aria-pressed={selected}
              aria-label={dayLabel(day, entry, today)}
              className={cx(
                'flex min-w-fit flex-1 flex-col items-center gap-1 rounded-2xl px-1 py-2 transition-all duration-150 motion-reduce:transition-none',
                selected
                  ? 'bg-linear-to-b from-gold-200 via-gold-400 to-gold-500 text-zinc-950 shadow-lg shadow-gold-500/25'
                  : day === today
                    ? 'bg-white/4 text-gold-300 ring-1 ring-gold-400/40 ring-inset'
                    : 'text-zinc-200 hover:bg-white/6',
              )}
            >
              <span
                aria-hidden
                className={cx('text-[11px] font-bold leading-none', selected ? 'text-zinc-900/80' : 'text-zinc-400')}
              >
                {WEEKDAYS[parseISODate(day).getDay()]}
              </span>
              <span className="text-base font-bold tabular-nums leading-tight">{parseISODate(day).getDate()}</span>
              <span className="grid h-3 place-items-center">
                <DayMark entry={entry} selected={selected} />
              </span>
            </button>
          );
        })}
      </div>

      <WeekGoals days={calendarWeek} entriesByDate={entriesByDate} />
    </div>
  );
}
