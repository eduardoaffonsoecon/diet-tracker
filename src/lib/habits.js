// Hábitos personalizados: os que a pessoa cria além dos fixos (dieta, exercício, sono, estudo e
// refeição livre). São de dois tipos: "sim ou não" ('check') e "contagem" ('count'), com a meta do
// dia, a unidade e quanto cada toque soma.
//
// Onde ficam os dados:
// - as definições, nos ajustes: settings.habits = { [id]: { name, icon, type, … } }, no mesmo nó das
//   outras preferências. Cada hábito é sincronizado pelo seu caminho ('habits/{id}', lib/settings.js):
//   criar um hábito num aparelho não desfaz o que foi editado em outro;
// - os valores do dia, dentro do registro do dia: entry.habits = { [id]: valor }. O valor é `true`
//   num "sim ou não" feito e o total do dia numa contagem; sem valor, a chave não existe. Viajam com
//   o registro: fila offline, nuvem, backup, Google Drive e CSV.
//
// Arquivar não apaga nada: a definição continua guardada (archived: true) e os dias já marcados
// seguem aparecendo no Histórico.
//
// O anel do dia, a sequência da dieta, o índice de rotina e o resumo para o médico não olham para
// estes hábitos.
import { isISODate } from './dates.js';

export const MAX_ACTIVE_HABITS = 6;
// Ativos e arquivados somados. É só um teto de segurança para o que vem da nuvem ou de um backup.
export const MAX_STORED_HABITS = 40;
export const HABIT_NAME_MAX = 20;
export const HABIT_UNIT_MAX = 10;
export const HABIT_GOAL_MAX = 10_000;
export const HABIT_STEP_MAX = 1_000;
// Maior total de um dia numa contagem.
export const HABIT_COUNT_MAX = 100_000;

export const HABIT_TYPES = ['check', 'count'];
// Chaves dos ícones; os desenhos (lucide-react) ficam em components/habits/habit-icons.js.
export const HABIT_ICONS = [
  'water',
  'book',
  'lotus',
  'pill',
  'sun',
  'leaf',
  'apple',
  'bike',
  'music',
  'pen',
  'smile',
  'target',
];
export const DEFAULT_HABIT_ICON = 'target';

// Sugestões de um toque, para não começar do zero.
export const HABIT_SUGGESTIONS = [
  { name: 'Água', icon: 'water', type: 'count', goal: 8, unit: 'copos', step: 1 },
  { name: 'Leitura', icon: 'book', type: 'check' },
  { name: 'Meditação', icon: 'lotus', type: 'check' },
  { name: 'Suplemento', icon: 'pill', type: 'check' },
];

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// O id é a chave do hábito nos ajustes e no registro do dia: letras minúsculas e números, começando
// por letra (nunca vira índice de lista no Firebase).
const HABIT_ID = /^[a-z][a-z0-9]{1,23}$/;
export const isHabitId = (id) => typeof id === 'string' && HABIT_ID.test(id);

// Id novo ('h' e 8 caracteres), diferente dos que já existem.
export function newHabitId(habits = {}, random = Math.random) {
  for (;;) {
    let id = 'h';
    while (id.length < 9) id += Math.floor(random() * 36).toString(36);
    if (!(id in habits)) return id;
  }
}

// Texto de uma linha só, sem espaços repetidos nem caracteres de controle, até `max` caracteres.
const cleanText = (value, max) =>
  typeof value === 'string'
    ? value
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
        .trim()
        .slice(0, max)
        .trim()
    : '';

const toNumber = (value) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
};

