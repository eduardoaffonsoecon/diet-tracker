import {
  ArchiveRestore,
  BellRing,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  DatabaseBackup,
  FileDown,
  FileSpreadsheet,
  FileUp,
  FolderArchive,
  Footprints,
  HeartPulse,
  Info,
  Moon,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { createBackup, planImport } from '../lib/backup.js';
import { BACKUP_INTERVALS, backupReminder, describeLastBackup } from '../lib/backup-reminder.js';
import { entriesToCSV } from '../lib/csv.js';
import { cx } from '../lib/cx.js';
import { todayISO } from '../lib/dates.js';
import { planHeartImport } from '../lib/heart.js';
import { planSleepImport } from '../lib/sleep.js';
import { isBackupFileError, openBackupFile, restoreBackup } from '../lib/full-backup.js';
import { planMealImport } from '../lib/meals-archive.js';
import { mealFromBytes } from '../lib/meals-image.js';
import { planPhotoImport } from '../lib/photo-archive.js';
import { photoFromBytes } from '../lib/photo-image.js';
import { activeHabits, newHabitsPatch } from '../lib/habits.js';
import { sameSettings } from '../lib/settings.js';
import { describeWeightGoal } from '../lib/weight-goal.js';
import { formatSteps, planStepsImport } from '../lib/steps.js';
import { describeDays } from '../lib/walk.js';
import { WEIGH_IN_WEEKDAYS } from '../lib/weighin.js';
import { blobSource } from '../lib/zip.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { exportBackupJSON, exportCSV as exportCSVFile, exportFailure } from './data-export.js';
import { clearExportCache } from './export-sink.js';
import { mealStore, useMeals } from './meals/meal-store.js';
import { photoStore, usePhotos } from './photos/photo-store.js';
import { PrivateImportNote } from './PrivateSettings.jsx';
import { GOLD_ICON, RowIcon, RowText, pressableRow } from './settings-ui.jsx';
import { useSteps } from './steps-context.js';
import { BUTTON } from './theme.js';
import { Card, Spinner, Switch } from './ui.jsx';
import { useFullBackupExport, usePhotosExport } from './use-backup.js';
import { useBackupReminder } from './use-backup-reminder.js';
import { usePrivateImport } from './use-private-log.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const UNCHANGED = 'Nada foi alterado no aparelho.';

// Resumo das metas de um backup. O arquivo pode trazer só parte delas (backups de antes de um
// ajuste existir não têm aquele campo).
function describeBackupSettings(settings) {
  const parts = [];
  if (settings.cheatLimitPerWeek !== undefined) {
    parts.push(`${plural(settings.cheatLimitPerWeek, 'refeição livre', 'refeições livres')} por semana`);
  }
  if (settings.exerciseDaysPerWeek !== undefined) {
    parts.push(
      settings.exerciseDaysPerWeek
        ? `${plural(settings.exerciseDaysPerWeek, 'dia', 'dias')} de exercício por semana`
        : 'sem meta de exercício',
    );
  }
  if (settings.stepGoal !== undefined) parts.push(`meta de ${formatSteps(settings.stepGoal)} passos`);
  if (settings.weighInDay !== undefined) parts.push(`pesagem ${WEIGH_IN_WEEKDAYS[settings.weighInDay].every}`);
  if (settings.weightGoal) parts.push(describeWeightGoal(settings.weightGoal));
  if (settings.walkPlan) {
    const { enabled, days, time } = settings.walkPlan;
    parts.push(
      enabled && days.length ? `caminhada: ${describeDays(days)}, às ${time}` : 'lembrete de caminhada desligado',
    );
  }
  if (settings.logReminder) {
    const { enabled, time } = settings.logReminder;
    parts.push(enabled ? `lembrete de registro às ${time}` : 'lembrete de registro desligado');
  }
  const habits = activeHabits(settings.habits).length;
  if (habits) parts.push(plural(habits, 'hábito personalizado', 'hábitos personalizados'));
  return parts.join(' · ');
}

// Os passos (ou os batimentos) do arquivo: quantos dias traz e quantos mudam alguma coisa.
function DaysNote({ Icon, name, plan, className, iconClass }) {
  if (plan.total === 0) return null;
  const changes = plan.added.length + plan.replaced.length;
  return (
    <p className={cx('flex gap-2 rounded-2xl px-3 py-2.5 text-xs leading-snug', className)}>
      <Icon size={16} className={cx('mt-px shrink-0', iconClass)} aria-hidden />
      <span>
        {name} de {plural(plan.total, 'dia', 'dias')}:{' '}
        {changes
          ? `${plural(changes, 'dia novo ou diferente', 'dias novos ou diferentes')} entram no lugar dos atuais.`
          : 'iguais aos que já estão aqui.'}
      </span>
    </p>
  );
}

// Registros, passos, batimentos e metas do arquivo (o backup.json): o que entra, o que muda e o que já é igual.
// `newHabits`: os hábitos personalizados que o arquivo traz e este aparelho não tem ({ habits }, ou
// null). Entram junto com os registros, que guardam os valores deles; a escolha das metas vale para o resto.
function EntriesPreview({
  plan,
  stepsPlan,
  heartPlan,
  sleepPlan,
  backup,
  applySettings,
  onApplySettingsChange,
  currentSettings,
  newHabits,
}) {
  const count = (list, one, many) => ({ value: list.length, label: list.length === 1 ? one : many });
  // Mesmos termos do aviso depois da importação.
  const tiles = [
    { key: 'added', ...count(plan.added, 'novo', 'novos'), className: 'text-gold-300' },
    { key: 'replaced', ...count(plan.replaced, 'atualizado', 'atualizados'), className: 'text-orange-400' },
    { key: 'same', ...count(plan.same, 'sem mudança', 'sem mudança'), className: 'text-zinc-200' },
  ];
  const afterImport = newHabits
    ? { ...currentSettings, habits: { ...currentSettings.habits, ...newHabits.habits } }
    : currentSettings;
  const settingsDiffer = backup.settings && !sameSettings(backup.settings, afterImport, Object.keys(backup.settings));
  const newHabitNames = Object.values(newHabits?.habits ?? {}).map((habit) => habit.name);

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

      {plan.kept.length > 0 && (
        <p className="flex gap-2 rounded-2xl bg-white/5 px-3 py-2.5 text-xs leading-snug text-zinc-300">
          <Info size={16} className="mt-px shrink-0 text-zinc-400" aria-hidden />
          {plan.kept.length === 1
            ? '1 registro foi alterado aqui depois do backup e fica como está.'
            : `${plan.kept.length} registros foram alterados aqui depois do backup e ficam como estão.`}
        </p>
      )}

      <DaysNote
        Icon={Footprints}
        name="Passos"
        plan={stepsPlan}
        className="bg-sky-400/8 text-sky-100/90"
        iconClass="text-sky-300"
      />
      <DaysNote
        Icon={HeartPulse}
        name="Batimentos"
        plan={heartPlan}
        className="bg-white/5 text-zinc-300"
        iconClass="text-zinc-400"
      />
      <DaysNote
        Icon={Moon}
        name="Sono do relógio"
        plan={sleepPlan}
        className="bg-violet-400/8 text-zinc-300"
        iconClass="text-violet-300"
      />

      {backup.duplicates > 0 && (
        <p className="flex gap-2 rounded-2xl bg-orange-400/8 px-3 py-2.5 text-xs leading-snug text-orange-100/90">
          <Info size={16} className="mt-px shrink-0 text-orange-400" aria-hidden />
          {plural(backup.duplicates, 'registro repetido', 'registros repetidos')} no mesmo dia{' '}
          {backup.duplicates === 1 ? 'ficou' : 'ficaram'} de fora: vale só o mais recente de cada dia.
        </p>
      )}

      {newHabitNames.length > 0 && (
        <p className="flex gap-2 rounded-2xl bg-white/5 px-3 py-2.5 text-xs leading-snug text-zinc-300" data-new-habits>
          <Info size={16} className="mt-px shrink-0 text-gold-300" aria-hidden />
          <span className="min-w-0 break-words">
            {newHabitNames.length === 1 ? 'Hábito novo' : 'Hábitos novos'} do arquivo: {newHabitNames.join(', ')}.{' '}
            {newHabitNames.length === 1 ? 'Entra' : 'Entram'} em Meus hábitos.
          </span>
        </p>
      )}

      {settingsDiffer && (
        <label className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Usar também as metas do backup</span>
            <span className="block text-xs text-zinc-400">{describeBackupSettings(backup.settings)}</span>
          </span>
          <Switch label="Usar também as metas do backup" checked={applySettings} onChange={onApplySettingsChange} />
        </label>
      )}
    </div>
  );
}

