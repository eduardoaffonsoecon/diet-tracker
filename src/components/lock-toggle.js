import { describeLockFailure } from '../lib/app-lock.js';

// Liga ou desliga o bloqueio do app, com a confirmação do sistema. É o mesmo caminho para o
// interruptor dos Ajustes, a pergunta depois do login e os primeiros passos.
// Devolve { ok, reason, problem }: `problem` é a frase a mostrar, ou null. Cancelar não é erro.
export async function toggleAppLock({ lock, on, notify }) {
  const result = await lock.setEnabled(on);
  if (result.ok) {
    notify?.(on ? 'Bloqueio ativado: o app pede a confirmação ao abrir' : 'Bloqueio do app desativado');
    return { ok: true, reason: null, problem: null };
  }
  const problem =
    result.result === 'cancelled'
      ? null
      : `Não foi possível ${on ? 'ativar' : 'desativar'} o bloqueio. ${describeLockFailure(result)}`;
  return { ok: false, reason: result.reason, problem };
}
