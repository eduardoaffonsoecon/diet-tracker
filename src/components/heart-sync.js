import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { syncHeart } from '../lib/heart.js';

// Batimentos medidos pelo relógio (lib/heart.js). Faz parte do valor de StepsContext (useStepsSync chama
// este hook): os componentes usam useSteps() ou, no relatório, useHeart().
//
// - heart: { 'AAAA-MM-DD': { avg, min, max, updatedAt } }.
// - Ao abrir e ao voltar para o app: com a permissão, lê o Health Connect; com algum dia já guardado
//   neste aparelho, baixa os da nuvem. Sem uma coisa nem outra, nenhuma requisição.
// - loadHeart(): os dias conhecidos, para quem precisa deles agora (relatório, exportação, importação).
//   Num aparelho que ainda não tem nenhum, consulta a nuvem, uma vez enquanto o app está aberto: é como o
//   site descobre o que o celular gravou.
export function useHeartSync({ store, native, isNative, healthPermissions, today }) {
  const [heart, setHeart] = useState(() => store.get());
  const looking = useRef(null); // a consulta única de loadHeart
  const todayRef = useRef(today);
  const ready = !isNative || healthPermissions !== null; // no app, espera saber se há permissão
  const allowed = isNative && Boolean(healthPermissions?.heart);

  useEffect(() => {
    todayRef.current = today;
  }, [today]);

  const refreshHeart = useCallback(
    () => syncHeart({ store, native, allowed, today: todayRef.current }).then(() => setHeart(store.get())),
    [allowed, native, store],
  );

  useEffect(() => {
    if (!ready) return undefined;
    refreshHeart();
    return native.onAppResume(() => refreshHeart());
  }, [native, ready, refreshHeart]);

  const loadHeart = useCallback(async () => {
    if (!allowed && Object.keys(store.get()).length === 0) {
      looking.current ??= store.load().then(({ status }) => {
        if (status === 'offline') looking.current = null; // sem conexão: tenta de novo na próxima vez
        setHeart(store.get());
      });
      await looking.current;
    }
    return store.get();
  }, [allowed, store]);

  return useMemo(() => ({ heart, refreshHeart, loadHeart }), [heart, refreshHeart, loadHeart]);
}
