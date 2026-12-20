import { ChevronDown, MessageSquareText } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import { BODY } from './theme.js';

// Anotação do dia no histórico: mostra até 2 linhas e, quando o texto não cabe,
// um toque em qualquer ponto do bloco expande ou recolhe a anotação.
export default function EntryNote({ note, className }) {
  const id = useId();
  const textRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  // Mede só com o texto recolhido; o ResizeObserver também avisa na primeira medição.
  useEffect(() => {
    const el = textRef.current;
    if (!el || expanded || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setClamped(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [note, expanded]);

  const toggle = clamped || expanded;

  return (
    <div className={cx('relative flex gap-2 rounded-2xl bg-white/4 px-3 py-2.5', className)}>
      <MessageSquareText size={15} strokeWidth={2.2} className={cx('mt-0.5 shrink-0', BODY.text)} aria-hidden />
      <p
        id={`${id}-text`}
        ref={textRef}
        className={cx(
          'min-w-0 flex-1 whitespace-pre-line break-words text-sm leading-snug text-zinc-300',
          !expanded && 'line-clamp-2',
        )}
      >
        {note}
      </p>
      {toggle && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls={`${id}-text`}
          aria-label={expanded ? 'Recolher anotação' : 'Mostrar anotação completa'}
          className="shrink-0 self-start text-zinc-400 outline-hidden after:absolute after:inset-0 after:rounded-2xl hover:text-zinc-300 focus-visible:after:ring-2 focus-visible:after:ring-emerald-400/80"
        >
          <ChevronDown
            size={16}
            strokeWidth={2.4}
            className={cx('mt-0.5 transition-transform duration-200', expanded && 'rotate-180')}
          />
        </button>
      )}
    </div>
  );
}
