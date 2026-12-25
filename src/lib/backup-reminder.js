// Lembrete de backup, só dentro do app (sem notificação do sistema).
//
// As fotos de progresso e o registro privado ficam só neste aparelho: se o celular for trocado ou
// o app desinstalado, só o backup completo (lib/full-backup.js) os traz de volta. O app guarda,
// também só no aparelho, quando o último backup completo foi exportado. Quando existe algo mais
// novo do que esse backup e o intervalo escolhido já passou, o Registrar mostra um aviso com
// "Fazer backup agora" e "Depois" (que adia por 3 dias), e os Ajustes mostram a situação.
//
// No localStorage, numa chave só:
//   { "lastBackupAt": "2026-12-13T10:00:00.000Z" | null,
//     "interval": "weekly" | "biweekly" | "monthly" | "never",
//     "snoozedUntil": "2026-12-25T10:00:00.000Z" | null }
// Só horas e a escolha do intervalo: nada do conteúdo do que fica no aparelho é copiado para cá.
//
// Este módulo não faz requisições. Uma sincronização na nuvem (o Google Drive da própria pessoa),
// quando existir, só precisa dizer a shouldRemindBackup que está tudo salvo (cloudCovered).
import { toISODate } from './dates.js';
import { cleanTimestamp, createDeviceStore } from './device-store.js';

export const BACKUP_REMINDER_KEY = 'diet-backup-reminder';

// As opções de "Lembrete de backup" nos Ajustes, na ordem em que aparecem.
export const BACKUP_INTERVALS = Object.freeze([
  Object.freeze({ value: 'weekly', label: 'Toda semana', days: 7 }),
  Object.freeze({ value: 'biweekly', label: 'A cada 15 dias', days: 15 }),
  Object.freeze({ value: 'monthly', label: 'Todo mês', days: 30 }),
  Object.freeze({ value: 'never', label: 'Nunca', days: null }),
]);
export const DEFAULT_BACKUP_INTERVAL = 'weekly';
// "Depois": o aviso volta em 3 dias.
export const SNOOZE_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export const isBackupInterval = (value) => BACKUP_INTERVALS.some((option) => option.value === value);

// Instante em milissegundos de um Date, de um número ou de um texto ISO; null se não servir.
const timeOf = (value) => {
  if (value === null || value === undefined) return null;
  const time = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(time) ? time : null;
};

// Decide se o aviso de backup aparece agora. Função pura: recebe tudo o que precisa.
//
//   now           agora (Date, milissegundos ou ISO)
//   lastBackupAt  quando o último backup completo foi exportado neste aparelho (ISO), ou null
//   interval      'weekly' (padrão) | 'biweekly' | 'monthly' | 'never'
//   snoozedUntil  até quando o "Depois" adiou o aviso (ISO), ou null
//   deviceData    { first, last }: a mudança mais antiga e a mais recente do que só existe neste
//                 aparelho (deviceDataSpan), ou null se não há nada só no aparelho
//   cloudCovered  opcional: true quando uma sincronização na nuvem diz que tudo o que fica só no
//                 aparelho já está salvo lá; aí o aviso não aparece
//
// O aviso aparece quando, ao mesmo tempo:
//   - o intervalo não é "Nunca" e a nuvem não cobre tudo;
//   - há algo só no aparelho mais novo do que o último backup (ou nunca houve backup);
//   - o intervalo já passou, contado do último backup ou, sem nenhum, da mudança mais antiga;
//   - o "Depois" não está valendo.
export function shouldRemindBackup({
  now = Date.now(),
  lastBackupAt = null,
  interval = DEFAULT_BACKUP_INTERVAL,
  snoozedUntil = null,
  deviceData = null,
  cloudCovered = false,
} = {}) {
  const option = BACKUP_INTERVALS.find((item) => item.value === interval) ?? BACKUP_INTERVALS[0];
  if (option.days === null || cloudCovered) return false;
  const newest = timeOf(deviceData?.last);
  if (newest === null) return false;
  const backup = timeOf(lastBackupAt);
  if (backup !== null && newest <= backup) return false;
  const current = timeOf(now) ?? Date.now();
  // Um adiamento vale por SNOOZE_DAYS. Se ele aponta para muito além disso (o relógio do aparelho
  // foi mudado), é ignorado, para não calar o aviso para sempre. A folga de um dia cobre a pequena
  // diferença entre a hora do toque em "Depois" e a hora usada nesta conta.
  const snooze = timeOf(snoozedUntil);
  if (snooze !== null && current < snooze && snooze - current <= (SNOOZE_DAYS + 1) * DAY_MS) return false;
  const since = backup ?? timeOf(deviceData.first) ?? newest;
  return current - since >= option.days * DAY_MS;
}

