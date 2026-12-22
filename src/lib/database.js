// Cliente do Firebase Realtime Database (API REST) para os dados do usuário, em /users/{userId}.
//
// É o único lugar que monta os endereços do banco e que põe o token do login neles (`?auth=`):
// os registros (storage.js), os ajustes (settings.js) e os passos (steps.js) pedem tudo por aqui.
// Um teste (database.test.js) falha se outro módulo montar um endereço do banco por conta própria.
//
// Com o login desligado (sem `auth`, ou auth.enabled falso), as requisições saem como sempre
// saíram, sem token, e um 401/403 é uma recusa comum (HttpError).
//
// Com o login ligado:
// - cada requisição leva o ID token atual (auth.getIdToken, que o renova quando preciso);
// - se o banco responder 401 ou 403, o token pode ter sido invalidado antes do prazo: força uma
//   renovação e tenta mais uma vez;
// - se ainda assim o banco recusar, lança AccessDeniedError. Como não é um HttpError, as filas
//   offline tratam como "tentar de novo depois" e nenhuma alteração pendente é descartada;
// - accessDenied() e onAccessChange() dizem à interface que o banco está recusando esta conta.
//
// Sem sessão, ou sem conseguir renovar o token (offline), getIdToken lança AuthError, que as filas
// também tratam como "tentar de novo depois".
import { HttpError, REQUEST_TIMEOUT_MS, request as httpRequest } from './http.js';

// O banco recusou o acesso (401 ou 403) mesmo com um token recém-renovado: as regras não liberam
// esta conta. A alteração continua guardada no aparelho.
export class AccessDeniedError extends Error {
  constructor(status) {
    super(`O banco recusou o acesso (${status})`);
    this.name = 'AccessDeniedError';
    this.status = status;
  }
}

export const isAccessDenied = (error) => error instanceof AccessDeniedError;

const isUnauthorized = (error) => error instanceof HttpError && (error.status === 401 || error.status === 403);

// O Firebase recusa com 401 o token que não consegue validar (vencido, de outro projeto). Por
// garantia, um 400 cuja resposta fala do token ("Could not parse auth token.") vale como 401:
// o que foi recusado é o acesso, não os dados, e a alteração não pode ser descartada por isso.
const TOKEN_REFUSED = /auth token|invalid claim/i;
const tokenErrorsAs401 = (fetchImpl) => async (url, options) => {
  const response = await fetchImpl(url, options);
  if (response.status !== 400 || typeof response.clone !== 'function') return response;
  const text = await response
    .clone()
    .text()
    .catch(() => '');
  return TOKEN_REFUSED.test(text) ? { ok: false, status: 401 } : response;
};

// Regras do Realtime Database que liberam o nó do usuário só para a conta com este UID.
// É o texto que a tela de Ajustes mostra para colar no console do Firebase.
export function buildRules(userId, uid) {
  const onlyThisAccount = `auth != null && auth.uid === '${String(uid).replace(/[\\']/g, '\\$&')}'`;
  return JSON.stringify(
    {
      rules: {
        '.read': false,
        '.write': false,
        users: { [userId]: { '.read': onlyThisAccount, '.write': onlyThisAccount } },
      },
    },
    null,
    2,
  );
}

export function createDatabase({
  baseUrl,
  userId,
  auth = null,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const root = `${baseUrl}/users/${encodeURIComponent(userId)}`;
  const loginOn = Boolean(auth?.enabled);
  const fetchWithToken = tokenErrorsAs401(fetchImpl);

  // ['entries', '2026-12-20'] → {root}/entries/2026-12-20.json ([] é o nó do usuário).
  const urlFor = (segments, params) => {
    const path = [root, ...segments.map((segment) => encodeURIComponent(segment))].join('/');
    const query = params ? new URLSearchParams(params).toString() : '';
    return `${path}.json${query ? `?${query}` : ''}`;
  };

  // Leituras e gravações recusadas são acompanhadas em separado: ler com sucesso não quer dizer
  // que as gravações pendentes já passam.
  const denied = { read: false, write: false };
  const listeners = new Set();
  const isDenied = () => denied.read || denied.write;
  const setDenied = (kind, value) => {
    const before = isDenied();
    denied[kind] = value;
    if (isDenied() !== before) for (const listener of [...listeners]) listener(isDenied());
  };

  // Outra conta (ou nenhuma): o que a conta anterior ouviu do banco não vale mais.
  let uid = auth?.user?.()?.uid ?? null;
  auth?.subscribe?.((state) => {
    const next = state.user?.uid ?? null;
    if (next === uid) return;
    uid = next;
    setDenied('read', false);
    setDenied('write', false);
  });

  // Requisição a um nó do usuário. `options` são as de lib/http.js (method, body, json…).
  async function request(segments, options = {}) {
    const send = (token) =>
      token
        ? httpRequest(fetchWithToken, urlFor(segments, { auth: token }), { timeoutMs, ...options })
        : httpRequest(fetchImpl, urlFor(segments), { timeoutMs, ...options });
    if (!loginOn) return send(null);

    const kind = !options.method || options.method === 'GET' ? 'read' : 'write';
    let token = await auth.getIdToken();
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await send(token);
        setDenied(kind, false);
        return result;
      } catch (error) {
        if (!isUnauthorized(error)) throw error;
        if (attempt > 0) {
          setDenied(kind, true);
          throw new AccessDeniedError(error.status);
        }
      }
      // Token recusado: pede outro (renovação forçada) e tenta só mais uma vez.
      token = await auth.getIdToken({ staleToken: token });
    }
  }

  return {
    userId,
    loginOn,
    request,

    // O banco aceita leitura sem login? Um único GET sem token ao nó do usuário, com shallow=true:
    // se o banco estiver aberto, a resposta traz só os nomes das chaves, nenhum registro.
    // 'open' (respondeu 200), 'locked' (401 ou 403) ou 'unknown' (sem conexão ou outro erro).
    async checkOpen() {
      try {
        await httpRequest(fetchImpl, urlFor([], { shallow: 'true' }), { timeoutMs, cache: 'no-store' });
        return 'open';
      } catch (error) {
        return isUnauthorized(error) ? 'locked' : 'unknown';
      }
    },

    // O banco está recusando as requisições desta conta? (login ligado)
    accessDenied: isDenied,
    // Avisa quando accessDenied() muda. Devolve a função que cancela.
    onAccessChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
