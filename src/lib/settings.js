// Ajustes do app (metas, plano de caminhada, lembrete de registro e meta de peso), sincronizados
// entre aparelhos.
//
// Ficam em /users/{userId}/settings.json no Firebase, fora de /entries: o app antigo só escreve
// em /entries.json e não apaga este nó. Uma cópia fica no localStorage ('diet-settings'), então
// o app abre já com os ajustes certos, mesmo offline.
//
// O envio é um PATCH só com os campos alterados neste aparelho: mudar uma meta aqui não desfaz
// a outra, alterada em outro aparelho. O plano de caminhada vai parte por parte ('walkPlan/time',
// 'walkPlan/days'…, a atualização em vários caminhos do Firebase): mudar o horário num aparelho
// não desfaz os dias escolhidos em outro. O lembrete de registro e a meta de peso seguem o mesmo
// caminho ('logReminder/enabled', 'weightGoal/target'…); na meta de peso, uma parte null apaga
// aquele caminho na nuvem (é assim que a meta é removida). Os hábitos personalizados (lib/habits.js)
// vão um por caminho ('habits/{id}', o hábito inteiro): criar ou arquivar um hábito aqui não desfaz
// outro, editado em outro aparelho, e salvar junta por id, sem remover nenhum.
// Os campos ainda não confirmados pela nuvem ficam em
// 'diet-settings-pending' (também offline) e são reenviados na próxima sincronização; enquanto
// estiverem pendentes, o valor local prevalece sobre o da nuvem. Com o login ligado, um 401/403
// (o banco negou o acesso à conta) também deixa os campos pendentes, com `denied: true` no resultado.
//
// Preferências do aparelho (como a vibração) não ficam aqui: veja haptics.js.
import { normalizeTime } from '../native/plan.js';
import { CHEAT_LIMIT_PER_WEEK } from './constants.js';
import { createDatabase, isAccessDenied } from './database.js';
import { habitsCovered, hasHabits, isHabitId, mergeHabits, normalizeHabits } from './habits.js';
import { isRetryable } from './http.js';
import { EMPTY_WEIGHT_GOAL, hasWeightGoal, normalizeWeightGoal } from './weight-goal.js';

export const SETTINGS_KEY = 'diet-settings';
export const SETTINGS_PENDING_KEY = 'diet-settings-pending'; // lista dos campos pendentes (JSON)
// Os únicos ajustes das versões que marcavam a pendência só com '1'.
const LEGACY_FIELDS = ['cheatLimitPerWeek', 'exerciseDaysPerWeek'];

// Ajustes numéricos: um inteiro com valor padrão e faixa permitida (`step`: passo do seletor).
export const SETTINGS_FIELDS = {
  cheatLimitPerWeek: { default: CHEAT_LIMIT_PER_WEEK, min: 0, max: 7 },
  // 0 = sem meta: nada muda na tela até a pessoa definir uma.
  exerciseDaysPerWeek: { default: 0, min: 0, max: 7 },
  // Meta diária de passos (lidos do Samsung Health pelo app Android).
  stepGoal: { default: 8000, min: 1000, max: 30000, step: 500 },
  // Dia da semana da pesagem (0 = domingo … 6 = sábado; lib/weighin.js). `choice`: é uma escolha,
  // não uma quantidade, então um valor fora da faixa volta ao padrão em vez de ir para o limite.
  weighInDay: { default: 0, min: 0, max: 6, choice: true },
};

// Plano de caminhada: dias da semana (0 = domingo … 6 = sábado), horário do lembrete e se ele só
// deve tocar quando a meta de passos do dia ainda não foi batida. Desligado por padrão.
export const DEFAULT_WALK_PLAN = Object.freeze({
  enabled: false,
  days: Object.freeze([1, 3, 5]),
  time: '18:00',
  onlyIfBelowGoal: true,
});

// Lembrete diário para registrar o dia (no app Android), no horário escolhido. Desligado por padrão.
export const DEFAULT_LOG_REMINDER = Object.freeze({ enabled: false, time: '21:00' });

// Todos os ajustes guardados na nuvem: os numéricos, o plano de caminhada, o lembrete de registro,
// a meta de peso (lib/weight-goal.js; sem meta, todas as partes são null) e os hábitos
// personalizados (lib/habits.js; sem nenhum, um objeto vazio).
export const SETTINGS_KEYS = [...Object.keys(SETTINGS_FIELDS), 'walkPlan', 'logReminder', 'weightGoal', 'habits'];

// Ajustes com partes (objetos), cada parte sincronizada pelo seu caminho no Firebase ('walkPlan/time').
const GROUPS = { walkPlan: DEFAULT_WALK_PLAN, logReminder: DEFAULT_LOG_REMINDER, weightGoal: EMPTY_WEIGHT_GOAL };

