// Autorização do Google para o backup no Drive: como o app consegue o token de acesso.
//
// Uma interface só, com duas implementações:
//   getAccessToken({ interactive, staleToken })  devolve o token (texto) ou lança DriveAuthError
//   disconnect()                                 esquece o token deste aparelho
//   prepare()                                    opcional: deixa pronto o que o pedido vai usar
//
// `interactive: true` só vem de um toque da pessoa (Conectar, Reconectar, Sincronizar agora): aí
// o Google pode mostrar a tela dele. Sem isso (ao abrir o app, ao voltar para ele), só vale o que
// der para conseguir em silêncio; se o Google precisar perguntar algo, o erro é 'needs_auth' e a
// tela mostra "Toque para reconectar".
// `staleToken`: o Drive recusou este token (401); peça outro, não o mesmo.
//
// O escopo é só o da pasta oculta do app (drive.appdata): o app não enxerga nenhum outro arquivo
// do Drive da pessoa.
//
// O token fica só na memória (uma variável deste módulo): não vai para o localStorage, para
// mensagens de erro nem para logs, e some quando o app fecha.
//
// Desconectar não revoga a permissão na conta do Google, de propósito: o Google pode apagar a
// pasta oculta do app quando o acesso é removido, e "desconectar mantendo a cópia" precisa que
// ela continue lá. Para remover a permissão de vez, a pessoa usa a página da conta do Google
// (veja o README).

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const DEFAULT_GSI_URL = 'https://accounts.google.com/gsi/client';

// Margem antes do vencimento em que o token já não é reaproveitado.
const EXPIRY_MARGIN_MS = 60_000;
// No app Android, o Google Play services guarda e renova o token; aqui ele é reaproveitado por
// pouco tempo, só para não ir ao sistema a cada requisição.
const NATIVE_REUSE_MS = 5 * 60_000;

// Por que não há token:
//   needs_auth     o Google precisa de um toque da pessoa (consentimento retirado, sessão vencida)
//   cancelled      a pessoa fechou a tela do Google
//   denied         a pessoa não deu a permissão do Drive
//   popup_blocked  o navegador bloqueou a janela do Google
//   unavailable    não há como autorizar aqui (sem Google Play services, ou sem ID de cliente)
//   offline        sem conexão para falar com o Google
//   misconfigured  o Google não reconhece este app (falta o cliente OAuth no Google Cloud)
//   error          outro erro
export const AUTH_ERROR_CODES = [
  'needs_auth',
  'cancelled',
  'denied',
  'popup_blocked',
  'unavailable',
  'offline',
  'misconfigured',
  'error',
];

export class DriveAuthError extends Error {
  constructor(code) {
    const known = AUTH_ERROR_CODES.includes(code) ? code : 'error';
    super(`Sem autorização do Google Drive (${known})`);
    this.name = 'DriveAuthError';
    this.code = known;
  }
}

export const isAuthError = (error) => error instanceof DriveAuthError;

// Um pedido por vez: quem chega durante um pedido espera o mesmo resultado.
function singleFlight(task) {
  let running = null;
  return (...args) => {
    running ??= Promise.resolve()
      .then(() => task(...args))
      .finally(() => {
        running = null;
      });
    return running;
  };
}

// Carrega o Google Identity Services (uma tag <script>, sob demanda) e devolve google.accounts.oauth2.
export function createGisLoader({ scriptUrl = DEFAULT_GSI_URL, win = globalThis } = {}) {
  let loading = null;
  const ready = () => win.google?.accounts?.oauth2 ?? null;
  return () => {
    loading ??= new Promise((resolve, reject) => {
      if (ready()) {
        resolve(ready());
        return;
      }
      const script = win.document.createElement('script');
      script.src = scriptUrl;
      script.async = true;
      script.onload = () => (ready() ? resolve(ready()) : reject(new DriveAuthError('error')));
      script.onerror = () => {
        script.remove();
        reject(new DriveAuthError('offline'));
      };
      win.document.head.append(script);
    }).catch((error) => {
      loading = null; // a próxima tentativa carrega de novo
      throw error;
    });
    return loading;
  };
}

