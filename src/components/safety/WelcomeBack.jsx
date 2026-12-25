import { CloudDownload } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { appLock } from '../../app-lock.js';
import { auth } from '../../cloud.js';
import { GOOGLE_CLIENT_ID } from '../../config.js';
import { cx } from '../../lib/cx.js';
import { WELCOME_KEY, welcomeActions, welcomeDecision, welcomeSummary } from '../../lib/data-safety.js';
import { drivePrefs } from '../../lib/drive-prefs.js';
import { LOCK_OFFER_KEY } from '../../lib/first-steps.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { usePhotos } from '../photos/photo-store.js';
import { BUTTON } from '../theme.js';
import { useBackupReminder } from '../use-backup-reminder.js';

function stored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return 'blocked'; // sem armazenamento não dá para lembrar: melhor não mostrar sempre
  }
}

function markSeen() {
  try {
    localStorage.setItem(WELCOME_KEY, 'seen');
  } catch {
    // idem
  }
}

// O que segura as boas-vindas: outra folha na tela (a pergunta da digital, por exemplo) e a marca
// de que essa pergunta já foi feita. Relido a cada mudança das folhas (elas ficam no <body>).
const readBlockers = () => ({
  dialog: document.querySelector('[role="dialog"]') !== null,
  lockAsked: stored(LOCK_OFFER_KEY) !== null,
});

function useBlockers() {
  const [blockers, setBlockers] = useState(readBlockers);
  useEffect(() => {
    const refresh = () =>
      setBlockers((current) => {
        const next = readBlockers();
        return next.dialog === current.dialog && next.lockAsked === current.lockAsked ? current : next;
      });
    const observer = new MutationObserver(refresh);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return blockers;
}

// Espera o elemento aparecer na tela (a página de Ajustes é carregada na hora) e o entrega.
function whenPresent(selector, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const found = document.querySelector(selector);
    if (found) {
      resolve(found);
      return;
    }
    const finish = (element) => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(element);
    };
    const observer = new MutationObserver(() => {
      const element = document.querySelector(selector);
      if (element) finish(element);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(() => finish(null), timeoutMs);
  });
}

const driveConnectedNow = () => drivePrefs.get().connected;

function Welcome({ loaded, status, entries, onOpenSettings, onSeen }) {
  const lock = useSyncExternalStore(appLock.subscribe, appLock.getState);
  const photos = usePhotos();
  const { hasDeviceData } = useBackupReminder();
  const driveConnected = useSyncExternalStore(drivePrefs.subscribe, driveConnectedNow);
  const blockers = useBlockers();
  const [open, setOpen] = useState(false);
  const decision = welcomeDecision({
    loginOn: true,
    firstRun: true,
    seen: false,
    loaded,
    status,
    days: entries.length,
  });
  // No app Android, "Abrir com a digital?" vem primeiro (LockOffer.jsx): enquanto ela ainda pode
  // aparecer, as boas-vindas esperam.
  const lockComing =
    auth.signedInNow() && !blockers.lockAsked && lock.supported && !lock.enabled && lock.device?.available !== false;

  // Só com o índice das fotos lido: é ele que diz se há o que oferecer para trazer.
  if (decision === 'show' && !open && !lockComing && !blockers.dialog && photos.ready) setOpen(true);

  // Uma vez por aparelho: a marca fica gravada assim que a folha abre, ou quando a nuvem responde
  // que a conta está vazia (conta nova: não há o que festejar).
  useEffect(() => {
    if (open) markSeen();
  }, [open]);
  useEffect(() => {
    if (decision === 'skip') onSeen();
  }, [decision, onSeen]);

  if (!open) return null;

  const actions = welcomeActions({
    deviceReady: photos.ready,
    hasDeviceData,
    driveConfigured: Boolean(GOOGLE_CLIENT_ID),
    driveConnected,
  });

  const close = () => {
    onSeen();
    // A folha abriu logo depois do login, sem nada em foco: ao fechar, o foco vai para o título da tela.
    setTimeout(() => {
      if (document.activeElement === document.body)
        document.querySelector('main [data-page-title]')?.focus({ preventScroll: true });
    });
  };

  // Abre Ajustes → Backup e fotos já no ponto: o seletor de arquivo do backup, ou o botão de
  // conectar o Google Drive.
  const bring = (action) => {
    onSeen();
    onOpenSettings('backup');
    if (action === 'import') {
      whenPresent('[data-backup-import]').then((input) => input?.click());
    } else {
      whenPresent('[data-drive-backup] button').then((button) => {
        button?.scrollIntoView({ block: 'center' });
        button?.focus({ preventScroll: true });
      });
    }
  };

  const LABELS = {
    drive: 'Conectar o Google Drive',
    import: actions.length > 1 ? 'Importar um arquivo de backup' : 'Trazer fotos e registro privado',
  };

  return (
    <ConfirmDialog
      open
      Icon={CloudDownload}
      title="Seus dados voltaram"
      description={welcomeSummary(entries)}
      cancelLabel={actions.length ? 'Agora não' : 'Continuar'}
      onCancel={close}
    >
      <div data-welcome-back className="space-y-3">
        <p className="text-sm leading-snug text-zinc-300">
          Registros, passos, batimentos e metas vieram da sua conta.
          {actions.length > 0 &&
            ` As fotos e o registro privado não ficam nela: traga ${
              actions.includes('drive')
                ? 'do seu Google Drive ou de um arquivo de backup'
                : 'do backup que você guardou'
            }.`}
        </p>
        {actions.map((action, index) => (
          <button
            key={action}
            type="button"
            data-welcome-action={action}
            data-autofocus={index === 0 ? '' : undefined}
            onClick={() => bring(action)}
            className={cx(
              index === 0 ? BUTTON.primary : BUTTON.secondary,
              'flex min-h-12 w-full items-center justify-center rounded-2xl px-4 py-2 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
            )}
          >
            {LABELS[action]}
          </button>
        ))}
      </div>
    </ConfirmDialog>
  );
}

// Boas-vindas no aparelho novo: "Seus dados voltaram". Uma folha, uma vez por aparelho, quando a
// pessoa entra num aparelho sem dados locais e a nuvem traz registros (a regra: welcomeDecision, em
// lib/data-safety.js). Se o aparelho não tem fotos nem registro privado, oferece trazê-los.
// Não aparece para uma conta nova e vazia, nem com o login desligado.
//   firstRun               este aparelho nunca tinha carregado os registros (do App)
//   loaded, status         a primeira carga e a sincronização dos registros
//   entries                os registros
//   onOpenSettings(page)   abre uma página de Ajustes
export default function WelcomeBack({ firstRun, ...props }) {
  const [seen, setSeen] = useState(() => stored(WELCOME_KEY) !== null);
  const [onSeen] = useState(() => () => {
    markSeen();
    setSeen(true);
  });
  if (!auth.enabled || !firstRun || seen) return null;
  return <Welcome {...props} onSeen={onSeen} />;
}
