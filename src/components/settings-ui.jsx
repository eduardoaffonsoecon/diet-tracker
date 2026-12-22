import { useId } from 'react';
import { cx } from '../lib/cx.js';

// Peças das listas da tela de Ajustes (SettingsView e WalkSettings).

export const rowClass = 'flex min-h-16 w-full items-center gap-2.5 px-3.5 py-3 text-left';
// Ícones das linhas que não são de um hábito: grafite com o desenho em dourado.
export const GOLD_ICON = 'bg-white/6 text-gold-300 ring-1 ring-inset ring-gold-400/15';
export const pressableRow = `${rowClass} transition-colors hover:bg-white/4 active:bg-white/6 focus-visible:outline-offset-[-2px] motion-reduce:transition-none`;

// `titleProps`: atributos a mais para o título (ex.: tabIndex, para ele receber o foco).
export function Section({ title, children, titleProps }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3
        id={id}
        {...titleProps}
        className={cx('mb-2 px-1 text-[11px] font-bold uppercase tracking-widest text-zinc-400', titleProps?.className)}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

export function RowIcon({ Icon, className }) {
  return (
    <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', className)}>
      <Icon size={19} strokeWidth={2.2} aria-hidden />
    </span>
  );
}

export function RowText({ title, hint, id, hintId }) {
  return (
    <span className="min-w-0 flex-1">
      <span id={id} className="block font-semibold leading-tight text-zinc-100">
        {title}
      </span>
      {hint && (
        <span id={hintId} className="mt-0.5 block text-xs leading-snug text-zinc-400">
          {hint}
        </span>
      )}
    </span>
  );
}
