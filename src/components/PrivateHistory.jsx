import { ArrowLeft, Undo2, X } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/cx.js';
import { tap } from '../lib/haptics.js';
import { privateLog } from '../lib/private-log.js';
import {
  MONTH_SHORT,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  countInYear,
  daysInMonth,
  formatAverage,
  formatDay,
  formatDayList,
  formatSpan,
  isoDate,
  monthText,
  selectableYears,
  shiftDays,
  topWeekdaysText,
  weekdayOf,
  weekdayText,
  yearHistory,
  yearOverYearText,
} from '../lib/private-stats.js';
import { CountBars, Fact, LockNote, MarkBadge, MonthBars, PrivateIcon, YearSwitcher } from './private-ui.jsx';
import { PRIVATE_TONE } from './private-theme.js';
import { Card } from './ui.jsx';
import { usePrivateLog, usePrivatePrefs } from './use-private-log.js';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
// Tempo do aviso com "Desfazer" (o mesmo dos avisos do app).
const UNDO_MS = 9000;

const yearOf = (date) => Number(date.slice(0, 4));
const monthOf = (date) => Number(date.slice(5, 7));
const dayOf = (date) => Number(date.slice(8, 10));
const days = (n) => (n === 1 ? 'dia' : 'dias');
const weeks = (n) => (n === 1 ? 'semana' : 'semanas');
const shortDay = (date) => `${dayOf(date)} ${MONTH_SHORT[monthOf(date) - 1]} ${yearOf(date)}`;
const yearText = (year, count) =>
  `${year}: ${count === 0 ? 'nenhum dia marcado' : `${count} ${count === 1 ? 'dia marcado' : 'dias marcados'}`}`;

function SectionTitle({ children, hint }) {
  return (
    <div className="mb-3">
      <h3 className="font-bold leading-tight text-zinc-100">{children}</h3>
      {hint && <p className="mt-0.5 text-xs leading-snug text-zinc-400">{hint}</p>}
    </div>
  );
}

