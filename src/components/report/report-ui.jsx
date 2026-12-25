import { BarChart3, ChevronDown } from 'lucide-react';
import { useId } from 'react';
import { cx } from '../../lib/cx.js';
import { GOLD_ICON, RowIcon, RowText } from '../settings-ui.jsx';
import { tone } from '../theme.js';
import { Card, EmptyState, StackedBar } from '../ui.jsx';

// Peças comuns às abas do Relatório.

export function CardTitle({ children, right }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h3 className="font-bold text-zinc-100">{children}</h3>
      {right}
    </div>
  );
}

export function EmptyPeriod() {
  return (
    <EmptyState
      Icon={BarChart3}
      title="Sem registros no período"
      text="Escolha um período maior ou registre novos dias."
    />
  );
}

// Uma frase no lugar do que ainda não há para mostrar.
export function MissingNote({ Icon, children, ...props }) {
  return (
    <Card className="flex items-center gap-3" {...props}>
      <RowIcon Icon={Icon} className={GOLD_ICON} />
      <p className="min-w-0 flex-1 text-sm leading-snug text-zinc-300">{children}</p>
    </Card>
  );
}

export function Swatch({ color }) {
  return (
    <svg width="10" height="10" className="shrink-0 rounded-[3px]" aria-hidden focusable="false">
      <rect width="10" height="10" fill={color} />
    </svg>
  );
}

export function Legend({ items }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400" aria-label="Legenda">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <Swatch color={item.color} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

const days = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

// Quantos dias em cada faixa: a barra e, embaixo, a cor, o nome e a contagem de cada uma (que serve
// também de legenda ao gráfico do mesmo cartão). `total`: dias do período, para dizer quantos ficaram
// sem a informação.
export function Distribution({ title, options, counts, tones, total = 0 }) {
  const missing = total - options.reduce((sum, o) => sum + counts[o.value], 0);
  return (
    <div>
      <StackedBar
        label={`${title}: ${options.map((o) => `${o.label}, ${days(counts[o.value])}`).join('; ')}`}
        segments={options.map((o) => ({ key: o.value, value: counts[o.value], color: tones[o.value].hex }))}
      />
      <div className="mt-2.5 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs" aria-hidden>
        {options.map((o) => (
          <span key={o.value} className="flex items-center gap-1.5 text-zinc-400">
            <Swatch color={tone(tones[o.value].hex)} />
            {o.label}
            <span className="font-semibold tabular-nums text-zinc-200">{counts[o.value]}</span>
          </span>
        ))}
      </div>
      {missing > 0 && <p className="mt-1 text-right text-[11px] text-zinc-400">{days(missing)} sem informação</p>}
    </div>
  );
}

// Linha que abre, logo abaixo dela, o que tem para mostrar.
export function DisclosureRow({ Icon, title, hint, open, onToggle, children, ...props }) {
  const id = useId();
  return (
    <div {...props}>
      <h4>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-hint`}
          className="flex min-h-16 w-full items-center gap-3 rounded-2xl py-2.5 text-left"
        >
          <RowIcon Icon={Icon} className={GOLD_ICON} />
          <RowText id={`${id}-title`} hintId={`${id}-hint`} title={title} hint={hint} />
          <ChevronDown
            size={18}
            aria-hidden
            className={cx(
              'shrink-0 text-zinc-400 transition-transform motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        </button>
      </h4>
      <div id={`${id}-panel`} hidden={!open} className="space-y-4 pt-2 pb-4">
        {children}
      </div>
    </div>
  );
}