// Campos sincronizados um a um: cada ajuste numérico e cada parte dos ajustes com partes.
const WALK_PREFIX = 'walkPlan/';
const GROUP_KEYS = Object.entries(GROUPS).flatMap(([group, defaults]) =>
  Object.keys(defaults).map((part) => `${group}/${part}`),
);
const FIELD_KEYS = [...Object.keys(SETTINGS_FIELDS), ...GROUP_KEYS];
const isWalkKey = (key) => key.startsWith(WALK_PREFIX);
// Os hábitos não têm uma lista fixa de campos: cada um é um campo, 'habits/{id}'. Um hábito que não
// existe mais vale null, que apaga o caminho na nuvem.
const HABIT_PREFIX = 'habits/';
const isHabitKey = (key) => key.startsWith(HABIT_PREFIX) && isHabitId(key.slice(HABIT_PREFIX.length));
const habitKeys = (...sources) => [
  ...new Set(sources.flatMap((settings) => Object.keys(settings.habits).map((id) => `${HABIT_PREFIX}${id}`))),
];
const isFieldKey = (key) => FIELD_KEYS.includes(key) || isHabitKey(key);
const fieldValue = (settings, key) => {
  const [group, part] = key.split('/');
  if (group === 'habits') return settings.habits[part] ?? null;
  return part === undefined ? settings[group] : settings[group][part];
};

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const toNumber = (value) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
};

// Plano de caminhada com tipos seguros. Sem plano (ou com um valor que não é objeto), vale o padrão.
// O Firebase guarda listas como objetos ({ "0": 1, "1": 3 }) e não guarda lista vazia: um plano
// sem `days` é um plano sem dias escolhidos, e não o padrão.
export function normalizeWalkPlan(raw) {
  if (!isPlainObject(raw)) return { ...DEFAULT_WALK_PLAN, days: [...DEFAULT_WALK_PLAN.days] };
  const list = Array.isArray(raw.days) ? raw.days : isPlainObject(raw.days) ? Object.values(raw.days) : [];
  const days = [...new Set(list.map(toNumber).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))];
  return {
    enabled: raw.enabled === true,
    days: days.sort((a, b) => a - b),
    time: normalizeTime(raw.time) ?? DEFAULT_WALK_PLAN.time,
    onlyIfBelowGoal: typeof raw.onlyIfBelowGoal === 'boolean' ? raw.onlyIfBelowGoal : DEFAULT_WALK_PLAN.onlyIfBelowGoal,
  };
}

// Lembrete de registro com tipos seguros. Uma parte ausente usa o padrão (desligado, 21:00): ao
// contrário do plano de caminhada, um lembrete só com o horário na nuvem continua válido.
export function normalizeLogReminder(raw) {
  const source = isPlainObject(raw) ? raw : {};
  return {
    enabled: source.enabled === true,
    time: normalizeTime(source.time) ?? DEFAULT_LOG_REMINDER.time,
  };
}

// Completa com os padrões o que falta ou é inválido e limita cada valor à sua faixa.
// Chaves desconhecidas são descartadas.
export function normalizeSettings(raw) {
  const source = isPlainObject(raw) ? raw : {};
  const settings = {};
  for (const [key, field] of Object.entries(SETTINGS_FIELDS)) {
    const value = toNumber(source[key]);
    const valid = field.choice
      ? Number.isInteger(value) && value >= field.min && value <= field.max
      : Number.isFinite(value);
    settings[key] = valid ? Math.min(field.max, Math.max(field.min, Math.round(value))) : field.default;
  }
  settings.walkPlan = normalizeWalkPlan(source.walkPlan);
  settings.logReminder = normalizeLogReminder(source.logReminder);
  settings.weightGoal = normalizeWeightGoal(source.weightGoal);
  settings.habits = normalizeHabits(source.habits);
  return settings;
}

// Só os ajustes presentes em `raw`, já validados (ou null se não houver nenhum). Serve para o
// backup: um arquivo de antes de um ajuste existir não traz de volta o valor padrão dele. Pelo
// mesmo motivo, um arquivo sem meta de peso (de antes dela, ou exportado sem meta definida) não
// apaga a meta atual: importar nunca exclui nada. Os hábitos só entram quando o arquivo tem algum.
export function pickSettings(raw) {
  if (!isPlainObject(raw)) return null;
  const settings = normalizeSettings(raw);
  const present = (key) => {
    if (key === 'weightGoal') return hasWeightGoal(settings.weightGoal);
    if (key === 'habits') return hasHabits(settings.habits);
    return raw[key] !== undefined && raw[key] !== null;
  };
  const keys = SETTINGS_KEYS.filter(present);
  return keys.length ? Object.fromEntries(keys.map((key) => [key, settings[key]])) : null;
}

