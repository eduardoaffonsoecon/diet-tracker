// Google Drive falso (subconjunto da API REST v3, só a pasta appDataFolder) e Google Identity
// Services falso. Usado pelo servidor dos testes de ponta a ponta (mock-firebase.js), sob os
// prefixos de drive-constants.js, e pelos testes unitários do cliente (src/lib/drive-*.test.js),
// que o chamam direto, sem rede. Nenhum teste fala com o Google de verdade.
//
// API do Drive (caminhos sem o prefixo), sempre com Authorization: Bearer <token emitido aqui>:
//   GET    /drive/v3/files?spaces=appDataFolder&fields=…&pageSize=…&pageToken=…   listagem
//   GET    /drive/v3/files/{id}?alt=media                                         conteúdo
//   POST   /upload/drive/v3/files?uploadType=multipart                            cria
//   PATCH  /upload/drive/v3/files/{id}?uploadType=multipart                       substitui
//   POST|PATCH … ?uploadType=resumable, depois PUT no endereço de Location        envio em duas partes
//   DELETE /drive/v3/files/{id}                                                   apaga
// Como no Drive com o escopo drive.appdata: listar fora de appDataFolder e criar fora dela são
// recusados (403), um token desconhecido recebe 401, e dois arquivos podem ter o mesmo nome.
//
// Estado e controles (createDriveMock devolve):
//   issueToken()            emite um token de acesso válido
//   expireTokens()          invalida os tokens já emitidos (o app precisa de outro)
//   set({ … })              quotaFull: os envios recebem 403 storageQuotaExceeded
//                           apiDisabled: tudo recebe 403 accessNotConfigured
//                           consent: o que a tela (falsa) do Google responde: 'grant' | 'deny' |
//                                    'close' | 'blocked'
//                           pageSize: tamanho máximo da página da listagem
//                           fail: { status, reason, match, times } recusa as próximas `times`
//                                 requisições cujo "MÉTODO caminho" contém `match`
//   seed(files)             põe arquivos na pasta: [{ name, content, appProperties, id? }]
//   files()                 os arquivos: [{ id, name, size, appProperties, content (Buffer) }]
//   log                     requisições recebidas: [{ method, path, token, status }], sem os tokens
//   handle(request)         atende uma requisição da API: { method, path, query, headers, body,
//                           baseUrl } → { status, headers, body }
import { createHash } from 'node:crypto';

export const APP_DATA_FOLDER = 'appDataFolder';

const error = (status, reason, message = reason) => ({
  status,
  headers: { 'Content-Type': 'application/json; charset=UTF-8' },
  body: JSON.stringify({ error: { code: status, message, errors: [{ domain: 'global', reason, message }] } }),
});

const json = (data, status = 200, headers = {}) => ({
  status,
  headers: { 'Content-Type': 'application/json; charset=UTF-8', ...headers },
  body: JSON.stringify(data),
});

// Separa um corpo multipart/related em [{ headers, body }].
function parseMultipart(body, contentType) {
  const boundary = /boundary=("?)([^";]+)\1/.exec(contentType ?? '')?.[2];
  if (!boundary) return null;
  const marker = Buffer.from(`--${boundary}`);
  const parts = [];
  let at = body.indexOf(marker);
  while (at !== -1) {
    const start = at + marker.length;
    if (body.subarray(start, start + 2).toString() === '--') break;
    const next = body.indexOf(marker, start);
    if (next === -1) break;
    // Cada parte: \r\n cabeçalhos \r\n\r\n conteúdo \r\n
    const part = body.subarray(start + 2, next - 2);
    const split = part.indexOf('\r\n\r\n');
    if (split === -1) return null;
    const headers = Object.fromEntries(
      part
        .subarray(0, split)
        .toString()
        .split('\r\n')
        .map((line) => [
          line.slice(0, line.indexOf(':')).trim().toLowerCase(),
          line.slice(line.indexOf(':') + 1).trim(),
        ]),
    );
    parts.push({ headers, body: part.subarray(split + 4) });
    at = next;
  }
  return parts;
}

