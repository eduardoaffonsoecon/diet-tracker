import { CircleAlert, Fingerprint } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { appLock } from '../app-lock.js';
import { auth } from '../cloud.js';
import { LOCK_OFFER_KEY, shouldOfferLock } from '../lib/first-steps.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { toggleAppLock } from './lock-toggle.js';

function readAsked() {
  try {
    return localStorage.getItem(LOCK_OFFER_KEY) === '1';
  } catch {
    return true; // sem armazenamento não dá para lembrar da resposta: melhor não perguntar sempre
  }
}

function writeAsked() {
  try {
    localStorage.setItem(LOCK_OFFER_KEY, '1');
  } catch {
    // idem
  }
}

// "Abrir com a digital?": a folha que aparece uma vez por aparelho, logo depois de criar a conta ou
// entrar, no app Android (quando perguntar: shouldOfferLock, em lib/first-steps.js). Ativar é o mesmo
// bloqueio do app de Ajustes → Segurança: a sessão já fica guardada, e a digital passa a abrir o app.
// A senha não é guardada em lugar nenhum. No site, nada disso aparece.
export default function LockOffer({ notify, lock = appLock }) {
  const state = useSyncExternalStore(lock.subscribe, lock.getState);
  const [asked, setAsked] = useState(readAsked);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState(null);
  const signedInNow = auth.signedInNow();
  const waiting = signedInNow && !asked && state.supported && !state.enabled;

  // O celular consegue confirmar quem é?
  useEffect(() => {
    if (waiting) lock.refreshDevice();
  }, [lock, waiting]);

  if (shouldOfferLock({ signedInNow, asked, lock: state })) {
    setAsked(true);
    setOpen(true);
  }
  useEffect(() => {
    if (open) writeAsked();
  }, [open]);

  const close = () => {
    setOpen(false);
    // A folha abriu logo depois do login, sem nada em foco: ao fechar, o foco vai para o título da tela.
    setTimeout(() => {
      if (document.activeElement === document.body)
        document.querySelector('main [data-page-title]')?.focus({ preventScroll: true });
    });
  };

  const enable = async () => {
    setProblem(null);
    const result = await toggleAppLock({ lock, on: true, notify });
    if (result.ok) close();
    else setProblem(result.problem);
  };

  return (
    <ConfirmDialog
      open={open}
      Icon={Fingerprint}
      title="Abrir com a digital?"
      description="Da próxima vez, o app abre com a sua digital, sem digitar a senha."
      confirmLabel="Ativar digital"
      cancelLabel="Agora não"
      onConfirm={enable}
      onCancel={close}
    >
      {problem && (
        <p
          role="alert"
          className="flex gap-2.5 rounded-2xl bg-rose-500/10 px-3.5 py-3 text-sm leading-snug text-rose-200"
        >
          <CircleAlert size={16} strokeWidth={2.3} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />
          <span>{problem}</span>
        </p>
      )}
    </ConfirmDialog>
  );
}