export const DEFAULT_SETTINGS = Object.freeze(normalizeSettings());

// Os números se comparam direto; os ajustes com partes, pelo conteúdo.
const sameValue = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

// Compara os ajustes nas chaves dadas (por padrão, em todas). `a` é o que chega (um backup, um
// formulário) e `b`, o que há aqui. Nos hábitos, que são juntados por id ao salvar, `a` é igual
// quando cada hábito dele já está assim em `b`: um hábito que só existe aqui não faz diferença.
export const sameSettings = (a, b, keys = SETTINGS_KEYS) =>
  keys.every((key) => (key === 'habits' ? habitsCovered(a?.habits, b?.habits) : sameValue(a?.[key], b?.[key])));

// `db` é o cliente do banco (lib/database.js), dividido com os outros stores; sem ele, o store
// cria o seu a partir de baseUrl, userId, fetchImpl, timeoutMs e auth.
export function createSettingsStore({
  baseUrl,
  userId,
  storage = globalThis.localStorage,
  fetchImpl,
  now = () => new Date(),
  timeoutMs,
  auth,
  db = createDatabase({ baseUrl, userId, auth, fetchImpl, timeoutMs }),
}) {
  const readCache = () => {
    try {
      const raw = storage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  // Versões anteriores guardavam só "há pendência" ('1'): vale para os campos que existiam então.
  const readDirty = () => {
    try {
      const raw = storage.getItem(SETTINGS_PENDING_KEY);
      if (!raw) return new Set();
      const fields = raw === '1' ? LEGACY_FIELDS : JSON.parse(raw);
      return new Set(Array.isArray(fields) ? fields.filter(isFieldKey) : allKeys());
    } catch {
      return new Set(allKeys());
    }
  };

  const cached = readCache();
  let settings = normalizeSettings(cached);
  // Todos os campos sincronizados: os fixos e um por hábito deste aparelho.
  const allKeys = () => [...FIELD_KEYS, ...habitKeys(settings)];
  let updatedAt = typeof cached?.updatedAt === 'string' ? cached.updatedAt : null;
  // A nuvem já tem um plano de caminhada? Até ter, ele vai inteiro: um plano só com o horário
  // seria lido como "nenhum dia escolhido".
  let walkPlanInCloud = cached?.walkPlanInCloud === true;
  const dirty = readDirty(); // campos alterados aqui que a nuvem ainda não confirmou
  // Sobe a cada alteração local do campo, para saber se o envio levou o valor mais novo. Os campos
  // dos hábitos entram na primeira alteração (até lá, sem versão).
  const versions = Object.fromEntries(FIELD_KEYS.map((key) => [key, 0]));
  let flushing = null;
  let again = false;

  const persist = () => {
    try {
      storage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ ...settings, ...(updatedAt && { updatedAt }), ...(walkPlanInCloud && { walkPlanInCloud }) }),
      );
    } catch {
      // Armazenamento cheio ou bloqueado (modo privado): segue só com a memória.
    }
  };
  const persistDirty = () => {
    try {
      if (dirty.size) storage.setItem(SETTINGS_PENDING_KEY, JSON.stringify([...dirty]));
      else storage.removeItem(SETTINGS_PENDING_KEY);
    } catch {
      // idem
    }
  };

  // Envia os campos pendentes. Um envio por vez: alterações feitas durante o envio (toques
  // seguidos no +/−) saem logo depois, e a nuvem termina sempre com a última versão.
  // Resultado: { synced } ou, se o servidor recusar os dados (4xx), { synced: false, rejected: true }.
  // Com o login ligado, o banco negar o acesso à conta dá { synced: false, denied: true }: os
  // campos continuam pendentes.
  function push() {
    if (flushing) {
      again = true;
      return flushing;
    }
    flushing = (async () => {
      let fields = [];
      try {
        do {
          again = false;
          fields = [...dirty];
          if (!fields.length) break;
          const sent = Object.fromEntries(fields.map((key) => [key, versions[key]]));
          const wholePlan = !walkPlanInCloud && fields.some(isWalkKey);
          const body = {};
          for (const key of fields) {
            if (!(wholePlan && isWalkKey(key))) body[key] = fieldValue(settings, key);
          }
          if (wholePlan) body.walkPlan = settings.walkPlan;
          if (updatedAt) body.updatedAt = updatedAt;
          await db.request(['settings'], {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          for (const key of fields) if (versions[key] === sent[key]) dirty.delete(key);
          if (wholePlan) walkPlanInCloud = true;
          persist();
          persistDirty();
        } while (again);
        return { synced: true };
      } catch (error) {
        // Sem conexão, acesso negado à conta ou sessão encerrada: continua pendente.
        if (isRetryable(error)) return { synced: false, ...(isAccessDenied(error) && { denied: true }) };
        // Recusado: reenviar daria o mesmo erro. O próximo load traz a versão da nuvem.
        for (const key of fields) dirty.delete(key);
        persistDirty();
        return { synced: false, rejected: true };
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  }

  const status = () => (dirty.size ? 'pending' : 'synced');

  // Valores da nuvem, menos os campos em que `keepLocal` diz que a versão local é mais nova.
  const applyRemote = (data, keepLocal) => {
    const remote = normalizeSettings(data);
    const kept = [...FIELD_KEYS, ...habitKeys(settings, remote)].filter(keepLocal);
    const pick = (key) => fieldValue(kept.includes(key) ? settings : remote, key);
    const next = normalizeSettings({
      ...Object.fromEntries(Object.keys(SETTINGS_FIELDS).map((key) => [key, pick(key)])),
      ...Object.fromEntries(
        Object.entries(GROUPS).map(([group, defaults]) => [
          group,
          Object.fromEntries(Object.keys(defaults).map((part) => [part, pick(`${group}/${part}`)])),
        ]),
      ),
      // Cada hábito vem da nuvem, a não ser que a versão daqui seja mais nova (null: não existe).
      habits: Object.fromEntries(habitKeys(settings, remote).map((key) => [key.slice(HABIT_PREFIX.length), pick(key)])),
    });
    if (JSON.stringify(next) !== JSON.stringify(settings)) settings = next;
    walkPlanInCloud = isPlainObject(data?.walkPlan);
    if (!kept.length) updatedAt = typeof data?.updatedAt === 'string' ? data.updatedAt : null;
    persist();
  };

  return {
    get: () => settings,
    pendingCount: () => (dirty.size ? 1 : 0),

    // Envia o que estiver pendente e baixa a versão da nuvem. Sem conexão (ou com o acesso negado
    // pelo banco: `denied: true`), fica com a cópia local.
    async load() {
      if (dirty.size) {
        const pushed = await push();
        if (!pushed.synced && !pushed.rejected) {
          return { settings, status: 'offline', ...(pushed.denied && { denied: true }) };
        }
      }
      // Versão de cada campo antes do download: um campo alterado durante ele é mais novo que a
      // resposta, mesmo que o envio já tenha terminado (e o campo não esteja mais pendente).
      const before = { ...versions };
      try {
        const data = await db.request(['settings'], { json: true });
        // Os ajustes sumiram da nuvem (o banco foi apagado), e este aparelho tem os que já foram salvos:
        // eles voltam para lá, em vez de tudo virar o padrão. Mesmo cuidado dos registros e dos passos.
        if (!isPlainObject(data) && updatedAt) {
          walkPlanInCloud = false;
          for (const key of allKeys()) dirty.add(key);
          persistDirty();
          const pushed = await push();
          return { settings, status: status(), ...(pushed.denied && { denied: true }) };
        }
        applyRemote(data, (key) => dirty.has(key) || versions[key] !== before[key]);
        return { settings, status: status() };
      } catch (error) {
        return { settings, status: 'offline', ...(isAccessDenied(error) && { denied: true }) };
      }
    },

    // A cópia local muda na hora (antes do primeiro await); o envio acontece em seguida.
    save(patch) {
      // Os hábitos do patch se juntam aos daqui, por id (lib/habits.js): salvar um não remove os outros.
      const habits = patch?.habits ? mergeHabits(settings.habits, patch.habits) : settings.habits;
      const next = normalizeSettings({ ...settings, ...patch, habits });
      const changed = [...FIELD_KEYS, ...habitKeys(settings, next)].filter(
        (key) => !sameValue(fieldValue(next, key), fieldValue(settings, key)),
      );
      if (!changed.length) return Promise.resolve({ settings, synced: !dirty.size });
      // Meta de peso criada ou removida: vão todas as partes, para a nuvem não guardar o prazo da meta antiga.
      if (hasWeightGoal(next.weightGoal) !== hasWeightGoal(settings.weightGoal)) {
        for (const part of Object.keys(EMPTY_WEIGHT_GOAL)) {
          if (!changed.includes(`weightGoal/${part}`)) changed.push(`weightGoal/${part}`);
        }
      }
      settings = next;
      updatedAt = now().toISOString();
      for (const key of changed) {
        versions[key] = (versions[key] ?? 0) + 1;
        dirty.add(key);
      }
      persist();
      persistDirty();
      return push().then((result) => ({ settings, ...result }));
    },
  };
}
