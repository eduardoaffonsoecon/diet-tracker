import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { arrive } from '../arrive.js';
import { boxStyle, useSelectedBox } from '../sliding.js';

// Traço dourado embaixo da aba aberta.
const UNDERLINE =
  "after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:rounded-full after:bg-gold-400 after:content-[''] min-[22.5rem]:after:inset-x-2 forced-colors:after:bg-[Highlight]";

const KEYS = {
  ArrowRight: (index) => index + 1,
  ArrowLeft: (index) => index - 1,
  Home: () => 0,
  End: (_, count) => count - 1,
};

// Abas de texto do Relatório (padrão tablist do ARIA): as setas, Home e End trocam de aba. A barra
// gruda embaixo do cabeçalho ao rolar, para trocar de aba sem voltar ao topo. Com texto ampliado, as
// abas quebram em linhas e a barra rola com a página, para não tomar a tela; em telas muito baixas,
// onde o cabeçalho também não é fixo, idem.
// `tabs`: [{ id, label, content }]. Só a aba aberta é montada. `children`: o que fica entre a barra
// e o conteúdo, comum às abas (o seletor de período).
// Ao trocar de aba, o conteúdo entra do lado da aba escolhida e o traço dourado desliza até ela.
export default function ReportTabs({ label, tabs, value, onChange, children }) {
  const base = useId();
  const barRef = useRef(null);
  const listRef = useRef(null);
  const underline = useSelectedBox(listRef, '[aria-selected="true"]', value);
  const contentRef = useRef(null);
  const shown = useRef(value);
  const [stuck, setStuck] = useState(false);
  const [wrapped, setWrapped] = useState(false);

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const list = barRef.current.firstElementChild;
      setWrapped(list.offsetHeight > list.firstElementChild.offsetHeight * 1.5);
    });
    observer.observe(barRef.current);
    return () => observer.disconnect();
  }, []);

  // Grudada, a barra ganha o mesmo fundo do cabeçalho: o conteúdo passa por baixo dela.
  useEffect(() => {
    const measure = () => {
      const bar = barRef.current;
      const { position, top } = getComputedStyle(bar);
      setStuck(position === 'sticky' && bar.getBoundingClientRect().top < parseFloat(top) + 1);
    };
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Trocar de aba com a página rolada: a barra fica onde está e o conteúdo novo começa logo abaixo
  // dela. Com o começo do conteúdo já à vista, nada se move.
  useLayoutEffect(() => {
    if (shown.current === value) return undefined;
    const panel = document.getElementById(`${base}-panel-${value}`);
    const previous = document.getElementById(`${base}-panel-${shown.current}`);
    shown.current = value;
    const gap = parseFloat(getComputedStyle(barRef.current).marginBottom);
    const hidden = barRef.current.getBoundingClientRect().bottom + gap - contentRef.current.getBoundingClientRect().top;
    if (hidden > 1) window.scrollBy({ top: -hidden, behavior: 'instant' });
    const after = previous && previous.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING;
    return arrive(panel, after ? 'forward' : 'back');
  }, [value, base]);

  const onKeyDown = (event) => {
    const move = KEYS[event.key];
    if (!move || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const index = tabs.findIndex((tab) => tab.id === value);
    const next = (move(index, tabs.length) + tabs.length) % tabs.length;
    onChange(tabs[next].id);
    event.currentTarget.children[next].focus({ preventScroll: true });
  };

  return (
    <>
      <div
        ref={barRef}
        data-report-tabs
        className={cx(
          '-mx-4 mb-4 border-b border-white/8 px-4 transition-colors motion-reduce:transition-none',
          !wrapped && 'sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 [@media(max-height:32rem)]:static',
          !wrapped && stuck && 'bg-ink/80 backdrop-blur-xl',
        )}
      >
        <div
          ref={listRef}
          role="tablist"
          aria-label={label}
          onKeyDown={onKeyDown}
          className="relative -mx-1 flex flex-wrap justify-between min-[22.5rem]:-mx-2 min-[22.5rem]:gap-x-2"
        >
          {tabs.map((tab) => {
            const selected = tab.id === value;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${base}-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`${base}-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onChange(tab.id)}
                className={cx(
                  'relative -mb-px min-h-11 rounded-t-lg px-1 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-offset-[-2px] motion-reduce:transition-none min-[22.5rem]:px-2',
                  selected ? cx('text-gold-300', !underline && UNDERLINE) : 'text-zinc-400 hover:text-zinc-200',
                )}
              >
                {tab.label}
              </button>
            );
          })}
          {/* O traço da aba aberta: um só, que desliza (enquanto não foi medido, fica na própria aba). */}
          {underline && (
            <span
              aria-hidden
              style={boxStyle(underline)}
              className={cx(
                UNDERLINE,
                'pointer-events-none absolute left-0 top-0 transition-[translate,width] duration-250 ease-out motion-reduce:transition-none',
              )}
            />
          )}
        </div>
      </div>
      <div ref={contentRef} className="space-y-3">
        {children}
        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tabpanel"
            id={`${base}-panel-${tab.id}`}
            aria-labelledby={`${base}-tab-${tab.id}`}
            hidden={tab.id !== value}
            className="space-y-3"
          >
            {tab.id === value && tab.content}
          </div>
        ))}
      </div>
    </>
  );
}
