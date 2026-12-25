import { DatabaseBackup, FolderArchive, TriangleAlert } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { backupReminder, describeLastBackup } from '../lib/backup-reminder.js';
import { cx } from '../lib/cx.js';
import { isSinkBusy } from '../lib/file-sink.js';
import { tap } from '../lib/haptics.js';
import { useSteps } from './steps-context.js';
import { BUTTON } from './theme.js';
import { Card, Spinner } from './ui.jsx';
import { useBackupReminder } from './use-backup-reminder.js';

// Lembrete de backup, no topo do Registrar. Aparece quando há algo que só existe neste aparelho
// mais novo do que o último backup completo e o intervalo escolhido nos Ajustes já passou
// (lib/backup-reminder.js). "Fazer backup agora" exporta o backup completo ali mesmo; "Depois"
// adia o aviso por 3 dias. Depois de um backup, o aviso some sozinho.
//
// O texto não diz o que fica só no aparelho: o aviso aparece na primeira tela do app.
// `cloudCovered`: true quando uma sincronização na nuvem diz que tudo já está salvo lá.
// A região aria-live fica sempre montada, para o leitor de tela anunciar o aviso quando ele chega.
export default function BackupReminder({ entries, settings, notify, cloudCovered = false }) {
  const reminder = useBackupReminder({ cloudCovered });
  const { steps, loadHeart } = useSteps();
  const titleId = useId();
  const cardRef = useRef(null);
  const [progress, setProgress] = useState(null); // { done, total }: exportando
  const [error, setError] = useState(null);

  const visible = reminder.remind || Boolean(progress) || Boolean(error);

  // O cartão vai sumir: se o foco estava nele, vai para o título da tela em vez de cair no <body>.
  const leave = () => {
    if (cardRef.current?.contains(document.activeElement)) {
      document.querySelector('main [data-page-title]')?.focus({ preventScroll: true });
    }
  };

  const backupNow = async () => {
    if (progress) return;
    tap();
    setError(null);
    setProgress({ done: 0, total: 0 });
    try {
      // O código do backup só é carregado quando a pessoa pede o backup.
      const { exportFullBackup, fullBackupNotice } = await import('./backup-export.js');
      const result = await exportFullBackup({
        entries,
        settings,
        steps,
        heart: await loadHeart(),
        onProgress: (done, total) => setProgress({ done, total }),
      });
      if (result.shared) {
        leave();
        notify?.(fullBackupNotice(entries.length, result.photos, result.meals));
      }
    } catch (failure) {
      const { FULL_BACKUP_FAILURE } = await import('./backup-export.js').catch(() => ({}));
      setError(
        isSinkBusy(failure)
          ? failure.message
          : (FULL_BACKUP_FAILURE ?? 'Não foi possível fazer o backup. Tente de novo.'),
      );
    } finally {
      setProgress(null);
    }
  };

  const later = () => {
    leave();
    setError(null);
    backupReminder.snooze();
  };

  return (
    // Vazia, a região não ocupa espaço (mb-0 anula o espaçamento da pilha do Registrar).
    <div aria-live="polite" className={cx(!visible && 'mb-0')}>
      {visible && (
        <Card
          ref={cardRef}
          aria-labelledby={titleId}
          data-backup-reminder
          className="relative overflow-hidden motion-safe:animate-fade-up"
        >
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300 ring-1 ring-inset ring-gold-400/20">
              <DatabaseBackup size={20} strokeWidth={2.2} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="font-bold leading-tight text-zinc-100">
                Hora de fazer um backup
              </h2>
              <p className="mt-1 text-sm leading-snug text-zinc-300">
                Parte dos seus dados fica só neste aparelho e ainda não está em um backup.
              </p>
              <p className="mt-1 text-xs tabular-nums text-zinc-400">
                {describeLastBackup(reminder.lastBackupAt, reminder.now)}
              </p>
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-3 flex gap-2 text-sm leading-snug text-orange-100">
              <TriangleAlert size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-orange-400" aria-hidden />
              <span className="min-w-0">{error}</span>
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={backupNow}
              aria-disabled={Boolean(progress)}
              className={cx(
                BUTTON.primary,
                'flex h-11 min-w-fit flex-1 items-center justify-center gap-2 rounded-2xl px-4 font-bold transition active:scale-[0.98] aria-disabled:opacity-70 motion-reduce:transition-none',
              )}
            >
              {progress ? <Spinner size={18} /> : <FolderArchive size={18} strokeWidth={2.4} aria-hidden />}
              {progress
                ? progress.total
                  ? `Preparando ${progress.done} de ${progress.total}…`
                  : 'Preparando…'
                : 'Fazer backup agora'}
            </button>
            <button
              type="button"
              onClick={progress ? undefined : later}
              aria-disabled={Boolean(progress)}
              className={cx(
                BUTTON.secondary,
                'h-11 min-w-fit rounded-2xl px-5 font-bold transition-colors aria-disabled:opacity-60 motion-reduce:transition-none',
              )}
            >
              Depois
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}
