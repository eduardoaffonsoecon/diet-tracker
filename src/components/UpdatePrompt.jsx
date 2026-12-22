import { Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { isNativeApp } from '../native/index.js';
import { AppUpdateWatch } from './AppUpdateCard.jsx';
import { Spinner } from './ui.jsx';

// Com o app aberto por muito tempo (por exemplo, instalado na tela inicial), procura versões novas a cada hora.
const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000;

// Registra o service worker e avisa quando há uma versão nova do app.
// A versão nova só assume quando a pessoa toca em "Atualizar", para não recarregar a tela no meio de um registro.
// Deve ser montado uma única vez: cada montagem registra o service worker de novo.
// O aviso fica embaixo, junto dos outros avisos (acima da navegação), fecha com Esc e, enquanto
// aparece, reserva espaço no fim da página (data-update-prompt no <html>, ver index.css).
export default function UpdatePrompt(props) {
  // No app Android os arquivos já vêm dentro do APK: sem service worker (nada de cache velho)
  // e sem o aviso de "Pronto para usar offline". Lá a versão nova é outro APK: aqui só começa a
  // consulta ao último release, e quem avisa é o AppUpdateCard (no Registrar e nos Ajustes).
  if (isNativeApp()) return <AppUpdateWatch />;
  return <WebUpdatePrompt {...props} />;
}

function WebUpdatePrompt({ onOfflineReady }) {
  const [updating, setUpdating] = useState(false);
  const panelRef = useRef(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onOfflineReady,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      setInterval(() => {
        if (navigator.onLine && !registration.installing) registration.update().catch(() => {});
      }, UPDATE_CHECK_INTERVAL);
    },
  });

  // "Agora não" (botão ou Esc). Se o foco estava no aviso, vai para o título da tela.
  const dismiss = () => {
    const hadFocus = panelRef.current?.contains(document.activeElement);
    setNeedRefresh(false);
    if (hadFocus) document.querySelector('main [data-page-title]')?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!needRefresh) return undefined;
    const root = document.documentElement;
    root.setAttribute('data-update-prompt', '');
    const onKeyDown = (event) => {
      // Um diálogo aberto cuida do próprio Esc.
      if (event.key !== 'Escape' || updating || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const hadFocus = panelRef.current?.contains(document.activeElement);
      setNeedRefresh(false);
      if (hadFocus) document.querySelector('main [data-page-title]')?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      root.removeAttribute('data-update-prompt');
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [needRefresh, updating, setNeedRefresh]);

  const update = () => {
    setUpdating(true);
    // O plugin só recarrega sozinho se a página já era controlada por um service worker ao abrir.
    // Na primeira visita não era, então a recarga fica garantida aqui quando a versão nova assume.
    navigator.serviceWorker?.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    updateServiceWorker(true); // ativa a versão nova
  };

  return (
    <div aria-live="polite" className="flex w-full justify-center">
      {needRefresh && (
        <div
          ref={panelRef}
          className="pointer-events-auto mb-2 flex w-full max-w-sm items-center gap-3 rounded-2xl border border-gold-400/30 bg-surface-raised/95 py-1.5 pl-4 pr-1 text-sm font-semibold text-gold-100 shadow-2xl shadow-black/70 backdrop-blur-xl motion-safe:animate-toast-in"
        >
          <Sparkles size={18} className="shrink-0 text-gold-300" aria-hidden />
          <span className="min-w-0 flex-1">Nova versão disponível</span>
          <button
            type="button"
            onClick={updating ? undefined : update}
            aria-disabled={updating}
            className="btn-primary flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-4 font-bold transition active:scale-[0.97] motion-reduce:transition-none"
          >
            {updating && <Spinner size={16} />}
            Atualizar
          </button>
          <button
            type="button"
            onClick={updating ? undefined : dismiss}
            aria-disabled={updating}
            aria-label="Agora não"
            title="Agora não (Esc)"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-200"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
