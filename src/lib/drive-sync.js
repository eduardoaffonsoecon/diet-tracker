// Backup no Google Drive: a sincronização das fotos de progresso, das fotos do diário de refeições
// e do registro privado com a pasta oculta do app no Drive da própria pessoa.
//
// É o único módulo que lê os acervos e fala com a rede, e só com o Drive: recebe o acervo de
// fotos, o das refeições, o registro privado e as preferências dele, mais o cliente do Drive
// (lib/drive-api.js) e a autorização (lib/drive-auth.js). Nada daqui toca no Firebase. As regras de
// mesclagem e o formato do manifesto estão em lib/drive-merge.js; as das refeições, com o passo
// delas na rodada, em lib/meals-drive.js.
//
// Cada rodada refaz a conta do zero (não há fila):
//   1. lista os arquivos da pasta do app e baixa o manifesto. Sem manifesto, ou com um ilegível,
//      ele vale como vazio; um manifesto de um formato mais novo para a rodada sem mexer em nada;
//   2. junta o registro privado: o que o Drive tem de mais novo entra neste aparelho;
//   3. compara as fotos (lib/drive-merge.js, planSync) e aplica aqui as exclusões mais novas;
//   4. grava o manifesto, já com o registro privado e as lápides (sem esperar as fotos);
//   5. baixa as fotos mais novas do Drive;
//   6. envia as fotos mais novas daqui, regravando o manifesto a cada punhado;
//   7. apaga do Drive os arquivos que sobraram e grava o manifesto final;
//   8. faz o mesmo com as fotos das refeições, que têm um índice próprio (lib/meals-drive.js).
// Parar em qualquer ponto é seguro: a próxima rodada recomeça a conta e só faz o que falta.
//
// Quando roda (uma rodada por vez; só com o app aberto):
//   • ao conectar e ao abrir o app (start);
//   • alguns segundos depois de uma mudança neste aparelho (foto tirada, refeita ou excluída,
//     refeição fotografada, editada ou excluída, dia marcado ou desmarcado, nome ou ícone trocados);
//   • quando o app volta para a tela ou a conexão volta (wake);
//   • em "Sincronizar agora" (syncNow);
//   • de novo, com espera crescente, depois de uma falha passageira.
//
// Nada aqui apaga ou bloqueia os dados deste aparelho quando o Drive falha: o erro vira um estado
// (getStatus) que a tela de Ajustes mostra.
import { DriveApiError, DriveNetworkError, isApiDisabledError, isQuotaError, isRetryableError } from './drive-api.js';
import { isAuthError } from './drive-auth.js';
import {
  MANIFEST_NAME,
  buildManifest,
  countPhotos,
  emptyManifest,
  indexFiles,
  manifestFingerprint,
  mergeManifests,
  mergePrivate,
  parseManifest,
  planSync,
  privateIncoming,
  privateSectionOf,
  uploaded,
} from './drive-merge.js';
import { syncMeals } from './meals-drive.js';
import { PHOTO_MIME, photoFileName } from './photos.js';
import { buildPrivateSection } from './private-backup.js';
import { identityOf } from './private-prefs.js';

// Espera depois de uma mudança neste aparelho, para juntar várias numa rodada só.
export const CHANGE_DEBOUNCE_MS = 4000;
// Novas tentativas depois de uma falha passageira (a última espera se repete).
export const RETRY_DELAYS_MS = [15_000, 60_000, 5 * 60_000];
// Voltar para o app logo depois de uma rodada completa não dispara outra.
export const RESUME_MIN_INTERVAL_MS = 60_000;
// O manifesto é regravado a cada tantas fotos enviadas, para uma interrupção perder pouco.
export const CHECKPOINT_EVERY = 10;

// Uma rodada que não pode continuar:
//   newer_format  o manifesto do Drive é de uma versão mais nova do app
//   device_full   este aparelho não tem espaço para as fotos que viriam do Drive
//   photo_unreadable  uma foto daqui não pôde ser lida; o resto foi salvo
export class DriveSyncError extends Error {
  constructor(code) {
    super(`A sincronização com o Drive parou (${code})`);
    this.name = 'DriveSyncError';
    this.code = code;
  }
}

class Cancelled extends Error {}

// Propriedades gravadas em cada arquivo de foto no Drive (texto curto): a versão que ele guarda.
const fileProperties = (record) => ({
  updatedAt: record.updatedAt,
  ...(record.takenAt && { takenAt: record.takenAt }),
  ...(record.width && { width: String(record.width) }),
  ...(record.height && { height: String(record.height) }),
});

