import { ArrowDownToLine, ChevronRight, CircleCheck, Info, RefreshCw, TriangleAlert } from 'lucide-react';
import { useId } from 'react';
import { checkedLabel, formatSize, updateErrorMessage, versionLabel } from '../lib/app-update.js';
import { cx } from '../lib/cx.js';
import { tap } from '../lib/haptics.js';
import { appUpdate, useAppUpdate } from './app-update.js';
import { GOLD_ICON, RowIcon, RowText, pressableRow, rowClass } from './settings-ui.jsx';
import { Spinner } from './ui.jsx';

const WARNING_ICON = 'bg-orange-400/10 text-orange-400 ring-1 ring-inset ring-orange-400/15';

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// Situação mostrada na linha "Procurar atualização": o resultado da consulta manual ou, sem ela,
// o que o app já sabe (versão nova vista antes, hora da última consulta).
function describe({ checking, result, update, checkedAt }) {
  if (checking) return { text: 'Procurando…', className: 'text-zinc-400', Icon: null, iconClass: GOLD_ICON };
  if (result?.status === 'error') {
    return {
      text: updateErrorMessage(result),
      className: 'text-orange-400',
      Icon: TriangleAlert,
      iconClass: WARNING_ICON,
    };
  }
  if (update) {
    const size = formatSize(update.size);
    return {
      text: `Nova versão disponível: ${versionLabel(update)}${size ? ` · ${size}` : ''}`,
      className: 'text-gold-300',
      Icon: ArrowDownToLine,
      iconClass: GOLD_ICON,
    };
  }
  if (result?.status === 'current') {
    return {
      text: 'Você já está na versão mais recente',
      className: 'text-gold-300',
      Icon: CircleCheck,
      iconClass: GOLD_ICON,
    };
  }
  const checked = checkedLabel(checkedAt);
  return {
    text: checked ? `Última consulta: ${checked}` : 'Confere se saiu uma versão mais nova',
    className: 'text-zinc-400',
    Icon: RefreshCw,
    iconClass: GOLD_ICON,
  };
}

// Linhas de versão da seção "Sobre" dos Ajustes.
// - No site: só a versão do pacote web, como sempre.
// - No app Android: a versão instalada (versionName e build) e "Procurar atualização", que consulta
//   o último release na hora (lib/app-update.js) e mostra o resultado na própria linha. Havendo
//   versão nova, o cartão com "Atualizar" aparece logo abaixo da lista (AppUpdateCard).
export default function AppVersionRows({ webVersion }) {
  const state = useAppUpdate();
  const titleId = useId();
  const hintId = useId();
  const { supported, installed, checking } = state;
  const status = supported ? describe(state) : null;

  const check = async () => {
    if (checking) return;
    tap();
    const result = await appUpdate.check({ manual: true });
    if (result.status !== 'available') return;
    // O cartão com "Atualizar" nasce abaixo da lista: garante que ele fique à vista.
    requestAnimationFrame(() => {
      document
        .querySelector('main [data-app-update]')
        ?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
  };

  return (
    <>
      <div className={rowClass}>
        <RowIcon Icon={Info} className="bg-white/6 text-zinc-300" />
        <RowText title="Versão do app" hint={supported ? `Diet Tracker · build ${installed.build}` : 'Diet Tracker'} />
        <span className="font-mono text-sm tabular-nums text-zinc-300">
          {supported ? installed.version : webVersion}
        </span>
      </div>
      {supported && (
        <div>
          {/* aria-disabled (e não disabled) para o botão não perder o foco enquanto procura. */}
          <button
            type="button"
            onClick={check}
            aria-disabled={checking}
            aria-labelledby={titleId}
            aria-describedby={hintId}
            className={pressableRow}
          >
            {status.Icon ? (
              <RowIcon Icon={status.Icon} className={status.iconClass} />
            ) : (
              <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', status.iconClass)}>
                <Spinner size={19} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span id={titleId} className="block font-semibold leading-tight text-zinc-100">
                Procurar atualização
              </span>
              <span id={hintId} className={cx('mt-0.5 block text-xs leading-snug', status.className)}>
                {status.text}
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
          </button>
          {/* Fora do botão: o resultado da consulta é anunciado quando chega. */}
          <span role="status" className="sr-only">
            {(checking || state.result) && status.text}
          </span>
        </div>
      )}
    </>
  );
}