export function createDriveMock({ now = () => new Date() } = {}) {
  let files = new Map(); // id → { id, name, content, contentType, appProperties, createdTime, modifiedTime }
  let tokens = new Set();
  let sessions = new Map(); // upload_id → { id, metadata, contentType }
  let serial = 0;
  let options = {};
  const log = [];

  const describe = (file) => ({
    id: file.id,
    name: file.name,
    size: String(file.content.length),
    createdTime: file.createdTime,
    modifiedTime: file.modifiedTime,
    appProperties: { ...file.appProperties },
    mimeType: file.contentType,
    md5Checksum: createHash('md5').update(file.content).digest('hex'),
  });

  const stamp = () => now().toISOString();

  function save(id, metadata, content, contentType) {
    const existing = id ? files.get(id) : null;
    if (id && !existing) return error(404, 'notFound', `File not found: ${id}.`);
    if (!existing && !(Array.isArray(metadata.parents) && metadata.parents[0] === APP_DATA_FOLDER)) {
      return error(403, 'insufficientPermissions', 'The granted scopes do not give access to this location.');
    }
    if (options.quotaFull)
      return error(403, 'storageQuotaExceeded', "The user's Drive storage quota has been exceeded.");
    const file = existing ?? {
      id: `file-${++serial}`,
      name: String(metadata.name ?? 'Untitled'),
      appProperties: {},
      createdTime: stamp(),
    };
    // Como no Drive: as propriedades enviadas se somam às que já existem; null apaga.
    for (const [key, value] of Object.entries(metadata.appProperties ?? {})) {
      if (value === null) delete file.appProperties[key];
      else file.appProperties[key] = String(value);
    }
    file.content = Buffer.from(content);
    file.contentType = contentType;
    file.modifiedTime = stamp();
    files.set(file.id, file);
    return json(describe(file));
  }

  function upload({ method, id, query, headers, body, baseUrl }) {
    const type = query.get('uploadType');
    if (query.has('upload_id')) {
      const session = sessions.get(query.get('upload_id'));
      if (method !== 'PUT' || !session) return error(404, 'notFound', 'Upload session not found.');
      sessions.delete(query.get('upload_id'));
      return save(session.id, session.metadata, body, headers['content-type'] ?? session.contentType);
    }
    if (type === 'multipart') {
      const parts = parseMultipart(body, headers['content-type']);
      if (parts?.length !== 2) return error(400, 'badContent', 'Malformed multipart body.');
      let metadata;
      try {
        metadata = JSON.parse(parts[0].body.toString());
      } catch {
        return error(400, 'parseError', 'Parse Error');
      }
      return save(id, metadata, parts[1].body, parts[1].headers['content-type'] ?? 'application/octet-stream');
    }
    if (type === 'resumable') {
      let metadata;
      try {
        metadata = JSON.parse(body.toString() || '{}');
      } catch {
        return error(400, 'parseError', 'Parse Error');
      }
      if (id && !files.has(id)) return error(404, 'notFound', `File not found: ${id}.`);
      const uploadId = `upload-${++serial}`;
      sessions.set(uploadId, { id, metadata, contentType: headers['x-upload-content-type'] });
      return {
        status: 200,
        headers: { Location: `${baseUrl}/upload/drive/v3/files?uploadType=resumable&upload_id=${uploadId}` },
        body: '',
      };
    }
    return error(400, 'badRequest', 'Unsupported uploadType.');
  }

  function route({ method, path, query, headers, body, baseUrl }) {
    if (options.apiDisabled) {
      return error(403, 'accessNotConfigured', 'Google Drive API has not been used in this project or it is disabled.');
    }
    const failure = options.fail;
    if (failure && failure.times > 0 && `${method} ${path}`.includes(failure.match ?? '')) {
      failure.times -= 1;
      return error(failure.status, failure.reason ?? 'backendError');
    }

    const uploadMatch = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(path);
    if (uploadMatch) {
      const id = uploadMatch[1] ? decodeURIComponent(uploadMatch[1]) : null;
      const expected = query.has('upload_id') ? 'PUT' : id ? 'PATCH' : 'POST';
      if (method !== expected) return error(405, 'methodNotAllowed');
      return upload({ method, id, query, headers, body, baseUrl });
    }

    if (path === '/drive/v3/files' && method === 'GET') {
      if (query.get('spaces') !== APP_DATA_FOLDER) {
        return error(
          403,
          'insufficientPermissions',
          'The granted scopes do not give access to all of the requested spaces.',
        );
      }
      const all = [...files.values()].map(describe);
      const size = Math.max(1, Math.min(Number(query.get('pageSize')) || 100, options.pageSize ?? 1000));
      const from = Number(query.get('pageToken') ?? 0) || 0;
      const page = all.slice(from, from + size);
      return json({ files: page, ...(from + size < all.length && { nextPageToken: String(from + size) }) });
    }

    const fileMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(path);
    if (fileMatch) {
      const file = files.get(decodeURIComponent(fileMatch[1]));
      if (!file) return error(404, 'notFound', `File not found: ${fileMatch[1]}.`);
      if (method === 'GET') {
        if (query.get('alt') !== 'media') return json(describe(file));
        return { status: 200, headers: { 'Content-Type': file.contentType }, body: file.content };
      }
      if (method === 'DELETE') {
        files.delete(file.id);
        return { status: 204, headers: {}, body: null };
      }
      return error(405, 'methodNotAllowed');
    }
    return error(404, 'notFound');
  }

  return {
    log,
    issueToken() {
      const token = `drive-token-${++serial}`;
      tokens.add(token);
      return token;
    },
    expireTokens() {
      tokens = new Set();
    },
    set(patch) {
      options = { ...options, ...patch };
      return options;
    },
    options: () => options,
    reset() {
      files = new Map();
      tokens = new Set();
      sessions = new Map();
      options = {};
      log.length = 0;
    },
    seed(list) {
      return list.map(({ id, name, content = '', contentType = 'application/octet-stream', appProperties = {} }) => {
        const file = {
          id: id ?? `file-${++serial}`,
          name,
          content: Buffer.from(content),
          contentType,
          appProperties: Object.fromEntries(Object.entries(appProperties).map(([key, value]) => [key, String(value)])),
          createdTime: stamp(),
          modifiedTime: stamp(),
        };
        files.set(file.id, file);
        return file.id;
      });
    },
    files: () => [...files.values()].map((file) => ({ ...describe(file), content: file.content })),
    remove: (id) => files.delete(id),

    handle(request) {
      const authorization = request.headers.authorization ?? '';
      const token = /^Bearer (.+)$/.exec(authorization)?.[1] ?? null;
      const state = !token ? 'none' : tokens.has(token) ? 'valid' : 'invalid';
      const response =
        state === 'valid' ? route(request) : error(401, 'authError', 'Request had invalid authentication credentials.');
      log.push({ method: request.method, path: request.path, token: state, status: response.status });
      return response;
    },
  };
}

