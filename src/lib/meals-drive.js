// Backup no Google Drive: a parte do diário de refeições. As regras (funções puras) e o passo da
// sincronização que as aplica. Quem chama é lib/drive-sync.js, que entrega o cliente do Drive já
// pronto: este módulo não importa o cliente, a autorização nem nada que fale com o Firebase.
//
// Na mesma pasta oculta do app no Drive (appDataFolder), ao lado das fotos de progresso:
//   • um arquivo por refeição, o JPEG inteiro, com o nome do id ("2026-12-25_123045_k3f9.jpg").
//     A imagem de uma refeição nunca muda, então um arquivo com esse nome é sempre a foto certa.
//     As propriedades do arquivo (appProperties) repetem o carimbo, o tipo e a hora do envio, para o
//     caso de o índice se perder;
//   • refeicoes.json, o índice: uma linha por refeição (tipo, legenda, carimbo) e as lápides das
//     apagadas:
//       { "app": "diet-tracker", "kind": "drive-meals", "version": 1, "writtenAt": "…",
//         "meals": [
//           { "id": "2026-12-25_123045_k3f9", "date": "2026-12-25", "updatedAt": "…",
//             "kind": "lunch", "caption": "arroz e feijão", "takenAt": "…", "bytes": 181234 },
//           { "id": "2026-12-24_201000_p0qz", "date": "2026-12-24", "deleted": true, "updatedAt": "…" }
//         ] }
//
// O índice fica num arquivo próprio, e não dentro do manifest.json das fotos, para conviver com um
// app mais antigo ligado ao mesmo Drive: ele regrava o manifest.json só com o que conhece (apagaria
// o índice das refeições), mas deixa como estão os arquivos que não reconhece, e estes são todos
// assim para ele. Sem nenhuma refeição, aqui ou lá, nada disto é criado.
//
// Regra de mesclagem, por refeição: vale o carimbo (updatedAt) mais novo; no empate, o deste
// aparelho. A conta é refeita do zero a cada rodada, e interromper no meio não estraga nada:
//   • o índice só lista uma refeição depois que o arquivo dela está no Drive;
//   • um arquivo que já subiu, mas ainda não entrou no índice, é reconhecido pelo nome e não sobe
//     de novo;
//   • uma refeição deste aparelho só é apagada quando o índice traz uma lápide mais nova que ela;
//   • trocar o tipo ou a legenda só regrava o índice: a foto não é enviada de novo.
import { MEAL_MIME, cleanCaption, isMealKind, mealFileName, parseMealFileName, parseMealId } from './meals.js';
import { isTimestamp } from './photos.js';

export const MEALS_MANIFEST_NAME = 'refeicoes.json';
export const MEALS_MANIFEST_APP = 'diet-tracker';
export const MEALS_MANIFEST_KIND = 'drive-meals';
export const MEALS_MANIFEST_VERSION = 1;
// O índice é regravado a cada tantas fotos enviadas, para uma interrupção perder pouco.
export const MEALS_CHECKPOINT_EVERY = 10;

const iso = (stamp) => new Date(stamp).toISOString();
const time = (stamp) => Date.parse(stamp);
// Um carimbo absurdo (arquivo estragado) venceria para sempre qualquer mudança feita depois dele.
const LAST_STAMP = Date.parse('2100-01-01T00:00:00.000Z');
const isSaneStamp = (stamp) => isTimestamp(stamp) && time(stamp) < LAST_STAMP;
const positive = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : undefined);

// Um registro do índice, validado: a refeição ou a lápide. O que não serve vira null.
export function cleanMealRecord(value) {
  if (value === null || typeof value !== 'object') return null;
  const parsed = parseMealId(value.id);
  if (!parsed || !isSaneStamp(value.updatedAt)) return null;
  const base = { id: parsed.id, date: parsed.date, updatedAt: iso(value.updatedAt) };
  if (value.deleted === true) return { ...base, deleted: true };
  const record = { ...base };
  if (isMealKind(value.kind)) record.kind = value.kind;
  const caption = cleanCaption(value.caption);
  if (caption) record.caption = caption;
  for (const field of ['bytes', 'width', 'height']) {
    const number = positive(value[field]);
    if (number) record[field] = number;
  }
  if (isTimestamp(value.takenAt)) record.takenAt = iso(value.takenAt);
  return record;
}

