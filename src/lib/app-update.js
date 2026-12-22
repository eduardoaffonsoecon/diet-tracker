// Aviso de atualização do app Android.
//
// O APK é publicado pelo workflow .github/workflows/android.yml num GitHub Release marcado como
// "latest", com a tag android-v<build> e o arquivo diet-tracker.apk. O app pergunta ao GitHub qual
// é o último release (GET /repos/{repo}/releases/latest, sem autenticação) e compara o <build> da
// tag com o versionCode instalado.
//
// - A consulta não leva nenhum dado da pessoa: é um GET no endereço fixo do repositório, só com o
//   cabeçalho Accept, sem cookies, sem referrer, sem token e sem o id do usuário (este módulo nem
//   conhece o banco ou o login: só importa lib/http.js).
// - O download só é aberto se o endereço começar em https://github.com/{repo}/releases/download/,
//   com o {repo} da configuração: um endereço vindo da resposta nunca é seguido sem essa conferência.
// - Automática: no máximo uma a cada 12 horas (ao abrir o app e ao voltar para ele), lembrada no
//   localStorage ('diet-app-update'), junto com o último release visto, para o aviso reaparecer
//   sem nova consulta. Se ela falhar, não avisa nada e tenta de novo depois de 1 hora (ou depois
//   do horário que o GitHub indicar, quando o limite de consultas estoura).
// - Manual (Ajustes → Procurar atualização): ignora o intervalo e devolve o resultado.
// - "Depois" guarda o build dispensado: o aviso só volta com um build mais novo.
//
// Assinatura: o Android só instala por cima se o APK novo for assinado com o mesmo certificado do
// instalado. O workflow grava nas notas do release a linha
//   <!-- diet-tracker-signing: mode=release cert-sha256=<64 hexadecimais> -->
// (mode: "release" com a chave fixa dos secrets, "temporary" com a chave criada só para o build).
// Com as duas impressões digitais conhecidas e diferentes, o aviso pede para desinstalar antes.
import { REQUEST_TIMEOUT_MS, timeoutSignal } from './http.js';

export const UPDATE_STORAGE_KEY = 'diet-app-update';
export const UPDATE_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const UPDATE_RETRY_INTERVAL_MS = 60 * 60 * 1000;
export const APK_ASSET_NAME = 'diet-tracker.apk';
// O texto de "O que mudou" cabe em duas ou três linhas do cartão.
export const MAX_NOTES_LENGTH = 160;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const positiveInt = (value) => (Number.isSafeInteger(value) && value > 0 ? value : null);

// 'android-v57' → 57; qualquer outra tag → null.
export function parseBuildTag(tag) {
  const match = typeof tag === 'string' ? /^android-v(\d{1,9})$/.exec(tag.trim()) : null;
  return match ? positiveInt(Number(match[1])) : null;
}

// versionCode instalado ('57' ou 57) → 57; sem número → null.
export function parseInstalledBuild(build) {
  if (typeof build === 'number') return positiveInt(build);
  return typeof build === 'string' && /^\d{1,9}$/.test(build.trim()) ? positiveInt(Number(build.trim())) : null;
}

export const isNewerBuild = (latest, installed) =>
  positiveInt(latest) !== null && positiveInt(installed) !== null && latest > installed;

