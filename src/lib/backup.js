// Backup em JSON: exportação, validação do arquivo e plano de importação (mesclagem).
//
// A importação nunca exclui nada: registros que não estão no arquivo continuam como estão.
// Cada registro do arquivo é novo, substitui um existente ou é igual a ele (e não é regravado).
// Como o app guarda um registro por dia, um registro do arquivo substitui o existente com o
// mesmo id ou, se não houver, o do mesmo dia (mantendo o id existente, sem criar duplicatas).
// Um arquivo com mais de um registro no mesmo dia é aceito: fica o mais recente de cada dia.
//
// Os passos (lidos do Samsung Health pelo app Android) vão em `steps`, no mesmo formato do
// Firebase ({ 'AAAA-MM-DD': { count, source, updatedAt } }), e também se casam pela data. Os
// batimentos vão em `heart` ({ 'AAAA-MM-DD': { avg, min, max, updatedAt } }), com as mesmas regras; um
// arquivo de antes deles não tem a seção e continua valendo.
// Os ajustes do arquivo valem só os que ele traz: um backup de antes da meta de passos não a
// devolve ao padrão.
import { isISODate, isNewer } from './dates.js';
import { dedupeByDate, isValidWeight } from './entries.js';
import { habitValuesProblem } from './habits.js';
import { normalizeHeartDay } from './heart.js';
import { normalizeSleepNight } from './sleep.js';
import { measuresProblem } from './measures.js';
import { PRIVATE_BACKUP_SECTION, exportPrivateSection, parsePrivateSection } from './private-backup.js';
import { normalizeSettings, pickSettings } from './settings.js';
import { normalizeStepDay } from './steps.js';
import { NOTE_MAX_LENGTH, WEIGHT_MAX, WEIGHT_MIN } from './weight.js';

export const BACKUP_APP = 'diet-tracker';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

export const backupFilename = (date) => `diet-tracker-backup-${date}.json`;

// `steps`, `heart` e `sleep` só entram no arquivo quando há algum dia com passos, batimentos ou sono medido.
// `privateSection` é o registro privado deste aparelho (lib/private-backup.js), que vai junto no
// arquivo. Ele não faz parte dos registros nem dos ajustes: fica na sua própria seção.
export function createBackup(
  entries,
  settings,
  exportedAt = new Date(),
  steps = {},
  privateSection = exportPrivateSection(),
  heart = {},
  sleep = {},
) {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: exportedAt.toISOString(),
    entries,
    settings: normalizeSettings(settings),
    ...(steps && Object.keys(steps).length > 0 && { steps }),
    ...(heart && Object.keys(heart).length > 0 && { heart }),
    ...(sleep && Object.keys(sleep).length > 0 && { sleep }),
    ...(privateSection && { [PRIVATE_BACKUP_SECTION]: privateSection }),
  };
}

// Campos conhecidos e seus tipos. null e ausência são sempre aceitos (o Firebase não guarda null).
// Campos desconhecidos (de versões mais novas do app) são mantidos só se forem texto, número ou
// booleano; objetos e listas desconhecidos são descartados.
const FIELD_TYPES = {
  diet: 'boolean',
  exercise: 'string',
  exerciseMinutes: 'number',
  sleepCategory: 'string',
  sleepOk: 'boolean',
  cheatMeal: 'boolean',
  cheatMealDesc: 'string',
  studied: 'boolean',
  studyHours: 'string',
  updatedAt: 'string',
};

const KNOWN_FIELDS = new Set(['id', 'date', 'weight', 'note', 'measures', 'habits', ...Object.keys(FIELD_TYPES)]);

