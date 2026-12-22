import { CircleAlert } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { cx } from '../lib/cx.js';
import { formatDayMonth } from '../lib/dates.js';
import {
  WEIGHT_MAX,
  WEIGHT_MIN,
  dayNumber,
  formatWeight,
  formatWeightChange,
  parseWeightInput,
  sanitizeWeightInput,
  weightError,
} from '../lib/weight.js';
import { fieldClass, labelClass } from './field-styles.js';

const daysAgo = (days) => (days === 1 ? 'ontem' : `há ${days} dias`);

// Texto ao lado do campo de peso: variação em relação à última pesagem ou uma referência.
// No dia de pesagem (`featured`) o campo vazio lembra quando foi a última, em vez de "Opcional".
function weightHint(kg, lastWeight, { featured, date }) {
  if (kg !== null && lastWeight) {
    return {
      main: `${formatWeightChange(kg - lastWeight.weight)} kg`,
      sub: `em relação a ${formatDayMonth(lastWeight.date)}`,
    };
  }
  if (kg !== null) return { main: 'Primeira pesagem', sub: 'sem registro anterior' };
  if (featured) {
    return lastWeight
      ? {
          main: 'Última pesagem',
          sub: `${formatDayMonth(lastWeight.date)} · ${daysAgo(dayNumber(date) - dayNumber(lastWeight.date))}`,
        }
      : { main: 'Primeira pesagem', sub: 'use vírgula ou ponto' };
  }
  if (lastWeight) return { main: 'Opcional', sub: `última pesagem em ${formatDayMonth(lastWeight.date)}` };
  return { main: 'Opcional', sub: 'use vírgula ou ponto' };
}

// Campo de peso (kg) do formulário, com a dica ao lado. O texto do campo chega em `weight` e as
// alterações saem por onChange({ weight }).
// `featured`: versão em destaque do dia de pesagem (campo maior; o título do cartão já diz "Peso",
// então o rótulo fica só para leitores de tela). `focusOnMount`: o campo acabou de ser aberto por
// um toque ("Registrar peso hoje") e recebe o foco. `tag`: etiqueta de origem do valor (Samsung Health).
export default function WeightField({
  weight,
  lastWeight,
  date,
  onChange,
  featured = false,
  focusOnMount = false,
  tag,
}) {
  const id = useId();
  const inputRef = useRef(null);
  const error = weightError(weight);
  const kg = error ? null : parseWeightInput(weight);
  const hint = weightHint(kg, lastWeight, { featured, date });

  useEffect(() => {
    if (focusOnMount) inputRef.current?.focus();
    // Só ao aparecer: depois disso o foco é de quem usa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <label htmlFor={`${id}-weight`} className={featured ? 'sr-only' : labelClass}>
        Peso (kg)
        {tag && !featured && <span className="ml-2 align-middle">{tag}</span>}
      </label>
      {/* No cartão de destaque o rótulo é só para leitores de tela: a etiqueta vai acima do campo. */}
      {tag && featured && <div className="mb-2">{tag}</div>}
      {/* Com texto ampliado, a dica desce para baixo do campo em vez de espremê-lo. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className={cx('relative w-full min-w-0', featured ? 'max-w-48' : 'max-w-44')}>
          <input
            ref={inputRef}
            id={`${id}-weight`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={weight}
            onChange={(e) => onChange({ weight: sanitizeWeightInput(e.target.value) })}
            placeholder={lastWeight ? `último: ${formatWeight(lastWeight.weight)} kg` : 'Ex.: 82,4'}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-weight-hint`}
            className={cx(
              fieldClass(error),
              'font-semibold tabular-nums placeholder:text-base placeholder:font-normal',
              featured ? 'h-14 text-2xl font-extrabold tracking-tight' : 'text-lg',
              weight && 'pr-11',
            )}
          />
          {weight && (
            <span
              className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-zinc-400"
              aria-hidden
            >
              kg
            </span>
          )}
        </div>
        <p id={`${id}-weight-hint`} className="min-w-28 flex-1 text-xs leading-snug">
          {error ? (
            <span className="flex items-start gap-1.5 font-semibold text-rose-300">
              <CircleAlert size={14} className="mt-px shrink-0" aria-hidden />
              Entre {WEIGHT_MIN} e {WEIGHT_MAX} kg
            </span>
          ) : (
            <>
              <span className="block font-semibold tabular-nums text-zinc-200">{hint.main}</span>{' '}
              <span className="block text-zinc-400">{hint.sub}</span>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
