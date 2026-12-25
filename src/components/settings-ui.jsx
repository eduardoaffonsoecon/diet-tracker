import { ChevronDown, Clock3 } from 'lucide-react';
import { useContext, useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import { normalizeTime } from '../native/plan.js';
import { SettingsPageContext } from './settings-pages.js';
import { BUTTON } from './theme.js';
import { Spinner } from './ui.jsx';

// Peças das páginas de Ajustes: as seções, as linhas das listas e o "Saiba mais".

export const rowClass = 'flex min-h-16 w-full items-center gap-2.5 px-3.5 py-3 text-left';
// Ícones das linhas que não são de um hábito: grafite com o desenho em dourado.
export const GOLD_ICON = 'bg-white/6 text-gold-300 ring-1 ring-inset ring-gold-400/15';
export const pressableRow = `${rowClass} transition-colors hover:bg-white/4 active:bg-white/6 focus-visible:outline-offset-[-2px] motion-reduce:transition-none`;

// Seção de uma página de Ajustes. Com o mesmo nome da página, não repete o título.
export function Section({ title, children }) {
  const id = useId();
  if (useContext(SettingsPageContext) === title) return <div>{children}</div>;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="mb-2 px-1 text-[11px] font-bold uppercase tracking-widest text-zinc-400">
        {title}
      </h3>
      {children}
    </section>
  );
}

// Uma frase com o resto recolhido: para o que a pessoa precisa saber, mas não toda vez que passa.
export function LearnMore({ Icon, summary, children, className }) {
  return (
    <details className={cx('group px-1 text-xs leading-snug text-zinc-400', className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl [&::-webkit-details-marker]:hidden">
        <Icon size={14} strokeWidth={2.2} className="shrink-0 text-gold-300" aria-hidden />
        <span className="min-w-0 flex-1">{summary}</span>
        <span className="flex shrink-0 items-center gap-1 font-semibold text-gold-300">
          Saiba mais
          <ChevronDown
            size={14}
            strokeWidth={2.4}
            className="transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </span>
      </summary>
      <p className="pt-1 pb-1.5 pl-5.5">{children}</p>
    </details>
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
    <span className="min-w-0 flex-1 wrap-break-word hyphens-auto">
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

// Horário do lembrete. O campo guarda o que está sendo digitado; só um horário completo é salvo,
// e ao sair do campo com um valor incompleto ele volta ao horário salvo.
export function TimeRow({ value, onChange, iconClass, hint = 'Do lembrete' }) {
  const titleId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  return (
    <div className={rowClass}>
      <RowIcon Icon={Clock3} className={iconClass} />
      <RowText id={titleId} hintId={hintId} title="Horário" hint={hint} />
      <input
        type="time"
        value={draft}
        aria-labelledby={titleId}
        aria-describedby={hintId}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          const time = normalizeTime(next);
          if (time && time !== value) onChange(time);
        }}
        onBlur={() => setDraft(value)}
        className="h-11 shrink-0 rounded-xl bg-white/5 px-3 text-lg font-extrabold tabular-nums text-zinc-50 ring-1 ring-inset ring-white/8 hover:bg-white/8"
      />
    </div>
  );
}

// Botão pequeno à direita das linhas de status. O ::before completa a área de toque de 44px.
export function RowAction({ primary = false, busy = false, onClick, children, label }) {
  return (
    <button
      type="button"
      onClick={busy ? undefined : onClick}
      aria-disabled={busy}
      aria-label={label}
      className={cx(
        primary ? BUTTON.primary : BUTTON.secondary,
        "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold transition active:scale-[0.97] before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] motion-reduce:transition-none",
      )}
    >
      {busy && <Spinner size={14} />}
      {children}
    </button>
  );
}
