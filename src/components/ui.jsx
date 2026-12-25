import { LoaderCircle } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import { boxStyle, useSelectedBox } from './sliding.js';
import { tone } from './theme.js';

// Cartão grafite sobre o fundo preto. `highlight`: cartão de destaque, com um fio dourado fino.
export function Card({ className, highlight = false, children, ...props }) {
  return (
    <section
      className={cx(
        'rounded-3xl border bg-surface p-4 shadow-xl shadow-black/40',
        highlight ? 'card-gold' : 'border-white/6',
        className,
      )}
      {...props}
    >
      {children}
    </section>
  );
}

export function IconBadge({ habit, Icon = habit.Icon, size = 'md' }) {
  return (
    <span
      className={cx(
        'grid shrink-0 place-items-center rounded-2xl',
        habit.badge,
        size === 'sm' ? 'h-8 w-8 rounded-xl' : 'h-11 w-11',
      )}
    >
      <Icon size={size === 'sm' ? 16 : 20} strokeWidth={2.2} aria-hidden />
    </span>
  );
}

// Cabeçalho padrão dos hábitos: ícone, título, resumo e um controle à direita; embaixo, o conteúdo.
export function HabitRow({ habit, title = habit.label, summary, summaryClass, right, children }) {
  return (
    <>
      <div className="flex items-center gap-3">
        <IconBadge habit={habit} />
        <div className="min-w-0 flex-1">
          <h3 className="font-bold leading-tight text-zinc-100">{title}</h3>
          {summary && <p className={cx('truncate text-sm', summaryClass ?? 'text-zinc-400')}>{summary}</p>}
        </div>
        {right}
      </div>
      {children && <div className="mt-4 space-y-3">{children}</div>}
    </>
  );
}

export function HabitCard({ className, ...row }) {
  return (
    <Card className={className}>
      <HabitRow {...row} />
    </Card>
  );
}

// Interruptor. O visual tem 32px de altura; o ::before estende a área de toque para 44px.
// Desligado, o trilho ganha um contorno (contraste não textual); em cores forçadas, contorno e
// botão usam as cores do sistema.
// `disabled`: continua alcançável pelo teclado e pelo leitor de tela (aria-disabled), mas não muda;
// `describedBy` aponta para o texto que explica por quê.
export function Switch({ checked, onChange, label, activeClass = 'bg-gold-400', disabled = false, describedBy }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      aria-describedby={describedBy}
      onClick={disabled ? undefined : () => onChange(!checked)}
      className={cx(
        'relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 motion-reduce:transition-none',
        "before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']",
        'forced-colors:outline-1 forced-colors:outline-offset-0 forced-colors:outline-[CanvasText]',
        checked ? activeClass : 'bg-zinc-700 ring-1 ring-zinc-500 ring-inset',
        disabled && 'opacity-45',
      )}
    >
      <span
        className={cx(
          'absolute left-1 top-1 h-6 w-6 rounded-full bg-knob shadow-md transition-transform duration-200 motion-reduce:transition-none',
          'forced-colors:forced-color-adjust-none',
          checked ? 'translate-x-6 forced-colors:bg-[Highlight]' : 'forced-colors:bg-[CanvasText]',
        )}
      />
    </button>
  );
}

