/* global __APP_VERSION__ */
import {
  ChevronLeft,
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  RefreshCw,
  SunMoon,
  UserRound,
  Vibrate,
} from 'lucide-react';
import { useState } from 'react';
import { auth } from '../cloud.js';
import { cx } from '../lib/cx.js';
import { hapticsEnabled, hapticsHint, setHapticsEnabled } from '../lib/haptics.js';
import { SETTINGS_FIELDS } from '../lib/settings.js';
import { themeMode } from '../lib/theme-mode.js';
import { themeControl } from '../theme-mode.js';
import AccountSection from './AccountSection.jsx';
import AppUpdateCard from './AppUpdateCard.jsx';
import AppVersionRows from './AppVersionRows.jsx';
import BackupSection from './BackupSection.jsx';
import DriveBackupSection, { DrivePhotosHint } from './DriveBackupSection.jsx';
import HabitsSettings from './habits/HabitsSettings.jsx';
import LogReminderSettings from './LogReminderSettings.jsx';
import PhotosSettings from './photos/PhotosSettings.jsx';
import PrivateSettings from './PrivateSettings.jsx';
import DataSafety from './safety/DataSafety.jsx';
import { useDataSafety } from './safety/use-data-safety.js';
import SecuritySettings from './SecuritySettings.jsx';
import { SETTINGS_PAGES, SettingsPageContext } from './settings-pages.js';
import { GOLD_ICON, RowIcon, RowText, Section, pressableRow, rowClass } from './settings-ui.jsx';
import SettingsMenu from './SettingsMenu.jsx';
import Stepper from './Stepper.jsx';
import { HABITS } from './theme.js';
import ThemeCards from './ThemeCards.jsx';
import { switchTheme } from './theme-switch.js';
import { Card, Spinner, Switch } from './ui.jsx';
import { useFullBackupRun } from './use-backup.js';
import { driveActions, useDriveBackup, useDriveCovered } from './use-drive-backup.js';
import { useProtection } from './use-protection.js';
import WalkSettings, { NotificationStatus, StepsSettings } from './WalkSettings.jsx';
import WeighInSettings from './WeighInSettings.jsx';

// Versão do package.json, injetada pelo Vite (vite.config.js → define).
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const SYNC_STATES = {
  syncing: { label: 'Sincronizando…', className: 'text-zinc-300', Icon: null },
  synced: { label: 'Tudo sincronizado', className: 'text-gold-300', Icon: CloudCheck },
  pending: { label: 'Envio pendente', className: 'text-orange-400', Icon: CloudUpload },
  offline: { label: 'Offline', className: 'text-zinc-400', Icon: CloudOff },
  // Login ligado e o banco recusando a conta (veja a página Conta).
  denied: { label: 'Acesso negado pelo banco', className: 'text-rose-300', Icon: CloudAlert, tone: 'error' },
};

// `label` nomeia o seletor para leitores de tela ("Aumentar refeições livres por semana");
// o título visível fica curto para caber numa linha no celular.
function GoalRow({ habit, field, title, hint, label, value, onChange }) {
  const { min, max } = SETTINGS_FIELDS[field];
  return (
    <div className={rowClass}>
      <RowIcon Icon={habit.Icon} className={habit.badge} />
      <RowText title={title} hint={hint} />
      <Stepper
        label={label}
        value={value}
        min={min}
        max={max}
        accentClass={value ? habit.text : 'text-zinc-400'}
        onChange={(next) => onChange({ [field]: next })}
      />
    </div>
  );
}

// Refeições livres e dias de exercício por semana.
function GoalsSection({ settings, onSettingsChange }) {
  return (
    <Section title="Metas da semana">
      <Card className="divide-y divide-white/6 overflow-hidden p-0!">
        <GoalRow
          habit={HABITS.cheat}
          field="cheatLimitPerWeek"
          title="Refeições livres"
          hint="Máximo por semana"
          label="Refeições livres por semana"
          value={settings.cheatLimitPerWeek}
          onChange={onSettingsChange}
        />
        <GoalRow
          habit={HABITS.exercise}
          field="exerciseDaysPerWeek"
          title="Dias de exercício"
          hint="Meta por semana"
          label="Dias de exercício por semana"
          value={settings.exerciseDaysPerWeek}
          onChange={onSettingsChange}
        />
      </Card>
    </Section>
  );
}

