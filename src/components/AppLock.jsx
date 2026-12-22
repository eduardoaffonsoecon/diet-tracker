import { CircleAlert, Fingerprint, LockKeyhole, ShieldCheck, ShieldOff } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { appLock } from '../app-lock.js';
import { describeLockFailure } from '../lib/app-lock.js';
import { cx } from '../lib/cx.js';
import AppMark from './AppMark.jsx';
import { BUTTON } from './theme.js';
import { Spinner } from './ui.jsx';

// Bloqueio do app (só no app Android; regras em lib/app-lock.js). Fica acima de tudo em main.jsx:
// do app, da tela de login, das telas cheias das fotos e da tela de erro.
//
// - Ao abrir bloqueado, o app nem é montado até a primeira confirmação: nada dele existe na página.
// - Depois disso ele continua montado (o que estava sendo preenchido não se perde, a sincronização
//   segue), mas coberto sempre que o estado pedir: bloqueado (locked), fora da tela com o bloqueio
//   ligado (shielded) ou com o aviso de bloqueio desligado na tela (notice).
// - A cobertura é um <dialog> modal em tela cheia e opaco. O navegador o põe acima de qualquer outra
//   camada e deixa o resto do documento sem foco, sem toque e fora da leitura de tela; a regra
//   html[data-app-locked] (index.css) ainda esconde todo o resto do body, inclusive os diálogos e
//   as telas cheias que são desenhados direto nele.
// - No navegador (sem o app Android) o estado nunca pede cobertura, e isto só repassa os filhos.
export default function AppLock({ lock = appLock, children }) {
  const state = useSyncExternalStore(lock.subscribe, lock.getState);
  const mode = state.locked ? 'locked' : state.notice ? 'notice' : state.shielded ? 'shield' : null;
  const covered = mode !== null;

  // O app só passa a existir depois de a primeira confirmação dar certo.
  const [opened, setOpened] = useState(!state.locked);
  if (!opened && !state.locked) setOpened(true);

  // Ao descobrir, o foco volta para onde estava (ver restoreFocus).
  const focusBeforeRef = useRef(null);
  const wasCovered = useRef(false);
  useLayoutEffect(() => {
    if (covered) {
      wasCovered.current = true;
      return undefined;
    }
    if (!wasCovered.current) return undefined;
    wasCovered.current = false;
    const before = focusBeforeRef.current;
    focusBeforeRef.current = null;
    return restoreFocus(before);
  }, [covered]);

  return (
    <>
      {opened && children}
      {covered && <Cover mode={mode} state={state} lock={lock} focusBeforeRef={focusBeforeRef} />}
    </>
  );
}

const lostFocus = () => !document.activeElement || document.activeElement === document.body;

// Mostra o app de novo, sem as transições dos controles: ler o layout aplica a visibilidade antes de
// o foco voltar (index.css, data-app-uncovering).
function uncover() {
  const root = document.documentElement;
  root.setAttribute('data-app-uncovering', '');
  root.removeAttribute('data-app-locked');
  void document.body.offsetHeight;
  root.removeAttribute('data-app-uncovering');
}

// Quanto tempo esperar o título da página aparecer depois da primeira confirmação.
const TITLE_WAIT_MS = 3000;

// Para onde o foco vai quando o app volta a aparecer: onde estava antes; se isso não existe mais,
// a tela modal que ficou aberta por baixo (diálogo, câmera, visualizador de fotos); se não há
// nenhuma, o título da página. Logo depois da primeira confirmação o app ainda está sendo montado:
// espera um pouco o título existir, e desiste se a pessoa tocar ou usar o teclado antes.
// Devolve a função que cancela essa espera.
function restoreFocus(before) {
  const attempt = () => {
    if (!lostFocus()) return true;
    const modals = [...document.querySelectorAll('[aria-modal="true"]')];
    const candidates = [
      before,
      modals.at(-1)?.querySelector('[data-autofocus], button:not([disabled])'),
      document.querySelector('main [data-page-title]'),
    ];
    for (const element of candidates) {
      if (!element?.isConnected || typeof element.focus !== 'function') continue;
      element.focus({ preventScroll: true });
      if (!lostFocus()) return true;
    }
    return false;
  };
  if (attempt()) return undefined;

  const observer = new MutationObserver(() => {
    if (attempt()) stop();
  });
  const timer = setTimeout(() => stop(), TITLE_WAIT_MS);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
    window.removeEventListener('pointerdown', stop, true);
    window.removeEventListener('keydown', stop, true);
  }
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('pointerdown', stop, true);
  window.addEventListener('keydown', stop, true);
  return stop;
}