// O que um erro quer dizer para a tela: { state, error } (veja getStatus) e se vale tentar de novo.
export function describeFailure(error) {
  if (error instanceof DriveSyncError) return { state: 'error', error: error.code, retry: false };
  if (isAuthError(error)) {
    if (error.code === 'offline') return { state: 'offline', error: null, retry: true };
    if (error.code === 'unavailable' || error.code === 'misconfigured') {
      return { state: 'error', error: error.code, retry: false };
    }
    return { state: 'needs_auth', error: null, retry: false };
  }
  if (error instanceof DriveNetworkError) return { state: 'offline', error: null, retry: true };
  if (isQuotaError(error)) return { state: 'error', error: 'quota', retry: false };
  if (isApiDisabledError(error)) return { state: 'error', error: 'api_disabled', retry: false };
  if (isRetryableError(error)) return { state: 'error', error: 'server', retry: true };
  // 401 mesmo com um token novo, ou 403 por falta de permissão: a pessoa precisa autorizar de novo.
  if (error instanceof DriveApiError && (error.status === 401 || error.status === 403)) {
    return { state: 'needs_auth', error: null, retry: false };
  }
  if (error?.name === 'QuotaExceededError') return { state: 'error', error: 'device_full', retry: false };
  return { state: 'error', error: 'unknown', retry: false };
}

const OFF = Object.freeze({
  available: false,
  connected: false,
  state: 'off',
  step: null,
  progress: null,
  error: null,
  busy: null,
  lastSyncAt: null,
  remote: null,
});