// A mudança mais antiga e a mais recente do que só existe neste aparelho: { first, last } (ISO),
// ou null quando não há nada.
//   photoDays       os dias do acervo de fotos (snapshot.days: { front, side }, cada um com updatedAt)
//   privateRecords  os registros do registro privado: { data: { on, at } }
//   privatePrefs    as preferências dele: o nome e o ícone escolhidos têm hora (labelAt, iconAt)
//   mealStamps      as horas da última mudança de cada foto do diário de refeições
// Só as horas são lidas; o conteúdo não importa aqui.
export function deviceDataSpan({ photoDays = [], privateRecords = {}, privatePrefs = {}, mealStamps = [] } = {}) {
  const stamps = [...mealStamps];
  for (const day of photoDays) {
    for (const meta of [day?.front, day?.side]) {
      if (meta) stamps.push(meta.updatedAt ?? meta.savedAt ?? meta.takenAt);
    }
  }
  for (const record of Object.values(privateRecords ?? {})) stamps.push(record?.at);
  stamps.push(privatePrefs?.labelAt, privatePrefs?.iconAt);
  const times = stamps.map(timeOf).filter((time) => time !== null);
  if (times.length === 0) return null;
  return {
    first: new Date(Math.min(...times)).toISOString(),
    last: new Date(Math.max(...times)).toISOString(),
  };
}

// Há algo só no aparelho mais novo do que o último backup completo (ou nunca houve backup)?
export function hasUnsavedDeviceData(lastBackupAt, deviceData) {
  const newest = timeOf(deviceData?.last);
  if (newest === null) return false;
  const backup = timeOf(lastBackupAt);
  return backup === null || newest > backup;
}

// Há quanto tempo foi o último backup completo, em dias do calendário: "hoje", "ontem", "há 9 dias".
// null quando nunca houve.
export function lastBackupAge(lastBackupAt, now = new Date()) {
  const backup = timeOf(lastBackupAt);
  const current = timeOf(now);
  if (backup === null || current === null) return null;
  const day = (time) => Date.parse(`${toISODate(new Date(time))}T12:00:00Z`);
  const days = Math.max(0, Math.round((day(current) - day(backup)) / DAY_MS));
  if (days === 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}

// A linha dos Ajustes: "Último backup completo: há 9 dias".
export function describeLastBackup(lastBackupAt, now = new Date()) {
  const age = lastBackupAge(lastBackupAt, now);
  return age ? `Último backup completo: ${age}` : 'Nenhum backup completo feito neste aparelho';
}

export const DEFAULT_BACKUP_REMINDER = Object.freeze({
  lastBackupAt: null,
  interval: DEFAULT_BACKUP_INTERVAL,
  snoozedUntil: null,
});

// Só os campos conhecidos, cada um validado; o que não servir volta ao padrão.
export function normalizeBackupReminder(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.freeze({
    lastBackupAt: cleanTimestamp(source.lastBackupAt),
    interval: isBackupInterval(source.interval) ? source.interval : DEFAULT_BACKUP_INTERVAL,
    snoozedUntil: cleanTimestamp(source.snoozedUntil),
  });
}

function parse(raw) {
  if (typeof raw !== 'string' || !raw) return DEFAULT_BACKUP_REMINDER;
  try {
    return normalizeBackupReminder(JSON.parse(raw));
  } catch {
    return DEFAULT_BACKUP_REMINDER;
  }
}

// `storage` e `events` são injetados nos testes (no app, o localStorage e a janela), assim como
// `now`, que devolve a hora atual em ISO.
export function createBackupReminder({ now = () => new Date().toISOString(), ...options } = {}) {
  const store = createDeviceStore({ key: BACKUP_REMINDER_KEY, parse, serialize: JSON.stringify, ...options });

  const set = (patch) => {
    const next = normalizeBackupReminder({ ...store.refresh(), ...patch });
    store.set(next);
    return next;
  };

  return {
    // { lastBackupAt, interval, snoozedUntil }: a mesma referência enquanto nada mudar.
    get: store.get,
    subscribe: store.subscribe,

    // Um backup completo acabou de ser exportado por este aparelho. `at` é a hora em que a
    // exportação começou: o que mudar depois dela já conta como mais novo do que o backup.
    recordBackup: (at = now()) => set({ lastBackupAt: cleanTimestamp(at) ?? now(), snoozedUntil: null }),

    // Um backup completo foi restaurado num aparelho que não tinha nada só dele: aquele arquivo é o
    // último backup do que está aqui agora. Vale a hora em que o arquivo foi exportado, se ela for
    // mais nova do que a que já está guardada (e nunca uma hora no futuro).
    recordRestore(exportedAt) {
      const at = cleanTimestamp(exportedAt);
      const current = store.refresh();
      if (!at || at > now() || (current.lastBackupAt && current.lastBackupAt >= at)) return current;
      return set({ lastBackupAt: at });
    },

    // "Depois": o aviso volta em `days` dias.
    snooze: (days = SNOOZE_DAYS) => set({ snoozedUntil: new Date(Date.parse(now()) + days * DAY_MS).toISOString() }),

    // Troca o intervalo; um valor desconhecido volta ao padrão.
    setInterval: (interval) => set({ interval }),
  };
}

// O lembrete deste aparelho.
export const backupReminder = createBackupReminder();
