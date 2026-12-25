// A situação dos dois grupos de dados ("os dados não somem"), para o painel "Seus dados" e para a
// linha "Backup e fotos" do menu de Ajustes. Junta o que as telas já sabem (a sincronização dos
// registros, o backup no Drive, o último backup completo) e devolve os textos de lib/data-safety.js.
import { describeCloudData, describeDeviceData, summarizeSafety } from '../../lib/data-safety.js';
import { usePhotos } from '../photos/photo-store.js';
import { useBackupReminder } from '../use-backup-reminder.js';

// loginOn, status, pendingCount, held: como em describeCloudData. `drive`: o estado do backup no
// Google Drive (de use-drive-backup.js; chega pelos Ajustes, este módulo não o importa).
// Devolve { cloud, device, summary, ready, hasData }.
export function useDataSafety({ loginOn, status, pendingCount, held, drive }) {
  const photos = usePhotos();
  const { lastBackupAt, now, hasDeviceData, unsaved } = useBackupReminder();
  const cloud = describeCloudData({ loginOn, status, pendingCount, held });
  const device = describeDeviceData({
    ready: photos.ready,
    hasData: hasDeviceData,
    drive,
    lastBackupAt,
    unsaved,
    now,
  });
  return { cloud, device, summary: summarizeSafety(cloud, device), ready: photos.ready, hasData: hasDeviceData };
}
