import { useId } from 'react';
import { cx } from '../lib/cx.js';

// Marca do app em tamanho grande: a folha dourada sobre preto do ícone (public/favicon.svg), com
// um halo dourado. Usada nas telas de login e de bloqueio; o cabeçalho do app tem a versão pequena
// (App.jsx).
export default function AppMark({ className }) {
  const gradientId = `mark-gold-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <span
      className={cx(
        'relative grid shrink-0 place-items-center rounded-3xl bg-[#0a0a0a] shadow-[0_0_60px_-12px] shadow-gold-400/55 ring-1 ring-inset ring-gold-400/30',
        className,
      )}
    >
      <svg viewBox="0 0 512 512" className="h-full w-full" aria-hidden focusable="false">
        <defs>
          <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="112" y1="400" x2="380" y2="140">
            <stop offset="0" stopColor="#a87b0f" />
            <stop offset="0.5" stopColor="#d4a017" />
            <stop offset="1" stopColor="#f7d774" />
          </linearGradient>
        </defs>
        <g transform="translate(10 -14)">
          <path d="M140 372C140 228 236 140 380 140C380 284 292 372 140 372Z" fill={`url(#${gradientId})`} />
          <path d="M170 342L300 212" stroke="#0a0a0a" strokeWidth="20" strokeLinecap="round" />
          <path d="M140 372L112 400" stroke={`url(#${gradientId})`} strokeWidth="26" strokeLinecap="round" />
        </g>
      </svg>
    </span>
  );
}
