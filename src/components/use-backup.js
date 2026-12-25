// As exportações em .zip (backup-export.js) para a página Backup e fotos dos Ajustes, com o estado da tela.
import { useState } from 'react';
import { isSinkBusy } from '../lib/file-sink.js';
import { formatBytes } from '../lib/photos.js';
import { FULL_BACKUP_FAILURE, exportFullBackup, exportPhotos, fullBackupNotice } from './backup-export.js';
import { useSteps } from './steps-context.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// { progress: { done, total } | null, error, busy, run() }. `start(onProgress)` exporta e devolve
// { shared, … }; `done(result)` roda quando o arquivo de fato saiu.
function useExport({ start, done, failure }) {
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);

  const run = async () => {
    if (progress) return;
    setError(null);
    setProgress({ done: 0, total: 0 });
    try {
      const result = await start((count, total) => setProgress({ done: count, total }));
      if (result.shared) done(result);
    } catch (error) {
      setError(isSinkBusy(error) ? error.message : failure);
    } finally {
      setProgress(null);
    }
  };

  return { progress, error, busy: Boolean(progress), run };
}

// Backup completo (.zip).
export function useFullBackupExport({ entries, settings, notify }) {
  const { steps, loadHeart } = useSteps();
  return useExport({
    failure: FULL_BACKUP_FAILURE,
    start: async (onProgress) => exportFullBackup({ entries, settings, steps, heart: await loadHeart(), onProgress }),
    done: ({ photos, meals, bytes }) =>
      notify?.(`${fullBackupNotice(entries.length, photos, meals)} (${formatBytes(bytes)})`),
  });
}

// O backup completo como uma função, para quem mostra o próprio andamento (o painel "Seus dados" e
// "Preparar a troca", em components/safety, que a recebem dos Ajustes). Não lança: devolve
// { ok: true, shared, photos, size } ou { ok: false, message }.
export function useFullBackupRun({ entries, settings }) {
  const { steps, loadHeart } = useSteps();
  return async (onProgress) => {
    try {
      const heart = await loadHeart();
      const result = await exportFullBackup({ entries, settings, steps, heart, onProgress });
      // "fotos", para quem mostra o resultado: as de progresso e as de refeições que foram no arquivo.
      const photos = result.photos + (result.meals ?? 0);
      return { ok: true, shared: result.shared, photos, size: formatBytes(result.bytes) };
    } catch (error) {
      return { ok: false, message: isSinkBusy(error) ? error.message : FULL_BACKUP_FAILURE };
    }
  };
}

// Só as fotos (.zip).
export function usePhotosExport({ notify }) {
  return useExport({
    failure: 'Não foi possível exportar as fotos. Confira o espaço livre no aparelho e tente de novo.',
    start: (onProgress) => exportPhotos({ onProgress }),
    done: ({ count, bytes }) =>
      notify?.(`${plural(count, 'foto exportada', 'fotos exportadas')} (${formatBytes(bytes)})`),
  });
}
