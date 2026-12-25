// Login com o Firebase Authentication (e-mail e senha) pela API REST, sem o SDK do Firebase.
//
// - Entrar, criar conta e pedir o e-mail de nova senha: Identity Toolkit ({authUrl}/accounts:…).
// - A sessão fica no localStorage ('diet-auth': uid, e-mail e refresh token), então recarregar a
//   página não pede o login de novo. O ID token (que vale 1 hora) fica só na memória.
// - getIdToken() devolve o ID token e o renova uns 5 minutos antes de vencer. Várias chamadas ao
//   mesmo tempo esperam a mesma renovação.
// - Sem conexão, a renovação falha e a sessão continua: a pessoa só está offline. Se o servidor
//   recusar o refresh token (sessão vencida, conta desativada ou apagada), a pessoa é desconectada
//   e o motivo fica em state().notice, para a tela de login mostrar.
// - Outra aba que entra ou sai muda o localStorage: o evento `storage` mantém as abas iguais.
//
// Com a chave de API vazia o login fica desligado (enabled: false) e nada aqui faz requisições.
// Senhas e tokens nunca são registrados em log nem guardados em mensagens de erro.
import { REQUEST_TIMEOUT_MS, timeoutSignal } from './http.js';

export const AUTH_KEY = 'diet-auth';
// Renova o ID token quando faltar menos que isso para ele vencer.
export const REFRESH_MARGIN_MS = 5 * 60_000;
// Mínimo pedido pelo app ao criar a conta (o Firebase aceita a partir de 6).
export const PASSWORD_MIN_LENGTH = 8;

// Erro do login, já com a mensagem em português. `code` é o código do Firebase
// ('EMAIL_EXISTS'…) ou um dos nossos: 'NETWORK' (sem conexão), 'UNAVAILABLE' (o serviço não
// respondeu direito), 'SIGNED_OUT' (não há sessão) e 'UNKNOWN'. `field` aponta o campo do
// formulário que precisa de atenção ('email' | 'password'), quando há um.
export class AuthError extends Error {
  constructor(code, message, field = null) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.field = field;
  }
}

const WRONG_CREDENTIALS = { message: 'E-mail ou senha incorretos.', field: 'password' };

