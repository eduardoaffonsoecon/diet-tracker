import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// Medidas diárias do relógio que são opcionais: os batimentos (lib/heart.js) e o sono (lib/sleep.js). Faz parte do
// valor de StepsContext (useStepsSync chama este hook, uma vez para cada uma): os componentes usam useSteps() ou,
// no relatório, useHeart() e useSleep().
//
// `sync` lê o Health Connect e grava o que mudou (syncHeart, syncSleep); `ready`: já se sabe se há permissão;
// `allowed`: há. Devolve:
// - days: { 'AAAA-MM-DD': medida }.
// - refresh(): ao abrir e ao voltar para o app. Com a permissão, lê o Health Connect; com algum dia já guardado
//   neste aparelho, baixa os da nuvem. Sem uma coisa nem outra, nenhuma requisição.
// - load(): os dias conhecidos, para quem precisa deles agora (relatório, exportação, importação). Num aparelho
//   que ainda não tem nenhum, consulta a nuvem, uma vez enquanto o app está aberto: é como o site descobre o que
//   o celular gravou.
export function useWatchDays({ store, sync, native, ready, allowed, today }) {
  const [days, setDays] = useState(() => store.get());
  const looking = useRef(null); // a consulta única de load
  const todayRef = useRef(today);

  useEffect(() => {
    todayRef.current = today;
  }, [today]);

  const refresh = useCallback(
    () => sync({ store, native, allowed, today: todayRef.current }).then(() => setDays(store.get())),
    [allowed, native, store, sync],
  );

  useEffect(() => {
    if (!ready) return undefined;
    refresh();
    return native.onAppResume(() => refresh());
  }, [native, ready, refresh]);

  const load = useCallback(async () => {
    if (!allowed && Object.keys(store.get()).length === 0) {
      looking.current ??= store.load().then(({ status }) => {
        if (status === 'offline') looking.current = null; // sem conexão: tenta de novo na próxima vez
        setDays(store.get());
      });
      await looking.current;
    }
    return store.get();
  }, [allowed, store]);

  return useMemo(() => ({ days, refresh, load }), [days, refresh, load]);
}
