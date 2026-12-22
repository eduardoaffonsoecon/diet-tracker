import { cx } from '../lib/cx.js';

// Campos de texto do formulário (peso e anotação).

// Borda e anel de foco dourados; rosa quando o valor é inválido (só uma cor por vez, para o CSS não brigar).
export const fieldClass = (invalid) =>
  cx(
    'w-full rounded-2xl border bg-white/5 px-4 py-3 text-base text-zinc-100 transition-colors placeholder:text-zinc-400 focus:ring-2 focus:outline-hidden',
    invalid
      ? 'border-rose-400/70 focus:border-rose-400 focus:ring-rose-400/25'
      : 'border-white/6 focus:border-gold-400/70 focus:ring-gold-400/20',
  );

export const labelClass = 'mb-2 block text-[11px] font-bold uppercase tracking-widest text-zinc-400';
