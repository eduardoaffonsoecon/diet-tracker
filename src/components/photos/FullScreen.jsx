import { useEffect, useEffectEvent, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../../lib/cx.js';
import { themeControl } from '../../theme-mode.js';
import { pushBackHandler } from '../back-stack.js';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

// Quantas telas cheias estão abertas: o resto do app só volta a responder quando a última fecha.
let open = 0;

// Tela cheia modal (câmera, visualizador de fotos, guia das poses), no mesmo padrão de
// acessibilidade do ConfirmDialog: role="dialog", aria-modal, foco preso dentro dela (o app fica
// inert), Esc e "voltar" do aparelho fecham, e o foco volta para onde estava.
//
//   onClose        fecha a tela (Esc, voltar)
//   onEscape       opcional: trata o Esc/voltar no lugar do onClose (ex.: cancelar a contagem)
//   suspended      outra camada está por cima (um diálogo de confirmação, o guia): esta fica
//                  inert e não responde ao teclado
//   opener         elemento que abriu a tela (overlays.js): o foco volta para ele ao fechar
//   returnFocus    função que devolve o elemento a focar ao fechar, se o original tiver sumido
//   focusKey       quando muda (uma nova etapa na mesma tela), o foco vai para o [data-autofocus]
//                  da etapa: o botão que estava com o foco deixou de existir
export default function FullScreen({
  label,
  labelledBy,
  onClose,
  onEscape,
  suspended = false,
  opener,
  returnFocus,
  focusKey,
  className,
  children,
}) {
  const panelRef = useRef(null);

  const escape = useEffectEvent(() => (onEscape ?? onClose)());
  const focusTarget = useEffectEvent((previous) => {
    const usable = (element) => element?.isConnected && element !== document.body;
    return [opener, previous].find(usable) ?? returnFocus?.();
  });

  const onKeyDown = useEffectEvent((event) => {
    if (suspended) return;
    const panel = panelRef.current;
    if (!panel) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      escape();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
    if (focusable.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !panel.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  });

  // Abre: guarda o foco, trava o app atrás e a rolagem, registra o "voltar".
  useEffect(() => {
    const previous = document.activeElement;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    open += 1;
    themeControl.cover(true);
    // "Voltar" do aparelho faz o mesmo que o Esc.
    const release = pushBackHandler(() => escape());
    const handleKeyDown = (event) => onKeyDown(event);
    document.addEventListener('keydown', handleKeyDown);

    const panel = panelRef.current;
    (panel.querySelector('[data-autofocus]') ?? panel).focus({ preventScroll: true });

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      release();
      open -= 1;
      document.body.style.overflow = overflow;
      if (open === 0) {
        document.getElementById('root')?.removeAttribute('inert');
        themeControl.cover(false);
      }
      focusTarget(previous)?.focus?.({ preventScroll: true });
    };
  }, []);

  const focusedKey = useRef(focusKey);
  useEffect(() => {
    if (focusedKey.current === focusKey) return;
    focusedKey.current = focusKey;
    const panel = panelRef.current;
    (panel.querySelector('[data-autofocus]') ?? panel).focus({ preventScroll: true });
  }, [focusKey]);

  // O app atrás fica inert enquanto esta tela está ativa. Um ConfirmDialog aberto por cima tira o
  // inert ao fechar; por isso ele é reposto sempre que esta tela deixa de estar suspensa.
  useEffect(() => {
    if (!suspended) document.getElementById('root')?.setAttribute('inert', '');
  }, [suspended]);

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-labelledby={labelledBy}
      tabIndex={-1}
      inert={suspended}
      data-photo-screen
      data-dark
      className={cx(
        'fixed inset-0 z-50 flex flex-col bg-ink text-zinc-100 outline-hidden',
        'transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none',
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}
