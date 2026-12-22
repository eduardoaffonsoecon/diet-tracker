import { CalendarDays, CircleAlert, Target, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import { addDays, formatDayMonthLong, formatDayMonthYear, formatFull } from '../lib/dates.js';
import {
  WEIGHT_MAX,
  WEIGHT_MIN,
  formatWeight,
  parseWeightInput,
  sanitizeWeightInput,
  weightError,
  weightToInput,
} from '../lib/weight.js';
import { GOAL_FAST_SHARE, formatPace, hasWeightGoal, projectWeightGoal } from '../lib/weight-goal.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { fieldClass, labelClass } from './field-styles.js';
import { GOLD_ICON } from './settings-ui.jsx';

const kg = (value) => `${formatWeight(value)} kg`;

// Diferença entre o peso desejado e o atual, em palavras.
function describeGap(target, latest) {
  const gap = Math.round((target - latest.weight) * 10) / 10;
  if (gap === 0) return `É o seu peso atual (${kg(latest.weight)}).`;
  return `${kg(Math.abs(gap))} a ${gap < 0 ? 'menos' : 'mais'} que o peso atual (${kg(latest.weight)}).`;
}

// Folha para definir, editar ou remover a meta de peso: o peso desejado e, se a pessoa quiser, a
// data. Monte só enquanto estiver aberta (o estado dos campos nasce da meta atual).
//
// `goal`: a meta dos ajustes; `points`: as pesagens (para o ponto de partida e o ritmo preciso);
// onSave(meta | null): null remove a meta. O ponto de partida é a pesagem mais recente no
// momento em que a meta é criada; ao editar, ele só muda se a pessoa pedir para recomeçar.
export default function GoalSheet({ goal, points, today, onSave, onClose }) {
  const id = useId();
  const editing = hasWeightGoal(goal);
  const latest = points.at(-1) ?? null;
  const [target, setTarget] = useState(() => weightToInput(goal.target));
  const [date, setDate] = useState(goal.date ?? '');
  const [restart, setRestart] = useState(false);
  const dateRef = useRef(null);
  // O seletor de data é o do sistema; o texto do botão é do app (sempre "14 de março de 2027").
  const openPicker = () => {
    const input = dateRef.current;
    try {
      input.showPicker();
    } catch {
      // Sem showPicker (navegadores antigos): o toque no campo abre o seletor.
      input.focus();
      input.click();
    }
  };

  const targetError = weightError(target);
  const targetKg = targetError ? null : parseWeightInput(target);
  const dateError = date && date <= today ? 'Escolha uma data depois de hoje.' : null;
  const keepStart = editing && !restart;
  const start = keepStart
    ? { weight: goal.startWeight, date: goal.startDate }
    : { weight: latest?.weight ?? null, date: latest?.date ?? null };
  const canRestart =
    editing && latest !== null && (goal.startWeight !== latest.weight || goal.startDate !== latest.date);

  const next =
    targetKg === null
      ? null
      : { target: targetKg, date: date || null, startWeight: start.weight, startDate: start.date };
  const changed =
    next !== null &&
    (!editing || next.target !== goal.target || next.date !== goal.date || next.startWeight !== goal.startWeight);
  // O ritmo que a data pede, a partir do peso atual (a mesma conta do cartão do relatório).
  const deadline = next && !dateError && next.date ? projectWeightGoal({ points, goal: next, today }).deadline : null;
  const needed = deadline?.requiredPerWeek ?? null;
  const canSave = changed && !dateError;

  return (
    <ConfirmDialog
      open
      Icon={Target}
      iconClass={GOLD_ICON}
      title={editing ? 'Meta de peso' : 'Definir meta de peso'}
      description="O peso que você quer alcançar e, se quiser, até quando."
      confirmLabel="Salvar meta"
      confirmDisabled={!canSave}
      onConfirm={() => onSave(next)}
      onCancel={onClose}
    >
      <div className="space-y-4" data-goal-sheet>
        <div>
          <label htmlFor={`${id}-target`} className={labelClass}>
            Peso desejado (kg)
          </label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="relative w-full max-w-44 min-w-0">
              <input
                id={`${id}-target`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                data-autofocus={editing ? undefined : true}
                value={target}
                onChange={(event) => setTarget(sanitizeWeightInput(event.target.value))}
                // Enter no campo salva, como o botão (quando há o que salvar).
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || !canSave) return;
                  event.preventDefault();
                  onSave(next);
                }}
                enterKeyHint="done"
                placeholder="Ex.: 78,0"
                aria-invalid={targetError ? true : undefined}
                aria-describedby={`${id}-target-hint`}
                className={cx(
                  fieldClass(targetError),
                  'h-14 text-2xl font-extrabold tracking-tight tabular-nums placeholder:text-base placeholder:font-normal placeholder:tracking-normal',
                  target && 'pr-11',
                )}
              />
              {target && (
                <span
                  className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-zinc-400"
                  aria-hidden
                >
                  kg
                </span>
              )}
            </div>
            <p id={`${id}-target-hint`} className="min-w-28 flex-1 text-xs leading-snug text-zinc-400">
              {targetError ? (
                <span className="flex items-start gap-1.5 font-semibold text-rose-300">
                  <CircleAlert size={14} className="mt-px shrink-0" aria-hidden />
                  Entre {WEIGHT_MIN} e {WEIGHT_MAX} kg
                </span>
              ) : targetKg !== null && latest ? (
                describeGap(targetKg, latest)
              ) : latest ? (
                `Peso atual: ${kg(latest.weight)}.`
              ) : (
                'Use vírgula ou ponto.'
              )}
            </p>
          </div>
        </div>

        <div>
          <p id={`${id}-date-label`} className={labelClass}>
            Data desejada (opcional)
          </p>
          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={openPicker}
              aria-labelledby={`${id}-date-label ${id}-date-value`}
              aria-describedby={`${id}-date-hint`}
              className={cx(fieldClass(dateError), 'flex h-12 min-w-0 flex-1 items-center gap-2.5 py-0 text-left')}
            >
              <CalendarDays size={18} className="shrink-0 text-gold-400" aria-hidden />
              <span id={`${id}-date-value`} className={cx('truncate', date ? 'font-semibold' : 'text-zinc-400')}>
                {date ? formatDayMonthLong(date, today) : 'Escolher data'}
              </span>
            </button>
            <input
              ref={dateRef}
              type="date"
              value={date}
              min={addDays(today, 1)}
              onChange={(event) => setDate(event.target.value)}
              tabIndex={-1}
              aria-hidden
              data-goal-date
              className="sr-only bottom-0 left-4"
            />
            {date && (
              <button
                type="button"
                onClick={() => setDate('')}
                className="btn-secondary h-12 shrink-0 rounded-2xl px-4 text-sm font-semibold transition-colors"
              >
                Sem data
              </button>
            )}
          </div>
          <p id={`${id}-date-hint`} className="mt-2 text-xs leading-snug text-zinc-400">
            {dateError ? (
              <span className="flex items-start gap-1.5 font-semibold text-rose-300">
                <CircleAlert size={14} className="mt-px shrink-0" aria-hidden />
                {dateError}
              </span>
            ) : needed !== null ? (
              <>
                Para chegar até {formatDayMonthYear(next.date, today)}:{' '}
                <strong className="font-semibold text-zinc-200">{formatPace(needed)}</strong>.
                {deadline.fast && (
                  <span className="mt-1 block text-orange-200">
                    Isso passa de 1% do peso por semana ({kg(GOAL_FAST_SHARE * latest.weight)}), o que costuma ser
                    difícil de manter. Uma data mais distante deixa o caminho mais leve.
                  </span>
                )}
              </>
            ) : (
              'Sem data, o app mostra só a previsão pelo seu ritmo.'
            )}
          </p>
        </div>

        {(start.weight !== null || canRestart) && (
          <div className="rounded-2xl bg-white/4 px-3.5 py-3 text-xs leading-snug text-zinc-400">
            {start.weight !== null && (
              <p>
                Ponto de partida:{' '}
                <strong className="font-semibold text-zinc-200">
                  {kg(start.weight)}
                  {start.date && ` em ${formatFull(start.date)}`}
                </strong>
                . O progresso é contado a partir daí.
              </p>
            )}
            {canRestart && (
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-zinc-200">
                <input
                  type="checkbox"
                  checked={restart}
                  onChange={(event) => setRestart(event.target.checked)}
                  className="h-5 w-5 shrink-0 accent-gold-400"
                />
                Recomeçar do peso atual ({kg(latest.weight)})
              </label>
            )}
          </div>
        )}

        {editing && (
          <button
            type="button"
            onClick={() => onSave(null)}
            className="flex h-11 items-center gap-2 rounded-xl px-1 text-sm font-semibold text-rose-300 underline decoration-rose-300/30 underline-offset-4 transition-colors hover:text-rose-200 hover:decoration-rose-200"
          >
            <Trash2 size={16} strokeWidth={2.2} aria-hidden />
            Remover meta
          </button>
        )}
      </div>
    </ConfirmDialog>
  );
}
