import { CircleCheck, Copy, Send, ShieldCheck, Smartphone, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../../lib/cx.js';
import {
  NEW_PHONE_TITLE,
  describePrep,
  newPhoneSteps,
  newPhoneText,
  prepStepText,
  prepareSwitch,
} from '../../lib/data-safety.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { GOLD_ICON } from '../settings-ui.jsx';
import { BUTTON } from '../theme.js';
import { Spinner } from '../ui.jsx';
import { sendSteps, sendsByShare } from './send-steps.js';

const HEADING = 'text-[11px] font-bold uppercase tracking-widest text-zinc-400';

// Um item do resultado: visto dourado quando está guardado, alerta laranja quando falta.
function PrepItem({ item }) {
  const Icon = item.ok ? CircleCheck : TriangleAlert;
  return (
    <li data-prep-item={item.id} data-ok={item.ok} className="flex items-start gap-2.5">
      <Icon
        size={18}
        strokeWidth={2.3}
        className={cx('mt-0.5 shrink-0', item.ok ? 'text-gold-300' : 'text-orange-400')}
        aria-hidden
      />
      <p className="min-w-0 text-sm leading-snug">
        <span className="sr-only">{item.ok ? 'Pronto: ' : 'Falta: '}</span>
        <span className="block font-semibold text-zinc-100">{item.title}</span>
        <span className={cx('block', item.ok ? 'text-zinc-400' : 'text-orange-300')}>{item.detail}</span>
      </p>
    </li>
  );
}

// "Trocar de celular": a folha com o que fazer neste aparelho (um botão que deixa tudo guardado e
// mostra o que falta) e os três passos do aparelho novo. Aberta pelo painel "Seus dados".
//   onSync()         envia a fila e baixa a nuvem (do App)
//   readState()      o estado depois disso (de DataSafety.jsx; veja prepareSwitch)
//   syncDrive()      uma rodada do backup no Drive, ou null sem ele
//   runBackup(p)     faz o backup completo
//   loginOn, email   o login do app e a conta que está aberta
export default function SwitchPhoneSheet({
  onClose,
  onSync,
  readState,
  syncDrive,
  runBackup,
  loginOn,
  email,
  driveConnected,
  nothingToBring,
}) {
  const hereId = useId();
  const thereId = useId();
  const [step, setStep] = useState(null); // { id, progress } enquanto prepara
  const [result, setResult] = useState(null); // describePrep
  const [sent, setSent] = useState(null); // 'copied' | 'failed'
  const running = step !== null;
  const byShare = sendsByShare();
  const options = { loginOn, email, driveConnected, nothingToBring };

  const prepare = async () => {
    if (running) return;
    setResult(null);
    setStep({ id: 'cloud', progress: null });
    try {
      const outcome = await prepareSwitch({
        sync: onSync,
        readState,
        syncDrive,
        runBackup,
        onStep: (id, progress = null) => setStep({ id, progress }),
      });
      setResult(describePrep(outcome));
    } finally {
      setStep(null);
    }
  };

  const send = async () => {
    setSent(null);
    try {
      const outcome = await sendSteps({ text: newPhoneText(options), title: NEW_PHONE_TITLE });
      if (outcome === 'copied') setSent('copied');
    } catch {
      setSent('failed');
    }
  };

  return (
    <ConfirmDialog
      open
      Icon={Smartphone}
      iconClass={GOLD_ICON}
      title="Trocar de celular"
      description="Deixe tudo guardado neste e siga três passos no novo."
      cancelLabel="Fechar"
      busy={running}
      onCancel={onClose}
    >
      <div className="space-y-5" data-switch-sheet>
        <section aria-labelledby={hereId}>
          <h3 id={hereId} className={HEADING}>
            Neste celular
          </h3>
          <button
            type="button"
            data-autofocus
            data-prepare-switch
            onClick={prepare}
            aria-disabled={running}
            className={cx(
              BUTTON.primary,
              'mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 py-2 font-bold transition active:scale-[0.98] aria-disabled:opacity-80 motion-reduce:transition-none',
            )}
          >
            {running ? <Spinner size={18} /> : <ShieldCheck size={18} strokeWidth={2.4} aria-hidden />}
            {running ? 'Preparando…' : result ? 'Preparar de novo' : 'Preparar a troca'}
          </button>
          <div role="status" aria-live="polite" className="mt-2.5">
            {running && (
              <p data-prep-step className="text-sm leading-snug text-zinc-300">
                {prepStepText(step.id, step.progress)}
              </p>
            )}
            {!running && !result && (
              <p className="text-xs leading-snug text-zinc-400">
                Envia o que falta, confere a nuvem e guarda o que só existe neste celular.
              </p>
            )}
            {result && (
              <div data-prep-result data-ready={result.ready}>
                <ul role="list" className="space-y-2.5">
                  {result.items.map((item) => (
                    <PrepItem key={item.id} item={item} />
                  ))}
                </ul>
                <p
                  data-prep-verdict
                  className={cx(
                    'mt-3 rounded-2xl px-3 py-2.5 text-sm font-semibold leading-snug',
                    result.ready ? 'bg-gold-400/8 text-gold-200' : 'bg-orange-400/8 text-orange-300',
                  )}
                >
                  {result.verdict}
                </p>
              </div>
            )}
          </div>
        </section>

        <section aria-labelledby={thereId}>
          <h3 id={thereId} className={HEADING}>
            No celular novo
          </h3>
          <ol role="list" data-new-phone-steps className="mt-2 space-y-2.5">
            {newPhoneSteps(options).map((item, index) => (
              <li key={item.title} className="flex items-start gap-2.5">
                <span
                  aria-hidden
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gold-400/15 text-xs font-extrabold tabular-nums text-gold-300"
                >
                  {index + 1}
                </span>
                <p className="min-w-0 text-sm leading-snug">
                  <span className="sr-only">{index + 1}. </span>
                  <span className="block font-semibold text-zinc-100">{item.title}</span>
                  <span className="block wrap-anywhere text-zinc-400">{item.hint}</span>
                </p>
              </li>
            ))}
          </ol>
          <button
            type="button"
            data-send-steps
            onClick={send}
            className={cx(
              BUTTON.secondary,
              'mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 py-2 text-sm font-bold transition-colors motion-reduce:transition-none',
            )}
          >
            {byShare ? (
              <Send size={16} strokeWidth={2.4} aria-hidden />
            ) : (
              <Copy size={16} strokeWidth={2.4} aria-hidden />
            )}
            {byShare ? 'Enviar para mim' : 'Copiar estas instruções'}
          </button>
          <p role="status" aria-live="polite" data-send-status className="mt-1.5 min-h-4 text-xs text-zinc-400">
            {sent === 'copied' && 'Instruções copiadas. Cole numa conversa com você mesmo.'}
            {sent === 'failed' && 'Não deu para enviar as instruções. Tente de novo.'}
          </p>
        </section>
      </div>
    </ConfirmDialog>
  );
}
