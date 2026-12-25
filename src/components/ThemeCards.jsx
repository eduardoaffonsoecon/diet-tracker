import { Check } from 'lucide-react';
import { useId } from 'react';
import { cx } from '../lib/cx.js';

const OPTIONS = [
  { value: 'dark', label: 'Escuro' },
  { value: 'light', label: 'Claro' },
  { value: 'auto', label: 'Automático' },
];

// As cores de cada miniatura são fixas de propósito (não passam por tone()): o retrato do tema
// escuro continua escuro com o app no claro, e o contrário. São as de theme.css e light.css.
const LOOKS = {
  dark: { page: '#000000', card: '#141415', edge: '#2a2a2c', text: '#f4f4f5', gold: '#e1b446', glow: '#3a2c0c' },
  light: { page: '#f8f6f1', card: '#ffffff', edge: '#e4dfd2', text: '#1c1c1f', gold: '#c9992f', glow: '#f3e3b4' },
};

// O Registrar em miniatura: a marca, a faixa da semana, o anel do dia e o botão dourado.
function Screen({ look }) {
  return (
    <g>
      <rect width="80" height="96" fill={look.page} />
      <circle cx="40" cy="-6" r="34" fill={look.glow} opacity="0.55" />
      <rect x="8" y="8" width="11" height="11" rx="3.5" fill={look.gold} />
      <rect x="23" y="11.5" width="20" height="4" rx="2" fill={look.text} opacity="0.9" />
      <rect x="8" y="26" width="64" height="18" rx="6" fill={look.card} stroke={look.edge} />
      {[16, 28, 40, 52].map((x) => (
        <circle key={x} cx={x} cy="35" r="2.2" fill={look.text} opacity="0.3" />
      ))}
      <rect x="59" y="29.5" width="9" height="11" rx="3.5" fill={look.gold} />
      <circle cx="19" cy="60" r="7.5" fill="none" stroke={look.text} strokeOpacity="0.14" strokeWidth="3.2" />
      <path d="M19 52.5a7.5 7.5 0 1 1-7.5 7.5" fill="none" stroke={look.gold} strokeWidth="3.2" strokeLinecap="round" />
      <rect x="33" y="54.5" width="30" height="4.5" rx="2.25" fill={look.text} opacity="0.9" />
      <rect x="33" y="62.5" width="20" height="3.5" rx="1.75" fill={look.text} opacity="0.35" />
      <rect x="8" y="76" width="64" height="12" rx="6" fill={look.gold} />
    </g>
  );
}

// Miniatura de um tema. O automático mostra os dois, divididos na diagonal.
function Thumb({ mode }) {
  const clip = useId();
  return (
    <svg viewBox="0 0 80 96" className="block h-auto w-full" aria-hidden focusable="false">
      <Screen look={LOOKS[mode === 'light' ? 'light' : 'dark']} />
      {mode === 'auto' && (
        <>
          <clipPath id={clip}>
            <path d="M80 0V96H0Z" />
          </clipPath>
          <g clipPath={`url(#${clip})`}>
            <Screen look={LOOKS.light} />
          </g>
        </>
      )}
    </svg>
  );
}

// Escolha do tema (Ajustes → Aparência): três cartões, cada um com o retrato do tema. Tocar em um
// escolhe na hora; o marcado ganha a moldura dourada e o visto.
// `value`: 'dark', 'light' ou 'auto'. `onChange(mode)`.
export default function ThemeCards({ value, onChange }) {
  return (
    <div role="group" aria-label="Tema" className="grid grid-cols-3 gap-2" data-theme-cards>
      {OPTIONS.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cx(
              'flex min-w-0 flex-col items-center gap-1.5 rounded-2xl p-1.5 pb-2 transition-colors motion-reduce:transition-none',
              selected ? 'bg-gold-400/12' : 'bg-white/4 hover:bg-white/8',
            )}
          >
            <span
              className={cx(
                'relative block w-full overflow-hidden rounded-xl border-2 transition-colors motion-reduce:transition-none',
                selected ? 'border-gold-400' : 'border-white/10',
              )}
            >
              <Thumb mode={option.value} />
              {selected && (
                <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-gold-400 text-zinc-950 shadow-sm shadow-black/40 motion-safe:animate-pop">
                  <Check size={13} strokeWidth={3} aria-hidden />
                </span>
              )}
            </span>
            <span
              className={cx(
                'max-w-full text-[13px] font-semibold leading-tight wrap-break-word max-[359px]:text-xs',
                selected ? 'text-gold-300' : 'text-zinc-300',
              )}
            >
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
