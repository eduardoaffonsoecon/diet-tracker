import { CloudDownload, ImageOff } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { appLock } from '../../app-lock.js';
import { auth } from '../../cloud.js';
import { GOOGLE_CLIENT_ID } from '../../config.js';
import { cx } from '../../lib/cx.js';
import {
  PHOTO_MARK_KEY,
  WELCOME_KEY,
  missingPhotosSummary,
  parsePhotoMark,
  photoMarkCheck,
  welcomeActions,
  welcomeDecision,
  welcomeSummary,
} from '../../lib/data-safety.js';
import { drivePrefs } from '../../lib/drive-prefs.js';
import { LOCK_OFFER_KEY } from '../../lib/first-steps.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { useMeals } from '../meals/meal-store.js';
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

function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // idem
  }
}

const markSeen = () => store(WELCOME_KEY, 'seen');

// O que segura estas folhas: outra folha na tela (a pergunta da digital, por exemplo) e a marca de
// que essa pergunta já foi feita. Relido a cada mudança das folhas (elas ficam no <body>).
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

// A hora de abrir uma folha destas: sem outra folha na tela e sem a pergunta da digital por vir.
// No app Android, "Abrir com a digital?" vem primeiro (LockOffer.jsx).
function useQuiet() {
  const lock = useSyncExternalStore(appLock.subscribe, appLock.getState);
  const blockers = useBlockers();
  const lockComing =
    auth.signedInNow() && !blockers.lockAsked && lock.supported && !lock.enabled && lock.device?.available !== false;
  return !lockComing && !blockers.dialog;
}

// Abre Ajustes → Backup e fotos já no ponto: o seletor de arquivo do backup, ou o botão de conectar
// o Google Drive.
function openBackupAt(action, onOpenSettings) {
  onOpenSettings('backup');
  if (action === 'import') {
    whenPresent('[data-backup-import]').then((input) => input?.click());
  } else {
    whenPresent('[data-drive-backup] button').then((button) => {
      button?.scrollIntoView({ block: 'center' });
      button?.focus({ preventScroll: true });
    });
  }
}

// A folha das duas situações: o que aconteceu, e os botões que trazem o que falta.
//   actions      'import' e 'drive', na ordem (welcomeActions); labels: o texto de cada botão
//   onBring(a)   a pessoa escolheu trazer; onClose: "Agora não"
function BringSheet({ name, Icon, title, description, lead, actions, labels, onBring, onClose }) {
  const close = () => {
    onClose();
    // A folha abriu sem nada em foco: ao fechar, o foco vai para o título da tela.
    setTimeout(() => {
      if (document.activeElement === document.body)
        document.querySelector('main [data-page-title]')?.focus({ preventScroll: true });
    });
  };
  return (
    <ConfirmDialog
      open
      Icon={Icon}
      title={title}
      description={description}
      cancelLabel={actions.length ? 'Agora não' : 'Continuar'}
      onCancel={close}
    >
      <div data-bring-sheet={name} className="space-y-3">
        <p className="text-sm leading-snug text-zinc-300">{lead}</p>
        {actions.map((action, index) => (
          <button
            key={action}
            type="button"
            data-bring-action={action}
            data-autofocus={index === 0 ? '' : undefined}
            onClick={() => onBring(action)}
            className={cx(
              index === 0 ? BUTTON.primary : BUTTON.secondary,
              'flex min-h-12 w-full items-center justify-center rounded-2xl px-4 py-2 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
            )}
          >
            {labels[action]}
          </button>
        ))}
      </div>
    </ConfirmDialog>
  );
}

