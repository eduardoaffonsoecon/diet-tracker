import { CircleAlert } from 'lucide-react';
import { useId } from 'react';
import { cx } from '../lib/cx.js';
import { formatDayMonth } from '../lib/dates.js';
import {
  NOTE_MAX_LENGTH,
  WEIGHT_MAX,
  WEIGHT_MIN,
  formatWeight,
  formatWeightChange,
  parseWeightInput,
  sanitizeWeightInput,
  weightError,
} from '../lib/weight.js';
import { BODY } from './theme.js';
import { HabitCard } from './ui.jsx';

// Borda e anel de foco mudam de cor quando o valor é inválido (só uma cor por vez, para o CSS não brigar).
const fieldClass = (invalid) =>
  cx(
    'w-full rounded-2xl border bg-white/5 px-4 py-3 text-base text-zinc-100 transition-colors placeholder:text-zinc-500 focus:ring-2 focus:outline-hidden',
    invalid
      ? 'border-amber-400/70 focus:border-amber-400 focus:ring-amber-400/25'
      : 'border-white/6 focus:border-fuchsia-400/70 focus:ring-fuchsia-400/20',
  );

const labelClass = 'mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-500';

// Texto ao lado do campo de peso: variação em relação à última pesagem ou uma referência.
function weightHint(kg, lastWeight) {
  if (kg !== null && lastWeight) {
    return {
      main: `${formatWeightChange(kg - lastWeight.weight)} kg`,
      sub: `em relação a ${formatDayMonth(lastWeight.date)}`,
    };
  }
  if (kg !== null) return { main: 'Primeira pesagem', sub: 'registrada no app' };
  if (lastWeight) return { main: 'Opcional', sub: `última pesagem em ${formatDayMonth(lastWeight.date)}` };
  return { main: 'Opcional', sub: 'use vírgula ou ponto' };
}

// Cartão "Corpo e notas" do formulário: peso (kg) e anotação do dia, ambos opcionais.
// Recebe os textos dos campos e devolve as alterações por onChange({ weight }) ou onChange({ note }).
export default function BodyNotesCard({ weight, note, lastWeight, onChange }) {
  const id = useId();
  const error = weightError(weight);
  const kg = error ? null : parseWeightInput(weight);
  const hint = weightHint(kg, lastWeight);
  const remaining = NOTE_MAX_LENGTH - note.length;
  const summary = [kg !== null && `${formatWeight(kg)} kg`, note.trim() && 'com anotação'].filter(Boolean).join(' · ');

  return (
    <HabitCard
      habit={BODY}
      title={BODY.label}
      summary={summary || 'Peso e anotação do dia'}
      summaryClass={summary ? 'text-fuchsia-300' : undefined}
    >
      <div>
        <label htmlFor={`${id}-weight`} className={labelClass}>
          Peso (kg)
        </label>
        <div className="flex items-center gap-3">
          <div className="relative w-44 shrink-0">
            <input
              id={`${id}-weight`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              value={weight}
              onChange={(e) => onChange({ weight: sanitizeWeightInput(e.target.value) })}
              placeholder={lastWeight ? `último: ${formatWeight(lastWeight.weight)} kg` : 'Ex.: 82,4'}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-weight-hint`}
              className={cx(
                fieldClass(error),
                'text-lg font-semibold tabular-nums placeholder:text-base placeholder:font-normal',
                weight && 'pr-11',
              )}
            />
            {weight && (
              <span
                className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-zinc-500"
                aria-hidden
              >
                kg
              </span>
            )}
          </div>
          <p id={`${id}-weight-hint`} className="min-w-0 flex-1 text-xs leading-snug">
            {error ? (
              <span className="flex items-start gap-1.5 font-medium text-amber-300">
                <CircleAlert size={14} className="mt-px shrink-0" aria-hidden />
                Use um valor entre {WEIGHT_MIN} e {WEIGHT_MAX} kg
              </span>
            ) : (
              <>
                <span className="block font-semibold tabular-nums text-zinc-200">{hint.main}</span>{' '}
                <span className="block text-zinc-500">{hint.sub}</span>
              </>
            )}
          </p>
        </div>
      </div>

      <div>
        <label htmlFor={`${id}-note`} className={labelClass}>
          Anotação do dia
        </label>
        <textarea
          id={`${id}-note`}
          rows={3}
          maxLength={NOTE_MAX_LENGTH}
          value={note}
          onChange={(e) => onChange({ note: e.target.value })}
          placeholder="Como foi o dia? Algo que vale lembrar…"
          aria-describedby={`${id}-note-count`}
          className={cx(fieldClass(false), 'block resize-none leading-relaxed')}
        />
        <p
          id={`${id}-note-count`}
          className={cx(
            'mt-1.5 px-1 text-right text-xs tabular-nums',
            remaining <= 20 ? 'font-semibold text-amber-300' : 'text-zinc-500',
          )}
        >
          <span aria-hidden>
            {note.length}/{NOTE_MAX_LENGTH}
          </span>
          <span className="sr-only">
            {note.length} de {NOTE_MAX_LENGTH} caracteres
          </span>
        </p>
      </div>
    </HabitCard>
  );
}
