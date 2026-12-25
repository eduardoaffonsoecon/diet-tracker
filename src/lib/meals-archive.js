// As fotos das refeições dentro do backup completo (.zip, lib/full-backup.js), numa pasta só delas:
//   refeicoes/2026-12-25_123045_k3f9.jpg   uma foto por refeição; o nome é o id (dia, hora, sufixo)
//   refeicoes/manifest.json                { app, kind, version, exportedAt, meals: [...] }
//
// O manifesto guarda o que o nome do arquivo não diz: o tipo, a legenda, a hora em que a foto foi
// tirada (takenAt) e a da última mudança (updatedAt). Sem ele (um zip refeito à mão), as fotos
// entram mesmo assim, com o tipo sugerido pela hora do nome.
//
// Compatibilidade:
//   • um aparelho sem refeições não escreve a pasta nem o manifesto: o zip sai igual ao de antes
//     desta função existir, e um app antigo o importa normalmente;
//   • um backup antigo (sem a pasta) continua importando: só não traz refeições;
//   • um zip que tem a pasta é recusado inteiro por um app antigo, que só aceita os nomes que
//     conhece: a mensagem aparece e nada é alterado naquele aparelho;
//   • um manifesto de versão mais nova do que esta recusa o arquivo, pedindo para atualizar o app.
// As fotos de progresso (fotos/) e o backup.json não mudam.
//
// A importação mescla: só entram as refeições que ainda não estão no aparelho (pelo id); nada é
// substituído nem excluído, e importar o mesmo arquivo duas vezes não duplica nada.
//
// Privacidade: este arquivo só sai do aparelho por uma ação da pessoa. Nada daqui vai ao Firebase.
import { isTimestamp } from './photos.js';
import { cleanCaption, isMealKind, mealFileName, parseMealFileName, parseMealId } from './meals.js';
import { ZipError } from './zip.js';

export const MEALS_ARCHIVE_APP = 'diet-tracker';
export const MEALS_ARCHIVE_KIND = 'meal-photos';
export const MEALS_ARCHIVE_VERSION = 1;
export const MEALS_DIR = 'refeicoes/';
export const MEALS_MANIFEST = 'manifest.json';
// Oito por dia durante dez anos passam de 29 mil itens no índice.
export const MAX_MEALS_MANIFEST_BYTES = 16 * 1024 * 1024;

export { parseMealFileName };

// Acrescenta a um zip em andamento as fotos das refeições e o manifesto delas, dentro de `prefix`.
// Uma foto por vez, como as de progresso. Sem refeições, não escreve nada. Devolve { count }.
export async function writeMealEntries(writer, store, sink, { prefix = MEALS_DIR, now = new Date(), onProgress } = {}) {
  const meals = [];
  const total = store.usage().count;
  for await (const { meta, bytes } of store.exportAll()) {
    const file = mealFileName(meta.id);
    const taken = new Date(meta.takenAt);
    const parts = writer.add(prefix + file, bytes, Number.isNaN(taken.getTime()) ? now : taken);
    for (const part of parts) await sink.write(part);
    meals.push({
      file,
      id: meta.id,
      date: meta.date,
      kind: meta.kind,
      ...(meta.caption && { caption: meta.caption }),
      takenAt: meta.takenAt,
      updatedAt: meta.updatedAt,
      width: meta.width,
      height: meta.height,
      bytes: bytes.length,
    });
    onProgress?.(meals.length, total);
  }
  if (meals.length === 0) return { count: 0 };
  const manifest = {
    app: MEALS_ARCHIVE_APP,
    kind: MEALS_ARCHIVE_KIND,
    version: MEALS_ARCHIVE_VERSION,
    exportedAt: now.toISOString(),
    meals,
  };
  for (const part of writer.add(prefix + MEALS_MANIFEST, JSON.stringify(manifest), now)) await sink.write(part);
  return { count: meals.length };
}

