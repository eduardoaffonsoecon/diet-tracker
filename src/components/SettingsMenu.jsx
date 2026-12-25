import { ChevronRight, DatabaseBackup, Footprints, Info, ShieldCheck, SunMoon, Target, UserRound } from 'lucide-react';
import { useId, useSyncExternalStore } from 'react';
import { appLock } from '../app-lock.js';
import { auth, cloud } from '../cloud.js';
import { lastBackupAge } from '../lib/backup-reminder.js';
import { cx } from '../lib/cx.js';
import { hapticsEnabled } from '../lib/haptics.js';
import { formatSteps } from '../lib/steps.js';
import { themeMode } from '../lib/theme-mode.js';
import { hasWeightGoal } from '../lib/weight-goal.js';
import { formatWeight } from '../lib/weight.js';
import { WEIGH_IN_WEEKDAYS, normalizeWeighInDay } from '../lib/weighin.js';
import { useAppUpdate } from './app-update.js';
import { SETTINGS_PAGES } from './settings-pages.js';
import { GOLD_ICON, RowIcon, pressableRow } from './settings-ui.jsx';
import { useSteps } from './steps-context.js';
import { Card } from './ui.jsx';
import { useBackupReminder } from './use-backup-reminder.js';
import { usePrivatePrefs } from './use-private-log.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const onOff = (on) => (on ? 'ligado' : 'desligado');

const ICONS = {
  conta: UserRound,
  metas: Target,
  passos: Footprints,
  aparencia: SunMoon,
  seguranca: ShieldCheck,
  backup: DatabaseBackup,
  sobre: Info,
};

// O que pede atenção muda a cor do ícone e do texto da linha; o resto fica neutro.
const TONES = {
  calm: { hint: 'text-zinc-400', icon: GOLD_ICON },
  good: { hint: 'text-gold-300', icon: GOLD_ICON },
  warn: { hint: 'text-orange-300', icon: 'bg-orange-400/12 text-orange-400 ring-1 ring-inset ring-orange-400/20' },
  error: { hint: 'text-rose-300', icon: 'bg-rose-400/12 text-rose-300 ring-1 ring-inset ring-rose-400/20' },
};

// A situação de cada página, em uma linha: { hint, tone }.

function useAccountState(protection) {
  const { user } = useSyncExternalStore(auth.subscribe, auth.state);
  const denied = useSyncExternalStore(cloud.onAccessChange, cloud.accessDenied);
  if (!auth.enabled) return { hint: 'Proteção com login desligada', tone: 'warn' };
  if (denied) return { hint: 'O banco recusou o acesso desta conta', tone: 'error' };
  if (protection.status === 'open') return { hint: 'Banco aberto: proteja seus dados', tone: 'warn' };
  return { hint: user?.email || 'Conta conectada' };
}

function describeGoals({ cheatLimitPerWeek, weighInDay, weightGoal }) {
  const first = hasWeightGoal(weightGoal)
    ? `Meta de ${formatWeight(weightGoal.target)} kg`
    : plural(cheatLimitPerWeek, 'refeição livre', 'refeições livres');
  return { hint: `${first} · pesagem ${WEIGH_IN_WEEKDAYS[normalizeWeighInDay(weighInDay)].on}` };
}

const HEALTH_MISSING = ['needs_permission', 'not_installed', 'needs_update'];
const blocked = (permission) => permission === 'prompt' || permission === 'denied';

function useStepsState({ stepGoal, walkPlan, logReminder }) {
  const { health, notifications, logNotifications } = useSteps();
  if ((walkPlan.enabled && blocked(notifications)) || (logReminder.enabled && blocked(logNotifications))) {
    return { hint: 'Permita as notificações dos lembretes', tone: 'warn' };
  }
  if (HEALTH_MISSING.includes(health)) return { hint: 'Samsung Health não conectado', tone: 'warn' };
  const reminders = [walkPlan, logReminder].filter((reminder) => reminder.enabled).length;
  return {
    hint: `${formatSteps(stepGoal)} passos por dia · ${reminders ? plural(reminders, 'lembrete', 'lembretes') : 'sem lembretes'}`,
  };
}