// Navegador: Google Identity Services (modelo de token). Precisa do ID de cliente da Web
// (público), em config.js; vazio, o recurso não existe no site.
// No navegador o Google só entrega um token com um toque da pessoa (a janela dele é um pop-up):
// sem `interactive`, só serve o token que ainda está na memória.
export function createWebDriveAuth({
  clientId,
  scope = DRIVE_SCOPE,
  loadGis = createGisLoader(),
  now = () => Date.now(),
}) {
  let current = null; // { token, expiresAt }

  const usable = (staleToken) =>
    current && current.token !== staleToken && current.expiresAt - EXPIRY_MARGIN_MS > now() ? current.token : null;

  const ask = singleFlight(async () => {
    const oauth2 = await loadGis();
    current = await new Promise((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope,
        // '' deixa o Google decidir: a tela de consentimento só aparece na primeira vez.
        prompt: '',
        callback: (response) => {
          if (!response || response.error || typeof response.access_token !== 'string' || !response.access_token) {
            reject(new DriveAuthError(response?.error === 'access_denied' ? 'denied' : 'error'));
            return;
          }
          // A pessoa pode desmarcar a permissão na tela do Google.
          if (typeof oauth2.hasGrantedAllScopes === 'function' && !oauth2.hasGrantedAllScopes(response, scope)) {
            reject(new DriveAuthError('denied'));
            return;
          }
          const seconds = Number(response.expires_in);
          resolve({
            token: response.access_token,
            expiresAt: now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000,
          });
        },
        error_callback: (error) => {
          const code = { popup_failed_to_open: 'popup_blocked', popup_closed: 'cancelled' }[error?.type] ?? 'error';
          reject(new DriveAuthError(code));
        },
      });
      client.requestAccessToken();
    });
    return current.token;
  });

  return {
    available: Boolean(clientId),

    // Carrega o script do Google antes do toque: assim a janela dele abre na hora (um pop-up
    // aberto muito depois do toque é bloqueado pelo navegador).
    prepare() {
      if (clientId) loadGis().catch(() => {});
    },

    async getAccessToken({ interactive = false, staleToken } = {}) {
      if (!clientId) throw new DriveAuthError('unavailable');
      const token = usable(staleToken);
      if (token) return token;
      current = null; // vencido ou recusado
      if (!interactive) throw new DriveAuthError('needs_auth');
      return ask();
    },

    async disconnect() {
      current = null;
    },
  };
}

const NATIVE_STATUS_ERRORS = {
  needs_consent: 'needs_auth',
  cancelled: 'cancelled',
  denied: 'denied',
  unavailable: 'unavailable',
  offline: 'offline',
  misconfigured: 'misconfigured',
};

// App Android: o Google Play services (AuthorizationClient) autoriza e guarda o token; não há ID
// de cliente no código, só o cliente OAuth do Android registrado no Google Cloud para o pacote e
// a assinatura do app.
//   authorize({ interactive })  → { status, accessToken } (src/native/index.js, authorizeDrive)
//   clearToken()                → tira do aparelho o último token entregue (clearDriveToken)
export function createNativeDriveAuth({ authorize, clearToken, now = () => Date.now() }) {
  let current = null; // { token, at }

  const ask = async (interactive) => {
    const { status, accessToken } = await authorize({ interactive });
    if (status !== 'granted' || typeof accessToken !== 'string' || !accessToken) {
      throw new DriveAuthError(NATIVE_STATUS_ERRORS[status] ?? 'error');
    }
    current = { token: accessToken, at: now() };
    return accessToken;
  };
  // Um pedido silencioso em andamento não responde por um toque da pessoa (e vice-versa).
  const askSilently = singleFlight(() => ask(false));
  const askWithScreen = singleFlight(() => ask(true));

  return {
    available: true,
    prepare() {},

    async getAccessToken({ interactive = false, staleToken } = {}) {
      if (current && current.token !== staleToken && now() - current.at < NATIVE_REUSE_MS) return current.token;
      if (current && current.token === staleToken) {
        // O Drive recusou o token que o sistema tinha guardado: sem tirá-lo de lá, viria o mesmo.
        current = null;
        await clearToken().catch(() => {});
      }
      return interactive ? askWithScreen() : askSilently();
    },

    async disconnect() {
      current = null;
      await clearToken().catch(() => {});
    },
  };
}