// SHA-256 de um certificado em 64 hexadecimais minúsculos. Aceita maiúsculas, os dois-pontos do
// keytool ('AB:CD:…') e o prefixo 'sha256:'. Qualquer outra coisa → null.
export function normalizeDigest(value) {
  if (typeof value !== 'string') return null;
  const hex = value
    .trim()
    .replace(/^sha-?256:/i, '')
    .replace(/[:\s]/g, '')
    .toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

// Linha de assinatura das notas do release → { mode: 'release' | 'temporary' | null, digest }.
// Só vale dentro de um comentário HTML, numa linha só, e vale a última: é assim que o workflow a
// escreve, no fim das notas. O mesmo texto solto (no "O que mudou", que vem do assunto de um
// commit e do qual o workflow tira os marcadores de comentário) não é lido como assinatura.
export function parseSigning(body) {
  const lines = typeof body === 'string' ? [...body.matchAll(/<!--[ \t]*diet-tracker-signing:([^\n\r]*?)-->/g)] : [];
  const line = lines.at(-1);
  if (!line) return { mode: null, digest: null };
  const fields = line[1];
  const mode = /(?:^|\s)mode=(release|temporary)(?=\s|$)/.exec(fields)?.[1] ?? null;
  const digest = normalizeDigest(/(?:^|\s)cert-sha256=([0-9a-fA-F:]+)(?=\s|$)/.exec(fields)?.[1]);
  return { mode, digest };
}

// true só quando as duas impressões digitais são conhecidas e diferentes.
export function signingMismatch(installedDigest, releaseDigest) {
  const installed = normalizeDigest(installedDigest);
  const release = normalizeDigest(releaseDigest);
  return installed !== null && release !== null && installed !== release;
}

// Texto simples a partir de Markdown/HTML vindos de fora: sem marcações, sem caracteres de
// controle, numa linha só e com tamanho limitado (o React ainda escapa o texto ao exibir).
export function toPlainText(text, max = MAX_NOTES_LENGTH) {
  if (typeof text !== 'string') return '';
  const plain = text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*~]|\b_{1,2}|_{1,2}\b/g, '')
    // eslint-disable-next-line no-control-regex -- tira os caracteres de controle e os invisíveis de direção
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:·-]+$/, '')}…`;
}

// Texto curto da seção "## O que mudou" (ou "Novidades") das notas do release, ou null.
// Itens de lista viram "a · b · c".
export function extractChangeSummary(body, max = MAX_NOTES_LENGTH) {
  if (typeof body !== 'string') return null;
  const lines = body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{1,6}\s*(o que mudou|novidades)\s*:?\s*$/i.test(line.trim()));
  if (start < 0) return null;
  const items = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line)) break;
    if (!line) continue;
    const bullet = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    const text = toPlainText(bullet ? bullet[1] : line.replace(/^>\s*/, ''), max * 4);
    if (!text) continue;
    // Linha que continua o parágrafo ou o item anterior.
    if (!bullet && items.length) items[items.length - 1] += ` ${text}`;
    else items.push(text);
  }
  const joined = items.length > 1 ? items.map((item) => item.replace(/[.;]+$/, '')).join(' · ') : (items[0] ?? '');
  const summary = toPlainText(joined, max);
  return summary || null;
}

// Repositório do GitHub no formato 'dono/nome', ou null.
export function normalizeRepo(repo) {
  const text = typeof repo === 'string' ? repo.trim() : '';
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/.test(text) && !/\/\.{1,2}$/.test(text)
    ? text
    : null;
}

// Endereços do repositório: a consulta do último release e onde ficam os arquivos dos releases.
export const releaseApiUrl = (repo) => `https://api.github.com/repos/${repo}/releases/latest`;
export const downloadPrefix = (repo) => `https://github.com/${repo}/releases/download/`;

