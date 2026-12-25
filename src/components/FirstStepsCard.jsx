import { BellRing, Check, Fingerprint, ShieldAlert } from 'lucide-react';
import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { appLock } from '../app-lock.js';
import { auth, bankCheck } from '../cloud.js';
import { firstStepsStore } from '../first-steps.js';
import { cx } from '../lib/cx.js';
import { firstSteps } from '../lib/first-steps.js';
import { toggleAppLock } from './lock-toggle.js';
import { useSteps } from './steps-context.js';
import { BUTTON } from './theme.js';
import { Card, Spinner } from './ui.jsx';
import { useLogReminderToggle } from './use-log-reminder-toggle.js';

const useStore = (store, read) => useSyncExternalStore(store.subscribe, read);

// Um passo já feito, ou que ainda vem depois: uma linha curta.
function StepLine({ title, done }) {
  return (
    <li className="flex items-center gap-2.5 text-[13px] leading-5 text-zinc-400" data-done={done}>
      <span className="grid w-9 shrink-0 place-items-center">
        <span
          aria-hidden
          className={cx(
            'grid h-4.5 w-4.5 place-items-center rounded-full',
            done ? 'bg-gold-400/15 text-gold-300' : 'ring-1 ring-inset ring-zinc-500',
          )}
        >
          {done && <Check size={12} strokeWidth={3} />}
        </span>
      </span>
      <span className="min-w-0">
        {title}
        <span className="sr-only">{done ? ', feito' : ', a fazer'}</span>
      </span>
    </li>
  );
}

// O passo da vez, com o seu botão.
function CurrentStep({ Icon, title, hint, action, busy, onClick }) {
  return (
    <li aria-current="step" className="flex items-center gap-2.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold-400/15 text-gold-300">
        <Icon size={18} strokeWidth={2.2} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold leading-tight text-zinc-50 max-[359px]:text-sm">{title}</span>
        <span className="mt-0.5 block text-xs leading-snug text-zinc-400">{hint}</span>
      </span>
      <button
        type="button"
        onClick={busy ? undefined : onClick}
        aria-disabled={busy}
        aria-label={`${action}: ${title}`}
        className={cx(
          BUTTON.primary,
          "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition max-[359px]:px-3 active:scale-[0.97] before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] motion-reduce:transition-none",
        )}
      >
        {busy && <Spinner size={14} />}
        {action}
      </button>
    </li>
  );
}

// "Primeiros passos", no topo do Registrar enquanto falta algum: um passo por vez em destaque e os
// outros em linhas curtas. As regras (e quando o cartão espera para aparecer) estão em
// lib/first-steps.js; o que ele precisa saber é conferido por useFirstStepsCheck (src/first-steps.js).
// "Dispensar" encerra de vez; com tudo feito, ele se encerra sozinho.
export default function FirstStepsCard({ settings, onSettingsChange, onOpenSettings, notify }) {
  const titleId = useId();
  const titleRef = useRef(null);
  const acted = useRef(false);
  const closed = useStore(firstStepsStore, firstStepsStore.get);
  const bank = useStore(bankCheck, bankCheck.getState);
  const lock = useStore(appLock, appLock.getState);
  const { isNative, health, logNotifications } = useSteps();
  const reminder = settings.logReminder;
  const { asking, toggle: toggleReminder } = useLogReminderToggle({ reminder, onSettingsChange, notify });

  const { ready, steps, current, position, finished } = firstSteps({
    bank: { ...bank, signedIn: auth.enabled && Boolean(auth.user()) },
    lock,
    reminder: {
      isNative,
      enabled: reminder.enabled,
      // Os status das notificações chegam junto com o do Health Connect (steps-context.js).
      notifications: health === 'checking' ? 'checking' : logNotifications,
    },
  });
  const visible = !closed && ready && current !== null;

  useEffect(() => {
    if (finished && !closed) firstStepsStore.set('finished');
  }, [finished, closed]);

  // O botão tocado some quando o passo muda (ou o cartão se despede): o foco vai para o título do
  // cartão, ou para o da tela, em vez de cair no <body>.
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    (titleRef.current ?? document.querySelector('main [data-page-title]'))?.focus({ preventScroll: true });
  }, [visible, current]);

  if (!visible) return null;

  const details = {
    bank: {
      Icon: ShieldAlert,
      title: 'Fechar o banco',
      hint: 'Proteja os seus dados',
      action: 'Começar',
      onClick: () => onOpenSettings('conta'),
    },
    lock: {
      Icon: Fingerprint,
      title: 'Abrir com a digital',
      hint: 'Sem digitar a senha',
      action: 'Ativar',
      onClick: async () => {
        acted.current = true;
        const { ok, problem } = await toggleAppLock({ lock: appLock, on: true, notify });
        if (ok) return;
        acted.current = false;
        if (problem) notify(problem, 'error');
      },
    },
    reminder: {
      Icon: BellRing,
      title: 'Lembrete diário',
      hint: `Às ${reminder.time}, se faltar o registro`,
      action: 'Ativar',
      busy: asking,
      onClick: async () => {
        acted.current = true;
        if (await toggleReminder(true)) notify(`Lembrete ligado: todo dia às ${reminder.time}`);
        else acted.current = false;
      },
    },
  };

  const dismiss = () => {
    acted.current = true;
    firstStepsStore.set('dismissed');
    notify('Tudo isso continua em Ajustes', 'neutral');
  };

  return (
    <Card
      highlight
      aria-labelledby={titleId}
      data-first-steps
      className="px-3.5! pb-3.5! pt-2.5! motion-safe:animate-fade-up"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          className="text-[11px] font-bold uppercase tracking-widest text-zinc-400 outline-hidden"
        >
          Primeiros passos
          {steps.length > 1 && (
            <span className="whitespace-nowrap text-gold-300">
              <span aria-hidden> · </span>
              <span className="sr-only">, passo </span>
              {position} de {steps.length}
            </span>
          )}
        </h2>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dispensar os primeiros passos"
          className="relative -mr-1.5 rounded-lg px-1.5 py-1 text-xs font-semibold text-zinc-400 transition-colors before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] hover:text-zinc-100 motion-reduce:transition-none"
        >
          Dispensar
        </button>
      </div>
      <ol className="mt-2 space-y-1.5">
        {steps.map(({ id, done }) =>
          id === current ? (
            <CurrentStep key={id} {...details[id]} />
          ) : (
            <StepLine key={id} title={details[id].title} done={done} />
          ),
        )}
      </ol>
    </Card>
  );
}