const THEMES = { dark: 'Tema escuro', light: 'Tema claro', auto: 'Tema automático' };

function describeAppearance() {
  return { hint: `${THEMES[themeMode()]} · vibração ${hapticsEnabled() ? 'ligada' : 'desligada'}` };
}

function useSecurityState() {
  const lock = useSyncExternalStore(appLock.subscribe, appLock.getState);
  const { enabled } = usePrivatePrefs();
  // O bloqueio só existe no app Android; no site, a página tem só o registro privado.
  return { hint: lock.supported ? `Bloqueio do app ${onOff(lock.enabled)}` : `Registro privado ${onOff(enabled)}` };
}

// `drive`: a situação do backup no Google Drive (describeDriveStatus), ou null com ele desligado.
function useBackupState(drive, cloudCovered) {
  const { lastBackupAt, now, unsaved } = useBackupReminder({ cloudCovered });
  if (drive?.tone === 'warn') return { hint: 'Reconecte o Google Drive', tone: 'warn' };
  if (drive?.tone === 'error') return { hint: 'O backup no Drive precisa de atenção', tone: 'error' };
  if (drive) return { hint: drive.text };
  const age = lastBackupAge(lastBackupAt, now);
  return { hint: age ? `Último backup: ${age}` : 'Nenhum backup feito ainda', tone: unsaved ? 'warn' : 'calm' };
}

function useAboutState({ sync, pendingCount, version }) {
  const { supported, installed, update } = useAppUpdate();
  if (supported && update) return { hint: 'Nova versão disponível', tone: 'good' };
  if (sync.tone === 'error') return { hint: sync.label, tone: 'error' };
  if (pendingCount) return { hint: plural(pendingCount, 'alteração pendente', 'alterações pendentes') };
  return { hint: `${sync.label} · versão ${supported ? installed.version : version}` };
}

function MenuRow({ page, state, onOpen }) {
  const titleId = useId();
  const hintId = useId();
  const tone = TONES[state.tone ?? 'calm'];
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(page)}
        aria-labelledby={titleId}
        aria-describedby={hintId}
        data-settings-row={page}
        data-tone={state.tone ?? 'calm'}
        className={pressableRow}
      >
        <RowIcon Icon={ICONS[page]} className={tone.icon} />
        <span className="min-w-0 flex-1">
          <span id={titleId} className="block font-semibold leading-tight text-zinc-100">
            {SETTINGS_PAGES[page]}
          </span>
          <span id={hintId} className={cx('mt-0.5 block text-xs leading-snug wrap-anywhere', tone.hint)}>
            {state.hint}
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
      </button>
    </li>
  );
}

// O menu de Ajustes: uma linha por página (settings-pages.js), com a situação atual de cada uma.
export default function SettingsMenu({
  settings,
  protection,
  drive,
  driveCovered,
  sync,
  pendingCount,
  version,
  onOpen,
}) {
  const states = {
    conta: useAccountState(protection),
    metas: describeGoals(settings),
    passos: useStepsState(settings),
    aparencia: describeAppearance(),
    seguranca: useSecurityState(),
    backup: useBackupState(drive, driveCovered),
    sobre: useAboutState({ sync, pendingCount, version }),
  };
  const groups = [
    ['conta', 'metas', 'passos'],
    ['aparencia', 'seguranca', 'backup', 'sobre'],
  ];
  return (
    <div className="space-y-3" data-settings-menu>
      {groups.map((pages) => (
        <Card key={pages[0]} className="overflow-hidden p-0!">
          <ul role="list" className="divide-y divide-white/6">
            {pages.map((page) => (
              <MenuRow key={page} page={page} state={states[page]} onOpen={onOpen} />
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
