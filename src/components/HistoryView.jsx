import { Check, Footprints, NotebookPen, Trash2, X } from 'lucide-react';
import { spokenRange } from '../lib/calendar.js';
import { SLEEP_OPTIONS, STUDY_OPTIONS } from '../lib/constants.js';
import { cx } from '../lib/cx.js';
import { formatMonth, parseISODate, relativeDayLabel, todayISO } from '../lib/dates.js';
import { exerciseName, hasExercise } from '../lib/entries.js';
import { formatSteps, stepsOf } from '../lib/steps.js';
import { formatWeight, hasWeight } from '../lib/weight.js';
import EntryNote from './EntryNote.jsx';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BODY, BUTTON, EXERCISE_ICONS, HABITS, MISSED, SLEEP_TONES } from './theme.js';
import { EmptyState } from './ui.jsx';

const labelOf = (options, value) => options.find((o) => o.value === value)?.label ?? value;

// Etiqueta de um hábito. O texto quebra linha em vez de ser cortado (texto ampliado a 200%);
// com pouco espaço (min-w-28, em rem), as etiquetas descem para baixo da data.
// `spoken` é o que o leitor de tela lê no lugar do texto visível ("sono menos de 6h" em vez de "< 6 h").
function Chip({ className, Icon, spoken, children }) {
  return (
    <span
      className={cx(
        'inline-flex max-w-full items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold leading-4',
        className,
      )}
    >
      {Icon && <Icon size={13} strokeWidth={2.4} className="shrink-0" aria-hidden />}
      {spoken === undefined ? (
        <span className="min-w-0 break-words">{children}</span>
      ) : (
        <>
          <span className="min-w-0 break-words" aria-hidden>
            {children}
          </span>
          <span className="sr-only">{spoken}</span>
        </>
      )}
    </span>
  );
}

// Etiquetas do registro, na ordem da tela, com o texto falado de cada uma.
// `steps`: passos do dia (Samsung Health), ou null; meta batida, etiqueta cheia com ✓.
function chipsOf(entry, steps, stepGoal) {
  const chips = [];
  if (steps !== null) {
    const reached = steps >= stepGoal;
    chips.push({
      key: 'steps',
      className: reached ? HABITS.exercise.badge : 'bg-white/6 text-sky-300',
      Icon: reached ? Check : Footprints,
      text: `${formatSteps(steps)} passos`,
      spoken: `${formatSteps(steps)} passos${reached ? ', meta de passos atingida' : ''}`,
    });
  }
  if (hasExercise(entry)) {
    chips.push({
      key: 'exercise',
      className: HABITS.exercise.badge,
      Icon: EXERCISE_ICONS[entry.exercise] ?? HABITS.exercise.Icon,
      text: `${entry.exerciseMinutes} min`,
      spoken: `${exerciseName(entry)} ${entry.exerciseMinutes} min`,
    });
  }
  if (entry.sleepCategory) {
    chips.push({
      key: 'sleep',
      className: cx('bg-white/6', SLEEP_TONES[entry.sleepCategory]?.text),
      Icon: HABITS.sleep.Icon,
      text: labelOf(SLEEP_OPTIONS, entry.sleepCategory),
      spoken: `sono ${spokenRange(entry.sleepCategory)}`,
    });
  }
  if (entry.studied) {
    chips.push({
      key: 'study',
      className: HABITS.study.badge,
      Icon: HABITS.study.Icon,
      text: entry.studyHours ? labelOf(STUDY_OPTIONS, entry.studyHours) : 'Estudou',
      spoken: entry.studyHours ? `estudo ${spokenRange(entry.studyHours)}` : 'estudou',
    });
  }
  if (entry.cheatMeal) {
    chips.push({
      key: 'cheat',
      className: HABITS.cheat.badge,
      Icon: HABITS.cheat.Icon,
      text: entry.cheatMealDesc || 'Refeição livre',
      spoken: entry.cheatMealDesc ? `refeição livre: ${entry.cheatMealDesc}` : 'refeição livre',
    });
  }
  if (hasWeight(entry)) {
    chips.push({
      key: 'weight',
      className: BODY.badge,
      Icon: BODY.Icon,
      text: `${formatWeight(entry.weight)} kg`,
      spoken: `peso ${formatWeight(entry.weight)} kg`,
    });
  }
  return chips;
}

