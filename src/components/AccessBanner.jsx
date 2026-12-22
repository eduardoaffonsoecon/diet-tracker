import { ChevronRight, ShieldX } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { BUTTON } from './theme.js';

// Aviso no topo das abas quando, com o login ligado, o banco recusa as requisições da conta
// (401 ou 403 mesmo depois de renovar o token). Nada se perde: as alterações ficam na fila do
// aparelho. O botão leva a Ajustes → Conta, que explica como liberar o acesso.
export default function AccessBanner({ onOpenAccount }) {
  return (
    <div
      role="alert"
      data-access-banner
      className="mb-3 flex items-start gap-3 rounded-3xl border border-rose-400/30 bg-rose-500/8 p-4 motion-safe:animate-fade-up"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-rose-400/15 text-rose-300 ring-1 ring-inset ring-rose-400/25">
        <ShieldX size={22} strokeWidth={2.1} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold leading-tight text-zinc-50">O banco recusou o acesso</p>
        <p className="mt-1 text-sm leading-snug text-zinc-300">
          Suas alterações ficam guardadas neste aparelho e são enviadas quando o acesso for liberado.
        </p>
        <button
          type="button"
          onClick={onOpenAccount}
          className={cx(
            BUTTON.secondary,
            'mt-3 flex h-11 items-center gap-1 rounded-2xl pl-4 pr-2.5 text-sm font-bold transition-colors motion-reduce:transition-none',
          )}
        >
          Ver em Ajustes → Conta
          <ChevronRight size={17} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
    </div>
  );
}
