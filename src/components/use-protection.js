import { useCallback, useEffect, useRef, useState } from 'react';
import { cloud } from '../cloud.js';
import { onAppResume } from '../native/index.js';

// O banco aceita leitura sem login? Confere ao abrir os Ajustes, quando o app volta para a tela e
// quando a internet volta. É um único GET sem token e sem dados (cloud.checkOpen). Com o login
// desligado (`enabled` false), não pergunta nada.
// status: 'checking' | 'open' | 'locked' | 'unknown'.
export function useProtection(enabled = true) {
  const [state, setState] = useState({ status: 'checking', checking: true });
  const latest = useRef(0);

  // Pergunta ao banco e guarda a resposta; só a da conferência mais recente vale.
  const probe = useCallback(async () => {
    const id = ++latest.current;
    const status = await cloud.checkOpen();
    if (id === latest.current) setState({ status, checking: false });
    return status;
  }, []);

  const check = useCallback(() => {
    setState((current) => ({ ...current, checking: true }));
    return probe();
  }, [probe]);

  useEffect(() => {
    if (!enabled) return undefined;
    probe(); // a primeira conferência (o estado inicial já é "conferindo")
    const stopResume = onAppResume(() => check());
    const onOnline = () => check();
    window.addEventListener('online', onOnline);
    return () => {
      stopResume();
      window.removeEventListener('online', onOnline);
    };
  }, [enabled, check, probe]);

  return { ...state, check };
}
