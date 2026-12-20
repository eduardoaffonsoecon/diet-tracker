import { Minus, Plus } from 'lucide-react';
import { cx } from '../lib/cx.js';

// Botões de 40px; o ::before cobre o respiro do contêiner e completa a área de toque de 44px.
const stepButton =
  "relative grid h-10 w-10 place-items-center rounded-xl text-zinc-200 transition duration-150 before:absolute before:-inset-0.5 before:content-[''] hover:bg-white/8 active:scale-95 aria-disabled:cursor-default aria-disabled:text-zinc-600 aria-disabled:hover:bg-transparent aria-disabled:active:scale-100 motion-reduce:transition-none";

// Seletor numérico com − e +. O valor é anunciado a cada mudança (aria-live).
// `label` dá nome aos botões ("Diminuir …"/"Aumentar …"); `format` muda o texto exibido.
// `step`: de quanto em quanto o valor anda; um valor fora da grade vai para o múltiplo mais
// próximo na direção do toque (8.200 → 8.500 ou 8.000). `valueClass`: largura do valor.
// Nos limites, os botões ficam com aria-disabled (e não disabled) para não perder o foco do teclado.
export default function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  format = String,
  accentClass,
  step: size = 1,
  valueClass = 'w-8',
}) {
  const step = (delta) => {
    const snapped = delta > 0 ? Math.floor(value / size) * size + size : Math.ceil(value / size) * size - size;
    const next = Math.min(max, Math.max(min, snapped));
    if (next !== value) onChange(next);
  };
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center rounded-2xl bg-white/5 p-0.5">
      <button
        type="button"
        onClick={() => step(-1)}
        aria-disabled={value <= min}
        aria-label={`Diminuir ${label.toLowerCase()}`}
        className={stepButton}
      >
        <Minus size={18} strokeWidth={2.4} aria-hidden />
      </button>
      <output
        aria-live="polite"
        className={cx(valueClass, 'text-center text-lg font-extrabold tabular-nums', accentClass ?? 'text-zinc-50')}
      >
        {format(value)}
      </output>
      <button
        type="button"
        onClick={() => step(1)}
        aria-disabled={value >= max}
        aria-label={`Aumentar ${label.toLowerCase()}`}
        className={stepButton}
      >
        <Plus size={18} strokeWidth={2.4} aria-hidden />
      </button>
    </div>
  );
}
