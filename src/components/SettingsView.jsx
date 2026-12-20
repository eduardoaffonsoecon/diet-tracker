/* global __APP_VERSION__ */
import {
  ChevronLeft,
  ChevronRight,
  CloudCheck,
  CloudOff,
  CloudUpload,
  FileDown,
  FileSpreadsheet,
  FileUp,
  Info,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  Vibrate,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import {
  MAX_BACKUP_BYTES,
  backupFilename,
  createBackup,
  downloadJSON,
  parseBackup,
  planImport,
} from '../lib/backup.js';
import { downloadCSV, entriesToCSV } from '../lib/csv.js';
import { cx } from '../lib/cx.js';
import { todayISO } from '../lib/dates.js';
import { hapticsEnabled, setHapticsEnabled } from '../lib/haptics.js';
import { SETTINGS_FIELDS, sameSettings } from '../lib/settings.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import Stepper from './Stepper.jsx';
import { HABITS } from './theme.js';
import { Card, Spinner, Switch } from './ui.jsx';

// Versão do package.json, injetada pelo Vite (vite.config.js → define).
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const SYNC_STATES = {
  syncing: { label: 'Sincronizando…', className: 'text-zinc-300', Icon: null },
  synced: { label: 'Tudo sincronizado', className: 'text-gold-300', Icon: CloudCheck },
  pending: { label: 'Envio pendente', className: 'text-orange-400', Icon: CloudUpload },
  offline: { label: 'Offline', className: 'text-zinc-400', Icon: CloudOff },
};

const rowClass = 'flex min-h-16 w-full items-center gap-2.5 px-3.5 py-3 text-left';
// Ícones das linhas que não são de um hábito: grafite com o desenho em dourado.
const GOLD_ICON = 'bg-white/6 text-gold-300 ring-1 ring-inset ring-gold-400/15';
const pressableRow = cx(
  rowClass,
  'transition-colors hover:bg-white/4 active:bg-white/6 focus-visible:outline-offset-[-2px] motion-reduce:transition-none',
);

function Section({ title, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="mb-2 px-1 text-[11px] font-bold uppercase tracking-widest text-zinc-400">
        {title}
      </h3>
      {children}
    </section>
  );
}

function RowIcon({ Icon, className }) {
  return (
    <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', className)}>
      <Icon size={19} strokeWidth={2.2} aria-hidden />
    </span>
  );
}

function RowText({ title, hint, id }) {
  return (
    <span className="min-w-0 flex-1">
      <span id={id} className="block font-semibold leading-tight text-zinc-100">
        {title}
      </span>
      {hint && <span className="mt-0.5 block text-xs leading-snug text-zinc-400">{hint}</span>}
    </span>
  );
}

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

function ImportPreview({ plan, backup, applySettings, onApplySettingsChange, currentSettings, progress }) {
  const count = (list, one, many) => ({ value: list.length, label: list.length === 1 ? one : many });
  // Mesmos termos do aviso depois da importação.
  const tiles = [
    { key: 'added', ...count(plan.added, 'novo', 'novos'), className: 'text-gold-300' },
    { key: 'replaced', ...count(plan.replaced, 'atualizado', 'atualizados'), className: 'text-orange-400' },
    { key: 'same', ...count(plan.same, 'sem mudança', 'sem mudança'), className: 'text-zinc-200' },
  ];
  const settingsDiffer = backup.settings && !sameSettings(backup.settings, currentSettings);

  return (
    <div className="space-y-3">
      <ul aria-label="Registros do arquivo" className="grid grid-cols-3 gap-2">
        {tiles.map((tile) => (
          <li key={tile.key} className="rounded-2xl bg-white/5 px-2 py-2.5 text-center">
            <span className={cx('block text-2xl font-extrabold tabular-nums', tile.className)}>{tile.value}</span>{' '}
            <span className="block text-xs font-medium text-zinc-400">{tile.label}</span>
          </li>
        ))}
      </ul>

      <p className="flex gap-2 rounded-2xl bg-gold-400/8 px-3 py-2.5 text-xs leading-snug text-gold-100/90">
        <ShieldCheck size={16} className="mt-px shrink-0 text-gold-300" aria-hidden />
        Nada é excluído: os registros que não estão no arquivo continuam como estão.
      </p>

      {backup.duplicates > 0 && (
        <p className="flex gap-2 rounded-2xl bg-orange-400/8 px-3 py-2.5 text-xs leading-snug text-orange-100/90">
          <Info size={16} className="mt-px shrink-0 text-orange-400" aria-hidden />
          {plural(backup.duplicates, 'registro repetido', 'registros repetidos')} no mesmo dia{' '}
          {backup.duplicates === 1 ? 'ficou' : 'ficaram'} de fora: vale só o mais recente de cada dia.
        </p>
      )}

      {settingsDiffer && (
        <label className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Usar também as metas do backup</span>
            <span className="block text-xs text-zinc-400">
              {plural(backup.settings.cheatLimitPerWeek, 'refeição livre', 'refeições livres')} ·{' '}
              {backup.settings.exerciseDaysPerWeek
                ? plural(backup.settings.exerciseDaysPerWeek, 'dia', 'dias') + ' de exercício'
                : 'sem meta de exercício'}{' '}
              por semana
            </span>
          </span>
          <Switch label="Usar também as metas do backup" checked={applySettings} onChange={onApplySettingsChange} />
        </label>
      )}

      {progress && (
        <div aria-live="polite">
          <div
            role="progressbar"
            aria-label="Progresso da importação"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            className="h-2 overflow-hidden rounded-full bg-white/8"
          >
            <div
              className="h-full rounded-full bg-linear-to-r from-gold-500 via-gold-400 to-gold-200 transition-[width] duration-200 motion-reduce:transition-none"
              style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }}
            />
          </div>
          <p className="mt-1.5 text-center text-xs tabular-nums text-zinc-400">
            Gravando {progress.done} de {progress.total}…
          </p>
        </div>
      )}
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
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const [importError, setImportError] = useState(null);
  const [preview, setPreview] = useState(null); // { fileName, exportedAt, entries, settings }
  const [applySettings, setApplySettings] = useState(false);
  const [progress, setProgress] = useState(null);

  const plan = useMemo(() => preview && planImport(preview.entries, entries), [preview, entries]);
  const sync = SYNC_STATES[status] ?? SYNC_STATES.synced;

  const toggleHaptics = (on) => {
    setHapticsEnabled(on);
    setHaptics(on);
  };

  const exportBackup = () => {
    downloadJSON(backupFilename(todayISO()), createBackup(entries, settings));
    notify(`Backup exportado com ${plural(entries.length, 'registro', 'registros')}`);
  };

  const exportCSV = () => downloadCSV(`dieta_${userId}_${todayISO()}.csv`, entriesToCSV(entries));

  const chooseFile = async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // permite escolher o mesmo arquivo de novo
    if (!file) return;
    setImportError(null);
    if (file.size > MAX_BACKUP_BYTES) {
      setImportError('Arquivo grande demais para ser um backup do app (máximo de 5 MB).');
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      setImportError('Não foi possível ler o arquivo.');
      return;
    }
    const result = parseBackup(text);
    if (!result.ok) {
      setImportError(result.error);
      return;
    }
    setApplySettings(false);
    setPreview({ fileName: file.name, ...result.backup });
  };

  const confirmImport = async () => {
    const writes = plan.writes;
    setProgress({ done: 0, total: writes.length });
    try {
      await onImport(
        {
          entries: writes,
          settings: applySettings ? preview.settings : null,
          added: plan.added.length,
          replaced: plan.replaced.length,
        },
        (done) => setProgress({ done, total: writes.length }),
      );
    } finally {
      setProgress(null);
      setPreview(null);
    }
  };

  const nothingToImport = plan && plan.writes.length === 0;
  const exportedAt = preview?.exportedAt && new Date(preview.exportedAt);
  const exportedOn = exportedAt && !Number.isNaN(exportedAt.getTime()) && exportedAt.toLocaleDateString('pt-BR');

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
          <p className="text-sm text-zinc-400">Metas, preferências e backup</p>
        </div>
      </div>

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

      <Section title="Preferências">
        <Card className="overflow-hidden p-0!">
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

      <Section title="Dados">
        <Card className="divide-y divide-white/6 overflow-hidden p-0!">
          <button type="button" onClick={exportBackup} className={pressableRow}>
            <RowIcon Icon={FileDown} className={GOLD_ICON} />
            <RowText title="Exportar backup (JSON)" hint="Todos os registros e as metas em um arquivo" />
            <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
          </button>

          <label
            className={cx(
              pressableRow,
              'relative cursor-pointer has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-gold-300/85',
            )}
          >
            <input
              type="file"
              accept=".json,application/json"
              onChange={chooseFile}
              aria-describedby={importError ? 'import-error' : undefined}
              className="sr-only"
            />
            <RowIcon Icon={FileUp} className={GOLD_ICON} />
            <RowText title="Importar backup" hint="Mescla com os registros atuais, sem apagar nada" />
            <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
          </label>

          <button type="button" onClick={exportCSV} className={pressableRow}>
            <RowIcon Icon={FileSpreadsheet} className={GOLD_ICON} />
            <RowText title="Exportar CSV" hint="Todo o histórico, para abrir em planilhas" />
            <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
          </button>
        </Card>

        {importError && (
          <p
            id="import-error"
            role="alert"
            className="mt-2 flex gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200 motion-safe:animate-fade-up"
          >
            <TriangleAlert size={17} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />
            <span>
              <strong className="font-semibold">Não foi possível importar.</strong> {importError}
            </span>
          </p>
        )}
      </Section>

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
          <div className={rowClass}>
            <RowIcon Icon={Info} className="bg-white/6 text-zinc-300" />
            <RowText title="Versão do app" hint="Diet Tracker" />
            <span className="font-mono text-sm tabular-nums text-zinc-300">{APP_VERSION}</span>
          </div>
        </Card>
      </Section>

      <ConfirmDialog
        open={Boolean(preview)}
        Icon={FileUp}
        iconClass={GOLD_ICON}
        title="Importar backup"
        description={
          plan &&
          [plural(plan.total, 'registro', 'registros'), exportedOn && `exportado em ${exportedOn}`]
            .filter(Boolean)
            .join(' · ')
        }
        confirmLabel={nothingToImport && !applySettings ? 'Nada a importar' : 'Importar'}
        busyLabel="Importando…"
        confirmDisabled={nothingToImport && !applySettings}
        busy={Boolean(progress)}
        onConfirm={confirmImport}
        onCancel={() => setPreview(null)}
      >
        {plan && (
          <>
            <p className="mb-3 truncate text-xs text-zinc-400">{preview.fileName}</p>
            <ImportPreview
              plan={plan}
              backup={preview}
              applySettings={applySettings}
              onApplySettingsChange={setApplySettings}
              currentSettings={settings}
              progress={progress}
            />
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
