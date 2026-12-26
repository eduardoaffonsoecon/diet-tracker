// As exportações em .zip do app: o backup completo e o zip só das fotos. Cada uma grava o arquivo
// no destino certo (download no navegador; no app Android, cache e folha de compartilhamento, ver
// export-sink.js) e diz se o arquivo de fato saiu.
//
// Quem chama: a página Backup e fotos dos Ajustes (pelos hooks de use-backup.js) e o aviso de backup do
// Registrar (BackupReminder.jsx), que carrega este módulo só quando a pessoa toca em "Fazer backup
// agora".
import { createBackup } from '../lib/backup.js';
import { backupReminder } from '../lib/backup-reminder.js';
import { todayISO } from '../lib/dates.js';
import { fullBackupFilename, writeFullBackup } from '../lib/full-backup.js';
import { archiveFilename, writePhotoArchive } from '../lib/photo-archive.js';
import { exportSinkFactory } from './export-sink.js';
import { mealStore } from './meals/meal-store.js';
import { photoStore } from './photos/photo-store.js';

// Grava um arquivo com write(sink) e o entrega. Devolve o que write devolveu, mais `shared`:
// false quando a pessoa fechou a folha de compartilhamento sem escolher um destino.
async function exportFile({ filename, title, write }) {
  await Promise.all([photoStore.load(), mealStore.load()]);
  const create = await exportSinkFactory(title ? { title } : {});
  const sink = create(filename(todayISO()), 'application/zip');
  try {
    const result = await write(sink);
    const { shared } = await sink.close();
    return { ...result, shared };
  } catch (error) {
    await sink.abort().catch(() => {});
    throw error;
  }
}

// Backup completo: registros, passos, batimentos, metas e registro privado (backup.json) mais as
// fotos de progresso e as do diário de refeições.
// Quando o arquivo sai, a hora fica guardada no aparelho: é o que cala o lembrete de backup.
// Vale a hora em que a exportação começou: o que mudar depois dela já é mais novo do que o backup.
// Devolve { shared, photos, meals, bytes }.
export async function exportFullBackup({ entries, settings, steps, heart, sleep, onProgress }) {
  const now = new Date();
  const result = await exportFile({
    filename: fullBackupFilename,
    title: 'Backup do Áureo',
    write: (sink) =>
      writeFullBackup({
        backup: createBackup(entries, settings, now, steps, undefined, heart, sleep),
        photoStore,
        mealStore,
        sink,
        now,
        onProgress,
      }),
  });
  if (result.shared) backupReminder.recordBackup(now.toISOString());
  return result;
}

// Só as fotos. Devolve { shared, count, bytes }.
export const exportPhotos = ({ onProgress } = {}) =>
  exportFile({ filename: archiveFilename, write: (sink) => writePhotoArchive(photoStore, sink, { onProgress }) });

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// O aviso depois de um backup completo: "Backup completo exportado: 12 registros e 4 fotos" e, com
// o diário de refeições, "…: 12 registros, 4 fotos e 9 refeições".
export function fullBackupNotice(entries, photos, meals = 0) {
  const parts = [plural(entries, 'registro', 'registros'), plural(photos, 'foto', 'fotos')];
  if (meals > 0) parts.push(plural(meals, 'refeição', 'refeições'));
  return `Backup completo exportado: ${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`;
}

export const FULL_BACKUP_FAILURE =
  'Não foi possível fazer o backup. Confira o espaço livre no aparelho e tente de novo.';
