import { Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Spinner } from './ui.jsx';

// Com o app aberto por muito tempo (por exemplo, instalado na tela inicial), procura versões novas a cada hora.
const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000;

// Registra o service worker e avisa quando há uma versão nova do app.
// A versão nova só assume quando a pessoa toca em "Atualizar", para não recarregar a tela no meio de um registro.
// Deve ser montado uma única vez: cada montagem registra o service worker de novo.
export default function UpdatePrompt({ onOfflineReady }) {
  const [updating, setUpdating] = useState(false);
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
        <div className="pointer-events-auto mb-2 flex w-full max-w-sm items-center gap-3 rounded-2xl border border-emerald-400/30 bg-zinc-900/95 py-2 pl-4 pr-2 text-sm font-semibold text-emerald-200 shadow-2xl backdrop-blur-xl motion-safe:animate-toast-in">
          <Sparkles size={18} className="shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">Nova versão disponível</span>
          <button
            type="button"
            onClick={update}
            disabled={updating}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-400 px-3 font-bold text-zinc-950 transition active:scale-[0.97] disabled:opacity-70"
          >
            {updating && <Spinner size={16} />}
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            disabled={updating}
            aria-label="Agora não"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-200"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