// O script que o app carrega no lugar do Google Identity Services (accounts.google.com/gsi/client).
// A "tela do Google" não existe: o pedido de token vai direto ao servidor falso, que responde
// conforme `consent` (a pessoa aceita, recusa, fecha a janela, ou o navegador bloqueia o pop-up).
export const gisScript = (tokenUrl) => `
(() => {
  const requests = (window.__gis = window.__gis ?? { requests: [] }).requests;
  window.google = window.google ?? {};
  window.google.accounts = window.google.accounts ?? {};
  window.google.accounts.oauth2 = {
    initTokenClient(config) {
      return {
        requestAccessToken(overrides = {}) {
          requests.push({ client_id: config.client_id, scope: config.scope, prompt: overrides.prompt ?? config.prompt });
          fetch(${JSON.stringify(tokenUrl)} + '?client_id=' + encodeURIComponent(config.client_id) + '&scope=' + encodeURIComponent(config.scope), { method: 'POST' })
            .then((response) => response.json())
            .then((answer) => {
              if (answer.error_type) config.error_callback?.({ type: answer.error_type });
              else config.callback(answer);
            })
            .catch(() => config.error_callback?.({ type: 'unknown' }));
        },
      };
    },
    hasGrantedAllScopes: (response, ...scopes) => scopes.every((scope) => String(response.scope ?? '').split(' ').includes(scope)),
    revoke(token, done) {
      done?.({ successful: true });
    },
  };
})();
`;

// A resposta do Google Identity Services falso a um pedido de token.
export function gisAnswer(drive, { clientId, scope, expectedClientId }) {
  if (clientId !== expectedClientId) return { error: 'invalid_client' };
  const consent = drive.options().consent ?? 'grant';
  if (consent === 'blocked') return { error_type: 'popup_failed_to_open' };
  if (consent === 'close') return { error_type: 'popup_closed' };
  if (consent === 'deny') return { error: 'access_denied' };
  return { access_token: drive.issueToken(), expires_in: 3599, scope, token_type: 'Bearer' };
}

// O mock como um `fetch`, para os testes unitários (sem rede, sem servidor): as requisições a
// `baseUrl` vão direto para drive.handle. `before(url, init)` roda antes de cada uma e pode lançar
// um erro (rede fora do ar) ou esperar. Qualquer outro endereço falha como uma rede sem rota.
export function driveFetch(drive, baseUrl, { before } = {}) {
  const base = new URL(baseUrl);
  const prefix = base.pathname.replace(/\/+$/, '');
  return async (input, init = {}) => {
    const url = new URL(input);
    await before?.(url, init);
    if (url.origin !== base.origin || !url.pathname.startsWith(`${prefix}/`)) throw new TypeError('fetch failed');
    const headers = Object.fromEntries(
      Object.entries(init.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]),
    );
    const body =
      init.body === undefined || init.body === null
        ? Buffer.alloc(0)
        : Buffer.from(typeof init.body === 'string' ? init.body : await new Response(init.body).arrayBuffer());
    const result = drive.handle({
      method: init.method ?? 'GET',
      path: url.pathname.slice(prefix.length),
      query: url.searchParams,
      headers,
      body,
      baseUrl: base.origin + prefix,
    });
    return new Response(result.status === 204 ? null : result.body, { status: result.status, headers: result.headers });
  };
}