function PlanLine({ label, value, tone = 'text-zinc-100' }) {
  return (
    <li className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <span className="text-sm text-zinc-300">{label}</span>
      <span className={cx('text-sm font-bold tabular-nums', tone)}>{value}</span>
    </li>
  );
}

// Fotos do arquivo: as que entram e as que já estão no aparelho (que ficam como estão).
function PhotosPreview({ plan }) {
  return (
    <div data-photos-import-plan>
      <ul
        aria-label="Fotos do arquivo"
        className="divide-y divide-white/6 rounded-2xl border border-white/6 bg-white/3"
      >
        <PlanLine label="Fotos novas, que serão adicionadas" value={plan.fresh.length} tone="text-gold-300" />
        <PlanLine label="Fotos que já estão no aparelho (ficam como estão)" value={plan.existing.length} />
        {plan.future.length > 0 && <PlanLine label="Fotos de datas futuras (ignoradas)" value={plan.future.length} />}
      </ul>
      <p className="mt-2 px-1 text-xs text-zinc-400">Nenhuma foto do aparelho é apagada ou substituída.</p>
    </div>
  );
}

// Fotos do diário de refeições que vêm no arquivo. `note`: a frase de que nada é apagado (ela já
// aparece junto das fotos de progresso, quando o arquivo traz as duas).
function MealsPreview({ plan, note }) {
  return (
    <div data-meals-import-plan>
      <ul
        aria-label="Fotos de refeições do arquivo"
        className="divide-y divide-white/6 rounded-2xl border border-white/6 bg-white/3"
      >
        <PlanLine label="Refeições novas, que serão adicionadas" value={plan.fresh.length} tone="text-gold-300" />
        <PlanLine label="Refeições que já estão no aparelho (ficam como estão)" value={plan.existing.length} />
        {plan.future.length > 0 && (
          <PlanLine label="Refeições de datas futuras (ignoradas)" value={plan.future.length} />
        )}
      </ul>
      {note && <p className="mt-2 px-1 text-xs text-zinc-400">Nenhuma foto do aparelho é apagada ou substituída.</p>}
    </div>
  );
}

