import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { PRIVATE_ICONS, PRIVATE_LABEL_MAX } from '../lib/private-prefs.js';
import { monthText } from '../lib/private-stats.js';
import { PRIVATE_ICON_SET, PRIVATE_TONE } from './private-theme.js';
import { tone } from './theme.js';

// Peças visuais do registro privado, usadas no Registrar, no relatório, no histórico e em Ajustes.

const BAR_FILL = {
  backgroundImage: `linear-gradient(to top, ${tone(PRIVATE_TONE.gradient[1])}, ${tone(PRIVATE_TONE.gradient[0])})`,
};

// O desenho do ícone escolhido para o registro (a estrela, se a chave não existir).
// `filled`: preenchido, para o que está marcado (a forma muda, não só a cor).
export function PrivateIcon({ icon, filled = false, ...props }) {
  const { Icon } = PRIVATE_ICON_SET[icon] ?? PRIVATE_ICON_SET.star;
  return <Icon fill={filled ? 'currentColor' : 'none'} aria-hidden {...props} />;
}

// O ícone do registro num selo; preenchido quando há algo marcado.
export function MarkBadge({ icon, filled = true, size = 'md', className }) {
  return (
    <span
      className={cx(
        'grid shrink-0 place-items-center',
        size === 'sm' ? 'h-8 w-8 rounded-xl' : 'h-11 w-11 rounded-2xl',
        filled ? cx(PRIVATE_TONE.badge, 'ring-1 ring-inset ring-pearl-300/25') : 'bg-white/5 text-zinc-400',
        className,
      )}
    >
      <PrivateIcon icon={icon} filled={filled} size={size === 'sm' ? 16 : 20} strokeWidth={2.2} fillOpacity={0.9} />
    </span>
  );
}

