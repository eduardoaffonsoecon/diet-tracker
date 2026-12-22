import { ArrowDownToLine, Cloud, Images, RotateCw, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { APK_ASSET_NAME, formatSize, versionLabel } from '../lib/app-update.js';
import { cx } from '../lib/cx.js';
import { tap } from '../lib/haptics.js';
import { appUpdate, useAppUpdate } from './app-update.js';
import { BUTTON } from './theme.js';
import { Card, Spinner } from './ui.jsx';

// Consulta automática do app Android: ao abrir e a cada volta ao app (no máximo uma a cada 12 horas,
// ver lib/app-update.js). Montado uma vez, pelo UpdatePrompt; não desenha nada.
export function AppUpdateWatch() {
  useEffect(() => appUpdate.start(), []);
  return null;
}

// Passos da instalação: [chave, texto]. O nome do arquivo não quebra no meio da linha.
const DOWNLOAD_STEP = ['download', 'O download abre no navegador.'];
const UNINSTALL_STEP = ['uninstall', 'Desinstale o Diet Tracker atual.'];
const INSTALL_STEPS = [
  [
    'open',
    <>
      Toque no arquivo baixado (<span className="whitespace-nowrap">{APK_ASSET_NAME}</span>).
    </>,
  ],
  ['confirm', 'Confirme a instalação quando o Android perguntar.'],
];

// O APK novo foi assinado com outro certificado: o Android recusa a instalação por cima com uma
// mensagem que não explica nada ("App não instalado"), então o aviso vem antes. Desinstalar apaga
// o que só existe no aparelho; os dois backups dos Ajustes cobrem isso: o JSON (Dados), que leva
// também o que não sincroniza, e o zip das fotos.
function SigningWarning({ mode }) {
  const point = 'flex items-start gap-2';
  const pointIcon = 'mt-0.5 shrink-0 text-orange-400';
  return (
    <div className="relative mt-3 rounded-2xl border border-orange-400/25 bg-orange-400/8 px-3 py-3 text-sm leading-snug text-orange-100">
      <p className="flex items-start gap-2">
        <TriangleAlert size={17} strokeWidth={2.2} className={pointIcon} aria-hidden />
        <span className="min-w-0">
          <strong className="font-bold text-orange-50">Desinstale o app atual antes de instalar.</strong> Esta versão
          foi assinada com outra chave, e o Android não instala por cima.
        </span>
      </p>
      <ul role="list" className="mt-2.5 space-y-2 border-t border-orange-400/15 pt-2.5 text-[13px]">
        <li className={point}>
          <Cloud size={15} strokeWidth={2.2} className={pointIcon} aria-hidden />
          <span className="min-w-0">Os registros sincronizados ficam na nuvem e voltam quando você abrir o app.</span>
        </li>
        <li className={point}>
          <Images size={15} strokeWidth={2.2} className={pointIcon} aria-hidden />
          <span className="min-w-0">
            As fotos, e tudo o que fica só neste aparelho, se perdem ao desinstalar: exporte antes os backups em{' '}
            <span className="font-semibold text-orange-50">Ajustes → Dados</span> e{' '}
            <span className="font-semibold text-orange-50">Ajustes → Fotos de progresso</span>.
          </span>
        </li>
      </ul>
      {mode === 'release' && (
        <p className="mt-2.5 text-xs">Depois desta, as próximas atualizações instalam por cima.</p>
      )}
      {mode === 'temporary' && (
        <p className="mt-2.5 text-xs">Chave temporária: sem a chave fixa no GitHub, toda atualização pede isso.</p>
      )}
    </div>
  );
}

function InstallSteps({ mismatch }) {
  const titleId = useId();
  const steps = [DOWNLOAD_STEP, ...(mismatch ? [UNINSTALL_STEP] : []), ...INSTALL_STEPS];
  return (
    <div className="relative mt-3 rounded-2xl bg-white/5 px-3.5 py-3">
      <p id={titleId} className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">
        Como instalar
      </p>
      {/* role="list": alguns leitores de tela deixam de anunciar a lista quando ela não tem marcadores. */}
      <ol role="list" aria-labelledby={titleId} className="mt-2 space-y-2">
        {steps.map(([key, step], index) => (
          <li key={key} className="flex items-start gap-2.5 text-sm leading-snug text-zinc-200">
            <span
              aria-hidden
              className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full bg-gold-400/15 text-[11px] font-bold tabular-nums text-gold-200"
            >
              {index + 1}
            </span>
            <span className="min-w-0">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// Aviso de versão nova do app Android (no site, não aparece: lá quem avisa é o UpdatePrompt).
// - placement="register": no topo do Registrar, com "Depois", que esconde o aviso até sair um
//   build mais novo.
// - placement="settings": nos Ajustes, abaixo de "Procurar atualização"; aparece mesmo depois do
//   "Depois" (a pessoa foi procurar) e não tem esse botão.
// "Atualizar" abre o download do APK no navegador do sistema e o cartão passa a mostrar os passos
// da instalação. O download é sempre um arquivo dos releases do repositório do próprio app
// (lib/app-update.js confere o endereço), e a linha no rodapé lembra o que protege a instalação:
// o Android pede a confirmação e recusa um APK assinado com outra chave.
// A região aria-live fica sempre montada, para o leitor de tela anunciar o aviso quando ele chega
// depois da consulta.
export default function AppUpdateCard({ placement = 'register' }) {
  const { supported, update, dismissed, opened, openFailed } = useAppUpdate();
  const titleId = useId();
  const cardRef = useRef(null);
  const [busy, setBusy] = useState(false);

  if (!supported) return null;

  const inSettings = placement === 'settings';
  const visible = Boolean(update) && (inSettings || !dismissed);
  const Heading = inSettings ? 'h4' : 'h2';
  const size = visible ? formatSize(update.size) : null;

  const download = async () => {
    if (busy) return;
    tap();
    setBusy(true);
    try {
      await appUpdate.openDownload();
    } finally {
      setBusy(false);
    }
  };

  // O cartão some: se o foco estava nele, vai para o título da tela em vez de cair no <body>.
  const later = () => {
    const hadFocus = cardRef.current?.contains(document.activeElement);
    appUpdate.dismiss();
    if (hadFocus) document.querySelector('main [data-page-title]')?.focus({ preventScroll: true });
  };

  return (
    // Vazia, a região não ocupa espaço (mb-0 anula o espaçamento da pilha do Registrar).
    <div aria-live="polite" className={cx(!visible && 'mb-0', visible && inSettings && 'mt-3')}>
      {visible && (
        <Card
          ref={cardRef}
          highlight
          aria-labelledby={titleId}
          data-app-update={update.build}
          className="relative overflow-hidden motion-safe:animate-fade-up"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-gold-400/10 blur-3xl"
          />
          <div className="relative flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300 ring-1 ring-inset ring-gold-400/20">
              <Sparkles size={20} strokeWidth={2.2} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <Heading id={titleId} className="font-bold leading-tight text-zinc-100">
                Nova versão disponível
              </Heading>
              <p className="mt-0.5 text-sm tabular-nums text-zinc-400">
                Versão {versionLabel(update)}
                {size && ` · ${size}`}
              </p>
            </div>
          </div>

          {update.notes && (
            <p className="relative mt-3 text-sm leading-snug text-zinc-300">
              <span className="font-semibold text-gold-200">O que mudou:</span> {update.notes}
            </p>
          )}

          {update.mismatch && <SigningWarning mode={update.signing.mode} />}

          {opened && <InstallSteps mismatch={update.mismatch} />}

          {openFailed && (
            <p className="relative mt-3 flex gap-2 text-sm leading-snug text-orange-100">
              <TriangleAlert size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-orange-400" aria-hidden />
              <span className="min-w-0">
                Não foi possível abrir o navegador. Baixe o arquivo {APK_ASSET_NAME} em github.com, na página de
                releases do Diet Tracker.
              </span>
            </p>
          )}

          <div className="relative mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={download}
              aria-disabled={busy}
              className={cx(
                opened ? BUTTON.secondary : BUTTON.primary,
                'flex h-11 min-w-fit flex-1 items-center justify-center gap-2 rounded-2xl px-4 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
              )}
            >
              {busy ? (
                <Spinner size={18} />
              ) : opened ? (
                <RotateCw size={17} strokeWidth={2.4} aria-hidden />
              ) : (
                <ArrowDownToLine size={18} strokeWidth={2.4} aria-hidden />
              )}
              {opened ? 'Baixar de novo' : 'Atualizar'}
            </button>
            {!inSettings && (
              <button
                type="button"
                onClick={later}
                className={cx(
                  BUTTON.secondary,
                  'h-11 min-w-fit rounded-2xl px-5 font-bold transition-colors motion-reduce:transition-none',
                )}
              >
                Depois
              </button>
            )}
          </div>
          <p className="relative mt-3 flex items-start gap-2 text-xs leading-snug text-zinc-400">
            <ShieldCheck size={14} strokeWidth={2.2} className="mt-px shrink-0 text-gold-300" aria-hidden />
            <span className="min-w-0">
              O Android pede a sua confirmação antes de instalar e recusa um APK assinado com outra chave.
            </span>
          </p>
        </Card>
      )}
    </div>
  );
}