const clampInt = (value, min, max, fallback) => {
  const number = toNumber(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
};

// ---- Definições (ajustes) ----

// Um hábito com tipos seguros, ou null se não der para aproveitar (sem nome ou de um tipo que esta
// versão não conhece). As chaves saem sempre na mesma ordem, para dois hábitos iguais se compararem
// pelo texto.
export function normalizeHabit(raw) {
  if (!isPlainObject(raw)) return null;
  const name = cleanText(raw.name, HABIT_NAME_MAX);
  if (!name || !HABIT_TYPES.includes(raw.type)) return null;
  const habit = { name, icon: HABIT_ICONS.includes(raw.icon) ? raw.icon : DEFAULT_HABIT_ICON, type: raw.type };
  if (raw.type === 'count') {
    habit.goal = clampInt(raw.goal, 1, HABIT_GOAL_MAX, 1);
    habit.step = clampInt(raw.step, 1, HABIT_STEP_MAX, 1);
    const unit = cleanText(raw.unit, HABIT_UNIT_MAX);
    if (unit) habit.unit = unit;
  }
  const order = toNumber(raw.order);
  habit.order = Number.isFinite(order) ? order : 0;
  if (isISODate(raw.since)) habit.since = raw.since;
  if (raw.archived === true) habit.archived = true;
  return habit;
}

const byOrder = ([idA, a], [idB, b]) => a.order - b.order || idA.localeCompare(idB);

// As definições com tipos seguros, na ordem de criação. O que não é um hábito é descartado; acima
// de MAX_ACTIVE_HABITS ativos, os mais novos ficam arquivados (nada é apagado).
export function normalizeHabits(raw) {
  if (!isPlainObject(raw)) return {};
  const list = [];
  for (const [id, value] of Object.entries(raw)) {
    const habit = isHabitId(id) ? normalizeHabit(value) : null;
    if (habit) list.push([id, habit]);
  }
  let active = 0;
  const habits = {};
  for (const [id, habit] of list.sort(byOrder).slice(0, MAX_STORED_HABITS)) {
    if (!habit.archived && ++active > MAX_ACTIVE_HABITS) habit.archived = true;
    habits[id] = habit;
  }
  return habits;
}

// Lista ({ id, …hábito }) na ordem de criação.
const listHabits = (habits) =>
  Object.entries(isPlainObject(habits) ? habits : {}).map(([id, habit]) => ({ id, ...habit }));
export const activeHabits = (habits) => listHabits(habits).filter((habit) => !habit.archived);
export const archivedHabits = (habits) => listHabits(habits).filter((habit) => habit.archived);
export const hasHabits = (habits) => listHabits(habits).length > 0;

// Junta `patch` ({ [id]: hábito }) às definições atuais, por id: o que chega substitui o hábito de
// mesmo id e nada é removido. É assim que os ajustes salvam um hábito e que um backup traz os dele.
// Um hábito que chegaria ativo com o limite de ativos já cheio entra arquivado.
export function mergeHabits(current, patch) {
  const merged = { ...normalizeHabits(current) };
  for (const [id, raw] of Object.entries(isPlainObject(patch) ? patch : {})) {
    const habit = isHabitId(id) ? normalizeHabit(raw) : null;
    if (!habit) continue;
    const known = merged[id];
    if (!known && Object.keys(merged).length >= MAX_STORED_HABITS) continue;
    const others = Object.entries(merged).filter(([key, other]) => key !== id && !other.archived).length;
    if (!habit.archived && others >= MAX_ACTIVE_HABITS) habit.archived = true;
    merged[id] = habit;
  }
  return normalizeHabits(merged);
}

// Cada hábito de `incoming` já está assim em `current`? (Salvar junta por id: o resto não muda.)
export function habitsCovered(incoming, current) {
  const have = normalizeHabits(current);
  return Object.entries(normalizeHabits(incoming)).every(
    ([id, habit]) => JSON.stringify(habit) === JSON.stringify(have[id]),
  );
}

// Só os hábitos de `incoming` que ainda não existem aqui, como um patch de ajustes ({ habits }), ou
// null. Um backup importado sem "usar as metas do backup" ainda traz as definições que faltam: sem
// elas, os dias marcados do arquivo não teriam nome para aparecer.
export function newHabitsPatch(incoming, current) {
  const have = normalizeHabits(current);
  const fresh = Object.entries(normalizeHabits(incoming)).filter(([id]) => !(id in have));
  return fresh.length ? { habits: Object.fromEntries(fresh) } : null;
}

const sameName = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;

// O que impede salvar o que está no formulário de um hábito, ou null. `editingId`: o hábito em
// edição (o nome dele mesmo não conta como repetido, e ele já ocupa a sua vaga entre os ativos).
export function habitDraftError(draft, habits = {}, editingId = null) {
  const name = cleanText(draft?.name, HABIT_NAME_MAX);
  if (!name) return 'Dê um nome ao hábito.';
  const active = activeHabits(habits).filter((habit) => habit.id !== editingId);
  if (active.some((habit) => sameName(habit.name, name))) return 'Já existe um hábito com esse nome.';
  if (!editingId && active.length >= MAX_ACTIVE_HABITS) {
    return `Você já tem ${MAX_ACTIVE_HABITS} hábitos ativos. Arquive um para criar outro.`;
  }
  if (!editingId && listHabits(habits).length >= MAX_STORED_HABITS) {
    return 'O limite de hábitos guardados foi atingido.';
  }
  if (draft?.type === 'count') {
    const goal = toNumber(draft.goal);
    if (!Number.isInteger(goal) || goal < 1 || goal > HABIT_GOAL_MAX) {
      return `A meta do dia vai de 1 a ${HABIT_GOAL_MAX.toLocaleString('pt-BR')}.`;
    }
    const step = toNumber(draft.step ?? 1);
    if (!Number.isInteger(step) || step < 1 || step > HABIT_STEP_MAX) {
      return `Cada toque soma de 1 a ${HABIT_STEP_MAX.toLocaleString('pt-BR')}.`;
    }
  }
  return null;
}

// Hábito novo a partir do formulário (ou de uma sugestão): { id, habit } pronto para os ajustes, ou
// { error }. `today` fica como o dia de criação: a aderência do Relatório começa a contar dali.
export function createHabit(habits, draft, { today, random } = {}) {
  const error = habitDraftError(draft, habits);
  if (error) return { error };
  const order = listHabits(habits).reduce((max, habit) => Math.max(max, habit.order), 0) + 1;
  const habit = normalizeHabit({ ...draft, order, since: today, archived: false });
  return habit ? { id: newHabitId(habits, random), habit } : { error: 'Não foi possível criar o hábito.' };
}

// O hábito com o que mudou no formulário. O tipo não muda depois de criado: os dias já marcados
// são de um "sim ou não" ou de uma contagem.
export function updateHabit(habit, draft) {
  return normalizeHabit({ ...habit, ...draft, type: habit.type, order: habit.order, since: habit.since });
}

// Sugestões que ainda não viraram hábito (pelo nome, entre ativos e arquivados).
export const pendingSuggestions = (habits) =>
  HABIT_SUGGESTIONS.filter((suggestion) => !listHabits(habits).some((habit) => sameName(habit.name, suggestion.name)));

export const canAddHabit = (habits) =>
  activeHabits(habits).length < MAX_ACTIVE_HABITS && listHabits(habits).length < MAX_STORED_HABITS;

const number = (value) => value.toLocaleString('pt-BR');

// "Sim ou não" ou "Meta: 8 copos por dia" (e quanto cada toque soma, quando não é 1).
export function describeHabit(habit) {
  if (habit.type !== 'count') return 'Sim ou não';
  const goal = `Meta: ${number(habit.goal)}${habit.unit ? ` ${habit.unit}` : ''} por dia`;
  return habit.step > 1 ? `${goal} · ${number(habit.step)} por toque` : goal;
}

// ---- Valores do dia (registro) ----

const isCount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 1;

// entry.habits com tipos seguros e as chaves em ordem, ou null quando não sobra nada. Um valor que
// não é `true` nem um número positivo (e uma chave que não é um id) é descartado: o que vem da nuvem
// ou de um backup antigo não pode quebrar a tela.
export function normalizeHabitValues(raw) {
  if (!isPlainObject(raw)) return null;
  const values = {};
  for (const id of Object.keys(raw).sort()) {
    const value = raw[id];
    if (!isHabitId(id)) continue;
    if (value === true) values[id] = true;
    else if (isCount(value)) values[id] = Math.min(HABIT_COUNT_MAX, Math.round(value));
  }
  return Object.keys(values).length ? values : null;
}

// O que há de errado com o campo `habits` de um registro de backup, ou null. Mais estrito que
// normalizeHabitValues: num arquivo, um valor inválido é um erro a mostrar, não algo a ignorar.
export function habitValuesProblem(raw) {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) return 'campo "habits" deve ser um objeto com o valor de cada hábito';
  for (const [id, value] of Object.entries(raw)) {
    const shown = id.length > 30 ? `${id.slice(0, 30)}…` : id;
    if (!isHabitId(id)) return `campo "habits" com um hábito desconhecido ("${shown}")`;
    const valid =
      value === null ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= HABIT_COUNT_MAX);
    if (!valid) return `hábito "${shown}" deve ser verdadeiro ou um número de 0 a ${HABIT_COUNT_MAX}`;
  }
  return null;
}