// Estado para a tela (getStatus), sempre o mesmo objeto enquanto nada muda:
//   available   dá para usar o backup aqui (app Android, ou site com ID de cliente)
//   connected   a pessoa ligou o backup neste aparelho
//   state       'off' | 'syncing' | 'synced' | 'pending' (há mudanças para enviar) | 'offline' |
//               'needs_auth' (toque para reconectar) | 'error'
//   step        durante a rodada: 'check' | 'download' | 'upload'
//   progress    { done, total } das fotos do passo atual, ou null
//   error       com state 'error': 'quota' | 'newer_format' | 'unavailable' | 'misconfigured' |
//               'api_disabled' | 'device_full' | 'photo_unreadable' |
//               'server' | 'unknown'
//   busy        'connecting' | 'disconnecting' | 'erasing' enquanto um toque é atendido
//   lastSyncAt  hora (ISO) da última rodada completa neste aparelho
//   remote      depois de uma rodada: { photos, privateLog } (quantas fotos e se há registro
//               privado na cópia do Drive); com o diário de refeições ligado (`meals`), também
//               { meals } (quantas fotos de refeição)
//
//   start()                  liga os avisos dos acervos e, se o backup está ligado, sincroniza
//   connect()                pede a autorização (com a tela do Google) e faz a primeira rodada;
//                            devolve { ok } ou { ok: false, code } (códigos de DriveAuthError)
//   syncNow()                "Sincronizar agora" e "Reconectar": pode mostrar a tela do Google
//   wake(reason)             'resume' (o app voltou para a tela) ou 'online' (a conexão voltou)
//   disconnect({ erase })    desliga o backup aqui; com erase, antes apaga a cópia do Drive.
//                            Devolve { ok } ou { ok: false, state, error }
//   whenIdle()               promessa da rodada em andamento (para os testes)
export function createDriveSync({
  photos,
  // O acervo do diário de refeições (lib/meals.js) e como preparar uma foto dele que vem do Drive.
  // Opcionais: sem `meals`, só as fotos de progresso e o registro privado sincronizam.
  meals = null,
  prepareMeal = null,
  privateLog,
  privatePrefs,
  prefs,
  auth,
  makeApi,
  prepare,
  now = () => new Date(),
  isOnline = () => globalThis.navigator?.onLine !== false,
  setTimer = (task, ms) => setTimeout(task, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  // As rodadas nunca abrem a tela do Google: ela só aparece em connect() e syncNow().
  const api = makeApi((options) => auth.getAccessToken({ ...options, interactive: false }));
  const listeners = new Set();
  let status = OFF;
  let started = false;
  let running = null;
  let again = false; // pediram outra rodada durante esta
  let dirty = false; // houve mudança aqui desde o começo da última rodada
  let epoch = 0; // muda ao desconectar: a rodada em andamento para no próximo passo
  let changeTimer = null;
  let retryTimer = null;
  let failures = 0;
  let lastRunAt = -Infinity;
  let applyingRemote = false;
  let lastIdentity = null;
  const unreadable = new Set(); // fotos do Drive que este aparelho não conseguiu abrir (nesta sessão)

  const publish = (patch) => {
    const stored = prefs.get();
    const next = {
      ...status,
      ...patch,
      available: Boolean(auth.available),
      connected: stored.connected,
      lastSyncAt: stored.lastSyncAt,
    };
    if (!next.connected) Object.assign(next, { state: 'off', step: null, progress: null, error: null, remote: null });
    const same = Object.keys(next).every((key) =>
      key === 'progress' || key === 'remote'
        ? JSON.stringify(next[key]) === JSON.stringify(status[key])
        : next[key] === status[key],
    );
    if (same) return;
    status = Object.freeze(next);
    for (const listener of [...listeners]) listener();
  };
  publish({});

  const identityNow = () => JSON.stringify(identityOf(privatePrefs.get()));

  const stopTimers = () => {
    clearTimer(changeTimer);
    clearTimer(retryTimer);
    changeTimer = null;
    retryTimer = null;
  };

  async function runOnce() {
    const generation = epoch;
    const check = () => {
      if (generation !== epoch) throw new Cancelled();
    };
    dirty = false;
    if (!isOnline()) throw new DriveNetworkError();
    publish({ state: 'syncing', step: 'check', progress: null, error: null });

    // 1. O que há no Drive.
    const files = indexFiles(await api.listFiles());
    let manifest = emptyManifest();
    const unreadableManifests = [];
    for (const file of files.manifests) {
      const text = await api.download(file.id, { as: 'text' });
      const parsed = parseManifest(text);
      if (!parsed.ok) throw new DriveSyncError('newer_format');
      if (parsed.damaged) unreadableManifests.push(text);
      manifest = mergeManifests(manifest, parsed.manifest);
    }
    check();

    // 2. Registro privado: o que o Drive tem de mais novo entra aqui (nada é apagado; um dia só
    //    é desmarcado se a desmarcação de lá for mais nova).
    if (mergePrivate(privateLog.records(), privatePrefs.get(), manifest.privateLog).incoming) {
      applyingRemote = true;
      try {
        privateLog.importData(privateIncoming(manifest.privateLog), { origin: 'remote' });
        privatePrefs.applyIdentity(manifest.privateLog);
      } finally {
        applyingRemote = false;
        lastIdentity = identityNow();
      }
    }

    // 3. Fotos. Sem lugar para guardá-las aqui (navegador sem IndexedDB), só o registro privado
    //    sincroniza, e o índice de fotos do Drive fica como está.
    const photosOn = (await photos.load()).available;
    const plan = planSync({
      localPhotos: photosOn ? await photos.list() : [],
      manifestPhotos: manifest.photos,
      files,
    });
    if (!photosOn) Object.assign(plan, { downloads: [], localDeletes: [] });
    for (const item of plan.localDeletes) {
      check();
      await photos.remove(item.date, item.pose, { origin: 'remote', updatedAt: item.updatedAt });
    }

    // 4. Manifesto. Só é regravado quando o conteúdo muda.
    let manifestId = files.manifests[0]?.id ?? null;
    let written =
      unreadableManifests.length || files.manifests.length !== 1
        ? null
        : manifestFingerprint(manifest.photos, privateSectionOf(manifest.privateLog));
    let section = null;
    const writeManifest = async () => {
      // Lido na hora de gravar: uma marcação feita durante a rodada já vai junto.
      section = buildPrivateSection(privateLog.records(), privatePrefs.get());
      const fingerprint = manifestFingerprint(plan.photos, section);
      if (fingerprint === written) return;
      const saved = await api.upload({
        id: manifestId,
        name: MANIFEST_NAME,
        content: JSON.stringify(buildManifest(plan.photos, section, now())),
        contentType: 'application/json',
      });
      manifestId ??= saved?.id ?? null;
      written = fingerprint;
    };
    check();
    // Um manifesto ilegível ainda pode ter algo a recuperar: fica guardado com outro nome.
    for (const text of unreadableManifests.filter((content) => content?.trim())) {
      await api.upload({
        name: `manifest-ilegivel-${now().toISOString()}.txt`,
        content: text,
        contentType: 'text/plain',
      });
    }
    await writeManifest();

    // 5. Fotos mais novas no Drive (num aparelho novo, todas).
    const downloads = plan.downloads.filter((item) => !unreadable.has(`${item.fileId}|${item.updatedAt}`));
    for (const [index, item] of downloads.entries()) {
      check();
      publish({ step: 'download', progress: { done: index, total: downloads.length } });
      let bytes;
      try {
        bytes = await api.download(item.fileId);
      } catch (error) {
        // O arquivo sumiu entre a listagem e agora (outro aparelho o trocou): fica para a próxima.
        if (error instanceof DriveApiError && error.status === 404) continue;
        throw error;
      }
      const photo = await Promise.resolve()
        .then(() => prepare(bytes))
        .catch(() => null);
      if (!photo) {
        unreadable.add(`${item.fileId}|${item.updatedAt}`); // não é uma imagem que este aparelho abra
        continue;
      }
      check();
      try {
        await photos.put(
          item.date,
          item.pose,
          { ...photo, takenAt: item.takenAt },
          { origin: 'remote', updatedAt: item.updatedAt },
        );
      } catch (error) {
        throw error?.name === 'QuotaExceededError' ? new DriveSyncError('device_full') : error;
      }
    }

    // 6. Fotos mais novas aqui.
    let sent = 0;
    let lost = 0; // fotos daqui cuja imagem não pôde ser lida
    for (const [index, item] of plan.uploads.entries()) {
      check();
      publish({ step: 'upload', progress: { done: index, total: plan.uploads.length } });
      // A foto mudou depois do plano (refeita ou excluída agora há pouco): fica para a próxima rodada.
      const isCurrent = () => photos.getSnapshot().byDate.get(item.date)?.[item.pose]?.updatedAt === item.updatedAt;
      const blob = isCurrent() ? await photos.getBlob(item.date, item.pose, 'full') : null;
      if (!blob) {
        // Se a foto continua a mesma, a imagem é que não pôde ser lida neste aparelho: outra
        // rodada agora daria no mesmo. As outras seguem, e a pessoa é avisada no fim.
        if (isCurrent()) lost += 1;
        else dirty = true;
        continue;
      }
      await api.upload({
        id: item.fileId,
        name: photoFileName(item.date, item.pose),
        content: blob,
        contentType: PHOTO_MIME,
        appProperties: fileProperties(item.record),
      });
      uploaded(plan.photos, item.record);
      sent += 1;
      if (sent % CHECKPOINT_EVERY === 0) await writeManifest();
    }

    // 7. O que sobra no Drive: arquivos de fotos excluídas, repetidos e manifestos a mais (já
    //    juntados no primeiro).
    check();
    publish({ step: 'check', progress: null });
    await writeManifest();
    for (const item of plan.remoteDeletes) {
      check();
      await api.remove(item.fileId);
    }
    for (const extra of files.manifests.slice(1)) {
      check();
      await api.remove(extra.id);
    }
    check();

    // 8. Fotos das refeições, entre os arquivos que não são das fotos de progresso. Sem lugar para
    //    guardá-las aqui, ficam como estão no Drive.
    let mealCopy = null;
    if (meals && (await meals.load()).available) {
      mealCopy = await syncMeals({
        api,
        files: files.other,
        meals,
        prepare: prepareMeal ?? prepare,
        check,
        publish,
        now,
        unreadable,
        fail(code) {
          throw new DriveSyncError(code);
        },
      });
      if (mealCopy.dirty) dirty = true;
      lost += mealCopy.lost;
      check();
    }
    if (lost) throw new DriveSyncError('photo_unreadable');
    return {
      photos: countPhotos(plan.photos),
      privateLog: Boolean(section),
      ...(mealCopy && { meals: mealCopy.count }),
    };
  }

  const scheduleRetry = () => {
    clearTimer(retryTimer);
    const delay = RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1];
    retryTimer = setTimer(() => {
      retryTimer = null;
      request();
    }, delay);
  };

  // Pede uma rodada. Com uma em andamento, marca para rodar de novo quando ela terminar.
  function request() {
    if (!prefs.get().connected || status.busy) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    clearTimer(retryTimer);
    retryTimer = null;
    running = (async () => {
      do {
        again = false;
        // Esta rodada já leva as mudanças que estavam esperando a vez.
        clearTimer(changeTimer);
        changeTimer = null;
        try {
          const remote = await runOnce();
          failures = 0;
          lastRunAt = now().getTime();
          prefs.set({ lastSyncAt: now().toISOString() });
          publish({ state: dirty ? 'pending' : 'synced', step: null, progress: null, error: null, remote });
          if (dirty) again = true;
        } catch (error) {
          if (error instanceof Cancelled) return;
          const failure = describeFailure(error);
          publish({ state: failure.state, error: failure.error, step: null, progress: null });
          if (failure.retry) {
            failures += 1;
            scheduleRetry();
          }
          return;
        }
      } while (again && prefs.get().connected);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  // Uma mudança neste aparelho: sincroniza daqui a pouco.
  function changed() {
    if (!prefs.get().connected) return;
    dirty = true;
    if (status.state === 'synced') publish({ state: 'pending' });
    clearTimer(changeTimer);
    changeTimer = setTimer(() => {
      changeTimer = null;
      request();
    }, CHANGE_DEBOUNCE_MS);
  }

  function start() {
    if (started) return;
    started = true;
    lastIdentity = identityNow();
    photos.subscribeChanges((change) => {
      if (change.origin !== 'remote') changed();
    });
    meals?.subscribeChanges((change) => {
      if (change.origin !== 'remote') changed();
    });
    privateLog.subscribe((change) => {
      if (change.origin !== 'remote') changed();
    });
    privatePrefs.subscribe(() => {
      const identity = identityNow();
      if (identity === lastIdentity) return; // outra preferência (não sincroniza)
      lastIdentity = identity;
      if (!applyingRemote) changed();
    });
    // Outra aba ligou ou desligou o backup.
    let connected = prefs.get().connected;
    prefs.subscribe(() => {
      const next = prefs.get().connected;
      if (next === connected) {
        publish({});
        return;
      }
      connected = next;
      if (!next) {
        epoch += 1;
        stopTimers();
      }
      publish(next ? { state: 'pending' } : {});
      if (next) request();
    });
    publish(prefs.get().connected ? { state: 'pending' } : {});
    request();
  }

  return {
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start,
    whenIdle: () => running ?? Promise.resolve(),

    async connect() {
      if (status.busy) return { ok: false, code: 'error' };
      publish({ busy: 'connecting' });
      try {
        await auth.getAccessToken({ interactive: true });
      } catch (error) {
        publish({ busy: null });
        return { ok: false, code: isAuthError(error) ? error.code : 'error' };
      }
      prefs.set({ connected: true, lastSyncAt: null });
      publish({ busy: null, state: 'pending', error: null });
      request();
      return { ok: true };
    },

    async syncNow() {
      if (!prefs.get().connected || status.busy) return;
      // O toque da pessoa permite a tela do Google, se o token precisar dela.
      try {
        await auth.getAccessToken({ interactive: true });
      } catch (error) {
        const failure = describeFailure(error);
        publish({ state: failure.state, error: failure.error, step: null, progress: null });
        return;
      }
      await request();
    },

    wake(reason) {
      if (!prefs.get().connected) return;
      const fresh = status.state === 'synced' && !dirty && now().getTime() - lastRunAt < RESUME_MIN_INTERVAL_MS;
      if (reason === 'resume' && fresh) return;
      request();
    },

    async disconnect({ erase = false } = {}) {
      if (!prefs.get().connected || status.busy) return { ok: false, state: 'error', error: 'unknown' };
      publish({ busy: erase ? 'erasing' : 'disconnecting', progress: null });
      // A rodada em andamento para no próximo passo; a exclusão só começa depois que ela parar.
      epoch += 1;
      stopTimers();
      await running?.catch(() => {});
      if (erase) {
        try {
          await auth.getAccessToken({ interactive: true });
          const { manifests, photos: photoFiles, extras, other } = indexFiles(await api.listFiles());
          // O manifesto sai por último: se a exclusão parar no meio, a cópia continua coerente.
          const all = [...photoFiles.values(), ...extras, ...other, ...manifests];
          for (const [index, file] of all.entries()) {
            publish({ progress: { done: index, total: all.length } });
            await api.remove(file.id);
          }
        } catch (error) {
          const failure = describeFailure(error);
          publish({ busy: null, progress: null, state: failure.state, error: failure.error, step: null });
          return { ok: false, state: failure.state, error: failure.error };
        }
      }
      await auth.disconnect().catch(() => {});
      dirty = false;
      failures = 0;
      prefs.set({ connected: false });
      publish({ busy: null, progress: null });
      return { ok: true };
    },
  };
}