// O ano inteiro numa grade: os meses nas colunas, os dias nas linhas (de 1 a 31).
// Cada dia é um botão (aria-pressed) que marca ou desmarca; os dias marcados levam o ícone do
// registro (não só a cor), hoje tem um contorno dourado e os dias futuros ficam apagados e não
// respondem. Pelo teclado, só um dia entra na ordem do Tab; as setas percorrem os demais:
// ↑ e ↓ mudam de dia, ← e → vão para o mesmo dia do mês vizinho, Home e End, para o começo e o
// fim do mês. O texto equivalente está na lista "Por mês", logo abaixo.
function YearGrid({ history, today, has, active, icon, hintId, onToggle, onMove }) {
  const { year } = history;
  const lastDay = year === yearOf(today) ? today : isoDate(year, 12, 31);

  const onKeyDown = (event) => {
    const date = event.target.dataset?.date;
    if (!date) return;
    const month = monthOf(date);
    const day = dayOf(date);
    let next;
    if (event.key === 'ArrowUp') next = shiftDays(date, -1);
    else if (event.key === 'ArrowDown') next = shiftDays(date, 1);
    else if (event.key === 'ArrowLeft' && month > 1) {
      next = isoDate(year, month - 1, Math.min(day, daysInMonth(year, month - 1)));
    } else if (event.key === 'ArrowRight' && month < 12) {
      next = isoDate(year, month + 1, Math.min(day, daysInMonth(year, month + 1)));
    } else if (event.key === 'Home') next = isoDate(year, month, 1);
    else if (event.key === 'End') next = isoDate(year, month, daysInMonth(year, month));
    else if (!event.key.startsWith('Arrow')) return;
    event.preventDefault(); // as setas não rolam a página enquanto o foco está na grade
    if (!next || yearOf(next) !== year) return;
    onMove(next > lastDay ? lastDay : next);
  };

  return (
    <div className="thin-scrollbar -mx-1 overflow-x-auto px-1 pb-1">
      <div
        role="group"
        aria-label={`Dias de ${year}`}
        aria-describedby={hintId}
        data-year-grid
        onKeyDown={onKeyDown}
        className="grid min-w-[18.75rem] grid-cols-12 gap-px"
      >
        {history.months.map((month) => (
          <div
            key={month.month}
            role="group"
            aria-label={monthText(month)}
            data-month={month.month}
            className="flex min-w-0 flex-col gap-px"
          >
            <span
              aria-hidden
              className={cx(
                'pb-1 text-center text-[11px] uppercase leading-4',
                month.state === 'current' ? 'font-extrabold text-zinc-50' : 'font-bold text-zinc-400',
              )}
            >
              {month.short.slice(0, 1)}
            </span>
            {Array.from({ length: daysInMonth(year, month.month) }, (_, index) => {
              const date = isoDate(year, month.month, index + 1);
              const marked = has(date);
              const future = date > today;
              const isToday = date === today;
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  data-today={isToday || undefined}
                  aria-pressed={marked}
                  aria-disabled={(future && !marked) || undefined}
                  aria-label={cx(
                    `${index + 1} de ${month.name}, ${WEEKDAY_NAMES[weekdayOf(date)]}`,
                    isToday && '(hoje)',
                    future && '(dia futuro)',
                  )}
                  tabIndex={date === active ? 0 : -1}
                  onClick={(event) => {
                    // Dia futuro: não marca, e o clique não sobe (o <main> vibraria à toa).
                    if (future && !marked) event.stopPropagation();
                    else onToggle(date);
                  }}
                  className={cx(
                    'relative grid h-[26px] min-w-6 place-items-center rounded-md text-[10px] font-semibold leading-none tabular-nums transition-colors focus-visible:z-10 motion-reduce:transition-none',
                    marked
                      ? PRIVATE_TONE.solid
                      : future
                        ? 'cursor-default text-zinc-600'
                        : 'bg-white/5 text-zinc-400 hover:bg-white/10 active:bg-white/15',
                    marked && future && 'opacity-50',
                    isToday && 'ring-2 ring-inset ring-gold-300',
                  )}
                >
                  {marked ? <PrivateIcon icon={icon} filled size={12} strokeWidth={2.4} /> : index + 1}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// Legenda da grade: o que significa cada tipo de célula.
function GridLegend({ icon }) {
  const swatch = 'grid h-4 w-4 place-items-center rounded-[5px]';
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
      <li className="flex items-center gap-1.5">
        <span aria-hidden className={cx(swatch, PRIVATE_TONE.solid)}>
          <PrivateIcon icon={icon} filled size={9} strokeWidth={2.6} />
        </span>
        marcado
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className={cx(swatch, 'bg-white/5 ring-2 ring-inset ring-gold-300')} />
        hoje
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className={cx(swatch, 'border border-dashed border-white/15')} />
        dia futuro
      </li>
    </ul>
  );
}

// Meses do ano, um por linha: quantos dias e quais.
function MonthList({ months }) {
  return (
    <ul data-month-list className="mt-4 divide-y divide-white/6">
      {months
        .filter((month) => month.state !== 'future')
        .map((month) => (
          <li key={month.month} data-month={month.month} className="py-2 first:pt-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold capitalize text-zinc-100">{month.name}</span>
              <span
                className={cx('text-sm tabular-nums', month.count > 0 ? 'font-bold text-zinc-100' : 'text-zinc-400')}
              >
                {month.count === 0 ? 'nenhum dia' : `${month.count} ${days(month.count)}`}
              </span>
            </div>
            {month.count > 0 && (
              <p className="mt-0.5 text-xs leading-snug text-zinc-400">
                {month.count === 1 ? 'Dia' : 'Dias'} {formatDayList(month.dates)}
              </p>
            )}
          </li>
        ))}
    </ul>
  );
}

// De quando a quando valem as médias, por extenso.
function averagePeriod(history) {
  if (history.sinceFirst) {
    const until = history.isCurrentYear ? 'até hoje' : 'até o fim do ano';
    return `Médias desde o primeiro dia marcado (${formatDay(history.from)}) ${until}.`;
  }
  return history.isCurrentYear ? 'Médias de 1º de janeiro até hoje.' : 'Médias do ano inteiro.';
}

function Rhythm({ history }) {
  const { rhythm, streaks, gaps } = history;
  const perWeek = formatAverage(rhythm.perWeek);
  const perMonth = formatAverage(rhythm.perMonth);
  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        <Fact name="per-week" label="Média por semana" value={perWeek} unit={perWeek === '1' ? 'dia' : 'dias'} />
        <Fact name="per-month" label="Média por mês" value={perMonth} unit={perMonth === '1' ? 'dia' : 'dias'} />
        <Fact
          name="week-streak"
          label="Maior sequência"
          value={streaks.longest ? streaks.longest.weeks : '—'}
          unit={streaks.longest ? (streaks.longest.weeks === 1 ? 'semana' : 'semanas seguidas') : null}
          hint={streaks.longest ? formatSpan(streaks.longest.from, streaks.longest.to) : null}
        />
        <Fact
          name="longest-gap"
          label="Maior intervalo"
          value={gaps.longest ? gaps.longest.days : '—'}
          unit={gaps.longest ? days(gaps.longest.days) : null}
          hint={gaps.longest ? formatSpan(gaps.longest.from, gaps.longest.to) : 'entre dois dias marcados'}
        />
        {history.isCurrentYear && (
          <>
            <Fact
              name="current-streak"
              label="Sequência atual"
              value={streaks.current ? streaks.current.weeks : 0}
              unit={weeks(streaks.current ? streaks.current.weeks : 0)}
              hint={
                streaks.current
                  ? `desde a semana de ${formatDay(streaks.current.from)}`
                  : 'nenhuma semana seguida em curso'
              }
            />
            <Fact
              name="current-gap"
              label="Intervalo atual"
              value={gaps.current ? gaps.current.days : '—'}
              unit={gaps.current ? days(gaps.current.days) : null}
              hint={
                gaps.current
                  ? gaps.current.days === 0
                    ? 'marcado hoje'
                    : `desde ${formatDay(gaps.current.since)}`
                  : null
              }
            />
          </>
        )}
      </dl>
      <p className="mt-3 text-xs leading-snug text-zinc-400">
        {averagePeriod(history)} As semanas vão de domingo a sábado; o intervalo é a distância em dias entre dois dias
        marcados.
      </p>
    </>
  );
}

// Tela "Histórico privado": o registro privado de um ano inteiro, calculado neste aparelho.
// Abre por cima do app como um diálogo de tela cheia (o resto da página fica inerte, o foco fica
// preso aqui dentro, Esc fecha e o foco volta para o botão que abriu).
// Tocar num dia da grade marca ou desmarca, com "Desfazer"; nunca em dias futuros.
// Nada daqui entra no resumo compartilhado: ver lib/private-log.js.
export default function PrivateHistory({ today, initialYear, onClose }) {
  const titleId = useId();
  const gridHintId = useId();
  const panelRef = useRef(null);
  const undoSeq = useRef(0);
  const { label, icon } = usePrivatePrefs();
  const log = usePrivateLog();
  const thisYear = yearOf(today);
  const [year, setYear] = useState(initialYear ?? thisYear);
  const [focusDate, setFocusDate] = useState(null);
  const [undo, setUndo] = useState(null);
  const [undoPaused, setUndoPaused] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  // Todos os anos com dados, até o atual, e mais um para trás (para marcar dias antigos).
  // O ano aberto continua na lista mesmo se o último dia dele for desmarcado.
  const years = useMemo(() => {
    const first = Math.min(selectableYears(log.dates, today, 1)[0], year);
    return Array.from({ length: thisYear - first + 1 }, (_, index) => first + index);
  }, [log.dates, today, year, thisYear]);
  const history = useMemo(() => yearHistory(log.dates, year, today), [log.dates, year, today]);

  const onKeyDown = useEffectEvent((event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    // Só o que entra na ordem do Tab (na grade do ano, um dia só).
    const focusable = [...panelRef.current.querySelectorAll(FOCUSABLE)].filter((element) => element.tabIndex >= 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !panelRef.current.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  // Mesmo comportamento dos outros diálogos do app (ConfirmDialog, PrintReport).
  useEffect(() => {
    const previous = document.activeElement;
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    panelRef.current.querySelector('[data-autofocus]').focus();
    const handleKeyDown = (event) => onKeyDown(event);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      root?.removeAttribute('inert');
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  // O aviso com "Desfazer" some sozinho; o tempo para enquanto o ponteiro ou o foco estão nele.
  useEffect(() => {
    if (!undo || undoPaused) return undefined;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo, undoPaused]);

  const focusCell = (date) => panelRef.current?.querySelector(`[data-date="${date}"]`)?.focus();

  const toggle = (date) => {
    const was = log.has(date);
    if (date > today && !was) return; // dia futuro: nunca marca (só desfaz uma marca que veio de fora)
    const now = privateLog.set(date, !was, { today });
    if (now === was) return;
    // A vibração fica por conta do <main> (lib/haptics.js): o clique num botão aria-pressed sobe
    // pela árvore do React até ele, mesmo com o diálogo desenhado fora, no <body>.
    setFocusDate(date);
    const text = `${formatDay(date)} ${now ? 'marcado' : 'desmarcado'}`;
    undoSeq.current += 1;
    setUndo({ id: undoSeq.current, date, was, text });
    setUndoPaused(false);
    setAnnouncement(`${text}. Desfazer disponível.`);
  };

  const closeUndo = (announce) => {
    const { date } = undo;
    setUndo(null);
    setUndoPaused(false);
    if (announce) setAnnouncement(announce);
    focusCell(date);
  };

  const undoLast = () => {
    privateLog.set(undo.date, undo.was, { today });
    tap(); // "Desfazer" não é um botão de alternar: o <main> não vibra por ele
    closeUndo(`Desfeito: ${formatDay(undo.date)} ${undo.was ? 'marcado' : 'desmarcado'}.`);
  };

  const changeYear = (next) => {
    setYear(next);
    setFocusDate(null);
    setUndo(null);
    setAnnouncement(
      yearText(
        next,
        countInYear(
          log.dates.filter((date) => date <= today),
          next,
        ),
      ),
    );
  };

  // O dia que entra na ordem do Tab: o último em que se mexeu; senão hoje, ou o último do ano.
  const fallbackDate = year === thisYear ? today : (history.last ?? isoDate(year, 12, 31));
  const active = focusDate && yearOf(focusDate) === year ? focusDate : fallbackDate;
  const moveFocus = (date) => {
    setFocusDate(date);
    focusCell(date);
  };

  const comparison = history.yearOverYear;
  const topWeekdays = topWeekdaysText(history.weekdays);
  const { allTime } = history;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-private-history
      className="fixed inset-0 z-50 scroll-pb-28 scroll-pt-20 overflow-y-auto overscroll-contain bg-ink print:hidden"
    >
      <div className="sticky top-0 z-10 border-b border-white/8 bg-ink/90 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="mx-auto flex min-h-16 max-w-md items-center gap-1 px-2 py-2">
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            aria-label="Voltar"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-200 transition-colors hover:bg-white/6 motion-reduce:transition-none"
          >
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-lg font-extrabold leading-tight tracking-tight text-zinc-50">
              Histórico privado
            </h2>
            <p className="truncate text-xs text-zinc-400">{label}</p>
          </div>
          <YearSwitcher years={years} year={year} onChange={changeYear} showYear />
        </div>
      </div>

      <div className="mx-auto max-w-md space-y-3 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 motion-safe:animate-fade-up">
        <Card highlight data-history-summary>
          <div className="flex items-center gap-3">
            <MarkBadge icon={icon} filled={history.count > 0} />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-zinc-300 [overflow-wrap:anywhere]">
                {label} em {year}
              </h3>
              <p data-year-total className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-4xl font-extrabold leading-none tracking-tight tabular-nums text-zinc-50">
                  {history.count}
                </span>
                <span className="text-base font-bold text-gold-200/70">
                  {history.count === 1 ? 'dia marcado' : 'dias marcados'}
                </span>
              </p>
            </div>
          </div>
          <LockNote className="mt-3">Calculado neste aparelho. Fica fora do resumo compartilhado.</LockNote>
        </Card>

        <Card data-history-section="grid" className="px-3">
          <SectionTitle hint="Toque em um dia para marcar ou desmarcar.">Ano inteiro</SectionTitle>
          <p id={gridHintId} className="sr-only">
            Meses nas colunas e dias nas linhas. Use as setas para percorrer os dias e Enter ou espaço para marcar ou
            desmarcar. A lista de dias de cada mês está em Por mês.
          </p>
          <YearGrid
            history={history}
            today={today}
            has={log.has}
            active={active}
            icon={icon}
            hintId={gridHintId}
            onToggle={toggle}
            onMove={moveFocus}
          />
          <GridLegend icon={icon} />
        </Card>

        {history.count === 0 ? (
          <Card data-history-section="empty">
            <p className="text-sm leading-relaxed text-zinc-300">
              Nenhum dia marcado em {year}. Para marcar, toque nos dias da grade acima.
            </p>
          </Card>
        ) : (
          <>
            <Card data-history-section="months">
              <SectionTitle>Por mês</SectionTitle>
              <MonthBars overview={history} />
              <MonthList months={history.months} />
            </Card>

            <Card data-history-section="weekdays">
              <SectionTitle hint={topWeekdays ? `Mais comum: ${topWeekdays}.` : null}>Por dia da semana</SectionTitle>
              <CountBars
                data-weekday-bars
                label={`Dias marcados por dia da semana em ${year}`}
                columns="grid-cols-7"
                max={Math.max(...history.weekdays)}
                items={history.weekdays.map((count, weekday) => ({
                  key: weekday,
                  short: WEEKDAY_SHORT[weekday],
                  spoken: weekdayText(weekday, count),
                  count,
                }))}
              />
            </Card>

            {history.rhythm && (
              <Card data-history-section="rhythm">
                <SectionTitle>Ritmo</SectionTitle>
                <Rhythm history={history} />
              </Card>
            )}
          </>
        )}

        {comparison && (
          <Card data-history-section="year-over-year">
            <SectionTitle
              hint={comparison.fullYear ? 'O ano inteiro contra o anterior.' : 'O mesmo período dos dois anos.'}
            >
              Ano a ano
            </SectionTitle>
            <p data-year-over-year className="mb-3 text-sm font-semibold leading-snug text-zinc-100">
              {yearOverYearText(comparison)}.
            </p>
            <dl className="grid grid-cols-2 gap-2">
              <Fact
                name="this-year"
                label={String(comparison.year)}
                value={comparison.current}
                unit={days(comparison.current)}
                hint={formatSpan(comparison.from, comparison.to)}
              />
              <Fact
                name="previous-year"
                label={String(comparison.previousYear)}
                value={comparison.previous}
                unit={days(comparison.previous)}
                hint={formatSpan(comparison.previousFrom, comparison.previousTo)}
              />
            </dl>
          </Card>
        )}

        {allTime.total > 0 && (
          <Card data-history-section="all-time">
            <SectionTitle>Desde o início</SectionTitle>
            <dl className="grid grid-cols-2 gap-2">
              <Fact
                name="total"
                label="Total"
                value={allTime.total}
                unit={allTime.total === 1 ? 'dia marcado' : 'dias marcados'}
                hint={`em ${allTime.years.length} ${allTime.years.length === 1 ? 'ano' : 'anos'}`}
              />
              <Fact
                name="first"
                label="Primeiro dia marcado"
                value={shortDay(allTime.first)}
                hint={`${formatDay(allTime.first, true)}, ${WEEKDAY_NAMES[weekdayOf(allTime.first)]}`}
              />
            </dl>
          </Card>
        )}
      </div>

      {undo && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <div
            key={undo.id}
            data-private-undo
            onPointerEnter={() => setUndoPaused(true)}
            onPointerLeave={() => setUndoPaused(false)}
            onFocus={() => setUndoPaused(true)}
            onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setUndoPaused(false)}
            className="pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-2xl border border-white/10 bg-surface-raised/95 py-1.5 pl-3.5 pr-1 text-sm font-semibold text-zinc-100 shadow-2xl shadow-black/70 backdrop-blur-xl motion-safe:animate-toast-in"
          >
            <p className="min-w-0 flex-1 text-balance leading-snug">{undo.text}</p>
            <span className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={undoLast}
                className="flex h-11 items-center gap-1.5 rounded-xl px-2.5 font-bold text-zinc-50 transition-colors hover:bg-white/8 active:bg-white/12"
              >
                <Undo2 size={16} strokeWidth={2.4} aria-hidden />
                Desfazer
              </button>
              <button
                type="button"
                onClick={() => closeUndo()}
                aria-label="Fechar aviso"
                className="grid h-11 w-11 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/8 hover:text-zinc-100"
              >
                <X size={18} strokeWidth={2.4} aria-hidden />
              </button>
            </span>
          </div>
        </div>
      )}

      {/* Sempre montada: quem anuncia o que mudou é esta região, não o aviso que aparece e some. */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>,
    document.body,
  );
}