// Tema e vibração: valem só neste aparelho.
function AppearanceSection() {
  const [haptics, setHaptics] = useState(() => hapticsEnabled());
  const [theme, setTheme] = useState(() => themeMode());

  const toggleHaptics = (on) => {
    setHapticsEnabled(on);
    setHaptics(on);
  };

  return (
    <Card className="divide-y divide-white/6 overflow-hidden p-0!">
      <div>
        <div className={rowClass}>
          <RowIcon Icon={SunMoon} className={GOLD_ICON} />
          <RowText
            title="Tema"
            hint={theme === 'auto' ? 'Acompanha o tema do aparelho' : 'Preto e dourado ou branco e dourado'}
          />
        </div>
        <div className="px-3.5 pb-3.5">
          <ThemeCards
            value={theme}
            onChange={(mode) => {
              setTheme(mode);
              switchTheme(() => themeControl.set(mode));
            }}
          />
        </div>
      </div>
      {/* O rótulo cobre a linha inteira: tocar em qualquer ponto alterna o switch. */}
      <label className={cx(rowClass, 'cursor-pointer')}>
        <RowIcon Icon={Vibrate} className={GOLD_ICON} />
        <RowText title="Vibração ao tocar" hint={hapticsHint()} />
        <Switch label="Vibração ao tocar" checked={haptics} onChange={toggleHaptics} />
      </label>
    </Card>
  );
}

// Sincronização, ID, versão e atualização do app.
function AboutSection({ sync, syncing, pendingCount, onSync, syncDisabled, userId }) {
  return (
    <div>
      <Card className="divide-y divide-white/6 overflow-hidden p-0!">
        <button
          type="button"
          onClick={syncDisabled ? undefined : onSync}
          aria-disabled={syncDisabled}
          className={pressableRow}
        >
          <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/6', sync.className)}>
            {sync.Icon ? <sync.Icon size={19} strokeWidth={2.2} aria-hidden /> : <Spinner size={19} />}
          </span>
          <span className="min-w-0 flex-1" aria-live="polite">
            <span className={cx('block font-semibold leading-tight', sync.className)}>{sync.label}</span>
            <span className="mt-0.5 block text-xs text-zinc-400">
              {pendingCount
                ? plural(pendingCount, 'alteração pendente', 'alterações pendentes')
                : 'Nenhuma alteração pendente'}
            </span>
          </span>
          <span className="sr-only">. Toque para sincronizar</span>
          <span
            aria-hidden
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/6 text-zinc-300"
            title="Sincronizar"
          >
            <RefreshCw size={17} strokeWidth={2.4} className={cx(syncing && 'motion-safe:animate-spin')} />
          </span>
        </button>
        <div className={rowClass}>
          <RowIcon Icon={UserRound} className="bg-white/6 text-zinc-300" />
          <RowText title="ID de usuário" hint="Quem usar o mesmo ID vê os mesmos dados" />
          <span className="max-w-[40%] truncate font-mono text-sm text-zinc-300">{userId}</span>
        </div>
        {/* No app Android: a versão instalada e "Procurar atualização". */}
        <AppVersionRows webVersion={APP_VERSION} />
      </Card>
      <AppUpdateCard placement="settings" />
    </div>
  );
}