// Quanto o dia tem de um hábito: o total de uma contagem, 1 para um "sim ou não" feito, 0 sem nada.
export const habitCount = (value) => (value === true ? 1 : isCount(value) ? value : 0);

// O hábito foi cumprido no dia? Numa contagem, quando o total chega à meta.
export const habitDone = (habit, value) =>
  habit.type === 'count' ? habitCount(value) >= habit.goal : habitCount(value) > 0;

const withValue = (values, id, value) => {
  const next = { ...values };
  if (value) next[id] = value;
  else delete next[id];
  return next;
};

// Um toque no hábito: o "sim ou não" alterna e a contagem soma o passo dela. Devolve os valores
// novos do dia (os outros hábitos, inclusive os arquivados, continuam como estão).
export function tapHabit(values, id, habit) {
  const count = habitCount(values?.[id]);
  if (habit.type !== 'count') return withValue(values, id, count === 0);
  return withValue(values, id, Math.min(HABIT_COUNT_MAX, count + habit.step));
}

// Desfaz um toque: a contagem diminui o passo dela (nunca abaixo de zero) e o "sim ou não" desmarca.
export function untapHabit(values, id, habit) {
  if (habit.type !== 'count') return withValue(values, id, false);
  return withValue(values, id, Math.max(0, habitCount(values?.[id]) - habit.step));
}