// Botões de escolha única. Tocar de novo na opção marcada desmarca (volta para emptyValue).
// Com texto grande, os botões quebram de linha (min-w-fit) em vez de cortar o rótulo.
// Em telas de 320 px, o respiro e a letra encolhem um pouco: quatro opções com ícone continuam
// dois a dois, em vez de uma, duas e uma.
// `invalid` e `describedBy` ligam o grupo à mensagem de erro exibida ao lado.
export function ChoiceGroup({
  options,
  value,
  onChange,
  emptyValue = '',
  activeClass,
  label,
  size = 'md',
  describedBy,
  invalid,
}) {
  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      data-invalid={invalid || undefined}
      className="flex flex-wrap gap-2"
    >
      {options.map((option) => {
        const selected = value === option.value;
        const Icon = option.Icon;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(selected ? emptyValue : option.value)}
            className={cx(
              'flex min-w-fit flex-1 items-center justify-center gap-2 rounded-2xl px-3 font-semibold transition-all duration-150 active:scale-[0.97] motion-reduce:transition-none max-[359px]:gap-1.5 max-[359px]:px-2',
              size === 'lg' ? 'min-h-14 text-[0.95rem] max-[359px]:text-sm' : 'min-h-11 text-sm',
              selected
                ? cx(option.activeClass ?? activeClass, 'shadow-lg shadow-black/30')
                : 'bg-white/5 text-zinc-300 hover:bg-white/9',
            )}
          >
            {Icon && <Icon size={18} strokeWidth={2.2} aria-hidden />}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// Controle segmentado. Os botões têm 36px de altura visual; o ::before cobre o respiro do
// contêiner e completa a área de toque de 44px. O fundo claro da opção marcada é um indicador só,
// que desliza até a opção tocada (enquanto ele não foi medido, o fundo fica no próprio botão).
export function Segmented({ options, value, onChange, label }) {
  const ref = useRef(null);
  const box = useSelectedBox(ref, '[aria-pressed="true"]', `${value}|${options.length}`);
  const thumb = 'bg-gold-100 shadow-sm shadow-black/40';
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className="relative flex flex-wrap gap-y-2 rounded-2xl bg-white/5 p-1"
    >
      {box && (
        <span
          aria-hidden
          style={boxStyle(box)}
          className={cx(
            thumb,
            'pointer-events-none absolute left-0 top-0 rounded-xl transition-[translate,width] duration-250 ease-out motion-reduce:transition-none',
          )}
        />
      )}
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cx(
              'relative min-h-9 flex-1 rounded-xl px-1 py-2 text-sm font-semibold transition-all duration-150 motion-reduce:transition-none',
              "before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
              selected ? cx('text-zinc-950', !box && thumb) : 'text-zinc-400 hover:text-zinc-200',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Spinner({ size = 18, className }) {
  return <LoaderCircle size={size} className={cx('animate-spin', className)} aria-hidden />;
}

export function EmptyState({
  Icon,
  title,
  text,
  action,
  iconClass = 'bg-gold-400/10 text-gold-300 ring-1 ring-inset ring-gold-400/15',
}) {
  return (
    <Card className="flex flex-col items-center px-6 py-10 text-center">
      <span className={cx('mb-4 grid h-16 w-16 place-items-center rounded-3xl', iconClass)}>
        <Icon size={30} strokeWidth={1.8} aria-hidden />
      </span>
      <h3 className="text-lg font-bold text-zinc-100">{title}</h3>
      <p className="mt-1 max-w-[16rem] text-sm text-zinc-400">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

// Título da tela. O h2 recebe o foco ao trocar de aba (App.jsx), por isso tabIndex={-1} e
// data-page-title; o foco por script não mostra contorno.
export function PageTitle({ title, subtitle, right }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2
          tabIndex={-1}
          data-page-title
          className="text-2xl font-extrabold tracking-tight text-zinc-50 outline-hidden"
        >
          {title}
        </h2>
        {subtitle && <p className="text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
// Logo depois de salvar, o formulário é montado de novo (data-settling, App.jsx): os anéis que já
// estavam na tela não se desenham outra vez.
const settling = () => typeof document !== 'undefined' && document.querySelector('[data-settling]') !== null;

// Anéis concêntricos de progresso (0 a 1), do mais externo para o mais interno, cada um com
// um degradê (ring.gradient = [claro, escuro]; sem ele, a cor sólida ring.color).
// Entram desenhando a partir de zero; com "reduzir movimento", já aparecem completos e nada anima.
// O conteúdo (children) fica no centro. É decorativo: os valores precisam estar no texto ao lado.
export function ActivityRings({ rings, size = 156, stroke = 10, gap = 3, className, children }) {
  const center = size / 2;
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [drawn, setDrawn] = useState(() => prefersReducedMotion() || settling());

  useEffect(() => {
    if (drawn) return;
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, [drawn]);

  return (
    <div className={cx('@container relative shrink-0', className)} style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          {rings.map((ring, i) =>
            ring.gradient ? (
              <linearGradient key={ring.key ?? i} id={`${id}-ring-${i}`} x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor={tone(ring.gradient[0])} />
                <stop offset="100%" stopColor={tone(ring.gradient[1])} />
              </linearGradient>
            ) : null,
          )}
        </defs>
        {rings.map((ring, i) => {
          const radius = center - stroke / 2 - i * (stroke + gap);
          const circumference = 2 * Math.PI * radius;
          const value = drawn ? Math.min(Math.max(ring.value, 0), 1) : 0;
          return (
            <g key={ring.key ?? i}>
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={ring.color}
                strokeOpacity={0.16}
                strokeWidth={stroke}
              />
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={ring.gradient ? `url(#${id}-ring-${i})` : ring.color}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - value)}
                className="transition-[stroke-dashoffset,opacity] duration-[350ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
                opacity={value > 0 ? 1 : 0}
              />
            </g>
          );
        })}
      </svg>
      {/* Com o texto muito ampliado, o conteúdo central não cabe no miolo: some (o valor está no texto ao lado). */}
      {children && (
        <div className="absolute inset-0 hidden place-items-center text-center @[7.5rem]:grid">{children}</div>
      )}
    </div>
  );
}

// Barra horizontal dividida em segmentos proporcionais, que cresce da esquerda ao entrar na tela.
export function StackedBar({ segments, label }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  return (
    <div className="h-3 w-full overflow-hidden rounded-full bg-white/6" role="img" aria-label={label}>
      {total > 0 && (
        <div className="flex h-full origin-left motion-safe:animate-grow-x">
          {segments.map((s) =>
            s.value > 0 ? (
              <div
                key={s.key}
                className="h-full transition-[width] duration-300 motion-reduce:transition-none"
                style={{ width: `${(s.value / total) * 100}%`, backgroundColor: tone(s.color) }}
              />
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
