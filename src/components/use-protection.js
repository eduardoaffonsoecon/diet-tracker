import { useEffect, useSyncExternalStore } from 'react';
import { bankCheck } from '../cloud.js';
import { onAppResume } from '../native/index.js';

// O banco aceita leitura sem login? Confere ao abrir os Ajustes, quando o app volta para a tela e
// quando a internet volta. É um único GET sem token e sem dados (cloud.checkOpen); enquanto a resposta
// não chega, vale a última guardada (lib/bank-check.js), a mesma que os primeiros passos do Registrar
// usam. Com o login desligado (`enabled` false), não pergunta nada.
// status: 'checking' | 'open' | 'locked' | 'unknown'. check() confere de novo e devolve a resposta.
export function useProtection(enabled = true) {
  const { status, checking, failed } = useSyncExternalStore(bankCheck.subscribe, bankCheck.getState);

  useEffect(() => {
    if (!enabled) return undefined;
    const check = () => void bankCheck.check();
    check();
    const stopResume = onAppResume(check);
    window.addEventListener('online', check);
    return () => {
      stopResume();
      window.removeEventListener('online', check);
    };
  }, [enabled]);

  // Um banco que se sabe aberto continua assim quando a conferência falha: os passos não somem da tela.
  return {
    status: status === 'open' ? 'open' : failed ? 'unknown' : (status ?? 'checking'),
    checking,
    check: bankCheck.check,
  };
}