// "5/8": o total do dia e a meta de uma contagem.
export const formatHabitProgress = (habit, value) => `${number(habitCount(value))}/${number(habit.goal)}`;

// ---- Histórico ----

// O que o dia tem de cada hábito, na ordem de criação (os arquivados também: o histórico continua).
// `text` é o que a lista mostra e `spoken`, o que o leitor de tela lê; `name` e `value`, as duas
// partes separadas, para o detalhe do dia no calendário.
export function dayHabitItems(habits, entry) {
  const values = entry?.habits ?? {};
  const items = [];
  for (const habit of listHabits(habits)) {
    const count = habitCount(values[habit.id]);
    if (count === 0) continue;
    if (habit.type === 'count') {
      const unit = habit.unit ? ` ${habit.unit}` : '';
      const value = `${number(count)} de ${number(habit.goal)}${unit}`;
      // Meta batida: a lista mostra um ✓ depois do número, como nos passos.
      const reached = count >= habit.goal;
      items.push({
        id: habit.id,
        icon: habit.icon,
        name: habit.name,
        value,
        reached,
        text: `${habit.name} ${formatHabitProgress(habit, count)}`,
        spoken: `${habit.name}: ${value}${reached ? ', meta atingida' : ''}`,
      });
    } else {
      const { id, icon, name } = habit;
      items.push({ id, icon, name, value: 'Feito', text: name, spoken: `${name}: feito` });
    }
  }
  return items;
}

// ---- Relatório ----

// Aderência de cada hábito ativo nos registros do período:
// - days: dias que contam (os registrados desde a criação do hábito, e os de antes que tiverem valor);
// - done: dias em que o hábito foi cumprido (numa contagem, com a meta batida);
// - total e average: soma do período e média por dia que conta (só fazem sentido numa contagem).
// Um hábito criado ontem não aparece devendo o mês inteiro.
export function summarizeHabits(habits, entries) {
  return activeHabits(habits).map((habit) => {
    let days = 0;
    let done = 0;
    let total = 0;
    for (const entry of entries) {
      const value = entry.habits?.[habit.id];
      const count = habitCount(value);
      if (count === 0 && habit.since && entry.date < habit.since) continue;
      days++;
      total += count;
      if (habitDone(habit, value)) done++;
    }
    return { ...habit, days, done, total, average: days ? total / days : 0 };
  });
}

// ---- CSV ----

// Uma coluna por hábito com algum valor nos registros exportados (os ativos e, depois, os
// arquivados): `header` e `value(registro)`. Sem dado nenhum, o arquivo não ganha coluna.
export function habitColumns(habits, entries) {
  const used = (habit) => entries.some((entry) => habitCount(entry.habits?.[habit.id]) > 0);
  return [...activeHabits(habits), ...archivedHabits(habits)].filter(used).map((habit) => ({
    id: habit.id,
    header: habit.type === 'count' && habit.unit ? `${habit.name} (${habit.unit})` : habit.name,
    value: (entry) => {
      const count = habitCount(entry.habits?.[habit.id]);
      if (habit.type === 'count') return count;
      return count ? 'Sim' : 'Não';
    },
  }));
}
