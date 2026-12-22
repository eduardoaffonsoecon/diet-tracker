import { useState } from 'react';
import { CloudAlert, Trash2 } from 'lucide-react';
import { cx } from '../lib/cx.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { BUTTON } from './theme.js';
import { Spinner } from './ui.jsx';

// Aviso no topo das abas quando muitos registros sumiram da nuvem de uma vez (lib/storage.js). Eles
// continuam neste aparelho; a pessoa escolhe enviá-los de novo ou aceitar a exclusão.
export default function HeldBanner({ count, onRestore, onDiscard }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const one = count === 1;
  const records = one ? '1 registro' : `${count} registros`;
  const restore = async () => {
    setBusy(true);
    try {
      await onRestore();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      role="alert"
      data-held-banner
      className="mb-3 flex items-start gap-3 rounded-3xl border border-rose-400/30 bg-rose-500/8 p-4 motion-safe:animate-fade-up"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-rose-400/15 text-rose-300 ring-1 ring-inset ring-rose-400/25">
        <CloudAlert size={22} strokeWidth={2.1} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold leading-tight text-zinc-50">
          {records} {one ? 'sumiu' : 'sumiram'} da nuvem
        </p>
        <p className="mt-1 text-sm leading-snug text-zinc-300">
          {one ? 'Ele continua' : 'Eles continuam'} neste aparelho. Se você não {one ? 'o' : 'os'} excluiu em outro
          lugar, envie de novo.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={restore}
            disabled={busy}
            className={cx(BUTTON.primary, 'flex h-11 items-center gap-2 rounded-2xl px-4 text-sm font-bold')}
          >
            {busy && <Spinner />}
            Enviar de novo
          </button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={busy}
            className={cx(BUTTON.secondary, 'h-11 rounded-2xl px-4 text-sm font-bold')}
          >
            Fui eu que excluí
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        title={`Excluir ${records} deste aparelho?`}
        description={`${one ? 'Ele já não está' : 'Eles já não estão'} na nuvem: depois disso, só um backup ${one ? 'o' : 'os'} traz de volta.`}
        Icon={Trash2}
        iconClass="bg-rose-400/15 text-rose-300"
        confirmLabel="Excluir daqui também"
        onConfirm={() => {
          setConfirming(false);
          onDiscard();
        }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