// Índice válido, com um registro por refeição (o mais novo, se o arquivo trouxer repetidos).
function cleanMealIndex(value) {
  const index = new Map();
  for (const item of Array.isArray(value) ? value : []) {
    const record = cleanMealRecord(item);
    if (!record) continue;
    const known = index.get(record.id);
    if (!known || time(record.updatedAt) > time(known.updatedAt)) index.set(record.id, record);
  }
  return index;
}

// Lê o texto de refeicoes.json.
//   { ok: true, meals: Map, damaged }
//   { ok: false, reason: 'newer', version }  um formato mais novo do que este app conhece
// Sem arquivo (null) ou com um ilegível, o índice vale como vazio (`damaged` diz que havia um
// arquivo e ele não serviu): nada deste aparelho é apagado por isso.
export function parseMealsIndex(text) {
  if (text === null || text === undefined) return { ok: true, meals: new Map(), damaged: false };
  const damaged = { ok: true, meals: new Map(), damaged: true };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return damaged;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return damaged;
  if (data.app !== MEALS_MANIFEST_APP || data.kind !== MEALS_MANIFEST_KIND) return damaged;
  if (!Number.isInteger(data.version) || data.version < 1) return damaged;
  if (data.version > MEALS_MANIFEST_VERSION) return { ok: false, reason: 'newer', version: data.version };
  return { ok: true, meals: cleanMealIndex(data.meals), damaged: false };
}

// Junta dois índices (dois aparelhos podem ter criado o arquivo ao mesmo tempo): vale o mais novo.
export function mergeMealIndexes(a, b) {
  const merged = new Map(a);
  for (const [id, record] of b) {
    const known = merged.get(id);
    if (!known || time(record.updatedAt) > time(known.updatedAt)) merged.set(id, record);
  }
  return merged;
}