const ERRORS = {
  // Com a proteção contra enumeração de e-mails (padrão nos projetos novos), o Firebase responde
  // sempre INVALID_LOGIN_CREDENTIALS; os outros dois são dos projetos antigos.
  INVALID_LOGIN_CREDENTIALS: WRONG_CREDENTIALS,
  EMAIL_NOT_FOUND: WRONG_CREDENTIALS,
  INVALID_PASSWORD: WRONG_CREDENTIALS,
  EMAIL_EXISTS: {
    message: 'Já existe uma conta com este e-mail. Entre com ela ou use "Esqueci a senha".',
    field: 'email',
  },
  WEAK_PASSWORD: { message: `Senha fraca: use pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`, field: 'password' },
  PASSWORD_DOES_NOT_MEET_REQUIREMENTS: {
    message: 'A senha não atende às regras de senha definidas no Firebase.',
    field: 'password',
  },
  INVALID_EMAIL: { message: 'Este e-mail não parece válido. Confira e tente de novo.', field: 'email' },
  MISSING_EMAIL: { message: 'Digite o seu e-mail.', field: 'email' },
  MISSING_PASSWORD: { message: 'Digite a sua senha.', field: 'password' },
  TOO_MANY_ATTEMPTS_TRY_LATER: { message: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.' },
  OPERATION_NOT_ALLOWED: {
    message:
      'O login por e-mail e senha ainda não foi ativado no Firebase. Ative em Authentication → Sign-in method → E-mail/senha.',
  },
  ADMIN_ONLY_OPERATION: { message: 'Novos cadastros estão desativados. Entre com a conta que já existe.' },
  USER_DISABLED: { message: 'Esta conta foi desativada no Firebase.' },
  CONFIGURATION_NOT_FOUND: {
    message: 'O Firebase Authentication ainda não foi ativado neste projeto. Ative-o no console do Firebase.',
  },
  API_KEY_INVALID: {
    message: 'A chave de API do Firebase não é válida. Confira o valor de VITE_FIREBASE_API_KEY.',
  },
  API_KEY_BLOCKED: {
    message:
      'A chave de API do Firebase recusou este pedido. Confira as restrições da chave no console do Google Cloud.',
  },
  NETWORK: { message: 'Sem conexão. Confira a internet e tente de novo.' },
  UNAVAILABLE: { message: 'O serviço de login não respondeu. Tente de novo em instantes.' },
  SIGNED_OUT: { message: 'Entre na sua conta para continuar.' },
};

const FALLBACK_MESSAGE = 'Não foi possível concluir. Tente de novo.';

// Mensagem em português (e campo do formulário) para um código de erro.
export function describeAuthError(code) {
  const known = Object.hasOwn(ERRORS, code) ? ERRORS[code] : null;
  return { message: known?.message ?? FALLBACK_MESSAGE, field: known?.field ?? null };
}

const authError = (code) => {
  const { message, field } = describeAuthError(code);
  return new AuthError(code, message, field);
};

// Refresh token recusado de vez: a sessão acabou. A mensagem aparece na tela de login.
const REFUSED = {
  TOKEN_EXPIRED: 'Sua sessão expirou. Entre de novo para continuar.',
  INVALID_REFRESH_TOKEN: 'Sua sessão expirou. Entre de novo para continuar.',
  USER_DISABLED: 'Esta conta foi desativada. Não é possível entrar com ela.',
  USER_NOT_FOUND: 'Esta conta não existe mais. Entre com outra conta ou crie uma nova.',
};

// Código do erro numa resposta do Identity Toolkit ou do Secure Token:
// { error: { message: 'EMAIL_EXISTS' } }, às vezes com um complemento ('WEAK_PASSWORD : Password
// should be…'). A chave de API inválida ou bloqueada vem como texto, com o motivo em `details`.
export function errorCodeOf(data) {
  const error = data !== null && typeof data === 'object' ? data.error : null;
  const message = typeof error?.message === 'string' ? error.message : typeof error === 'string' ? error : '';
  const details = Array.isArray(error?.details) ? error.details : [];
  const reason = details.map((detail) => detail?.reason).find((value) => typeof value === 'string') ?? '';
  if (reason === 'API_KEY_INVALID' || /api key (not valid|expired)/i.test(message)) return 'API_KEY_INVALID';
  if (reason.startsWith('API_KEY_') || /are blocked/i.test(message)) return 'API_KEY_BLOCKED';
  return message.match(/^[A-Z][A-Z0-9_]+/)?.[0] ?? 'UNKNOWN';
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Sessão guardada no aparelho, ou null se não houver (ou se estiver corrompida).
function readSession(storage) {
  try {
    const raw = JSON.parse(storage.getItem(AUTH_KEY));
    if (!isObject(raw) || typeof raw.uid !== 'string' || !raw.uid) return null;
    if (typeof raw.refreshToken !== 'string' || !raw.refreshToken) return null;
    return { uid: raw.uid, email: typeof raw.email === 'string' ? raw.email : '', refreshToken: raw.refreshToken };
  } catch {
    return null;
  }
}

const sameSession = (a, b) =>
  a === b || (a !== null && b !== null && a.uid === b.uid && a.email === b.email && a.refreshToken === b.refreshToken);

// Validade do token em milissegundos ('3600' → 3.600.000). Sem um número válido, vale 1 hora.
const lifetimeMs = (expiresIn) => {
  const seconds = Number(expiresIn);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000;
};

const browserStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // armazenamento bloqueado: a sessão vale só enquanto a página estiver aberta
  }
};

