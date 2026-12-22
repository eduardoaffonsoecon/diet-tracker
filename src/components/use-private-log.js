import { useMemo, useSyncExternalStore } from 'react';
import { importPrivateSection, planPrivateImport } from '../lib/private-backup.js';
import { markedDates, privateLog } from '../lib/private-log.js';
import { privatePrefs } from '../lib/private-prefs.js';

// Registro privado (lib/private-log.js) e as preferências dele (lib/private-prefs.js) para os
// componentes. As telas abertas se atualizam quando um dia é marcado aqui ou em outra aba.

// { enabled, hideNumbers, label, icon, named, … }: preferências deste aparelho.
export const usePrivatePrefs = () => useSyncExternalStore(privatePrefs.subscribe, privatePrefs.get);

// { dates, has(date) }: todos os dias marcados (lista ordenada).
export function usePrivateLog() {
  const dates = useSyncExternalStore(privateLog.subscribe, privateLog.list);
  return useMemo(() => {
    const marked = new Set(dates);
    return { dates, has: (date) => marked.has(date) };
  }, [dates]);
}

// Para quem só exibe os dias marcados (calendário): { has(dia), icon, label, describe(dia, texto) }.
// `describe` acrescenta o nome do registro ao texto lido de um dia marcado ("…, Privado").
// Com "Registro privado" desligado, nenhum dia aparece, mas o registro continua guardado.
export function usePrivateDays() {
  const { enabled, label, icon } = usePrivatePrefs();
  const log = usePrivateLog();
  return useMemo(() => {
    const has = (date) => enabled && log.has(date);
    return { has, icon, label, describe: (date, text) => (has(date) ? `${text}, ${label}` : text) };
  }, [enabled, label, icon, log]);
}

// O que a importação de um backup mudaria no registro deste aparelho, para a prévia de Ajustes.
// `section` é backup.privateLog (de parseBackup): { records, label, icon }.
// - total: dias marcados no arquivo; newDays: quantos passam a marcados aqui; removedDays: quantos
//   passam a desmarcados (o arquivo tem uma desmarcação mais nova);
// - rename e icon: o nome e o ícone do arquivo seriam adotados (são escolhas mais novas);
// - pending: há algo a importar; apply(): junta neste aparelho e diz se algo mudou.
export function usePrivateImport(section) {
  const records = useSyncExternalStore(privateLog.subscribe, privateLog.records);
  const prefs = usePrivatePrefs();
  return useMemo(() => {
    const plan = planPrivateImport(section, records, prefs);
    return {
      total: markedDates(section?.records ?? {}).length,
      newDays: plan.added.length,
      removedDays: plan.removed.length,
      rename: plan.label,
      icon: plan.icon,
      label: section?.label?.value ?? null,
      pending: plan.added.length > 0 || plan.removed.length > 0 || plan.label || plan.icon,
      apply() {
        const result = importPrivateSection(section);
        return result.added > 0 || result.removed > 0 || result.renamed;
      },
    };
  }, [section, records, prefs]);
}
