// Requisições ao Firebase (API REST) com tempo limite.
//
// Sem tempo limite, uma conexão ruim pode deixar um envio "pendurado" por minutos, com o app
// esperando. Com ele, a requisição falha como se estivesse offline e a alteração continua na fila.

export const REQUEST_TIMEOUT_MS = 10_000;

// Resposta do servidor com status de erro (4xx ou 5xx).
export class HttpError extends Error {
  constructor(status) {
    super(`Firebase respondeu ${status}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

// AbortSignal.timeout() quando existe (navegadores atuais e Node); senão, AbortController + setTimeout.
export function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), clear() {} };
  }
  if (typeof AbortController === 'undefined') return { signal: undefined, clear() {} };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

// Faz a requisição e devolve a resposta (ou o JSON dela, com `json: true`).
// Lança HttpError quando o servidor responde com erro; falhas de rede e o tempo limite
// estourado chegam como os erros do próprio fetch (TypeError, AbortError, TimeoutError).
export async function request(fetchImpl, url, { timeoutMs = REQUEST_TIMEOUT_MS, json = false, ...options } = {}) {
  const timeout = timeoutSignal(timeoutMs);
  try {
    const response = await fetchImpl(url, { ...options, signal: timeout.signal });
    if (!response.ok) throw new HttpError(response.status);
    return json ? await response.json() : response;
  } finally {
    timeout.clear();
  }
}
