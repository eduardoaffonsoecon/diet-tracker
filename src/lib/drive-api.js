// Cliente do Google Drive (API REST v3) para a pasta oculta do app (appDataFolder).
//
// É o único módulo que fala com o Drive, e ele não conhece as fotos nem o registro privado: só
// lista, baixa, envia e apaga arquivos. Quem decide o que vai é lib/drive-sync.js.
//
// O token de acesso:
//   • vem de getToken() (lib/drive-auth.js) a cada requisição e vai só no cabeçalho Authorization,
//     nunca no endereço, numa mensagem de erro ou num log;
//   • só é enviado a endereços dentro de `baseUrl` (config.js): antes de cada requisição o
//     endereço é conferido, e um que aponte para outra origem é recusado sem sair do aparelho. Se
//     o servidor redirecionar para outra origem, o navegador retira o cabeçalho por conta própria;
//   • se o Drive responder 401, pede outro (getToken({ staleToken })) e tenta mais uma vez.
//
// Erros, sempre sem dados da pessoa:
//   DriveApiError      o Drive respondeu com erro: { status, reason } (reason é o código do
//                      Google, como "storageQuotaExceeded")
//   DriveNetworkError  sem conexão, ou o tempo limite estourou: vale tentar de novo depois
// Os erros de getToken (DriveAuthError) passam como vieram.

export const DEFAULT_DRIVE_API_URL = 'https://www.googleapis.com';
export const APP_DATA_FOLDER = 'appDataFolder';
// Leituras pequenas (listagem, manifesto) e arquivos (fotos, em redes lentas).
export const REQUEST_TIMEOUT_MS = 20_000;
export const TRANSFER_TIMEOUT_MS = 90_000;
// Acima disto o envio em uma só requisição (multipart) não é aceito pelo Drive: vai em duas.
export const MULTIPART_MAX_BYTES = 5 * 1024 * 1024;

const FILE_FIELDS = 'id,name,size,createdTime,modifiedTime,appProperties';

export class DriveApiError extends Error {
  constructor(status, reason = null) {
    super(`O Google Drive respondeu ${status}${reason ? ` (${reason})` : ''}`);
    this.name = 'DriveApiError';
    this.status = status;
    this.reason = reason;
  }
}

export class DriveNetworkError extends Error {
  constructor() {
    super('Sem conexão com o Google Drive');
    this.name = 'DriveNetworkError';
  }
}

// O Drive (ou a conta) está sem espaço.
export const isQuotaError = (error) =>
  error instanceof DriveApiError && error.status === 403 && /storageQuota|teamDriveFileLimit/i.test(error.reason ?? '');
// A API do Drive não está ativada no projeto do Google Cloud.
export const isApiDisabledError = (error) =>
  error instanceof DriveApiError &&
  error.status === 403 &&
  /accessNotConfigured|SERVICE_DISABLED/i.test(error.reason ?? '');
// Vale tentar de novo sozinho: rede, tempo limite, servidor ocupado ou limite de requisições.
export const isRetryableError = (error) =>
  error instanceof DriveNetworkError ||
  (error instanceof DriveApiError &&
    (error.status >= 500 ||
      error.status === 408 ||
      error.status === 429 ||
      (error.status === 403 && /rateLimit/i.test(error.reason ?? ''))));

// O código do erro na resposta do Google: { error: { errors: [{ reason }], status } }.
async function reasonOf(response) {
  try {
    const body = await response.json();
    const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? null;
    return typeof reason === 'string' && /^[\w.-]{1,60}$/.test(reason) ? reason : null;
  } catch {
    return null;
  }
}

const timeoutSignal = (ms) =>
  typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;

// Corpo multipart/related: os metadados em JSON e, depois, o conteúdo do arquivo.
function multipartBody(metadata, content, contentType) {
  const boundary = `diet-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const head =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`;
  return {
    type: `multipart/related; boundary=${boundary}`,
    body: new Blob([head, content, `\r\n--${boundary}--`]),
  };
}

const sizeOf = (content) =>
  typeof content === 'string' ? new Blob([content]).size : (content.size ?? content.byteLength);