// Chaves do Firebase (ids e nomes de campo, em qualquer nível): até 768 bytes em UTF-8, sem
// . $ # [ ] / nem caracteres de controle. Fora disso o servidor recusa a gravação (400).
export const MAX_KEY_BYTES = 768;
// eslint-disable-next-line no-control-regex
const FORBIDDEN_KEY_CHARS = /[.$#[\]/\u0000-\u001f\u007f]/;
const encoder = new TextEncoder();
export const isValidKey = (key) =>
  typeof key === 'string' &&
  key.length > 0 &&
  !FORBIDDEN_KEY_CHARS.test(key) &&
  encoder.encode(key).length <= MAX_KEY_BYTES;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Primeira chave inválida dentro do valor (objetos e listas, em qualquer nível), ou undefined.
function invalidKey(value) {
  const children = Array.isArray(value) ? value : isObject(value) ? Object.values(value) : [];
  if (isObject(value)) {
    const key = Object.keys(value).find((k) => !isValidKey(k));
    if (key !== undefined) return key;
  }
  for (const child of children) {
    const key = invalidKey(child);
    if (key !== undefined) return key;
  }
  return undefined;
}

const shorten = (text, max = 30) => (text.length > max ? `${text.slice(0, max)}…` : text);

function entryProblem(entry) {
  if (!isObject(entry)) return 'não é um registro';
  if (!isValidKey(entry.id)) return 'id ausente ou inválido';
  const badKey = invalidKey(entry);
  if (badKey !== undefined) return `nome de campo inválido ("${shorten(badKey)}")`;
  if (!isISODate(entry.date)) return 'data ausente ou fora do formato AAAA-MM-DD';
  for (const [field, type] of Object.entries(FIELD_TYPES)) {
    const value = entry[field];
    if (value !== undefined && value !== null && typeof value !== type) return `campo "${field}" com valor inválido`;
  }
  if (entry.exerciseMinutes != null && !(entry.exerciseMinutes >= 0 && entry.exerciseMinutes <= 24 * 60)) {
    return 'campo "exerciseMinutes" fora da faixa';
  }
  // Peso e anotação: as mesmas regras do formulário. Um texto no lugar do número (ou o contrário)
  // passaria para a nuvem e travaria a tela em todos os aparelhos.
  if (entry.weight != null && !isValidWeight(entry.weight)) {
    return `campo "weight" deve ser um número de ${WEIGHT_MIN} a ${WEIGHT_MAX}`;
  }
  if (entry.note != null && (typeof entry.note !== 'string' || entry.note.length > NOTE_MAX_LENGTH)) {
    return `campo "note" deve ser um texto de até ${NOTE_MAX_LENGTH} caracteres`;
  }
  // Medidas corporais (cm): um objeto só com números na faixa (lib/measures.js). Hábitos
  // personalizados: um valor por hábito, verdadeiro ou um número (lib/habits.js).
  return measuresProblem(entry.measures) ?? habitValuesProblem(entry.habits);
}

const isScalar = (value) => ['string', 'number', 'boolean'].includes(typeof value);
const withoutUnknownObjects = (entry) =>
  Object.fromEntries(Object.entries(entry).filter(([key, value]) => KNOWN_FIELDS.has(key) || isScalar(value)));

const fail = (error) => ({ ok: false, error });

// Os dias de uma medida do arquivo (passos, batimentos), validados, ou { error }. Sem a seção, nenhum.
// `name` é o nome da medida no plural: "Passos".
function parseDays(raw, normalizeDay, name) {
  if (raw === undefined || raw === null) return { days: {} };
  if (!isObject(raw)) return { error: `Os ${name.toLowerCase()} do backup não estão no formato esperado.` };
  const days = {};
  for (const [date, value] of Object.entries(raw)) {
    const day = isISODate(date) ? normalizeDay(value) : null;
    if (!day) return { error: `${name} inválidos em "${shorten(date)}".` };
    days[date] = day;
  }
  return { days };
}

// Lê e valida o conteúdo de um arquivo de backup.
// Devolve { ok: true, backup: { exportedAt, entries, settings } } ou { ok: false, error }.
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return fail('O arquivo não é um JSON válido.');
  }
  if (!isObject(data) || data.app !== BACKUP_APP) return fail('Este arquivo não é um backup do Áureo.');
  if (!Number.isInteger(data.version) || data.version < 1) return fail('Versão de backup desconhecida.');
  if (data.version > BACKUP_VERSION) {
    return fail(`O backup é de uma versão mais nova do app (v${data.version}). Atualize o app e tente de novo.`);
  }

  // Aceita a lista do app ou o formato do Firebase ({ id: registro }).
  let entries = data.entries;
  if (isObject(entries)) {
    entries = Object.entries(entries).map(([id, entry]) => (isObject(entry) ? { ...entry, id } : entry));
  }
  if (!Array.isArray(entries)) return fail('O backup não tem a lista de registros.');

  const ids = new Set();
  for (const [index, entry] of entries.entries()) {
    const problem = entryProblem(entry);
    if (problem) return fail(`Registro ${index + 1} inválido: ${problem}.`);
    if (ids.has(entry.id)) return fail(`Registro ${index + 1} inválido: id repetido (${shorten(entry.id)}).`);
    ids.add(entry.id);
  }
  entries = entries.map(withoutUnknownObjects);

  const steps = parseDays(data.steps, normalizeStepDay, 'Passos');
  if (steps.error) return fail(steps.error);
  const heart = parseDays(data.heart, normalizeHeartDay, 'Batimentos');
  if (heart.error) return fail(heart.error);
  const sleep = parseDays(data.sleep, normalizeSleepNight, 'Dados de sono');
  if (sleep.error) return fail(sleep.error);

  // Registro privado (só nos backups feitos depois que ele existe): dias a mesclar neste aparelho.
  const privateSection = parsePrivateSection(data[PRIVATE_BACKUP_SECTION]);
  if (privateSection.error) return fail(privateSection.error);

  // Um registro por dia, como no app: se o arquivo tiver mais de um na mesma data (backup feito
  // quando a nuvem tinha duplicatas), fica o mais recente e a prévia avisa quantos ficaram de fora.
  const unique = dedupeByDate(entries);
  return {
    ok: true,
    backup: {
      exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null,
      entries: unique,
      settings: pickSettings(data.settings),
      steps: steps.days,
      heart: heart.days,
      sleep: sleep.days,
      privateLog: privateSection,
      duplicates: entries.length - unique.length,
    },
  };
}

