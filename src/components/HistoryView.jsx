import { Check, Footprints, NotebookPen, Plus, Timer, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { spokenRange } from '../lib/calendar.js';
import { SLEEP_OPTIONS, STUDY_OPTIONS } from '../lib/constants.js';
import { cx } from '../lib/cx.js';
import { formatMonth, parseISODate, relativeDayLabel, todayISO } from '../lib/dates.js';
import { exerciseName, hasExercise } from '../lib/entries.js';
import { dayHabitItems } from '../lib/habits.js';
import { formatMealCount } from '../lib/meals.js';
import { formatSteps, stepsOf } from '../lib/steps.js';
import { formatWeight, hasWeight } from '../lib/weight.js';
import EntryNote from './EntryNote.jsx';
import { HABIT_TONE, habitIcon } from './habits/habit-icons.js';
import { useMeals } from './meals/meal-store.js';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BODY, BUTTON, EXERCISE_ICONS, HABITS, MISSED, SLEEP_TONES } from './theme.js';
import { EmptyState } from './ui.jsx';

const labelOf = (options, value) => options.find((o) => o.value === value)?.label ?? value;

// Um item do dia: só o ícone leva a cor do hábito; o texto é neutro, para a lista não virar um
// mosaico de cores. O texto quebra linha em vez de ser cortado (texto ampliado a 200%).
// `spoken` é o que o leitor de tela lê no lugar do texto visível ("sono menos de 6h" em vez de "< 6 h").
function Item({ iconClass, Icon, spoken, children }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-[13px] font-medium leading-5 text-zinc-200">
      <Icon size={14} strokeWidth={2.3} className={cx('shrink-0', iconClass)} aria-hidden />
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

// Itens do registro, na ordem da tela, com o texto falado de cada um.
// `steps`: passos do dia (Samsung Health), ou null; meta batida, com ✓ depois do número.
// `habits`: os hábitos personalizados dos ajustes; entram os que o dia tem (lib/habits.js).
// `meals`: quantas fotos o diário de refeições tem naquele dia (ficam só neste aparelho).
function itemsOf(entry, steps, stepGoal, habits, meals = 0) {
  const items = [];
  if (steps !== null) {
    const reached = steps >= stepGoal;
    items.push({
      key: 'steps',
      iconClass: HABITS.exercise.text,
      Icon: Footprints,
      text: reached ? (
        <>
          {formatSteps(steps)}
          <Check size={13} strokeWidth={2.8} className="mb-0.5 ml-0.5 inline text-sky-400" />
        </>
      ) : (
        formatSteps(steps)
      ),
      spoken: `${formatSteps(steps)} passos${reached ? ', meta de passos atingida' : ''}`,
    });
  }
  if (hasExercise(entry)) {
    items.push({
      key: 'exercise',
      iconClass: HABITS.exercise.text,
      // A caminhada usa pegadas no resto do app; aqui elas já são os passos, logo ao lado.
      Icon: entry.exercise === 'Caminhada' ? Timer : (EXERCISE_ICONS[entry.exercise] ?? HABITS.exercise.Icon),
      text: `${entry.exerciseMinutes} min`,
      spoken: `${exerciseName(entry)} ${entry.exerciseMinutes} min`,
    });
  }
  if (entry.sleepCategory) {
    items.push({
      key: 'sleep',
      iconClass: SLEEP_TONES[entry.sleepCategory]?.text,
      Icon: HABITS.sleep.Icon,
      text: labelOf(SLEEP_OPTIONS, entry.sleepCategory),
      spoken: `sono ${spokenRange(entry.sleepCategory)}`,
    });
  }
  if (entry.studied) {
    items.push({
      key: 'study',
      iconClass: HABITS.study.text,
      Icon: HABITS.study.Icon,
      text: entry.studyHours ? labelOf(STUDY_OPTIONS, entry.studyHours) : 'Estudou',
      spoken: entry.studyHours ? `estudo ${spokenRange(entry.studyHours)}` : 'estudou',
    });
  }
  if (entry.cheatMeal) {
    items.push({
      key: 'cheat',
      iconClass: HABITS.cheat.text,
      Icon: HABITS.cheat.Icon,
      text: entry.cheatMealDesc || 'Refeição livre',
      spoken: entry.cheatMealDesc ? `refeição livre: ${entry.cheatMealDesc}` : 'refeição livre',
    });
  }
  for (const habit of dayHabitItems(habits, entry)) {
    items.push({
      key: `habit-${habit.id}`,
      iconClass: HABIT_TONE.icon,
      Icon: habitIcon(habit.icon),
      text: habit.reached ? (
        <>
          {habit.text}
          <Check size={13} strokeWidth={2.8} className="mb-0.5 ml-0.5 inline text-gold-300" />
        </>
      ) : (
        habit.text
      ),
      spoken: habit.spoken,
    });
  }
  if (hasWeight(entry)) {
    items.push({
      key: 'weight',
      iconClass: BODY.text,
      Icon: BODY.Icon,
      text: `${formatWeight(entry.weight)} kg`,
      spoken: `peso ${formatWeight(entry.weight)} kg`,
    });
  }
  if (meals > 0) {
    items.push({
      key: 'meals',
      iconClass: 'text-zinc-400',
      Icon: UtensilsCrossed,
      text: formatMealCount(meals),
      spoken: `${meals} ${meals === 1 ? 'foto de refeição' : 'fotos de refeições'}`,
    });
  }
  return items;
}

function EntryRow({ entry, today, onEdit, onDelete, editing }) {
  const { steps } = useSteps();
  const { stepGoal, habits } = useSettings();
  const date = parseISODate(entry.date);
  const relative = relativeDayLabel(entry.date, today);
  const month = date.toLocaleDateString('pt-BR', { month: 'long' });
  const mealCount = useMeals().byDate.get(entry.date)?.length ?? 0;
  const items = itemsOf(entry, stepsOf(steps, entry.date), stepGoal, habits, mealCount);

  return (
    <li className="@container flex flex-wrap items-center transition-colors hover:bg-white/3">
      {/* Sem aria-label: o nome do botão vem do conteúdo (a data visível e os itens, falados
          por extenso), precedido do verbo. Ex.: "Editar registro de Ontem 19 de dezembro: Dieta cumprida, …" */}
      <button
        type="button"
        onClick={() => onEdit(entry.date)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-3 self-stretch px-3.5 py-3 text-left focus-visible:-outline-offset-2"
      >
        <span className="sr-only">Editar registro de </span>
        <span
          className={cx(
            'flex w-13 shrink-0 flex-col items-center justify-center rounded-2xl py-1.5',
            entry.diet ? 'bg-gold-400/10' : 'bg-rose-400/10',
          )}
        >
          <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-400">
            {relative ?? date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
          </span>
          <span
            className={cx(
              'text-lg font-extrabold leading-6 tabular-nums',
              entry.diet ? HABITS.diet.light : MISSED.light,
            )}
          >
            {date.getDate()}
          </span>
          <span className="sr-only">de {month}:</span>
        </span>
        <span className="flex min-w-28 flex-1 flex-wrap gap-x-3.5 gap-y-1">
          <Item iconClass={entry.diet ? HABITS.diet.text : MISSED.text} Icon={entry.diet ? Check : X}>
            Dieta{' '}
            <span className="sr-only">
              {entry.diet ? 'cumprida' : 'não cumprida'}
              {items.length > 0 && ','}
            </span>
          </Item>
          {items.map((item, i) => (
            <Item
              key={item.key}
              iconClass={item.iconClass}
              Icon={item.Icon}
              spoken={i < items.length - 1 ? `${item.spoken},` : item.spoken}
            >
              {item.text}
            </Item>
          ))}
        </span>
      </button>

      {editing && (
        <button
          type="button"
          onClick={() => onDelete(entry)}
          aria-label={`Excluir registro de ${date.toLocaleDateString('pt-BR')}`}
          className="mr-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-rose-500/10 text-rose-400 transition-colors hover:bg-rose-500/20 motion-safe:animate-fade-up"
        >
          <Trash2 size={17} aria-hidden />
        </button>
      )}

      {entry.note && <EntryNote note={entry.note} className="mx-3.5 mb-3 basis-full @[17rem]:ml-20 @[17rem]:-mt-1" />}
    </li>
  );
}

// Lista de registros da aba Histórico (o título, o seletor Lista | Calendário e o "Editar", que mostra
// as lixeiras, ficam em HistoryTab).
export default function HistoryView({ entries, today = todayISO(), onEdit, onDelete, onStart, editing = false }) {
  if (entries.length === 0) {
    return (
      <EmptyState
        Icon={NotebookPen}
        title="Nenhum registro ainda"
        text="Registre seu primeiro dia para começar a acompanhar seus hábitos."
        action={
          <button
            type="button"
            onClick={onStart}
            className={cx(BUTTON.primary, 'flex h-12 items-center justify-center gap-2 rounded-2xl px-6 font-bold')}
          >
            <Plus size={18} strokeWidth={2.6} aria-hidden /> Registrar hoje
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
          <ul className="divide-y divide-white/6 overflow-hidden rounded-3xl border border-white/6 bg-surface">
            {month.entries.map((entry) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                today={today}
                onEdit={onEdit}
                onDelete={onDelete}
                editing={editing}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