// "Só neste aparelho", com o cadeado.
export function LockNote({ children, className }) {
  return (
    <p className={cx('flex items-start gap-1.5 text-xs leading-snug text-zinc-400', className)}>
      <Lock size={12} strokeWidth={2.6} className="mt-0.5 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

// Campo de texto do nome do registro (até 20 caracteres).
export function LabelInput({ className, ...props }) {
  return (
    <input
      type="text"
      maxLength={PRIVATE_LABEL_MAX}
      autoComplete="off"
      autoCapitalize="sentences"
      spellCheck={false}
      enterKeyHint="done"
      className={cx(
        'h-12 w-full rounded-2xl border border-white/8 bg-white/5 px-4 text-base text-zinc-100 placeholder:text-zinc-400 focus:border-pearl-300 focus:outline-hidden',
        className,
      )}
      {...props}
    />
  );
}

// Escolha do ícone do registro: um botão por ícone (44 px), com o nome lido pelos leitores de tela.
export function IconPicker({ value, onChange, label = 'Ícone', className }) {
  return (
    <div role="group" aria-label={label} className={cx('flex flex-wrap gap-2', className)}>
      {PRIVATE_ICONS.map((key) => {
        const { Icon, name } = PRIVATE_ICON_SET[key];
        const selected = key === value;
        return (
          <button
            key={key}
            type="button"
            aria-label={name}
            aria-pressed={selected}
            onClick={() => onChange(key)}
            className={cx(
              'grid h-11 w-11 place-items-center rounded-2xl transition-colors motion-reduce:transition-none',
              selected
                ? cx(PRIVATE_TONE.solid, 'shadow-lg shadow-black/30')
                : 'bg-white/5 text-zinc-300 hover:bg-white/9',
            )}
          >
            <Icon size={20} strokeWidth={2.2} fill={selected ? 'currentColor' : 'none'} fillOpacity={0.9} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

// Barras verticais com a contagem em cima de cada uma. A lista é lida item a item pelo texto
// (`spoken`, ex.: "março: 4 dias"), não pela cor. `state: 'future'` deixa a trilha tracejada e sem
// número; `state: 'current'` destaca o rótulo.
export function CountBars({ label, items, max, columns = 'grid-cols-12', ...props }) {
  // Escala mínima de 4: um item com um único dia não vira uma barra cheia.
  const scale = Math.max(max, 4);
  return (
    <ul aria-label={label} className={cx('grid gap-1', columns)} {...props}>
      {items.map((item) => {
        const future = item.state === 'future';
        return (
          <li
            key={item.key}
            data-bar={item.key}
            data-state={item.state}
            className="flex min-w-0 flex-col items-center gap-1"
          >
            <span className="sr-only">{item.spoken}</span>
            <span
              aria-hidden
              className={cx(
                'h-4 text-[11px] font-bold leading-4 tabular-nums',
                item.count > 0 ? 'text-zinc-50' : 'text-zinc-400',
              )}
            >
              {future ? '' : item.count}
            </span>
            <span
              aria-hidden
              className={cx(
                'relative h-16 w-full max-w-3 overflow-hidden rounded-full',
                future ? 'border border-dashed border-white/12' : 'bg-white/6',
              )}
            >
              {item.count > 0 && (
                <span
                  className="absolute inset-x-0 bottom-0 rounded-full transition-[height] duration-500 ease-out motion-reduce:transition-none"
                  style={{ height: `${Math.max((item.count / scale) * 100, 10)}%`, ...BAR_FILL }}
                />
              )}
            </span>
            <span
              aria-hidden
              className={cx(
                'text-[11px] leading-4',
                item.state === 'current' ? 'font-extrabold text-zinc-50' : 'font-semibold text-zinc-400',
              )}
            >
              {item.short}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// Doze barras, de janeiro a dezembro; os meses futuros ficam com a trilha tracejada.
export function MonthBars({ overview }) {
  return (
    <CountBars
      data-month-bars
      label={`Dias por mês em ${overview.year}`}
      max={overview.max}
      items={overview.months.map((month) => ({
        key: month.month,
        short: month.short,
        spoken: monthText(month),
        count: month.count,
        state: month.state,
      }))}
    />
  );
}

// Número com unidade e uma linha de apoio, dentro de um <dl>.
export function Fact({ label, value, unit, hint, name }) {
  return (
    <div data-fact={name} className="flex min-w-0 flex-col rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="mt-0.5 text-xl font-extrabold leading-tight tracking-tight tabular-nums text-zinc-50">
        {value}
        {unit && <span className="ml-1 text-sm font-bold tracking-normal text-gold-200/70">{unit}</span>}
      </dd>
      {hint && <dd className="mt-0.5 text-xs leading-snug text-zinc-400">{hint}</dd>}
    </div>
  );
}

const NAV_BUTTON =
  'grid h-11 w-11 place-items-center rounded-full text-zinc-300 transition-colors hover:bg-white/6 hover:text-zinc-50 aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-transparent aria-disabled:hover:text-zinc-300 motion-reduce:transition-none';

// Ano anterior e próximo ano. Nos limites, os botões ficam aria-disabled (e não disabled), para
// não perderem o foco. O ano em si aparece no título de quem usa o seletor.
export function YearSwitcher({ years, year, onChange, showYear = false }) {
  const index = years.indexOf(year);
  const previous = years[index - 1];
  const next = years[index + 1];
  return (
    <div role="group" aria-label="Ano" className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label="Ano anterior"
        aria-disabled={previous === undefined}
        onClick={() => previous !== undefined && onChange(previous)}
        className={NAV_BUTTON}
      >
        <ChevronLeft size={20} aria-hidden />
      </button>
      {showYear && (
        <span aria-hidden className="min-w-11 text-center text-sm font-extrabold tabular-nums text-zinc-100">
          {year}
        </span>
      )}
      <button
        type="button"
        aria-label="Próximo ano"
        aria-disabled={next === undefined}
        onClick={() => next !== undefined && onChange(next)}
        className={NAV_BUTTON}
      >
        <ChevronRight size={20} aria-hidden />
      </button>
    </div>
  );
}