// Tela de Ajustes: o menu ou, com `page` (um id de settings-pages.js), a página daquele assunto.
// Quem abre, volta e cuida do foco e da rolagem é o App.jsx.
export default function SettingsView({
  page,
  onOpenPage,
  onBack,
  settings,
  onSettingsChange,
  entries,
  onImport,
  status,
  pendingCount,
  held = 0,
  onSync,
  syncDisabled,
  userId,
  notify,
}) {
  const protection = useProtection(auth.enabled);
  const drive = useDriveBackup();
  // Onde está cada grupo de dados: o painel "Seus dados" e a linha "Backup e fotos" do menu.
  const safety = useDataSafety({ loginOn: auth.enabled, status, pendingCount, held, drive });
  const runBackup = useFullBackupRun({ entries, settings });
  // O backup no Drive está ligado e em dia: nada alerta sobre o que só está aqui.
  const driveCovered = useDriveCovered();
  const sync = SYNC_STATES[status] ?? SYNC_STATES.synced;
  const title = page ? SETTINGS_PAGES[page] : 'Ajustes';

  const pages = {
    conta: () => <AccountSection pendingCount={pendingCount} notify={notify} protection={protection} />,
    metas: () => (
      <>
        <GoalsSection settings={settings} onSettingsChange={onSettingsChange} />
        <HabitsSettings settings={settings} onSettingsChange={onSettingsChange} notify={notify} />
        <WeighInSettings settings={settings} entries={entries} onSettingsChange={onSettingsChange} />
      </>
    ),
    passos: () => (
      <>
        <StepsSettings settings={settings} onSettingsChange={onSettingsChange} />
        <Section title="Lembretes">
          <div className="space-y-3">
            <WalkSettings settings={settings} onSettingsChange={onSettingsChange} notify={notify} />
            <LogReminderSettings
              settings={settings}
              onSettingsChange={onSettingsChange}
              entries={entries}
              notify={notify}
            />
            <NotificationStatus />
          </div>
        </Section>
      </>
    ),
    aparencia: () => <AppearanceSection />,
    seguranca: () => (
      <>
        <SecuritySettings notify={notify} />
        <PrivateSettings />
      </>
    ),
    backup: () => (
      <>
        <DataSafety
          safety={safety}
          status={status}
          pendingCount={pendingCount}
          held={held}
          days={entries.length}
          onSync={onSync}
          onOpenPage={onOpenPage}
          notify={notify}
          drive={drive}
          driveActions={drive.available ? driveActions : null}
          runBackup={runBackup}
          loginOn={auth.enabled}
          email={auth.user()?.email || null}
        />
        <BackupSection
          settings={settings}
          entries={entries}
          onImport={onImport}
          notify={notify}
          userId={userId}
          cloudCovered={driveCovered}
        />
        <DriveBackupSection notify={notify} />
        <PhotosSettings backupStatus={<DrivePhotosHint />} />
      </>
    ),
    sobre: () => (
      <AboutSection
        sync={sync}
        syncing={status === 'syncing'}
        pendingCount={pendingCount}
        onSync={onSync}
        syncDisabled={syncDisabled}
        userId={userId}
      />
    ),
  };

  return (
    // A key troca a tela inteira: o título novo recebe o foco. Quem anima a entrada é o App.jsx.
    <div key={page ?? 'menu'} className="space-y-5" data-settings-page={page ?? 'menu'}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Voltar"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/8 bg-white/4 text-zinc-300 transition-colors hover:bg-white/8 hover:text-zinc-100"
        >
          <ChevronLeft size={22} strokeWidth={2.4} aria-hidden />
        </button>
        <h2
          tabIndex={-1}
          data-page-title
          className="min-w-0 text-2xl font-extrabold leading-tight tracking-tight text-zinc-50 outline-hidden"
        >
          {title}
        </h2>
      </div>

      {page ? (
        <SettingsPageContext value={title}>
          <div className="space-y-6">{pages[page]()}</div>
        </SettingsPageContext>
      ) : (
        <SettingsMenu
          settings={settings}
          protection={protection}
          backup={safety.summary}
          sync={sync}
          pendingCount={pendingCount}
          version={APP_VERSION}
          onOpen={onOpenPage}
        />
      )}
    </div>
  );
}