function Welcome({ loaded, status, entries, onOpenSettings, onSeen }) {
  const photos = usePhotos();
  const { hasDeviceData } = useBackupReminder();
  const driveConnected = useSyncExternalStore(drivePrefs.subscribe, driveConnectedNow);
  const quiet = useQuiet();
  const [open, setOpen] = useState(false);
  const decision = welcomeDecision({
    loginOn: true,
    firstRun: true,
    seen: false,
    loaded,
    status,
    days: entries.length,
  });

  // Só com o índice das fotos lido: é ele que diz se há o que oferecer para trazer.
  if (decision === 'show' && !open && quiet && photos.ready) setOpen(true);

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
  const source = actions.includes('drive')
    ? 'do seu Google Drive ou de um arquivo de backup'
    : 'do backup que você guardou';

  return (
    <BringSheet
      name="welcome"
      Icon={CloudDownload}
      title="Seus dados voltaram"
      description={welcomeSummary(entries)}
      lead={`Registros, passos, batimentos e metas vieram da sua conta.${
        actions.length ? ` As fotos e o registro privado não ficam nela: traga ${source}.` : ''
      }`}
      actions={actions}
      labels={{
        drive: 'Conectar o Google Drive',
        import: actions.length > 1 ? 'Importar um arquivo de backup' : 'Trazer fotos e registro privado',
      }}
      onBring={(action) => {
        onSeen();
        openBackupAt(action, onOpenSettings);
      }}
      onClose={onSeen}
    />
  );
}

// "As fotos não vieram junto": o app volta num celular novo pelo backup automático do Android, com
// os registros e os ajustes, mas sem as fotos (elas ficam fora dele). O aparelho lembra quantas
// fotos guardava (PHOTO_MARK_KEY); se abrir sem nenhuma, avisa uma vez e oferece trazê-las.
//   hold   outra folha destas ainda vai aparecer: espera
function MissingPhotos({ hold, onOpenSettings }) {
  const photos = usePhotos();
  const meals = useMeals();
  // As fotos de progresso e as de refeições contam juntas: nenhuma das duas entra no backup do Android.
  const ready = photos.ready && meals.ready;
  const count = photos.count + meals.count;
  const quiet = useQuiet();
  const [marked] = useState(() => parsePhotoMark(stored(PHOTO_MARK_KEY)));
  const [driveAtStart] = useState(driveConnectedNow);
  const [hadPhotos, setHadPhotos] = useState(false);
  const [told, setTold] = useState(false);
  const [open, setOpen] = useState(false);

  if (ready && count > 0 && !hadPhotos) setHadPhotos(true);
  const check = photoMarkCheck({
    ready,
    available: photos.available,
    count,
    marked,
    hadPhotos,
    driveConnected: driveAtStart,
    told,
  });
  if (check === 'missing' && !hold && quiet) {
    setOpen(true);
    setTold(true);
  }

  // A lembrança acompanha o acervo. Enquanto as fotos faltam, ela fica como estava; quem nunca
  // guardou foto não ganha lembrança nenhuma.
  useEffect(() => {
    if (check !== 'track') return;
    const current = stored(PHOTO_MARK_KEY);
    const next = String(count);
    if (current !== next && (current !== null || count > 0)) store(PHOTO_MARK_KEY, next);
  }, [check, count]);

  if (!open) return null;

  const actions = GOOGLE_CLIENT_ID ? ['drive', 'import'] : ['import'];
  return (
    <BringSheet
      name="missing-photos"
      Icon={ImageOff}
      title="As fotos não vieram junto"
      description={missingPhotosSummary(marked)}
      lead={`Costuma acontecer quando o app é restaurado em outro celular: os registros e os ajustes voltam, as fotos não. Traga ${
        actions.length > 1 ? 'do seu Google Drive ou de um arquivo de backup' : 'do backup que você guardou'
      }.`}
      actions={actions}
      labels={{
        drive: 'Conectar o Google Drive',
        import: actions.length > 1 ? 'Importar um arquivo de backup' : 'Trazer as fotos do backup',
      }}
      onBring={(action) => {
        setOpen(false);
        openBackupAt(action, onOpenSettings);
      }}
      onClose={() => setOpen(false)}
    />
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
  const welcoming = auth.enabled && firstRun && !seen;
  return (
    <>
      {welcoming && <Welcome {...props} onSeen={onSeen} />}
      <MissingPhotos hold={welcoming} onOpenSettings={props.onOpenSettings} />
    </>
  );
}
