// Acervo de fotos do app (um só, sobre o IndexedDB) e os hooks que o ligam ao React.
// As fotos ficam neste aparelho e não vão para o Firebase: ver lib/photos.js.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPhotoStore } from '../../lib/photos.js';

export const photoStore = createPhotoStore();

// Índice das fotos: { ready, available, days, byDate, count, bytes }. Carrega na primeira vez.
export function usePhotos() {
  useEffect(() => {
    photoStore.load();
  }, []);
  return useSyncExternalStore(photoStore.subscribe, photoStore.getSnapshot);
}

// Object URL da foto ('full') ou da miniatura ('thumb') de um meta do índice; null enquanto
// carrega ou se `enabled` for false (miniaturas fora da tela). O URL é revogado quando o
// componente sai da tela ou a foto muda (refazer troca o savedAt).
export function usePhotoURL(meta, kind = 'thumb', enabled = true) {
  const id = meta && enabled ? `${meta.key}|${meta.savedAt}|${kind}` : null;
  const [loaded, setLoaded] = useState(null); // { id, url }
  const date = meta?.date;
  const pose = meta?.pose;

  useEffect(() => {
    if (!id) return undefined;
    let cancelled = false;
    let url = null;
    photoStore.getURL(date, pose, kind).then(
      (result) => {
        if (cancelled) {
          if (result) URL.revokeObjectURL(result);
          return;
        }
        url = result;
        setLoaded({ id, url: result });
      },
      () => {
        if (!cancelled) setLoaded({ id, url: null });
      },
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, date, pose, kind]);

  return loaded?.id === id ? loaded.url : null;
}