// O objeto que vai para refeicoes.json.
export function buildMealsIndex(meals, writtenAt = new Date()) {
  const list = [...(meals instanceof Map ? meals.values() : meals)].map(cleanMealRecord).filter(Boolean);
  return {
    app: MEALS_MANIFEST_APP,
    kind: MEALS_MANIFEST_KIND,
    version: MEALS_MANIFEST_VERSION,
    writtenAt: writtenAt.toISOString(),
    meals: list.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

// O conteúdo de um índice, sem a hora da gravação: com a mesma impressão, não é gravado de novo.
export const mealsFingerprint = (meals) =>
  JSON.stringify({ ...buildMealsIndex(meals, new Date(0)), writtenAt: undefined });

// Quantas refeições (sem as lápides) um índice guarda.
export const countMeals = (meals) => [...meals.values()].filter((record) => !record.deleted).length;

// Separa, entre os arquivos da pasta que não são das fotos de progresso (indexFiles().other, de
// lib/drive-merge.js), os do diário:
//   manifests  os arquivos refeicoes.json (quase sempre um, ou nenhum); o mais antigo primeiro
//   meals      Map id → o arquivo daquela refeição: { id, date, fileId, name, bytes, updatedAt,
//              kind, takenAt, width, height, modifiedTime }
//   extras     arquivos repetidos da mesma refeição (dois aparelhos enviaram ao mesmo tempo): sobram
// O resto continua sendo de quem for: este módulo não toca.
export function indexMealFiles(files) {
  const manifests = [];
  const candidates = new Map();
  for (const file of Array.isArray(files) ? files : []) {
    if (!file || typeof file.id !== 'string' || !file.id) continue;
    if (file.name === MEALS_MANIFEST_NAME) {
      manifests.push(file);
      continue;
    }
    const parsed = parseMealFileName(file.name);
    if (!parsed) continue;
    const properties = file.appProperties ?? {};
    const entry = {
      id: parsed.id,
      date: parsed.date,
      fileId: file.id,
      name: file.name,
      bytes: positive(Number(file.size)),
      updatedAt: isSaneStamp(properties.updatedAt) ? iso(properties.updatedAt) : null,
      kind: isMealKind(properties.kind) ? properties.kind : undefined,
      takenAt: isTimestamp(properties.takenAt) ? iso(properties.takenAt) : undefined,
      width: positive(Number(properties.width)),
      height: positive(Number(properties.height)),
      createdTime: isTimestamp(file.createdTime) ? iso(file.createdTime) : '',
      modifiedTime: isTimestamp(file.modifiedTime) ? iso(file.modifiedTime) : null,
    };
    candidates.set(parsed.id, [...(candidates.get(parsed.id) ?? []), entry]);
  }
  const oldestFirst = (a, b) =>
    String(a.createdTime ?? '').localeCompare(String(b.createdTime ?? '')) ||
    String(a.fileId ?? a.id).localeCompare(String(b.fileId ?? b.id));
  const meals = new Map();
  const extras = [];
  // A imagem é a mesma em todas as cópias: fica a primeira enviada.
  for (const [id, entries] of candidates) {
    const [first, ...rest] = entries.sort(oldestFirst);
    meals.set(id, first);
    extras.push(...rest);
  }
  manifests.sort(oldestFirst);
  return { manifests, meals, extras };
}

// O registro de uma refeição deste aparelho (um item de store.list()) no formato do índice.
export const localMealRecord = (item) => cleanMealRecord(item);

// Compara o acervo deste aparelho com o que há no Drive e diz o que fazer.
//   localMeals     store.list(): refeições e lápides daqui
//   manifestMeals  Map do índice (parseMealsIndex, mergeMealIndexes)
//   files          indexMealFiles(...)
// Devolve:
//   downloads     refeições que este aparelho não tem: [{ id, date, updatedAt, fileId, kind,
//                 caption, takenAt, bytes }]
//   localUpdates  tipo ou legenda mais novos no Drive, para uma refeição que já está aqui:
//                 [{ id, kind, caption, updatedAt }]
//   localDeletes  lápides do índice mais novas que a refeição daqui: [{ id, updatedAt }]
//   uploads       refeições cujo arquivo falta no Drive: [{ id, date, updatedAt, record }]
//   remoteDeletes arquivos que sobram no Drive (refeição apagada, arquivo repetido): [{ fileId, name }]
//   meals         Map do índice como ele já vale no Drive agora: é o que pode ser gravado antes de
//                 qualquer envio. A cada envio concluído, o registro entra nele (mealUploaded)
//   missing       refeições que o índice lista, mas cujo arquivo não está no Drive nem aqui
export function planMealSync({ localMeals = [], manifestMeals = new Map(), files = indexMealFiles([]) }) {
  const remote = new Map(manifestMeals);
  // Um arquivo que o índice não lista (o envio parou antes de o índice ser gravado, ou o índice se
  // perdeu): vale pelo que o próprio arquivo diz.
  for (const [id, file] of files.meals) {
    if (remote.has(id)) continue;
    const record = cleanMealRecord({ ...file, updatedAt: file.updatedAt ?? file.modifiedTime });
    if (record) remote.set(id, record);
  }
  const local = new Map();
  for (const item of localMeals) {
    const record = localMealRecord(item);
    if (record) local.set(record.id, record);
  }

  const plan = {
    downloads: [],
    localUpdates: [],
    localDeletes: [],
    uploads: [],
    remoteDeletes: [],
    meals: new Map(),
    missing: 0,
  };

  for (const id of new Set([...local.keys(), ...remote.keys()])) {
    const mine = local.get(id);
    const theirs = remote.get(id);
    const file = files.meals.get(id) ?? null;
    // Ganha o carimbo mais novo; no empate (e sem nada do outro lado), o deste aparelho.
    const localWins = Boolean(mine) && (!theirs || time(mine.updatedAt) >= time(theirs.updatedAt));
    const winner = localWins ? mine : theirs;
    const here = Boolean(mine) && !mine.deleted;

    if (winner.deleted) {
      // Uma refeição apagada aqui que o Drive nunca viu: não há o que avisar a ninguém.
      if (!theirs) continue;
      // A exclusão vale: a lápide vai para o índice e o arquivo, se ainda existir, sai.
      plan.meals.set(id, winner);
      if (file) plan.remoteDeletes.push({ fileId: file.fileId, name: file.name });
      // Só apaga aqui o que existe aqui.
      if (!localWins && here) plan.localDeletes.push({ id, updatedAt: winner.updatedAt });
      continue;
    }

    // Tipo ou legenda mais novos no Drive, para uma foto que este aparelho já tem.
    if (!localWins && here) {
      plan.localUpdates.push({ id, kind: winner.kind, caption: winner.caption ?? '', updatedAt: winner.updatedAt });
    }
    if (file) {
      // A foto está no Drive: o índice já pode dizer a versão que vale.
      plan.meals.set(id, winner);
      if (!here) {
        plan.downloads.push({
          id,
          date: winner.date,
          updatedAt: winner.updatedAt,
          fileId: file.fileId,
          kind: winner.kind,
          caption: winner.caption ?? '',
          takenAt: winner.takenAt,
          bytes: file.bytes ?? winner.bytes,
        });
      }
    } else if (here) {
      // Falta enviar. Até o envio terminar, o índice não lista a refeição.
      plan.uploads.push({ id, date: winner.date, updatedAt: winner.updatedAt, record: winner });
    } else {
      // O índice lista, mas o arquivo não está em lugar nenhum: quem tiver a foto envia de novo.
      plan.meals.set(id, winner);
      plan.missing += 1;
    }
  }

  for (const extra of files.extras) plan.remoteDeletes.push({ fileId: extra.fileId, name: extra.name });

  const byId = (a, b) => a.id.localeCompare(b.id);
  plan.uploads.sort(byId);
  plan.localUpdates.sort(byId);
  plan.localDeletes.sort(byId);
  // Num aparelho novo, as refeições mais recentes chegam primeiro.
  plan.downloads.sort((a, b) => byId(b, a));
  return plan;
}

// Depois de um envio concluído: a refeição passa a constar do índice.
export function mealUploaded(meals, record) {
  meals.set(record.id, cleanMealRecord(record));
  return meals;
}

// Propriedades gravadas em cada arquivo de refeição no Drive (texto curto). A legenda não vai aqui:
// o Drive limita o tamanho de cada propriedade, e ela está no índice.
const fileProperties = (record) => ({
  updatedAt: record.updatedAt,
  ...(record.kind && { kind: record.kind }),
  ...(record.takenAt && { takenAt: record.takenAt }),
  ...(record.width && { width: String(record.width) }),
  ...(record.height && { height: String(record.height) }),
});

// O passo das refeições numa rodada da sincronização (lib/drive-sync.js, depois das fotos).
//   api         o cliente do Drive da rodada
//   files       indexFiles(listagem).other: os arquivos que não são das fotos de progresso
//   meals       o acervo das refeições deste aparelho
//   prepare     bytes → { full, thumb, width, height } (valida a imagem e gera a miniatura)
//   check       lança se a rodada foi cancelada (o backup foi desligado no meio)
//   publish     mostra o passo e o progresso na tela
//   fail(code)  encerra a rodada com um erro para a tela ('newer_format', 'device_full')
//   unreadable  fotos do Drive que este aparelho não conseguiu abrir (nesta sessão)
// Devolve { count, lost, dirty }: quantas refeições a cópia do Drive guarda, quantas daqui não
// puderam ser lidas e se alguma mudou durante a rodada (fica para a próxima).
export async function syncMeals({
  api,
  files,
  meals,
  prepare,
  check = () => {},
  publish = () => {},
  now = () => new Date(),
  fail,
  unreadable = new Set(),
}) {
  const indexed = indexMealFiles(files);

  // 1. O índice que está no Drive.
  let manifest = new Map();
  const unreadableIndexes = [];
  for (const file of indexed.manifests) {
    const text = await api.download(file.id, { as: 'text' });
    const parsed = parseMealsIndex(text);
    if (!parsed.ok) return fail('newer_format');
    if (parsed.damaged) unreadableIndexes.push(text);
    manifest = mergeMealIndexes(manifest, parsed.meals);
  }
  check();

  // 2. O plano; as exclusões e as trocas de tipo e legenda mais novas do Drive entram aqui.
  const plan = planMealSync({ localMeals: await meals.list(), manifestMeals: manifest, files: indexed });
  for (const item of plan.localDeletes) {
    check();
    await meals.remove(item.id, { origin: 'remote', updatedAt: item.updatedAt });
  }
  for (const item of plan.localUpdates) {
    check();
    await meals.update(
      item.id,
      { kind: item.kind, caption: item.caption },
      { origin: 'remote', updatedAt: item.updatedAt },
    );
  }

  // 3. O índice. Só é regravado quando o conteúdo muda, e só é criado quando há o que listar.
  let manifestId = indexed.manifests[0]?.id ?? null;
  let written = unreadableIndexes.length || indexed.manifests.length !== 1 ? null : mealsFingerprint(manifest);
  const writeIndex = async () => {
    if (!manifestId && plan.meals.size === 0) return;
    const fingerprint = mealsFingerprint(plan.meals);
    if (fingerprint === written) return;
    const saved = await api.upload({
      id: manifestId,
      name: MEALS_MANIFEST_NAME,
      content: JSON.stringify(buildMealsIndex(plan.meals, now())),
      contentType: 'application/json',
    });
    manifestId ??= saved?.id ?? null;
    written = fingerprint;
  };
  check();
  // Um índice ilegível ainda pode ter algo a recuperar: fica guardado com outro nome.
  for (const text of unreadableIndexes.filter((content) => content?.trim())) {
    await api.upload({
      name: `refeicoes-ilegivel-${now().toISOString()}.txt`,
      content: text,
      contentType: 'text/plain',
    });
  }
  await writeIndex();

  // 4. Refeições que este aparelho não tem (num aparelho novo, todas).
  const downloads = plan.downloads.filter((item) => !unreadable.has(item.fileId));
  for (const [index, item] of downloads.entries()) {
    check();
    publish({ step: 'download', progress: { done: index, total: downloads.length } });
    let bytes;
    try {
      bytes = await api.download(item.fileId);
    } catch (error) {
      // O arquivo sumiu entre a listagem e agora (outro aparelho o apagou): fica para a próxima.
      if (error?.status === 404) continue;
      throw error;
    }
    const photo = await Promise.resolve()
      .then(() => prepare(bytes))
      .catch(() => null);
    if (!photo) {
      unreadable.add(item.fileId); // não é uma imagem que este aparelho abra
      continue;
    }
    check();
    try {
      await meals.put({ id: item.id, kind: item.kind, caption: item.caption, takenAt: item.takenAt }, photo, {
        origin: 'remote',
        updatedAt: item.updatedAt,
      });
    } catch (error) {
      if (error?.name === 'QuotaExceededError') return fail('device_full');
      throw error;
    }
  }

  // 5. Refeições cujo arquivo falta no Drive.
  let sent = 0;
  let lost = 0;
  let dirty = false;
  for (const [index, item] of plan.uploads.entries()) {
    check();
    publish({ step: 'upload', progress: { done: index, total: plan.uploads.length } });
    // A refeição mudou depois do plano (apagada, ou o tipo trocado agora há pouco): fica para a próxima.
    const isCurrent = () =>
      meals
        .getSnapshot()
        .byDate.get(item.date)
        ?.find((meal) => meal.id === item.id)?.updatedAt === item.updatedAt;
    const blob = isCurrent() ? await meals.getBlob(item.id, 'full') : null;
    if (!blob) {
      // Se continua a mesma, a imagem é que não pôde ser lida neste aparelho: as outras seguem.
      if (isCurrent()) lost += 1;
      else dirty = true;
      continue;
    }
    await api.upload({
      name: mealFileName(item.id),
      content: blob,
      contentType: MEAL_MIME,
      appProperties: fileProperties(item.record),
    });
    mealUploaded(plan.meals, item.record);
    sent += 1;
    if (sent % MEALS_CHECKPOINT_EVERY === 0) await writeIndex();
  }

  // 6. O índice final e o que sobra no Drive: arquivos de refeições apagadas, repetidos e índices a
  //    mais (já juntados no primeiro).
  check();
  publish({ step: 'check', progress: null });
  await writeIndex();
  for (const item of plan.remoteDeletes) {
    check();
    await api.remove(item.fileId);
  }
  for (const extra of indexed.manifests.slice(1)) {
    check();
    await api.remove(extra.id);
  }
  return { count: countMeals(plan.meals), lost, dirty };
}
