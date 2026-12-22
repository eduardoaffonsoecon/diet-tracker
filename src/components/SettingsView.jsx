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
import { cx } from '../lib/cx.js';
import { hapticsEnabled, setHapticsEnabled } from '../lib/haptics.js';
import { SETTINGS_FIELDS } from '../lib/settings.js';
import { themeMode } from '../lib/theme-mode.js';
import { themeControl } from '../theme-mode.js';
import AccountSection from './AccountSection.jsx';
import AppUpdateCard from './AppUpdateCard.jsx';
import AppVersionRows from './AppVersionRows.jsx';
import BackupSection from './BackupSection.jsx';
import DriveBackupSection, { DrivePhotosHint } from './DriveBackupSection.jsx';
import LogReminderSettings from './LogReminderSettings.jsx';
import PhotosSettings from './photos/PhotosSettings.jsx';
import PrivateSettings from './PrivateSettings.jsx';
import SecuritySettings from './SecuritySettings.jsx';
import { GOLD_ICON, RowIcon, RowText, Section, pressableRow, rowClass } from './settings-ui.jsx';
import Stepper from './Stepper.jsx';
import { HABITS } from './theme.js';
import { Card, Segmented, Spinner, Switch } from './ui.jsx';
import { useDriveCovered } from './use-drive-backup.js';
import WalkSettings from './WalkSettings.jsx';
import WeighInSettings from './WeighInSettings.jsx';

// Versão do package.json, injetada pelo Vite (vite.config.js → define).
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const SYNC_STATES = {
  syncing: { label: 'Sincronizando…', className: 'text-zinc-300', Icon: null },
  synced: { label: 'Tudo sincronizado', className: 'text-gold-300', Icon: CloudCheck },
  pending: { label: 'Envio pendente', className: 'text-orange-400', Icon: CloudUpload },
  offline: { label: 'Offline', className: 'text-zinc-400', Icon: CloudOff },
  // Login ligado e o banco recusando a conta (veja a seção Conta).
  denied: { label: 'Acesso negado pelo banco', className: 'text-rose-300', Icon: CloudAlert },
};

const THEME_OPTIONS = [
  { value: 'dark', label: 'Escuro' },
  { value: 'light', label: 'Claro' },
  { value: 'auto', label: 'Automático' },
];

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

export default function SettingsView({
  settings,
  onSettingsChange,
  entries,
  onImport,
  status,
  pendingCount,
  onSync,
  syncDisabled,
  userId,
  onBack,
  notify,
}) {
  const [haptics, setHaptics] = useState(() => hapticsEnabled());
  const [theme, setTheme] = useState(() => themeMode());
  // O backup no Drive está ligado e em dia: a seção Dados não alerta sobre o que só está aqui.
  const driveCovered = useDriveCovered();
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const sync = SYNC_STATES[status] ?? SYNC_STATES.synced;

  const toggleHaptics = (on) => {
    setHapticsEnabled(on);
    setHaptics(on);
  };

  return (
    <div className="space-y-6 motion-safe:animate-fade-up">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Voltar"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/8 bg-white/4 text-zinc-300 transition-colors hover:bg-white/8 hover:text-zinc-100"
        >
          <ChevronLeft size={22} strokeWidth={2.4} aria-hidden />
        </button>
        <div className="min-w-0">
          <h2
            tabIndex={-1}
            data-page-title
            className="text-2xl font-extrabold tracking-tight text-zinc-50 outline-hidden"
          >
            Ajustes
          </h2>
          <p className="text-sm text-zinc-400">Metas, caminhada, preferências e backup</p>
        </div>
      </div>

      <AccountSection pendingCount={pendingCount} notify={notify} />

      <Section title="Metas">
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

      <WeighInSettings settings={settings} entries={entries} onSettingsChange={onSettingsChange} />

      <WalkSettings settings={settings} onSettingsChange={onSettingsChange} notify={notify} />

      <LogReminderSettings settings={settings} onSettingsChange={onSettingsChange} entries={entries} notify={notify} />

      <Section title="Preferências">
        <Card className="overflow-hidden p-0!">
          <div className="border-b border-white/6">
            <div className={rowClass}>
              <RowIcon Icon={SunMoon} className={GOLD_ICON} />
              <RowText
                title="Aparência"
                hint={theme === 'auto' ? 'Acompanha o tema do aparelho' : 'Preto e dourado ou branco e dourado'}
              />
            </div>
            <div className="px-3.5 pb-3.5">
              <Segmented
                label="Aparência"
                options={THEME_OPTIONS}
                value={theme}
                onChange={(mode) => {
                  themeControl.set(mode);
                  setTheme(mode);
                }}
              />
            </div>
          </div>
          {/* O rótulo cobre a linha inteira: tocar em qualquer ponto alterna o switch. */}
          <label className={cx(rowClass, 'cursor-pointer')}>
            <RowIcon Icon={Vibrate} className={GOLD_ICON} />
            <RowText
              title="Vibração ao tocar"
              hint={
                canVibrate
                  ? 'Ao salvar, excluir e alternar opções · só neste aparelho'
                  : 'Este navegador não oferece vibração · só neste aparelho'
              }
            />
            <Switch label="Vibração ao tocar" checked={haptics} onChange={toggleHaptics} />
          </label>
        </Card>
      </Section>

      <SecuritySettings notify={notify} />

      <PrivateSettings />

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

      <Section title="Sobre">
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
              <RefreshCw
                size={17}
                strokeWidth={2.4}
                className={cx(status === 'syncing' && 'motion-safe:animate-spin')}
              />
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
      </Section>
    </div>
  );
}