export function createAuth({
  apiKey = '',
  authUrl = '',
  tokenUrl = '',
  storage = browserStorage(),
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  timeoutMs = REQUEST_TIMEOUT_MS,
  // De onde vêm os eventos `storage` (a janela do navegador); injetado nos testes.
  events = typeof window === 'undefined' ? null : window,
} = {}) {
  const enabled = Boolean(apiKey);
  const key = encodeURIComponent(apiKey);

  let session = enabled && storage ? readSession(storage) : null; // { uid, email, refreshToken }
  let token = null; // { value, expiresAt }: só na memória
  let refreshing = null; // renovação em andamento, compartilhada por quem pedir o token
  let notice = null; // { code, message }: por que a sessão acabou
  // Muda a cada entrada, saída ou troca de conta: uma renovação que termina depois disso é descartada.
  let epoch = 0;
  let signedInNow = false; // a pessoa entrou nesta abertura do app (a sessão não veio do aparelho)
  const listeners = new Set();

  const snapshot = () =>
    Object.freeze({ user: session ? Object.freeze({ uid: session.uid, email: session.email }) : null, notice });
  let state = snapshot();

  const emit = () => {
    state = snapshot();
    for (const listener of [...listeners]) listener(state);
  };

  const persist = () => {
    try {
      if (session) storage?.setItem(AUTH_KEY, JSON.stringify(session));
      else storage?.removeItem(AUTH_KEY);
    } catch {
      // Armazenamento cheio ou bloqueado (modo privado): a sessão segue só na memória.
    }
  };

  // POST para o Firebase Authentication. Devolve o JSON da resposta ou lança AuthError.
  async function post(url, { body, form = false }) {
    const timeout = timeoutSignal(timeoutMs);
    let response;
    let data = null;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
        body: form ? new URLSearchParams(body).toString() : JSON.stringify(body),
        signal: timeout.signal,
      });
      try {
        data = await response.json();
      } catch {
        // Corpo vazio ou que não é JSON: decide pelo status, abaixo.
      }
    } catch {
      throw authError('NETWORK'); // sem conexão ou tempo esgotado
    } finally {
      timeout.clear();
    }
    if (response.ok && isObject(data)) return data;
    if (response.ok || response.status >= 500) throw authError('UNAVAILABLE');
    throw authError(errorCodeOf(data));
  }

  function startSession(data) {
    const { localId, idToken, refreshToken } = data;
    if (![localId, idToken, refreshToken].every((value) => typeof value === 'string' && value)) {
      throw authError('UNAVAILABLE');
    }
    epoch++;
    session = { uid: localId, email: typeof data.email === 'string' ? data.email : '', refreshToken };
    token = { value: idToken, expiresAt: now() + lifetimeMs(data.expiresIn) };
    notice = null;
    signedInNow = true;
    persist();
    emit();
    return state.user;
  }

  function endSession(reason = null) {
    if (!session && notice === reason) return;
    epoch++;
    session = null;
    token = null;
    notice = reason;
    signedInNow = false;
    persist();
    emit();
  }

  const signedOut = () => authError('SIGNED_OUT');

  // Troca o refresh token por um ID token novo. Uma renovação por vez.
  function refresh() {
    if (refreshing) return refreshing;
    const startedAt = epoch;
    const { refreshToken } = session;
    const promise = (async () => {
      let data;
      try {
        data = await post(`${tokenUrl}?key=${key}`, {
          form: true,
          body: { grant_type: 'refresh_token', refresh_token: refreshToken },
        });
      } catch (error) {
        if (epoch === startedAt && Object.hasOwn(REFUSED, error.code)) {
          endSession({ code: error.code, message: REFUSED[error.code] });
          throw signedOut();
        }
        throw error; // sem conexão ou falha passageira: a sessão continua
      }
      if (epoch !== startedAt) throw signedOut(); // saiu ou trocou de conta durante a renovação
      if (typeof data.id_token !== 'string' || !data.id_token) throw authError('UNAVAILABLE');
      token = { value: data.id_token, expiresAt: now() + lifetimeMs(data.expires_in) };
      // O Firebase pode trocar o refresh token: guarda o novo e avisa (o app Android usa o mesmo).
      if (typeof data.refresh_token === 'string' && data.refresh_token && data.refresh_token !== refreshToken) {
        session = { ...session, refreshToken: data.refresh_token };
        persist();
        emit();
      }
      return token.value;
    })();
    refreshing = promise;
    const done = () => {
      if (refreshing === promise) refreshing = null;
    };
    promise.then(done, done);
    return promise;
  }

  // Outra aba entrou, saiu ou renovou a sessão.
  function onStorage(event) {
    if (event.key !== null && event.key !== AUTH_KEY) return; // key null: o armazenamento foi limpo
    if (event.storageArea && event.storageArea !== storage) return;
    const next = readSession(storage);
    if (sameSession(next, session)) return;
    if (next?.uid !== session?.uid) {
      epoch++;
      token = null;
      notice = null;
      signedInNow = false;
    }
    session = next;
    emit();
  }
  if (enabled && storage) events?.addEventListener?.('storage', onStorage);

  return {
    // Login ligado? (há chave de API)
    enabled,

    // { user: { uid, email } | null, notice: { code, message } | null }. O objeto só muda quando
    // o estado muda (serve de snapshot para useSyncExternalStore).
    state: () => state,
    user: () => state.user,

    // A pessoa acabou de criar a conta ou de entrar (signUp, signIn), e não só reabriu o app com a
    // sessão guardada?
    signedInNow: () => signedInNow,

    // Avisa das mudanças (entrar, sair, sessão encerrada, refresh token trocado, outra aba).
    // Devolve a função que cancela.
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async signIn(email, password) {
      if (!enabled) throw signedOut();
      const data = await post(`${authUrl}/accounts:signInWithPassword?key=${key}`, {
        body: { email: String(email).trim(), password, returnSecureToken: true },
      });
      return startSession(data);
    },

    async signUp(email, password) {
      if (!enabled) throw signedOut();
      const data = await post(`${authUrl}/accounts:signUp?key=${key}`, {
        body: { email: String(email).trim(), password, returnSecureToken: true },
      });
      return startSession(data);
    },

    // Pede o e-mail com o link de nova senha. Um e-mail sem conta não é erro: a tela mostra a
    // mesma confirmação, para não revelar quais e-mails têm conta.
    async sendPasswordReset(email) {
      if (!enabled) throw signedOut();
      try {
        await post(`${authUrl}/accounts:sendOobCode?key=${key}`, {
          body: { requestType: 'PASSWORD_RESET', email: String(email).trim() },
        });
      } catch (error) {
        if (error.code !== 'EMAIL_NOT_FOUND') throw error;
      }
    },

    // Sai da conta neste aparelho. Os dados guardados no aparelho não são apagados.
    // `reason` ({ code, message }) é o motivo que a tela de login mostra, quando foi o app que encerrou.
    signOut(reason = null) {
      endSession(reason);
    },

    // Limpa o aviso de sessão encerrada (depois que a tela de login o mostrou).
    clearNotice() {
      if (!notice) return;
      notice = null;
      emit();
    },

    // ID token válido para as requisições ao banco. Com o login desligado, devolve null.
    // `staleToken`: um token que o banco acabou de recusar; se ainda for o atual, força a renovação.
    // Lança AuthError: 'SIGNED_OUT' (sem sessão, ou sessão encerrada pelo servidor), 'NETWORK' ou
    // 'UNAVAILABLE' (não deu para renovar agora; a sessão continua).
    async getIdToken({ staleToken } = {}) {
      if (!enabled) return null;
      if (!session) throw signedOut();
      const usable = (margin) => token && token.value !== staleToken && token.expiresAt - now() > margin;
      if (usable(REFRESH_MARGIN_MS)) return token.value;
      try {
        return await refresh();
      } catch (error) {
        // Não deu para renovar, mas o token atual ainda não venceu: serve por enquanto.
        if (error.code !== 'SIGNED_OUT' && usable(0)) return token.value;
        throw error;
      }
    },

    // O que o app Android precisa para renovar o token por conta própria, ou null sem sessão.
    nativeSession: () => (session ? { apiKey, tokenUrl, refreshToken: session.refreshToken } : null),

    // Para de ouvir as outras abas (usado nos testes).
    destroy() {
      events?.removeEventListener?.('storage', onStorage);
      listeners.clear();
    },
  };
}