function ImportProgress({ progress }) {
  const label =
    progress.phase === 'photos'
      ? `Importando fotos: ${progress.done} de ${progress.total}…`
      : `Gravando ${progress.done} de ${progress.total}…`;
  return (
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
      <p className="mt-1.5 text-center text-xs tabular-nums text-zinc-400">{label}</p>
    </div>
  );
}

function ErrorNote({ id, title, children }) {
  return (
    <p
      id={id}
      role="alert"
      className="mt-2 flex gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200 motion-safe:animate-fade-up"
    >
      <TriangleAlert size={17} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />
      <span>
        {title && <strong className="font-semibold">{title} </strong>}
        {children}
      </span>
    </p>
  );
}

// Situação do backup: quando foi o último e se há algo mais novo só neste aparelho.
// A região aria-live anuncia a mudança depois de um backup.
// `cloudCovered`: o backup no Google Drive está ligado e em dia; o que é mais novo do que o
// último arquivo não está só neste aparelho, e a linha deixa de ser um alerta.
function BackupStatus({ reminder: state, cloudCovered }) {
  const reminder = cloudCovered ? { ...state, unsaved: false } : state;
  const done = Boolean(reminder.lastBackupAt);
  const Icon = reminder.unsaved ? Smartphone : done || cloudCovered ? CircleCheck : Info;
  const detail = cloudCovered
    ? state.unsaved
      ? 'As fotos e o registro privado mais novos já estão no seu Google Drive.'
      : done
        ? 'Tudo o que fica neste aparelho está nele e no seu Google Drive.'
        : null
    : reminder.unsaved
      ? done
        ? 'Há fotos ou registro privado mais novos do que ele, só neste aparelho.'
        : 'As fotos e o registro privado só existem neste aparelho.'
      : done
        ? 'Tudo o que fica só neste aparelho está nele.'
        : null;
  return (
    <p
      data-last-backup
      aria-live="polite"
      className={cx(
        'mt-3 flex items-start gap-2.5 rounded-2xl px-3 py-2.5 text-sm leading-snug',
        reminder.unsaved ? 'bg-orange-400/8 text-orange-100' : 'bg-white/5 text-zinc-300',
      )}
    >
      <Icon
        size={16}
        strokeWidth={2.3}
        className={cx('mt-0.5 shrink-0', reminder.unsaved ? 'text-orange-400' : 'text-gold-300')}
        aria-hidden
      />
      <span className="min-w-0">
        <strong className="font-semibold text-zinc-50">
          {describeLastBackup(reminder.lastBackupAt, reminder.now)}
        </strong>
        {detail && <span className="block text-xs">{detail}</span>}
      </span>
    </p>
  );
}