// Lê o manifesto das refeições (os bytes de refeicoes/manifest.json). Devolve { exportedAt, listed },
// com `listed` = Map de id → item, ou lança ZipError: um manifesto que não é o do app, ou de uma
// versão mais nova, recusa o arquivo.
export function parseMealsManifest(bytes) {
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    data = null;
  }
  const valid =
    data !== null &&
    typeof data === 'object' &&
    data.app === MEALS_ARCHIVE_APP &&
    data.kind === MEALS_ARCHIVE_KIND &&
    Number.isInteger(data.version) &&
    data.version >= 1 &&
    (data.meals === undefined || Array.isArray(data.meals));
  if (!valid) {
    throw new ZipError('O índice das refeições (refeicoes/manifest.json) não é o do Áureo ou está corrompido.');
  }
  if (data.version > MEALS_ARCHIVE_VERSION) {
    throw new ZipError('O arquivo é de uma versão mais nova do app. Atualize o app e tente de novo.');
  }
  const listed = new Map();
  for (const item of data.meals ?? []) {
    if (item && parseMealId(item.id)) listed.set(item.id, item);
  }
  return { exportedAt: isTimestamp(data.exportedAt) ? data.exportedAt : null, listed };
}

// Uma refeição do zip, pronta para a importação: { id, date, name, bytes, kind, caption, takenAt,
// updatedAt, read() }. `entry` é o item do zip, `item` o que o manifesto diz dela (ou nada) e `read`
// lê os bytes. Sem manifesto, o tipo fica para o acervo sugerir pela hora. updatedAt é null quando
// não há manifesto ou quando o arquivo foi trocado depois da exportação (o tamanho não bate).
export function archivedMeal(entry, { id, date }, item, read) {
  return {
    id,
    date,
    name: entry.name,
    bytes: entry.size,
    kind: isMealKind(item?.kind) ? item.kind : null,
    caption: cleanCaption(item?.caption),
    takenAt: isTimestamp(item?.takenAt)
      ? item.takenAt
      : Number.isNaN(entry.modified.getTime())
        ? null
        : entry.modified.toISOString(),
    updatedAt: isTimestamp(item?.updatedAt) && item.bytes === entry.size ? item.updatedAt : null,
    read,
  };
}

export const sortArchivedMeals = (meals) => meals.sort((a, b) => a.id.localeCompare(b.id));

// O que a importação faria: refeições novas, as que já estão no aparelho (ficam como estão) e as de
// dias futuros (não entram). `archive` é { meals } (de openBackupFile, em lib/full-backup.js) e
// `snapshot`, o do acervo (getSnapshot).
export function planMealImport(archive, snapshot, today) {
  const fresh = [];
  const existing = [];
  const future = [];
  for (const meal of archive.meals) {
    if (meal.date > today) future.push(meal);
    else if (snapshot.byDate.get(meal.date)?.some((mine) => mine.id === meal.id)) existing.push(meal);
    else fresh.push(meal);
  }
  return { total: archive.meals.length, fresh, existing, future };
}

// Grava as refeições novas do plano. prepare(bytes) → { full, thumb, width, height } valida a imagem
// e gera a miniatura (no navegador, lib/meals-image.js). Devolve o resultado de store.importAll:
// { added, skipped, invalid, commit, undo }.
//
// Com `atomic`, é tudo ou nada: uma foto que não abre (ou uma gravação que falha) desfaz as já
// gravadas e lança o erro. Sem `atomic`, a foto que não abre conta como inválida e a importação segue.
export async function importMealArchive(store, plan, { prepare, onProgress, atomic = false } = {}) {
  async function* meals() {
    for (const meal of plan.fresh) {
      let prepared = null;
      try {
        prepared = await prepare(await meal.read(), meal);
      } catch (error) {
        if (atomic) {
          if (error instanceof ZipError) throw error;
          throw new ZipError(`A foto "${meal.name}" não abre: o arquivo pode estar corrompido.`);
        }
      }
      yield (
        prepared && {
          ...prepared,
          id: meal.id,
          kind: meal.kind ?? undefined,
          caption: meal.caption,
          takenAt: meal.takenAt ?? undefined,
          updatedAt: meal.updatedAt ?? undefined,
        }
      );
    }
  }
  return store.importAll(meals(), (done) => onProgress?.(done, plan.fresh.length), { atomic });
}
