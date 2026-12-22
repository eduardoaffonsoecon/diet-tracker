import { HeartPulse } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { describeAutoFill } from '../lib/health.js';

// Etiqueta "Samsung Health" ao lado de um campo preenchido sozinho (some quando a pessoa mexe nele).
// O nome acessível é "Preenchido pelo Samsung Health".
export function HealthTag({ field, className }) {
  return (
    <span
      data-health-tag={field}
      className={cx(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-gold-400/10 px-2 text-[11px] font-bold normal-case tracking-normal text-gold-200 ring-1 ring-inset ring-gold-400/25',
        className,
      )}
    >
      <HeartPulse size={12} strokeWidth={2.5} aria-hidden />
      <span className="sr-only">Preenchido pelo </span>Samsung Health
    </span>
  );
}

// Linha discreta abaixo dos passos: o que foi preenchido sozinho e os números do relógio (o sono
// exato, os exercícios do dia). Sem nada preenchido, só os números, para conferir. Sem dados, nada.
export function HealthNote({ suggestion, filled }) {
  if (!suggestion) return null;
  const details = suggestion.items.map((item) => item.text).join(' · ');
  return (
    <p
      data-health-note={filled.length ? 'filled' : 'info'}
      aria-live="polite"
      className="flex items-start gap-2.5 rounded-2xl border border-white/6 bg-surface/70 px-3.5 py-2.5 text-sm leading-snug"
    >
      <HeartPulse size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-gold-300" aria-hidden />
      {filled.length ? (
        <span className="min-w-0">
          <span className="block font-semibold text-zinc-100">{describeAutoFill(filled)}</span>
          <span className="block text-xs text-zinc-400">{details}</span>
        </span>
      ) : (
        <span className="min-w-0 text-zinc-400">
          <span className="font-semibold text-zinc-300">Samsung Health:</span> {details}
        </span>
      )}
    </p>
  );
}
