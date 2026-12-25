import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addHealthEdited, loadHealthEdited, saveHealthEdited } from '../lib/health-edited.js';

// Sono, exercício e peso do Samsung Health (gravados no Health Connect e lidos pelo app Android),
// para o preenchimento automático do Registrar, e as permissões de todos os tipos extras (os
// batimentos também, lidos por heart-sync.js), para a linha dos Ajustes. Faz parte do valor de
// StepsContext (useStepsSync chama este hook): os componentes usam useSteps().
//
// - healthPermissions: { steps, sleep, exercise, weight, heart }, ou null enquanto não se sabe (e no site).
// - connectHealthData(): pede ao Health Connect só os tipos extras que faltam (sono, exercício,
//   peso e batimentos; o pedido incremental: os passos continuam funcionando sozinhos). Devolve as permissões
//   depois do pedido.
// - daySummaries: { 'AAAA-MM-DD': resumo | null } já lidos (null: erro na leitura).
// - loadDaySummary(date): lê o dia, uma vez por data até o app voltar para a tela ou as
//   permissões mudarem (aí os dias são lidos de novo, sem apagar o que já está na tela).
// - healthEdited: { 'AAAA-MM-DD': ['sleep' | 'exercise' | 'weight'] } que a pessoa mexeu no
//   Registrar; markHealthEdited(date, keys) anota. Esses campos nunca mais são preenchidos sozinhos,
//   nem depois de salvar, de trocar de dia ou de reabrir o app (lib/health-edited.js).
export const EXTRA_HEALTH_TYPES = ['sleep', 'exercise', 'weight', 'heart'];
// Os que preenchem o Registrar.
const DAY_HEALTH_TYPES = ['sleep', 'exercise', 'weight'];
// Os que o relógio (Galaxy Watch) mede sozinho: sono, exercício e batimentos. O peso é opcional:
// é lido quando existe (uma medição de composição corporal ou um registro manual no Samsung
// Health), mas a falta dele nunca faz o app pedir de novo.
export const CORE_HEALTH_TYPES = ['sleep', 'exercise', 'heart'];

export const canReadHealthDay = (permissions) => DAY_HEALTH_TYPES.some((type) => permissions?.[type]);
export const hasExtraHealth = (permissions) => EXTRA_HEALTH_TYPES.some((type) => permissions?.[type]);

export function useHealthData({ native, isNative, health }) {
  const [healthPermissions, setHealthPermissions] = useState(null);
  const [daySummaries, setDaySummaries] = useState({});
  const [healthEdited, setHealthEdited] = useState(() => loadHealthEdited());
  // Sobe quando os dados podem ter mudado (volta ao app, novas permissões): os dias são relidos.
  const [generation, setGeneration] = useState(0);
  const requested = useRef(new Map()); // data → geração do último pedido
  const current = useRef(null); // as permissões mostradas (para comparar sem esperar o render)

  // Novas permissões: os dias são lidos de novo (um tipo recém-permitido passa a ter dado).
  const applyPermissions = useCallback((next) => {
    if (JSON.stringify(current.current) === JSON.stringify(next)) return;
    current.current = next;
    setHealthPermissions(next);
    setGeneration((g) => g + 1);
  }, []);

  const refreshPermissions = useCallback(
    async () => applyPermissions(await native.getHealthPermissions()),
    [applyPermissions, native],
  );

  // Ao abrir e quando a situação do Health Connect muda (passos concedidos, Health Connect instalado).
  useEffect(() => {
    if (!isNative || health === 'checking') return;
    refreshPermissions();
  }, [health, isNative, refreshPermissions]);

  // De volta ao app: as permissões podem ter mudado no Health Connect, e os dados no Samsung Health.
  useEffect(() => {
    if (!isNative) return undefined;
    return native.onAppResume(() => {
      setGeneration((g) => g + 1);
      refreshPermissions();
    });
  }, [isNative, native, refreshPermissions]);

  const canRead = isNative && canReadHealthDay(healthPermissions);

  const loadDaySummary = useCallback(
    (date) => {
      if (!canRead || requested.current.get(date) === generation) return;
      requested.current.set(date, generation);
      native.readDaySummary(date).then(
        (summary) => setDaySummaries((all) => ({ ...all, [date]: summary })),
        () => setDaySummaries((all) => (date in all ? all : { ...all, [date]: null })),
      );
    },
    [canRead, generation, native],
  );

  const connectHealthData = useCallback(async () => {
    const missing = EXTRA_HEALTH_TYPES.filter((type) => !current.current?.[type]);
    const next = await native.requestHealthPermissions(missing.length ? missing : EXTRA_HEALTH_TYPES);
    applyPermissions(next);
    return next;
  }, [applyPermissions, native]);

  const markHealthEdited = useCallback((date, keys) => {
    setHealthEdited((all) => addHealthEdited(all, date, keys));
  }, []);
  useEffect(() => saveHealthEdited(healthEdited), [healthEdited]);

  return useMemo(
    () => ({ healthPermissions, daySummaries, loadDaySummary, connectHealthData, healthEdited, markHealthEdited }),
    [healthPermissions, daySummaries, loadDaySummary, connectHealthData, healthEdited, markHealthEdited],
  );
}
