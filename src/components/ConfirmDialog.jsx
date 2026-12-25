import { useEffect, useEffectEvent, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/cx.js';
import { pushBackHandler } from './back-stack.js';
import { Spinner } from './ui.jsx';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

// Diálogo de confirmação do próprio app (no lugar de window.confirm).
// No celular aparece como uma folha que sobe da parte de baixo; em telas maiores, centralizado.
// (As duas entradas estão em index.css; com "reduzir movimento", o diálogo já aparece no lugar.)
// Acessível: role="dialog", aria-modal, título e descrição ligados por id, foco preso dentro
// do diálogo (o resto da página fica inert), Esc e o "voltar" do Android fecham e o foco volta para
// onde estava. Enquanto `busy`, não fecha (nem por Esc, nem tocando fora) e o botão principal mostra
// progresso.
export default function ConfirmDialog({
  open,
  title,
  description,
  children,
  Icon,
  iconClass = 'bg-gold-400/15 text-gold-300',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  busyLabel,
  confirmDisabled = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef(null);

  const cancel = () => {
    if (!busy) onCancel();
  };

  const onBack = useEffectEvent(cancel);

  // Prende o Tab dentro do diálogo e fecha com Esc.
  const onKeyDown = useEffectEvent((event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...panelRef.current.querySelectorAll(FOCUSABLE)];
    if (focusable.length === 0) {
      event.preventDefault();
      panelRef.current.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !panelRef.current.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';

    // Foco inicial no botão principal (ou no próprio painel, se ele estiver desativado).
    const panel = panelRef.current;
    (panel.querySelector('[data-autofocus]:not([disabled])') ?? panel).focus({ preventScroll: true });

    const handleKeyDown = (event) => onKeyDown(event);
    document.addEventListener('keydown', handleKeyDown);
    const releaseBack = pushBackHandler(() => onBack());
    return () => {
      releaseBack();
      document.removeEventListener('keydown', handleKeyDown);
      root?.removeAttribute('inert');
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        aria-hidden
        onClick={cancel}
        className="absolute inset-0 bg-black/65 backdrop-blur-[2px] motion-safe:animate-fade-in"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className={cx(
          'relative max-h-dvh w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[2rem] border border-b-0 border-gold-400/15 bg-surface-raised px-5 pt-3 shadow-2xl shadow-black/70 outline-hidden',
          'pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-[2rem] sm:border-b sm:pb-5 sm:pt-5',
          // No celular, a folha sobe de baixo e assenta como uma mola; em telas largas, surge no centro.
          'motion-safe:max-sm:animate-sheet-in motion-safe:sm:animate-dialog-in',
        )}
      >
        <span aria-hidden className="mx-auto mb-4 block h-1 w-10 rounded-full bg-white/15 sm:hidden" />
        <div className="flex items-start gap-3">
          {Icon && (
            <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-2xl', iconClass)}>
              <Icon size={20} strokeWidth={2.2} aria-hidden />
            </span>
          )}
          <div className="min-w-0 flex-1 wrap-break-word hyphens-auto pt-0.5">
            <h2 id={titleId} className="text-lg font-extrabold leading-tight tracking-tight text-zinc-50">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-sm text-zinc-400">
                {description}
              </p>
            )}
          </div>
        </div>

        {children && <div className="mt-4">{children}</div>}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={cancel}
            disabled={busy}
            className="btn-secondary h-12 flex-1 rounded-2xl font-semibold transition-colors disabled:opacity-40"
          >
            {cancelLabel}
          </button>
          {onConfirm && (
            <button
              type="button"
              data-autofocus
              onClick={onConfirm}
              disabled={busy || confirmDisabled}
              className={cx(
                'btn-primary flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                busy
                  ? 'opacity-80'
                  : 'disabled:bg-none disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none disabled:active:scale-100',
              )}
            >
              {busy && <Spinner size={18} />}
              {busy ? (busyLabel ?? confirmLabel) : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