function EntryRow({ entry, today, onEdit, onDelete }) {
  const { steps } = useSteps();
  const { stepGoal } = useSettings();
  const date = parseISODate(entry.date);
  const relative = relativeDayLabel(entry.date, today);
  const month = date.toLocaleDateString('pt-BR', { month: 'long' });
  const chips = chipsOf(entry, stepsOf(steps, entry.date), stepGoal);

  return (
    <li className="@container flex flex-wrap items-center rounded-3xl border border-white/6 bg-surface transition-colors hover:border-gold-400/15 hover:bg-surface-raised">
      {/* Sem aria-label: o nome do botão vem do conteúdo (a data visível e as etiquetas, faladas
          por extenso), precedido do verbo. Ex.: "Editar registro de Ontem 19 de dezembro: Dieta cumprida, …" */}
      <button
        type="button"
        onClick={() => onEdit(entry.date)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-3 self-stretch rounded-3xl p-3 text-left"
      >
        <span className="sr-only">Editar registro de </span>
        <span
          className={cx(
            'flex w-14 shrink-0 flex-col items-center justify-center rounded-2xl py-2',
            entry.diet ? 'bg-gold-400/10 ring-1 ring-inset ring-gold-400/15' : 'bg-rose-400/10',
          )}
        >
          <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-400">
            {relative ?? date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
          </span>
          <span className={cx('text-xl font-extrabold tabular-nums', entry.diet ? HABITS.diet.light : MISSED.light)}>
            {date.getDate()}
          </span>
          <span className="sr-only">de {month}:</span>
        </span>
        <span className="flex min-w-28 flex-1 flex-wrap gap-1">
          <Chip className={entry.diet ? HABITS.diet.badge : MISSED.badge} Icon={entry.diet ? Check : X}>
            Dieta{' '}
            <span className="sr-only">
              {entry.diet ? 'cumprida' : 'não cumprida'}
              {chips.length > 0 && ','}
            </span>
          </Chip>
          {chips.map((chip, i) => (
            <Chip
              key={chip.key}
              className={chip.className}
              Icon={chip.Icon}
              spoken={i < chips.length - 1 ? `${chip.spoken},` : chip.spoken}
            >
              {chip.text}
            </Chip>
          ))}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onDelete(entry)}
        aria-label={`Excluir registro de ${date.toLocaleDateString('pt-BR')}`}
        className="mr-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
      >
        <Trash2 size={17} aria-hidden />
      </button>

      {entry.note && <EntryNote note={entry.note} className="mx-3 mb-3 basis-full @[17rem]:ml-20" />}
    </li>
  );
}

// Lista de registros da aba Histórico (o título e o seletor Lista | Calendário ficam em HistoryTab).
export default function HistoryView({ entries, today = todayISO(), onEdit, onDelete, onStart }) {
  if (entries.length === 0) {
    return (
      <EmptyState
        Icon={NotebookPen}
        title="Nenhum registro ainda"
        text="Registre seu primeiro dia para começar a acompanhar seus hábitos."
        action={
          <button type="button" onClick={onStart} className={cx(BUTTON.primary, 'rounded-2xl px-5 py-3 font-bold')}>
            Registrar hoje
          </button>
        }
      />
    );
  }

  // Mais recentes primeiro, agrupados por mês.
  const months = [];
  for (const entry of [...entries].reverse()) {
    const key = entry.date.slice(0, 7);
    let month = months[months.length - 1];
    if (month?.key !== key) {
      month = { key, label: formatMonth(entry.date), entries: [] };
      months.push(month);
    }
    month.entries.push(entry);
  }

  return (
    <div className="space-y-6">
      {months.map((month) => (
        <section key={month.key}>
          <h3 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-widest text-zinc-400">{month.label}</h3>
          <ul className="space-y-2">
            {month.entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} today={today} onEdit={onEdit} onDelete={onDelete} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
