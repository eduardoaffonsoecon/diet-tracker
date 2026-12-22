// O registro privado no arquivo de backup: um arquivo que a própria pessoa baixa e guarda.
// Este módulo não faz requisições; ele só monta e lê a seção do arquivo.
//
// Seção própria, que só existe quando há o que guardar:
//   "privateLog": {
//     "days":  { "2026-01-03": { "on": true, "at": "2026-01-03T22:10:00.000Z" }, … },
//     "label": { "value": "Privado", "at": "2026-01-01T12:00:00.000Z" },
//     "icon":  { "value": "star", "at": "2026-01-01T12:00:00.000Z" }
//   }
// - days: um registro por data, com a hora da última mudança; `on: false` é um dia desmarcado;
// - label e icon: o nome e o ícone escolhidos, com a hora da escolha (só depois de escolhidos).
// Ao importar, vale o mais novo de cada lado (mergeRecords e mergeIdentity): é o mesmo caminho
// que uma sincronização entre aparelhos vai usar.
// Formatos antigos continuam sendo lidos: `days` como lista de datas e `label`/`icon` como texto
// simples entram com uma hora fixa e antiga (LEGACY_AT). Backups sem a seção também são aceitos.
import { LEGACY_AT, changedRecords, cleanRecords, cleanTimestamp, mergeRecords, privateLog } from './private-log.js';
import { cleanLabel, identityOf, isPrivateIcon, mergeIdentity, privatePrefs } from './private-prefs.js';

export const PRIVATE_BACKUP_SECTION = 'privateLog';

const EMPTY = Object.freeze({ records: cleanRecords(null), label: null, icon: null });

// Monta a seção a partir dos registros (privateLog.records()) e das preferências.
// Sem nenhum registro e sem nome ou ícone escolhidos, não há seção (null).
export function buildPrivateSection(records, prefs) {
  const { label, icon } = identityOf(prefs ?? {});
  if (Object.keys(records).length === 0 && !label && !icon) return null;
  return { days: { ...records }, ...(label && { label }), ...(icon && { icon }) };
}

// Uma escolha do arquivo: { value, at } ou, no formato antigo, só o texto (hora antiga e fixa).
const readChoice = (choice, isValid) => {
  const legacy = typeof choice === 'string';
  const value = legacy ? choice : choice?.value;
  if (!isValid(value)) return null;
  return { value, at: (legacy ? null : cleanTimestamp(choice.at)) ?? LEGACY_AT };
};

// Lê a seção do backup. Devolve { records, label, icon } ou { error }.
// Sem seção (backups de antes do registro), nada. Itens que não são registros válidos são
// ignorados; nome ou ícone que não servem viram null (o aparelho fica com os seus).
export function parsePrivateSection(section) {
  if (section === undefined || section === null) return EMPTY;
  const isObject = (value) => typeof value === 'object' && value !== null;
  if (!isObject(section) || Array.isArray(section) || (section.days != null && !isObject(section.days))) {
    return { error: 'A seção privada do backup não está no formato esperado.' };
  }
  const label = readChoice(section.label, (value) => cleanLabel(value) !== '');
  return {
    records: cleanRecords(section.days ?? null),
    label: label && { ...label, value: cleanLabel(label.value) },
    icon: readChoice(section.icon, isPrivateIcon),
  };
}

// O que a importação mudaria neste aparelho:
// - added: dias que passam a marcados; removed: dias que passam a desmarcados (o arquivo tem uma
//   desmarcação mais nova que a marca daqui);
// - label e icon: se o nome e o ícone daqui mudariam (os do arquivo são escolhas mais novas).
export function planPrivateImport(section, records, prefs) {
  const merged = mergeRecords(records, section?.records ?? null);
  const changes = changedRecords(records, merged);
  const identity = mergeIdentity(prefs, section);
  return {
    added: changes.filter((c) => c.on && records[c.date]?.on !== true).map((c) => c.date),
    removed: changes.filter((c) => !c.on && records[c.date]?.on === true).map((c) => c.date),
    label: 'label' in identity && identity.label !== prefs.label,
    icon: 'icon' in identity && identity.icon !== prefs.icon,
  };
}

// A seção deste aparelho, para createBackup.
export const exportPrivateSection = (log = privateLog, prefs = privatePrefs) =>
  buildPrivateSection(log.records(), prefs.get());

// Junta a seção lida de um backup com este aparelho. Devolve { added, removed, renamed }.
export function importPrivateSection(section, log = privateLog, prefs = privatePrefs) {
  const { added, removed } = log.importData(section?.records ?? null);
  const identity = prefs.applyIdentity(section ?? {});
  return { added, removed, renamed: identity.label || identity.icon };
}