export function createDriveApi({
  baseUrl = DEFAULT_DRIVE_API_URL,
  getToken,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = REQUEST_TIMEOUT_MS,
  transferTimeoutMs = TRANSFER_TIMEOUT_MS,
}) {
  const base = new URL(baseUrl);
  const basePath = base.pathname.replace(/\/+$/, '');

  // Endereço dentro da API configurada. `path` é sempre um caminho deste módulo.
  const urlFor = (path, params) => {
    const url = new URL(base.origin + basePath + path);
    for (const [name, value] of Object.entries(params ?? {})) url.searchParams.set(name, value);
    return url;
  };

  // O token só sai para a origem (e o caminho) configurados.
  const allowed = (url) =>
    url.origin === base.origin && (url.pathname === basePath || url.pathname.startsWith(`${basePath}/`));

  async function send(url, { method = 'GET', headers = {}, body, timeout = timeoutMs }, token) {
    if (!allowed(url)) throw new TypeError('Endereço fora da API do Google Drive configurada');
    let response;
    try {
      response = await fetchImpl(url.href, {
        method,
        headers: { ...headers, Authorization: `Bearer ${token}` },
        body,
        signal: timeoutSignal(timeout),
        // Nada de cookies: quem autoriza é o token.
        credentials: 'omit',
        cache: 'no-store',
      });
    } catch {
      throw new DriveNetworkError();
    }
    if (!response.ok) throw new DriveApiError(response.status, await reasonOf(response));
    return response;
  }

  // Requisição com o token atual; num 401, pede outro e tenta mais uma vez.
  async function request(url, options = {}) {
    const token = await getToken();
    try {
      return await send(url, options, token);
    } catch (error) {
      if (!(error instanceof DriveApiError) || error.status !== 401) throw error;
      return send(url, options, await getToken({ staleToken: token }));
    }
  }

  // Lê o corpo; uma conexão que cai no meio do download também é falha de rede.
  const read = async (response, as) => {
    try {
      return await response[as]();
    } catch {
      throw new DriveNetworkError();
    }
  };

  // Envio em duas requisições (resumable), para arquivos acima do limite do multipart.
  async function uploadLarge(url, method, metadata, content, contentType) {
    url.searchParams.set('uploadType', 'resumable');
    const session = await request(url, {
      method,
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': contentType },
      body: JSON.stringify(metadata),
    });
    const location = session.headers.get('Location');
    if (!location) throw new DriveApiError(502, 'missingUploadSession');
    return request(new URL(location), {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: content,
      timeout: transferTimeoutMs,
    });
  }

  return {
    baseUrl: base.origin + basePath,

    // Todos os arquivos da pasta do app: [{ id, name, size, createdTime, modifiedTime, appProperties }].
    async listFiles() {
      const files = [];
      let pageToken = null;
      do {
        const response = await request(
          urlFor('/drive/v3/files', {
            spaces: APP_DATA_FOLDER,
            fields: `nextPageToken,files(${FILE_FIELDS})`,
            pageSize: '1000',
            ...(pageToken && { pageToken }),
          }),
        );
        const page = await read(response, 'json');
        files.push(...(Array.isArray(page?.files) ? page.files : []));
        pageToken = typeof page?.nextPageToken === 'string' && page.nextPageToken ? page.nextPageToken : null;
      } while (pageToken);
      return files;
    },

    // O conteúdo de um arquivo: bytes (Uint8Array) ou, com { as: 'text' }, o texto.
    async download(id, { as = 'bytes' } = {}) {
      const response = await request(urlFor(`/drive/v3/files/${encodeURIComponent(id)}`, { alt: 'media' }), {
        timeout: transferTimeoutMs,
      });
      return as === 'text' ? read(response, 'text') : new Uint8Array(await read(response, 'arrayBuffer'));
    },

    // Cria o arquivo na pasta do app ou, com `id`, substitui o conteúdo e as propriedades do que
    // já existe. Devolve os metadados do arquivo ({ id, name, … }).
    async upload({ id = null, name, content, contentType, appProperties = {} }) {
      const metadata = id ? { appProperties } : { name, parents: [APP_DATA_FOLDER], appProperties };
      const url = urlFor(`/upload/drive/v3/files${id ? `/${encodeURIComponent(id)}` : ''}`, { fields: FILE_FIELDS });
      const method = id ? 'PATCH' : 'POST';
      let response;
      if (sizeOf(content) > MULTIPART_MAX_BYTES) {
        response = await uploadLarge(url, method, metadata, content, contentType);
      } else {
        url.searchParams.set('uploadType', 'multipart');
        const { type, body } = multipartBody(metadata, content, contentType);
        response = await request(url, {
          method,
          headers: { 'Content-Type': type },
          body,
          timeout: transferTimeoutMs,
        });
      }
      return read(response, 'json');
    },

    // Apaga um arquivo. Um que já não existe conta como apagado.
    async remove(id) {
      try {
        await request(urlFor(`/drive/v3/files/${encodeURIComponent(id)}`), { method: 'DELETE' });
      } catch (error) {
        if (!(error instanceof DriveApiError) || error.status !== 404) throw error;
      }
    },
  };
}