// Mensagem de uma restauração que falhou. `applied` diz se alguma parte já tinha entrado.
function restoreFailure(failure, applied) {
  if (failure?.name === 'PhotoRollbackError' || failure?.name === 'MealRollbackError') {
    return 'A importação das fotos parou no meio e não foi possível desfazer. As fotos que entraram foram mantidas; importe o arquivo de novo.';
  }
  if (applied) return 'A importação parou no meio. O que já entrou foi mantido; importe o arquivo de novo.';
  if (failure?.name === 'QuotaExceededError') return `Sem espaço no aparelho para as fotos do backup. ${UNCHANGED}`;
  if (isBackupFileError(failure)) return `${failure.message} ${UNCHANGED}`;
  return `A importação falhou antes de gravar. ${UNCHANGED}`;
}

// O backup, na página Backup e fotos dos Ajustes. A ação principal é o backup completo: um .zip
// com os registros, os passos, as metas, o registro privado e as fotos, para guardar fora do
// aparelho (no app Android, pela folha de compartilhamento: "Salvar no Drive"). "Importar backup"
// abre esse arquivo, o backup em JSON antigo e o zip só das fotos, mostra o que vai mudar e só
// então aplica.
// As exportações separadas (JSON, fotos, CSV) ficam recolhidas em "Outras exportações".
// `cloudCovered`: true quando o backup no Google Drive está ligado e em dia (vem dos Ajustes).
export default function BackupSection({ settings, entries, onImport, notify, userId, cloudCovered = false }) {
  const titleId = useId();
  const reminderTitleId = useId();
  const reminderHintId = useId();
  const { steps, heart, sleep, loadHeart, loadWatch } = useSteps();
  const photos = usePhotos();
  const meals = useMeals();
  const reminder = useBackupReminder({ cloudCovered });
  const fullExport = useFullBackupExport({ entries, settings, notify });
  const photosExport = usePhotosExport({ notify });
  const [reading, setReading] = useState(null); // { done, total }: conferindo o arquivo escolhido
  const [importError, setImportError] = useState(null);
  const [preview, setPreview] = useState(null); // { fileName, kind, backup, photos, exportedAt }
  const [applySettings, setApplySettings] = useState(false);
  const [progress, setProgress] = useState(null); // { phase: 'photos' | 'entries', done, total }

  // No app, apaga do cache o arquivo que sobrou de uma exportação anterior.
  useEffect(() => {
    clearExportCache();
  }, []);

  const backup = preview?.backup ?? null;
  const plan = useMemo(() => backup && planImport(backup.entries, entries), [backup, entries]);
  const stepsPlan = useMemo(() => backup && planStepsImport(backup.steps ?? {}, steps), [backup, steps]);
  const heartPlan = useMemo(() => backup && planHeartImport(backup.heart ?? {}, heart), [backup, heart]);
  const sleepPlan = useMemo(() => backup && planSleepImport(backup.sleep ?? {}, sleep), [backup, sleep]);
  const privateImport = usePrivateImport(backup?.privateLog); // registro privado: fica neste aparelho
  // Sem onde guardar fotos (o navegador bloqueou o armazenamento), as do arquivo ficam de fora.
  const photosBlocked =
    (Boolean(preview?.photos?.photos.length) && !photos.available) ||
    (Boolean(preview?.meals?.meals.length) && !meals.available);
  const photoPlan = useMemo(
    () => (preview?.photos && photos.available ? planPhotoImport(preview.photos, photos, todayISO()) : null),
    [preview, photos],
  );
  // As fotos do diário de refeições, que só vêm no backup completo.
  const mealPlan = useMemo(
    () => (preview?.meals && meals.available ? planMealImport(preview.meals, meals, todayISO()) : null),
    [preview, meals],
  );

  const busy = fullExport.busy || photosExport.busy || Boolean(reading) || Boolean(progress);
  const canExportPhotos = photos.available && photos.count > 0;

  // O backup em JSON e o CSV: download no navegador; no app, folha de compartilhamento. O aviso de
  // "exportado" só aparece quando o arquivo de fato saiu (a pessoa pode fechar a folha).
  const exportJSON = async () => {
    try {
      const watch = await loadWatch();
      const { shared } = await exportBackupJSON(
        createBackup(entries, settings, new Date(), steps, undefined, watch.heart, watch.sleep),
      );
      if (!shared) return;
      const [stepDays, heartDays, nights] = [steps, watch.heart, watch.sleep].map((days) => Object.keys(days).length);
      const parts = [
        plural(entries.length, 'registro', 'registros'),
        stepDays > 0 && `passos de ${plural(stepDays, 'dia', 'dias')}`,
        heartDays > 0 && `batimentos de ${plural(heartDays, 'dia', 'dias')}`,
        nights > 0 && `sono de ${plural(nights, 'noite', 'noites')}`,
      ].filter(Boolean);
      notify(`Backup exportado com ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ` : ''}${parts.at(-1)}`);
    } catch (error) {
      notify(exportFailure(error), 'error');
    }
  };

  const exportCSV = async () => {
    try {
      await exportCSVFile(
        `dieta_${userId}_${todayISO()}.csv`,
        entriesToCSV(entries, steps, await loadHeart(), settings.habits),
      );
    } catch (error) {
      notify(exportFailure(error), 'error');
    }
  };

  // Abre e confere o arquivo inteiro (nomes, tamanhos, CRCs, conteúdo) antes de mostrar a prévia.
  const chooseFile = async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // permite escolher o mesmo arquivo de novo
    if (!file || busy) return;
    setImportError(null);
    setReading({ done: 0, total: 0 });
    try {
      // Os batimentos e o sono daqui, para a prévia comparar (num aparelho que ainda não os tem, vêm da nuvem).
      await Promise.all([photoStore.load(), mealStore.load(), loadWatch()]);
      const opened = await openBackupFile(blobSource(file), {
        onProgress: (done, total) => setReading({ done, total }),
      });
      setApplySettings(false);
      setPreview({ fileName: file.name, ...opened });
    } catch (failure) {
      // O arquivo foi recusado na conferência, antes de qualquer mudança.
      setImportError(
        `${isBackupFileError(failure) ? failure.message : 'Não foi possível ler o arquivo.'} ${UNCHANGED}`,
      );
    } finally {
      setReading(null);
    }
  };

  const freshMeals = mealPlan?.fresh.length ?? 0;
  const freshPhotos = (photoPlan?.fresh.length ?? 0) + freshMeals;
  const newHabits = useMemo(
    () => (backup ? newHabitsPatch(backup.settings?.habits, settings.habits) : null),
    [backup, settings.habits],
  );
  const cloudWrites = plan
    ? plan.writes.length +
      Object.keys(stepsPlan.writes).length +
      Object.keys(heartPlan.writes).length +
      Object.keys(sleepPlan.writes).length +
      (newHabits ? 1 : 0)
    : 0;
  const nothingToImport = cloudWrites === 0 && freshPhotos === 0 && !privateImport.pending;

  const confirmImport = async () => {
    const { kind, exportedAt } = preview;
    const wasEmpty = !reminder.hasDeviceData;
    let applied = false;
    setProgress({ phase: freshPhotos ? 'photos' : 'entries', done: 0, total: freshPhotos || plan?.writes.length || 0 });
    try {
      await restoreBackup({
        photoStore,
        photoPlan,
        prepare: photoFromBytes,
        mealStore,
        mealPlan,
        prepareMeal: mealFromBytes,
        onPhotoProgress: (done, total) => setProgress({ phase: 'photos', done, total }),
        // O registro privado é mesclado aqui mesmo, no aparelho: não passa pela importação da nuvem.
        importDevice: (imported, importedMeals) => {
          applied = imported.added > 0 || importedMeals.added > 0;
          const changed = privateImport.apply();
          applied ||= changed;
          return changed;
        },
        importCloud: async (imported, privateChanged, importedMeals) => {
          const also = [
            imported.added > 0 && plural(imported.added, 'foto', 'fotos'),
            importedMeals.added > 0 && plural(importedMeals.added, 'refeição', 'refeições'),
            privateChanged && 'registro privado atualizado',
            !applySettings && newHabits && plural(Object.keys(newHabits.habits).length, 'hábito novo', 'hábitos novos'),
          ].filter(Boolean);
          if (cloudWrites === 0 && !applySettings) {
            notify(also.length ? `Backup importado: ${also.join(', ')}` : 'Nada a importar', 'success');
            return;
          }
          const writes = plan.writes;
          setProgress({ phase: 'entries', done: 0, total: writes.length });
          await onImport(
            {
              entries: writes,
              settings: applySettings ? backup.settings : newHabits,
              steps: stepsPlan.writes,
              heart: heartPlan.writes,
              sleep: sleepPlan.writes,
              added: plan.added.length,
              replaced: plan.replaced.length,
              also,
            },
            (done) => setProgress({ phase: 'entries', done, total: writes.length }),
          );
        },
      });
      // Backup completo restaurado num aparelho que não tinha nada só dele: aquele arquivo é o
      // último backup do que está aqui agora.
      if (kind === 'full' && wasEmpty) backupReminder.recordRestore(exportedAt);
    } catch (failure) {
      setImportError(restoreFailure(failure, applied));
    } finally {
      setProgress(null);
      setPreview(null);
    }
  };

  const exportedAt = preview?.exportedAt && new Date(preview.exportedAt);
  const exportedOn = exportedAt && !Number.isNaN(exportedAt.getTime()) && exportedAt.toLocaleDateString('pt-BR');
  const description =
    preview &&
    [
      plan &&
        (plan.total > 0 || stepsPlan.total + heartPlan.total + sleepPlan.total === 0) &&
        plural(plan.total, 'registro', 'registros'),
      plan && stepsPlan.total > 0 && `passos de ${plural(stepsPlan.total, 'dia', 'dias')}`,
      plan && heartPlan.total > 0 && `batimentos de ${plural(heartPlan.total, 'dia', 'dias')}`,
      plan && sleepPlan.total > 0 && `sono de ${plural(sleepPlan.total, 'noite', 'noites')}`,
      preview.photos &&
        (preview.photos.photos.length > 0 || !plan) &&
        plural(preview.photos.photos.length, 'foto', 'fotos'),
      preview.meals?.meals.length > 0 && plural(preview.meals.meals.length, 'refeição', 'refeições'),
      exportedOn && `exportado em ${exportedOn}`,
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <div>
      <Card highlight aria-labelledby={titleId} data-backup-card className="relative overflow-hidden">
        <span
          aria-hidden
          className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-gold-400/8 blur-3xl"
        />
        <div className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300 ring-1 ring-inset ring-gold-400/20">
            <DatabaseBackup size={20} strokeWidth={2.2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="font-bold leading-tight text-zinc-100">
              Backup completo
            </h3>
            <p className="mt-0.5 text-sm leading-snug text-zinc-400">
              Tudo em um arquivo .zip: registros, passos, metas, fotos e registro privado.
            </p>
          </div>
        </div>

        <BackupStatus reminder={reminder} cloudCovered={cloudCovered} />

        <div className="relative mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={busy ? undefined : fullExport.run}
            aria-disabled={busy}
            data-full-backup
            className={cx(
              BUTTON.primary,
              'flex min-h-12 min-w-fit flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-2 font-bold transition active:scale-[0.98] aria-disabled:opacity-70 motion-reduce:transition-none',
            )}
          >
            {fullExport.busy ? <Spinner size={18} /> : <FolderArchive size={18} strokeWidth={2.4} aria-hidden />}
            {fullExport.busy
              ? fullExport.progress.total
                ? `Preparando ${fullExport.progress.done} de ${fullExport.progress.total}…`
                : 'Preparando…'
              : 'Fazer backup completo (.zip)'}
          </button>
          <label
            className={cx(
              BUTTON.secondary,
              'relative flex min-h-12 min-w-fit flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl px-4 py-2 font-bold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-300/85 motion-reduce:transition-none',
              busy && 'pointer-events-none opacity-60',
            )}
          >
            <input
              type="file"
              accept=".zip,.json,application/zip,application/x-zip-compressed,application/json"
              onChange={chooseFile}
              disabled={busy}
              aria-describedby={importError ? 'import-error' : undefined}
              data-backup-import
              className="sr-only"
            />
            {reading ? <Spinner size={18} /> : <ArchiveRestore size={18} strokeWidth={2.4} aria-hidden />}
            {reading
              ? reading.total
                ? `Conferindo ${reading.done} de ${reading.total}…`
                : 'Conferindo o arquivo…'
              : 'Importar backup'}
          </label>
        </div>
        <p className="relative mt-3 text-xs leading-snug text-zinc-400">
          Importar aceita .zip e .json e junta com o que já está aqui, sem apagar nada.
        </p>
      </Card>

      {fullExport.error && <ErrorNote>{fullExport.error}</ErrorNote>}
      {importError && (
        <ErrorNote id="import-error" title="Não foi possível importar.">
          {importError}
        </ErrorNote>
      )}

      {/* O título em cima e a escolha embaixo, na largura toda: lado a lado, o texto ficava espremido. */}
      <Card className="mt-3 overflow-hidden p-0!" data-backup-reminder-setting>
        <div className="px-3.5 py-3.5">
          <div className="mb-3 flex items-center gap-2.5">
            <RowIcon Icon={BellRing} className={GOLD_ICON} />
            <RowText
              id={reminderTitleId}
              hintId={reminderHintId}
              title="Lembrete de backup"
              hint={
                reminder.interval === 'never'
                  ? 'Sem aviso no Registrar'
                  : 'No Registrar, quando houver algo novo só neste aparelho'
              }
            />
          </div>
          <select
            value={reminder.interval}
            onChange={(event) => backupReminder.setInterval(event.target.value)}
            aria-labelledby={reminderTitleId}
            aria-describedby={reminderHintId}
            className="h-11 w-full rounded-2xl bg-white/5 px-3 text-sm font-bold text-zinc-50 ring-1 ring-inset ring-white/8 hover:bg-white/8"
          >
            {BACKUP_INTERVALS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </Card>

      <Card className="mt-3 overflow-hidden p-0!" data-other-exports>
        <details className="group">
          <summary className={cx(pressableRow, 'cursor-pointer list-none [&::-webkit-details-marker]:hidden')}>
            <RowIcon Icon={FileDown} className={GOLD_ICON} />
            <RowText title="Outras exportações" hint="Só os registros (JSON), só as fotos ou planilha (CSV)" />
            <ChevronDown
              size={18}
              className="shrink-0 text-zinc-600 transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </summary>
          <div className="divide-y divide-white/6 border-t border-white/6">
            <button type="button" onClick={exportJSON} className={pressableRow}>
              <RowIcon Icon={FileDown} className={GOLD_ICON} />
              <RowText
                title="Exportar backup (JSON)"
                hint="Registros, passos, metas e registro privado, sem as fotos"
              />
              <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
            </button>

            <button
              type="button"
              onClick={!canExportPhotos || busy ? undefined : photosExport.run}
              aria-disabled={!canExportPhotos || busy}
              className={cx(pressableRow, (!canExportPhotos || busy) && 'opacity-60')}
            >
              <RowIcon Icon={FolderArchive} className={GOLD_ICON} />
              <RowText
                title="Exportar fotos (.zip)"
                hint={
                  photosExport.busy
                    ? `Preparando ${photosExport.progress.done} de ${photosExport.progress.total}…`
                    : canExportPhotos
                      ? 'Só as fotos de progresso, sem os registros'
                      : 'Ainda não há fotos para exportar'
                }
              />
              {photosExport.busy ? (
                <Spinner size={18} className="shrink-0 text-gold-300" />
              ) : (
                <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
              )}
            </button>

            <button type="button" onClick={exportCSV} className={pressableRow}>
              <RowIcon Icon={FileSpreadsheet} className={GOLD_ICON} />
              <RowText title="Exportar CSV" hint="Todo o histórico, para abrir em planilhas" />
              <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
            </button>
          </div>
        </details>
      </Card>

      {photosExport.error && <ErrorNote id="photos-error">{photosExport.error}</ErrorNote>}

      <ConfirmDialog
        open={Boolean(preview)}
        Icon={FileUp}
        iconClass={GOLD_ICON}
        title="Importar backup"
        description={description}
        confirmLabel={nothingToImport && !applySettings ? 'Nada a importar' : 'Importar'}
        busyLabel="Importando…"
        confirmDisabled={nothingToImport && !applySettings}
        busy={Boolean(progress)}
        onConfirm={confirmImport}
        onCancel={() => setPreview(null)}
      >
        {preview && (
          <div className="space-y-3">
            <p className="truncate text-xs text-zinc-400">{preview.fileName}</p>
            {plan && (
              <EntriesPreview
                plan={plan}
                stepsPlan={stepsPlan}
                heartPlan={heartPlan}
                sleepPlan={sleepPlan}
                backup={backup}
                applySettings={applySettings}
                onApplySettingsChange={setApplySettings}
                currentSettings={settings}
                newHabits={newHabits}
              />
            )}
            {photoPlan && photoPlan.total > 0 && <PhotosPreview plan={photoPlan} />}
            {mealPlan && mealPlan.total > 0 && <MealsPreview plan={mealPlan} note={!photoPlan?.total} />}
            {photosBlocked && (
              <p className="flex gap-2 rounded-2xl bg-orange-400/8 px-3 py-2.5 text-xs leading-snug text-orange-100/90">
                <Info size={16} className="mt-px shrink-0 text-orange-400" aria-hidden />
                Este navegador não deixa o app guardar fotos: as fotos do arquivo ficam de fora.
              </p>
            )}
            <PrivateImportNote plan={privateImport} />
            {progress && <ImportProgress progress={progress} />}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