// O endereço do APK, já normalizado, se ele for do próprio repositório do app: https, github.com e
// dentro de /{repo}/releases/download/ (o GitHub não distingue maiúsculas no dono e no nome).
// Qualquer outro endereço (outro site, outro repositório, http, '..' para sair da pasta) → null.
export function trustedDownloadUrl(url, repo) {
  const prefix = normalizeRepo(repo) ? downloadPrefix(repo.trim()) : null;
  if (!prefix || typeof url !== 'string') return null;
  let href;
  try {
    // new URL() resolve '..' e '%2e%2e' antes da comparação.
    href = new URL(url.trim()).href;
  } catch {
    return null;
  }
  const file = href.slice(prefix.length).split(/[?#]/)[0];
  const inRepo = href.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase();
  return inRepo && file.endsWith(`/${APK_ASSET_NAME}`) ? href : null;
}

// O APK entre os arquivos do release → { url, size } (size em bytes, ou null), ou null.
export function findApkAsset(assets, repo) {
  if (!Array.isArray(assets)) return null;
  for (const item of assets) {
    if (!isPlainObject(item) || item.name !== APK_ASSET_NAME) continue;
    if (item.state !== undefined && item.state !== 'uploaded') continue;
    const url = trustedDownloadUrl(item.browser_download_url, repo);
    if (url) return { url, size: positiveInt(item.size) };
  }
  return null;
}

// "Diet Tracker Android 1.0.0.57" → '1.0.0.57'.
const versionFromName = (name) =>
  typeof name === 'string' ? (/(\d+(?:\.\d+){1,4})\s*$/.exec(name)?.[1] ?? null) : null;

// Resposta de /releases/latest → release do app Android, ou null se não servir: rascunho,
// pré-release, tag fora do padrão android-v<N> ou sem o diet-tracker.apk do repositório `repo`.
export function parseRelease(json, repo) {
  if (!isPlainObject(json) || json.draft === true || json.prerelease === true) return null;
  const build = parseBuildTag(json.tag_name);
  const asset = build === null ? null : findApkAsset(json.assets, repo);
  if (!asset) return null;
  return {
    build,
    tag: json.tag_name.trim(),
    version: versionFromName(json.name),
    url: asset.url,
    size: asset.size,
    notes: extractChangeSummary(json.body),
    signing: parseSigning(json.body),
  };
}

// O release guardado no aparelho passa pela mesma validação do que vem da rede.
function normalizeStoredRelease(raw, repo) {
  if (!isPlainObject(raw)) return null;
  const build = positiveInt(raw.build);
  const url = trustedDownloadUrl(raw.url, repo);
  if (build === null || !url) return null;
  const mode = raw.signing?.mode;
  return {
    build,
    tag: typeof raw.tag === 'string' ? raw.tag : `android-v${build}`,
    version: typeof raw.version === 'string' && /^\d+(?:\.\d+){1,4}$/.test(raw.version) ? raw.version : null,
    url,
    size: positiveInt(raw.size),
    notes: toPlainText(raw.notes) || null,
    signing: {
      mode: mode === 'release' || mode === 'temporary' ? mode : null,
      digest: normalizeDigest(raw.signing?.digest),
    },
  };
}

// "1.0.0.57" (ou "build 57" quando o release não traz o nome da versão).
export const versionLabel = (release) => release.version ?? `build ${release.build}`;

// Tamanho do download: "2,1 MB" (abaixo de 1 MB, "640 kB"). Sem tamanho → null.
export function formatSize(bytes) {
  if (positiveInt(bytes) === null) return null;
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} kB`;
  return `${mb.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

// Falha na consulta. kind: 'offline' (sem rede) · 'timeout' · 'rate_limited' (limite de consultas
// do GitHub) · 'not_found' (repositório sem release) · 'server' (outro status) · 'invalid'
// (resposta que não é o JSON esperado). retryAt: quando o GitHub volta a aceitar consultas (ms).
export class UpdateCheckError extends Error {
  constructor(kind, { status = null, retryAt = null } = {}) {
    super(`Consulta de atualização falhou: ${kind}${status ? ` (${status})` : ''}`);
    this.name = 'UpdateCheckError';
    this.kind = kind;
    this.status = status;
    this.retryAt = retryAt;
  }
}

const isTimeout = (error) => error?.name === 'TimeoutError' || error?.name === 'AbortError';

// Horário em que o limite do GitHub zera: X-RateLimit-Reset (segundos desde 1970) ou Retry-After
// (segundos a esperar). Sem cabeçalho legível → null.
function rateLimitReset(headers, now) {
  const header = (name) => {
    try {
      return headers?.get?.(name) ?? null;
    } catch {
      return null;
    }
  };
  const retryAfter = Number(header('retry-after'));
  if (header('retry-after') !== null && Number.isFinite(retryAfter) && retryAfter >= 0) return now + retryAfter * 1000;
  const reset = Number(header('x-ratelimit-reset'));
  if (header('x-ratelimit-reset') !== null && Number.isFinite(reset) && reset > 0) return reset * 1000;
  return null;
}

// Status de erro do GitHub → UpdateCheckError. Sem autenticação, 403 e 429 são o limite de consultas.
export function errorForStatus(status, headers, now = Date.now()) {
  if (status === 403 || status === 429) {
    return new UpdateCheckError('rate_limited', { status, retryAt: rateLimitReset(headers, now) });
  }
  return new UpdateCheckError(status === 404 ? 'not_found' : 'server', { status });
}

// Busca o JSON do último release. Lança UpdateCheckError.
export async function fetchLatestRelease({ fetchImpl, apiUrl, timeoutMs = REQUEST_TIMEOUT_MS, now = Date.now }) {
  const timeout = timeoutSignal(timeoutMs);
  try {
    let response;
    try {
      response = await fetchImpl(apiUrl, {
        headers: { Accept: 'application/vnd.github+json' },
        // Nada que identifique a pessoa: sem cookies, sem referrer; e sem resposta guardada em cache.
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: timeout.signal,
      });
    } catch (error) {
      throw new UpdateCheckError(isTimeout(error) ? 'timeout' : 'offline');
    }
    if (!response.ok) throw errorForStatus(response.status, response.headers, now());
    try {
      return await response.json();
    } catch (error) {
      throw new UpdateCheckError(isTimeout(error) ? 'timeout' : 'invalid');
    }
  } finally {
    timeout.clear();
  }
}

const pad = (n) => String(n).padStart(2, '0');
const clock = (ms) => {
  const date = new Date(ms);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// Texto do erro da consulta manual.
export function updateErrorMessage({ error, httpStatus = null, retryAt = null } = {}, now = Date.now()) {
  switch (error) {
    case 'offline':
      return 'Sem conexão. Tente de novo quando a internet voltar.';
    case 'timeout':
      return 'O GitHub demorou para responder. Tente de novo em instantes.';
    case 'rate_limited':
      // O limite sem autenticação zera em até uma hora.
      return retryAt && retryAt > now && retryAt - now <= 2 * 60 * 60 * 1000
        ? `Limite de consultas do GitHub atingido. Tente de novo depois das ${clock(retryAt)}.`
        : 'Limite de consultas do GitHub atingido. Tente de novo em cerca de uma hora.';
    case 'not_found':
      return 'Nenhuma versão publicada foi encontrada.';
    case 'server':
      return `O GitHub respondeu com erro${httpStatus ? ` (${httpStatus})` : ''}. Tente de novo mais tarde.`;
    default:
      return 'Resposta inesperada do GitHub. Tente de novo mais tarde.';
  }
}

// "hoje às 14:32", "ontem às 22:10" ou "18/12 às 22:10".
export function checkedLabel(checkedAt, now = Date.now()) {
  if (!Number.isFinite(checkedAt)) return null;
  const day = (ms) => {
    const date = new Date(ms);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const days = Math.round((day(now) - day(checkedAt)) / 86_400_000);
  const date = new Date(checkedAt);
  const when = days === 0 ? 'hoje' : days === 1 ? 'ontem' : `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
  return `${when} às ${clock(checkedAt)}`;
}

const EMPTY_SAVED = { checkedAt: null, nextCheckAt: null, release: null, dismissedBuild: null };

const INITIAL_STATE = {
  // true no app Android com o versionCode conhecido (no site, o aviso não existe).
  supported: false,
  installed: null, // { version, build, digest }
  // Release mais novo que o instalado: { build, tag, version, url, size, notes, signing, mismatch }.
  update: null,
  dismissed: false, // "Depois" neste build
  checkedAt: null, // última consulta que deu certo (ms)
  checking: false, // consulta manual em andamento
  // Resultado da última consulta manual: { status: 'current' | 'available' | 'error', at } e, no erro,
  // { error (o kind de UpdateCheckError), httpStatus, retryAt }.
  result: null,
  opened: false, // o download foi aberto no navegador: o cartão mostra os passos
  openFailed: false,
};

// Estado do aviso de atualização, para a interface (components/app-update.js o liga ao React).
// `native` são as funções de src/native/index.js; fetch, armazenamento e relógio são injetados.
// `repo` ('dono/nome') fixa de onde vêm a consulta e o download; `apiUrl` só existe para os testes
// responderem no lugar do GitHub.
//   getState() / subscribe(listener): estado atual (objeto novo a cada mudança) e inscrição.
//   start(): consulta automática agora e a cada volta ao app; devolve a função que cancela.
//   check({ manual }): consulta; a manual ignora o intervalo e preenche state.result.
//   dismiss(): "Depois" (some até sair um build mais novo).
//   openDownload(): abre o APK no navegador do sistema; true se abriu.
export function createAppUpdateStore({
  native,
  fetchImpl = globalThis.fetch?.bind(globalThis),
  storage = globalThis.localStorage,
  now = Date.now,
  repo,
  apiUrl,
  timeoutMs = REQUEST_TIMEOUT_MS,
  checkInterval = UPDATE_CHECK_INTERVAL_MS,
  retryInterval = UPDATE_RETRY_INTERVAL_MS,
}) {
  const ownRepo = normalizeRepo(repo);
  const endpoint = apiUrl || (ownRepo ? releaseApiUrl(ownRepo) : null);
  let state = INITIAL_STATE;
  let memory = EMPTY_SAVED; // vale quando o armazenamento está bloqueado
  let ready = null;
  let pending = null;
  const listeners = new Set();

  const set = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  const time = (value) => (Number.isFinite(value) && value > 0 ? value : null);

  function saved() {
    try {
      const raw = JSON.parse(storage.getItem(UPDATE_STORAGE_KEY));
      if (!isPlainObject(raw)) return memory;
      return {
        checkedAt: time(raw.checkedAt),
        nextCheckAt: time(raw.nextCheckAt),
        release: normalizeStoredRelease(raw.release, ownRepo),
        dismissedBuild: positiveInt(raw.dismissedBuild),
      };
    } catch {
      return memory;
    }
  }

  function save(patch) {
    memory = { ...saved(), ...patch };
    try {
      storage.setItem(UPDATE_STORAGE_KEY, JSON.stringify(memory));
    } catch {
      // Sem armazenamento: vale só para esta sessão.
    }
  }

  // O que mostrar, a partir do release guardado e do build instalado.
  function refresh() {
    const { release, dismissedBuild, checkedAt } = saved();
    const newer = release && state.installed && isNewerBuild(release.build, state.installed.build);
    const update = newer
      ? { ...release, mismatch: signingMismatch(state.installed.digest, release.signing.digest) }
      : null;
    const sameUpdate = state.update?.build === update?.build;
    set({
      update,
      dismissed: Boolean(update) && dismissedBuild === update.build,
      checkedAt,
      opened: sameUpdate && state.opened,
      openFailed: sameUpdate && state.openFailed,
    });
  }

  // Lê a versão e a assinatura instaladas (uma vez só).
  function init() {
    ready ??= (async () => {
      // Sem repositório válido na configuração não há de onde (nem para onde) atualizar.
      if (!ownRepo || !native.isNativeApp()) return;
      const [info, digest] = await Promise.all([
        native.getNativeInfo().catch(() => null),
        native.getSigningDigest().catch(() => null),
      ]);
      const build = parseInstalledBuild(info?.build);
      if (build === null) return;
      state = {
        ...state,
        supported: true,
        installed: { version: String(info.version ?? ''), build, digest: normalizeDigest(digest) },
      };
      refresh();
    })();
    return ready;
  }

  // Hora de consultar de novo? Um horário guardado longe demais no futuro (relógio do aparelho
  // alterado) não segura a consulta.
  function isDue() {
    const { nextCheckAt } = saved();
    const t = now();
    return nextCheckAt === null || t >= nextCheckAt || nextCheckAt - t > checkInterval;
  }

  async function fetchAndStore() {
    try {
      const json = await fetchLatestRelease({ fetchImpl, apiUrl: endpoint, timeoutMs, now });
      const release = parseRelease(json, ownRepo);
      const t = now();
      save({ checkedAt: t, nextCheckAt: t + checkInterval, release });
      refresh();
      return { status: state.update ? 'available' : 'current', at: t };
    } catch (cause) {
      const error = cause instanceof UpdateCheckError ? cause : new UpdateCheckError('invalid');
      const t = now();
      // Nova tentativa automática em 1 hora, ou quando o limite do GitHub zerar (no máximo 12 horas).
      save({ nextCheckAt: Math.min(Math.max(t + retryInterval, error.retryAt ?? 0), t + checkInterval) });
      return { status: 'error', error: error.kind, httpStatus: error.status, retryAt: error.retryAt, at: t };
    }
  }

  async function check({ manual = false } = {}) {
    await init();
    if (!state.supported) return { status: 'unsupported' };
    if (!manual && !pending && !isDue()) return { status: 'skipped' };
    if (manual) set({ checking: true, result: null });
    // Uma consulta por vez: quem pede durante uma delas espera o mesmo resultado.
    pending ??= fetchAndStore().finally(() => {
      pending = null;
    });
    const result = await pending;
    if (manual) set({ checking: false, result });
    return result;
  }

  function dismiss() {
    if (!state.update) return;
    save({ dismissedBuild: state.update.build });
    set({ dismissed: true });
  }

  async function openDownload() {
    const update = state.update;
    if (!update) return false;
    // Conferido de novo na hora de abrir: só sai do app um endereço dos releases do repositório.
    const url = trustedDownloadUrl(update.url, ownRepo);
    try {
      if (!url) throw new Error('endereço fora do repositório');
      await native.openExternalUrl(url);
      set({ opened: true, openFailed: false });
      return true;
    } catch {
      set({ openFailed: true });
      return false;
    }
  }

  function start() {
    const auto = () => {
      check().catch(() => {});
    };
    auto();
    return native.onAppResume(auto);
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    init,
    start,
    check,
    dismiss,
    openDownload,
  };
}