// Compara o conteúdo de dois registros. null e ausência são equivalentes (o Firebase descarta null),
// e updatedAt não conta: só muda a data da última gravação.
const comparable = (entry) =>
  JSON.stringify(
    Object.keys(entry)
      .filter((key) => key !== 'updatedAt' && entry[key] !== null && entry[key] !== undefined)
      .sort()
      .map((key) => [key, entry[key]]),
  );

export const sameEntry = (a, b) => comparable(a) === comparable(b);

// Plano de importação: o que é novo, o que substitui um registro existente e o que já é igual.
// `writes` é tudo o que precisa ser gravado; nada é excluído.
//
// O dia manda, não o id: um registro do arquivo substitui o registro local da mesma data (que
// mantém o seu id), e um id do arquivo que aqui já pertence a outro dia nunca move aquele
// registro. Nesse caso o registro novo ganha o id determinístico da própria data. Resultado: no
// máximo uma gravação por registro existente e nunca dois registros no mesmo dia.
//
// Um registro daqui alterado depois do backup não volta atrás: fica como está e entra em `kept`.
export function planImport(incoming, current) {
  const byDate = new Map(dedupeByDate(current).map((e) => [e.date, e]));
  const taken = new Set(current.map((e) => e.id));
  const freeId = (date) => {
    let id = date;
    for (let n = 2; taken.has(id); n++) id = `${date}-${n}`;
    return id;
  };

  const added = [];
  const replaced = [];
  const same = [];
  const kept = [];
  for (const entry of dedupeByDate(incoming)) {
    const existing = byDate.get(entry.date);
    if (existing) {
      const next = existing.id === entry.id ? entry : { ...entry, id: existing.id };
      if (sameEntry(next, existing)) same.push(next);
      else if (isNewer(existing.updatedAt, entry.updatedAt)) kept.push(existing);
      else replaced.push(next);
      continue;
    }
    const id = taken.has(entry.id) ? freeId(entry.date) : entry.id;
    taken.add(id);
    added.push(id === entry.id ? entry : { ...entry, id });
  }
  return { total: incoming.length, added, replaced, same, kept, writes: [...added, ...replaced] };
}

// O texto e o tipo do arquivo de backup. Quem entrega o arquivo (download no navegador, folha de
// compartilhamento no app Android) é a tela que exporta.
export const BACKUP_MIME = 'application/json';
export const backupFileText = (data) => JSON.stringify(data, null, 2);