function Cover({ mode, state, lock, focusBeforeRef }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const textId = useId();

  // Abre como diálogo modal antes de a tela ser pintada, e segura as teclas: com o app coberto,
  // nenhum atalho dele (Esc fecha telas cheias, por exemplo) pode agir por baixo.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!lostFocus()) focusBeforeRef.current = document.activeElement;
    document.documentElement.setAttribute('data-app-locked', '');
    dialog.showModal();
    // O navegador pode fechar um <dialog> por conta própria (Esc repetido, "voltar"): reabre.
    const reopen = () => {
      if (dialog.isConnected && !dialog.open) dialog.showModal();
    };
    const onKeyDown = (event) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') event.preventDefault();
    };
    dialog.addEventListener('close', reopen);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      dialog.removeEventListener('close', reopen);
      uncover();
      dialog.close();
    };
  }, [focusBeforeRef]);

  // O foco começa na ação principal da tela mostrada (e muda com ela).
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    (dialog.querySelector('[data-autofocus]') ?? dialog).focus({ preventScroll: true });
  }, [mode]);

  return createPortal(
    <dialog
      ref={dialogRef}
      data-app-lock-screen={mode}
      aria-labelledby={titleId}
      aria-describedby={mode === 'shield' ? undefined : textId}
      onCancel={(event) => event.preventDefault()}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-y-auto border-0 bg-ink p-0 text-zinc-100 outline-hidden backdrop:bg-ink"
    >
      <div className="relative mx-auto flex min-h-full w-full max-w-sm flex-col px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] text-center">
        {/* Luz dourada no alto, a mesma ideia do halo da marca. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_75%_60%_at_50%_0%,color-mix(in_oklab,var(--color-gold-400)_14%,transparent),transparent)]"
        />
        <div className="relative flex flex-1 flex-col items-center justify-center py-6">
          {mode === 'locked' && <Locked state={state} titleId={titleId} textId={textId} onUnlock={lock.unlock} />}
          {mode === 'notice' && <Notice titleId={titleId} textId={textId} onDismiss={lock.dismissNotice} />}
          {mode === 'shield' && (
            <>
              <AppMark className="h-24 w-24" />
              <h1 id={titleId} className="sr-only">
                Diet Tracker
              </h1>
            </>
          )}
        </div>
        {mode !== 'shield' && (
          <p className="relative flex items-center justify-center gap-1.5 text-xs leading-snug text-zinc-400">
            <ShieldCheck size={14} strokeWidth={2.2} className="shrink-0 text-gold-300" aria-hidden />
            Quem confere é o Android. O app nunca vê a sua digital.
          </p>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

const ACTION = cx(
  BUTTON.primary,
  'flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl text-base font-bold transition active:scale-[0.98] motion-reduce:transition-none',
);

function Locked({ state, titleId, textId, onUnlock }) {
  const failure = describeLockFailure(state.failure);
  const failed = state.failure?.result === 'failed';
  return (
    <>
      <span className="relative motion-safe:animate-fade-up">
        <AppMark className="h-24 w-24" />
        <span className="absolute -bottom-2 -right-2 grid h-9 w-9 place-items-center rounded-full bg-ink text-gold-300 ring-1 ring-gold-400/45">
          <LockKeyhole size={17} strokeWidth={2.4} aria-hidden />
        </span>
      </span>
      <h1 id={titleId} className="mt-7 text-[1.6rem] font-extrabold leading-tight tracking-tight text-zinc-50">
        Diet Tracker bloqueado
      </h1>
      <p id={textId} className="mt-2 text-sm leading-relaxed text-zinc-400">
        Confirme que é você para ver os seus registros.
      </p>
      <button type="button" data-autofocus onClick={onUnlock} className={cx(ACTION, 'mt-8')}>
        <Fingerprint size={21} strokeWidth={2.2} aria-hidden />
        Desbloquear
      </button>
      {/* Sempre presente, para o leitor de tela anunciar cada mudança; a altura fixa evita pulos. */}
      <p
        role="status"
        className={cx(
          'mt-4 flex min-h-10 items-start justify-center gap-2 text-sm leading-snug',
          failed ? 'text-rose-200' : 'text-zinc-300',
        )}
      >
        {state.authenticating ? (
          <>
            <Spinner size={16} className="mt-0.5 shrink-0 text-gold-300 motion-reduce:animate-none" />
            Aguardando a confirmação do celular…
          </>
        ) : (
          failure && (
            <>
              {failed && <CircleAlert size={16} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />}
              <span>
                {failure} {failed ? 'Toque em Desbloquear para tentar de novo.' : 'Toque em Desbloquear quando quiser.'}
              </span>
            </>
          )
        )}
      </p>
    </>
  );
}

// O bloqueio foi desligado porque o celular ficou sem bloqueio de tela: aviso único.
function Notice({ titleId, textId, onDismiss }) {
  return (
    <>
      <span className="grid h-20 w-20 place-items-center rounded-3xl bg-gold-400/12 text-gold-300 ring-1 ring-inset ring-gold-400/25 motion-safe:animate-fade-up">
        <ShieldOff size={34} strokeWidth={1.9} aria-hidden />
      </span>
      <h1 id={titleId} className="mt-6 text-[1.6rem] font-extrabold leading-tight tracking-tight text-zinc-50">
        Bloqueio do app desativado
      </h1>
      <div id={textId} className="mt-3 space-y-3 text-sm leading-relaxed text-zinc-300">
        <p>
          O celular está sem bloqueio de tela (PIN, padrão ou senha). Sem ele, o Diet Tracker não tem como confirmar que
          é você, e por isso o bloqueio do app foi desligado.
        </p>
        <p className="text-zinc-400">
          Para proteger o app de novo, crie um bloqueio de tela nas configurações do Android e ative “Bloquear o app” em
          Ajustes.
        </p>
      </div>
      <button type="button" data-autofocus onClick={onDismiss} className={cx(ACTION, 'mt-8')}>
        Entendi
      </button>
    </>
  );
}
