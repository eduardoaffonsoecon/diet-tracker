// Formato das respostas do bloqueio do app (plugin DietNative, lock/AppLock.kt), conferido antes de
// chegar à interface: qualquer resposta estranha vira "não disponível" ou "falhou", nunca "deu certo".

export const LOCK_UNAVAILABLE_REASONS = ['no_screen_lock', 'unsupported', 'unavailable'];
export const AUTH_RESULTS = ['success', 'cancelled', 'failed'];
export const AUTH_FAILURE_REASONS = [
  'lockout',
  'lockout_permanent',
  'timeout',
  'no_screen_lock',
  'unavailable',
  'unsupported',
  'error',
];

// { available, reason }: reason é null quando available é true.
export function normalizeLockStatus(raw) {
  if (raw?.available === true) return { available: true, reason: null };
  return { available: false, reason: LOCK_UNAVAILABLE_REASONS.includes(raw?.reason) ? raw.reason : 'unavailable' };
}

// { result, reason }: só 'success' explícito desbloqueia.
export function normalizeAuthResult(raw) {
  const result = AUTH_RESULTS.includes(raw?.result) ? raw.result : 'failed';
  if (result === 'success') return { result, reason: null };
  // Cancelado sem aviso na tela: o app estava em segundo plano.
  if (result === 'cancelled') return { result, reason: raw.reason === 'background' ? 'background' : null };
  return { result, reason: AUTH_FAILURE_REASONS.includes(raw?.reason) ? raw.reason : 'error' };
}

// Textos do aviso do sistema: só texto curto; o resto fica com os padrões do app Android.
export function normalizePrompt({ title, subtitle } = {}) {
  const clean = (text) => (typeof text === 'string' && text.trim() ? text.trim().slice(0, 80) : undefined);
  return { title: clean(title), subtitle: clean(subtitle) };
}
