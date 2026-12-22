// Meta de peso com previsão.
//
// A meta fica nos ajustes sincronizados (lib/settings.js), em `weightGoal`:
//   { target, date, startWeight, startDate }
// - target: peso desejado em kg (uma casa decimal); null = sem meta;
// - date: data desejada (AAAA-MM-DD), opcional;
// - startWeight, startDate: o ponto de partida (a pesagem mais recente quando a meta foi definida),
//   para medir o progresso. Sem ele, vale a primeira pesagem do histórico.
//
// A previsão é honesta por construção. Ela ajusta uma reta (mínimos quadrados) às pesagens das
// últimas 8 semanas (12, se houver poucas) e prolonga essa reta com a sua faixa de confiança: a
// incerteza vem da dispersão das próprias pesagens em torno da reta, e cresce quanto mais longe
// se olha. A data prevista é onde a reta cruza a meta; a faixa de datas, onde as bordas da faixa
// de 80% a cruzam. Quando não dá para dizer, o estado diz por quê:
//
//   'none'          sem meta                    'no-data'  nenhuma pesagem ainda
//   'reached'       meta atingida               'stale'    última pesagem há mais de 3 semanas
//   'insufficient'  poucas pesagens recentes    'flat'     peso estável (menos de 0,05 kg/semana)
//   'away'          o peso se afasta da meta    'far'      chegaria só depois de um ano
//   'toward'        a caminho: `eta` traz a data provável e a faixa
//
// Tudo aqui é puro (datas locais "AAAA-MM-DD", sem relógio): quem chama informa `today`.
import { formatDayMonth, formatFull, isISODate, parseISODate } from './dates.js';
import {
  WEIGHT_MAX,
  WEIGHT_MIN,
  dayNumber,
  formatWeight,
  formatWeightChange,
  fromDayNumber,
  hasWeight,
  weightAxis,
} from './weight.js';

export const EMPTY_WEIGHT_GOAL = Object.freeze({ target: null, date: null, startWeight: null, startDate: null });

// Janelas do ajuste, em dias: as últimas 8 semanas; com poucas pesagens nelas, as últimas 12.
export const GOAL_FIT_WINDOWS = [56, 84];
// Para prever: pelo menos 4 pesagens espalhadas por 3 semanas ou mais.
export const GOAL_MIN_POINTS = 4;
export const GOAL_MIN_SPAN_DAYS = 21;
// Mais de 3 semanas sem pesagem: o ritmo "recente" já não é recente.
export const GOAL_STALE_DAYS = 21;
// Não se prevê além de um ano: uma reta não descreve o peso por tanto tempo.
export const GOAL_HORIZON_DAYS = 365;
// Ritmo que aparece como "0,0 kg por semana": estável.
export const GOAL_FLAT_PER_WEEK = 0.05;
// Piso da dispersão (kg). Pesagens que caem exatas numa reta não significam certeza: a balança
// arredonda para 0,1 kg e o corpo varia mais que isso de um dia para o outro.
export const GOAL_NOISE_FLOOR = 0.2;
// A data prevista nunca é mais fina que a cadência das pesagens: meia faixa de pelo menos 1 semana.
export const GOAL_MIN_HALF_RANGE_DAYS = 7;
// Ritmo considerado forte: mais de 1% do peso por semana.
export const GOAL_FAST_SHARE = 0.01;
// Faixas do leque: a externa cobre 80% e a interna, 50%.
const OUTER_P = 0.9;
const INNER_P = 0.75;
const NORMAL_QUANTILE = { [OUTER_P]: 1.2815515655446004, [INNER_P]: 0.6744897501960817 };

const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const toWeight = (value) => {
  const kg = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof kg === 'number' && Number.isFinite(kg) && kg >= WEIGHT_MIN && kg <= WEIGHT_MAX ? round(kg) : null;
};

// Meta com tipos seguros. Sem peso desejado válido, não há meta (tudo null). O Firebase não guarda
// null: uma meta só com `target` na nuvem é uma meta sem data e sem ponto de partida.
export function normalizeWeightGoal(raw) {
  const source = isPlainObject(raw) ? raw : {};
  const target = toWeight(source.target);
  if (target === null) return { ...EMPTY_WEIGHT_GOAL };
  const startWeight = toWeight(source.startWeight);
  return {
    target,
    date: isISODate(source.date) ? source.date : null,
    startWeight,
    startDate: startWeight !== null && isISODate(source.startDate) ? source.startDate : null,
  };
}

export const hasWeightGoal = (goal) => typeof goal?.target === 'number';

// Pesagens em ordem de data: [{ date, day, weight }].
export function weighIns(entries) {
  const points = [];
  for (const entry of entries) {
    if (hasWeight(entry)) points.push({ date: entry.date, day: dayNumber(entry.date), weight: entry.weight });
  }
  return points.sort((a, b) => a.day - b.day);
}

// Quantil p (0,75 ou 0,90) da t de Student com `dof` graus de liberdade. Com 1 e 2 graus a conta é
// exata; daí em diante, a expansão de Cornish-Fisher em torno da normal (erro abaixo de 0,1%).
export function tQuantile(p, dof) {
  if (dof <= 1) return Math.tan(Math.PI * (p - 0.5));
  if (dof === 2) return (2 * p - 1) / Math.sqrt(2 * p * (1 - p));
  const z = NORMAL_QUANTILE[p];
  const g1 = (z ** 3 + z) / 4;
  const g2 = (5 * z ** 5 + 16 * z ** 3 + 3 * z) / 96;
  const g3 = (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / 384;
  const g4 = (79 * z ** 9 + 776 * z ** 7 + 1482 * z ** 5 - 1920 * z ** 3 - 945 * z) / 92160;
  return z + g1 / dof + g2 / dof ** 2 + g3 / dof ** 3 + g4 / dof ** 4;
}

// Pesagens recentes para o ajuste: a menor janela (contada para trás a partir da última pesagem)
// que tem pesagens suficientes. null quando nenhuma tem; `needs` diz o que falta na mais larga.
function recentPoints(points) {
  const last = points.at(-1).day;
  let needs = null;
  for (const window of GOAL_FIT_WINDOWS) {
    const recent = points.filter((p) => p.day >= last - window);
    const span = last - recent[0].day;
    if (recent.length >= GOAL_MIN_POINTS && span >= GOAL_MIN_SPAN_DAYS) return { recent, needs: null };
    needs = { points: Math.max(0, GOAL_MIN_POINTS - recent.length), days: Math.max(0, GOAL_MIN_SPAN_DAYS - span) };
  }
  return { recent: null, needs };
}

// Reta de mínimos quadrados e o que a faixa de confiança precisa: médias, soma dos quadrados dos
// desvios em x e o desvio-padrão dos resíduos (com o piso de GOAL_NOISE_FLOOR).
function fitLine(points) {
  const n = points.length;
  const meanDay = points.reduce((sum, p) => sum + p.day, 0) / n;
  const meanWeight = points.reduce((sum, p) => sum + p.weight, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.day - meanDay) ** 2;
    sxy += (p.day - meanDay) * (p.weight - meanWeight);
  }
  const slope = sxy / sxx;
  let sse = 0;
  for (const p of points) sse += (p.weight - (meanWeight + slope * (p.day - meanDay))) ** 2;
  const dof = n - 2;
  return { n, dof, meanDay, meanWeight, sxx, slope, sigma: Math.max(Math.sqrt(sse / dof), GOAL_NOISE_FLOOR) };
}

const lineAt = (fit, day) => fit.meanWeight + fit.slope * (day - fit.meanDay);
// Meia largura da faixa de confiança da reta no dia `day`: estreita no meio das pesagens e cada
// vez mais larga para fora delas (é isso que dá o formato de leque).
const halfWidth = (fit, day, t) => t * fit.sigma * Math.sqrt(1 / fit.n + (day - fit.meanDay) ** 2 / fit.sxx);

// Primeiro dia, de `from` a `to`, em que o caminho chega à meta (ou null).
function firstCrossing(path, target, direction, from, to) {
  for (let day = from; day <= to; day++) {
    if (direction * (path(day) - target) >= 0) return day;
  }
  return null;
}

// Prazo: quanto falta, o ritmo que seria preciso a partir de hoje e como ele se compara à previsão.
// status: 'reached', 'passed' (a data passou), 'ahead' (chega antes mesmo no cenário lento),
// 'on-track' (a previsão central chega antes), 'tight' (só o cenário rápido chega), 'behind'
// (nem o cenário rápido) ou 'unknown' (sem previsão para comparar).
function deadlineOf({ goal, today, current, reached, eta, status }) {
  if (!goal.date) return null;
  const daysLeft = dayNumber(goal.date) - dayNumber(today);
  const base = { date: goal.date, daysLeft, requiredPerWeek: null, fast: false };
  if (reached) return { ...base, status: 'reached' };
  if (daysLeft <= 0) return { ...base, status: 'passed' };
  if (!current) return { ...base, status: 'unknown' };
  const requiredPerWeek = ((goal.target - current.weight) / daysLeft) * 7;
  const fast = Math.abs(requiredPerWeek) > GOAL_FAST_SHARE * current.weight;
  let outcome = 'unknown';
  if (eta) {
    if (eta.late && eta.late <= goal.date) outcome = 'ahead';
    else if (eta.date <= goal.date) outcome = 'on-track';
    else if (eta.early <= goal.date) outcome = 'tight';
    else outcome = 'behind';
  } else if (status === 'flat' || status === 'away' || status === 'far') outcome = 'behind';
  return { ...base, requiredPerWeek, fast, status: outcome };
}

// Situação da meta e a previsão. `points`: pesagens em ordem de data (weighIns); `goal`: a meta
// dos ajustes; `today`: AAAA-MM-DD. Devolve:
// - status (ver o topo do arquivo), target, direction (−1 perder, +1 ganhar, 0 manter);
// - current: a última pesagem; start: o ponto de partida { weight, date };
// - remaining: kg que faltam (0 se atingida); beyond: kg além da meta (quando atingida);
//   progress: 0 a 1, do ponto de partida até a meta;
// - staleDays: dias desde a última pesagem;
// - fit: { n, from, to, days, perWeek, sigma } do ajuste recente (null sem pesagens suficientes);
// - needs: o que falta para prever ({ points, days }), só em 'insufficient';
// - eta: { date, early, late } (late null: o cenário lento não chega em um ano), só em 'toward';
// - fastPace: { perWeek, limit } quando o ritmo atual passa de 1% do peso por semana;
// - deadline: ver deadlineOf (null sem data desejada);
// - band(day): { mid, low, high, innerLow, innerHigh } da reta e das faixas de 80% e 50% (null
//   sem ajuste).
export function projectWeightGoal({ points, goal: rawGoal, today }) {
  const goal = normalizeWeightGoal(rawGoal);
  if (goal.target === null) return { status: 'none' };
  const { target } = goal;
  const todayDay = dayNumber(today);
  const history = points.filter((p) => p.day <= todayDay);
  const current = history.at(-1) ?? null;
  const empty = { target, goal, fit: null, needs: null, eta: null, fastPace: null, band: null };
  if (!current) {
    return {
      ...empty,
      status: 'no-data',
      direction: 0,
      current: null,
      start: null,
      remaining: null,
      beyond: 0,
      progress: 0,
      staleDays: null,
      deadline: deadlineOf({ goal, today, current, reached: false, eta: null, status: 'no-data' }),
    };
  }

  const start =
    goal.startWeight !== null
      ? { weight: goal.startWeight, date: goal.startDate }
      : { weight: history[0].weight, date: history[0].date };
  const direction = Math.sign(target - start.weight) || Math.sign(target - current.weight);
  const reached = direction === 0 || direction * (current.weight - target) >= -1e-9;
  const total = Math.abs(target - start.weight);
  const staleDays = todayDay - current.day;
  const result = {
    ...empty,
    direction,
    current,
    start,
    remaining: reached ? 0 : round(Math.abs(target - current.weight)),
    beyond: reached ? round(Math.abs(current.weight - target)) : 0,
    progress: reached ? 1 : total > 0 ? clamp((direction * (current.weight - start.weight)) / total, 0, 1) : 0,
    staleDays,
  };
  const finish = (status, extra = {}) => {
    const done = { ...result, ...extra, status };
    return { ...done, deadline: deadlineOf({ goal, today, current, reached, eta: done.eta, status }) };
  };

  if (reached) return finish('reached');
  if (staleDays > GOAL_STALE_DAYS) return finish('stale');
  const { recent, needs } = recentPoints(history);
  if (!recent) return finish('insufficient', { needs });

  const line = fitLine(recent);
  const perWeek = line.slope * 7;
  const tOuter = tQuantile(OUTER_P, line.dof);
  const tInner = tQuantile(INNER_P, line.dof);
  const fit = {
    n: line.n,
    from: recent[0].date,
    to: current.date,
    days: current.day - recent[0].day,
    perWeek,
    sigma: line.sigma,
  };
  const band = (day) => {
    const mid = lineAt(line, day);
    const outer = halfWidth(line, day, tOuter);
    const inner = halfWidth(line, day, tInner);
    return { mid, low: mid - outer, high: mid + outer, innerLow: mid - inner, innerHigh: mid + inner };
  };
  const withFit = { fit, band };

  if (Math.abs(perWeek) < GOAL_FLAT_PER_WEEK) return finish('flat', withFit);
  if (direction * perWeek < 0) return finish('away', withFit);

  const fastPace =
    Math.abs(perWeek) > GOAL_FAST_SHARE * current.weight ? { perWeek, limit: GOAL_FAST_SHARE * current.weight } : null;
  // A previsão começa hoje: uma data que já passou não é previsão.
  const horizon = todayDay + GOAL_HORIZON_DAYS;
  const cross = (sign) =>
    firstCrossing(
      (day) => lineAt(line, day) + sign * halfWidth(line, day, tOuter),
      target,
      direction,
      todayDay,
      horizon,
    );
  const mid = cross(0);
  if (mid === null) return finish('far', { ...withFit, fastPace });
  const fastest = cross(direction);
  const slowest = cross(-direction);
  const eta = {
    date: fromDayNumber(mid),
    early: fromDayNumber(Math.max(todayDay, Math.min(fastest ?? mid, mid - GOAL_MIN_HALF_RANGE_DAYS))),
    late: slowest === null ? null : fromDayNumber(Math.max(slowest, mid + GOAL_MIN_HALF_RANGE_DAYS)),
  };
  return finish('toward', { ...withFit, fastPace, eta });
}

// ---- Textos ------------------------------------------------------------------------------------

const monthName = (iso) => parseISODate(iso).toLocaleDateString('pt-BR', { month: 'long' });
const monthOf = (iso, today) =>
  iso.slice(0, 4) === today.slice(0, 4) ? monthName(iso) : `${monthName(iso)} de ${iso.slice(0, 4)}`;
// "do início de março", "de meados de março", "do fim de março".
function monthPart(iso, today) {
  const day = Number(iso.slice(8));
  const part = day <= 10 ? 'do início de' : day <= 20 ? 'de meados de' : 'do fim de';
  return `${part} ${monthOf(iso, today)}`;
}

// "−0,4 kg por semana". Um ritmo que arredonda para zero não vira "0,0".
export function formatPace(perWeek) {
  if (Math.abs(perWeek) < 0.05) return 'menos de 0,1 kg por semana';
  return `${formatWeightChange(perWeek)} kg por semana`;
}

// Data prevista em palavras, sem precisão falsa: quanto mais larga a faixa, mais grosso o texto.
// - when: "por volta de meados de março" (faixa de menos de 2 meses), "por volta de abril" ou
//   "nas próximas semanas";
// - range: "entre 20/02 e 10/04", "entre março e maio" ou, sem limite no cenário lento, "não antes
//   de março".
export function describeEta(eta, today) {
  const todayDay = dayNumber(today);
  const early = dayNumber(eta.early);
  const mid = dayNumber(eta.date);
  const late = eta.late ? dayNumber(eta.late) : null;
  if (late !== null && late - todayDay <= 21) {
    return { when: 'nas próximas semanas', range: `até ${formatDayMonth(eta.late)}` };
  }
  const width = (late ?? mid + (mid - early)) - early;
  const fine = width < 60;
  const when = fine ? `por volta ${monthPart(eta.date, today)}` : `por volta de ${monthOf(eta.date, today)}`;
  if (late === null) {
    return { when, range: `não antes de ${fine ? formatDayMonth(eta.early) : monthOf(eta.early, today)}` };
  }
  const range = fine
    ? `entre ${formatDayMonth(eta.early)} e ${formatDayMonth(eta.late)}`
    : `entre ${monthName(eta.early)} e ${monthOf(eta.late, today)}`;
  return { when, range };
}

const weeksOf = (days) => Math.max(1, Math.round(days / 7));
const lastWeeks = (fit) => {
  const weeks = weeksOf(fit.days);
  return weeks === 1 ? 'na última semana' : `nas últimas ${weeks} semanas`;
};
const kg = (value) => `${formatWeight(value)} kg`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// O que falta para haver previsão: "faltam 2 pesagens" ou "faltam 6 dias de pesagens".
function describeNeeds(needs) {
  if (needs.points > 0) return `faltam ${plural(needs.points, 'pesagem', 'pesagens')}`;
  return `faltam ${plural(needs.days, 'dia', 'dias')} entre a primeira e a última`;
}

// "meta de peso de 78,0 kg até 30/06/2027": a meta em uma frase (prévia da importação de backup).
export const describeWeightGoal = (goal) =>
  `meta de peso de ${kg(goal.target)}${goal.date ? ` até ${formatFull(goal.date)}` : ''}`;

// "faltam 4,4 kg", "meta atingida" ou null (sem pesagem ainda).
export function remainingLabel(projection) {
  if (projection.status === 'reached') return 'meta atingida';
  if (projection.remaining === null || projection.remaining === undefined) return null;
  return `faltam ${kg(projection.remaining)}`;
}

// Frases da meta para a tela, as mesmas no cartão do relatório e no resumo do dia de pesagem:
// - headline: a situação em uma frase curta;
// - detail: a faixa provável, o ritmo ou o que falta (null quando não há o que acrescentar);
// - notes: avisos sobre o prazo e sobre ritmo forte ([{ kind: 'deadline' | 'pace', tone, text }],
//   tone 'good', 'neutral' ou 'warn').
export function goalMessages(projection, today) {
  const { status, target, current, fit, eta, needs, deadline, fastPace, beyond, staleDays } = projection;
  if (status === 'none') return null;
  const notes = [];
  let headline;
  let detail = null;

  if (status === 'no-data') {
    headline = 'Registre uma pesagem para acompanhar a meta';
  } else if (status === 'reached') {
    headline = 'Meta atingida';
    detail =
      beyond >= 0.1 ? `Você está em ${kg(current.weight)}, ${kg(beyond)} além da meta.` : `Você está em ${kg(target)}.`;
  } else if (status === 'stale') {
    headline = `Sem previsão: a última pesagem foi há ${staleDays} dias`;
    detail = 'Ela volta com pesagens recentes.';
  } else if (status === 'insufficient') {
    headline = 'Ainda sem previsão';
    detail = `Ela aparece com ${GOAL_MIN_POINTS} pesagens em ${GOAL_MIN_SPAN_DAYS / 7} semanas ou mais (${describeNeeds(needs)}).`;
  } else if (status === 'flat') {
    headline = `Peso estável ${lastWeeks(fit)}`;
    detail = 'Nesse ritmo, a meta não tem data prevista.';
  } else if (status === 'away') {
    headline = 'O peso está se afastando da meta';
    detail = `${formatPace(fit.perWeek)} ${lastWeeks(fit)}.`;
  } else if (status === 'far') {
    headline = 'No ritmo atual, levaria mais de um ano';
    detail = `${formatPace(fit.perWeek)} ${lastWeeks(fit)}.`;
  } else {
    const { when, range } = describeEta(eta, today);
    headline = `No ritmo atual, ${when}`;
    detail = eta.late
      ? `Faixa provável: ${range} · ${formatPace(fit.perWeek)}.`
      : `Faixa provável: ${range}; as pesagens ainda variam demais para dizer até quando · ${formatPace(fit.perWeek)}.`;
  }

  if (deadline && deadline.status !== 'reached') {
    // O ano só aparece quando não é este: "30/12" em 31/12 pareceria ontem.
    const year = deadline.date.slice(0, 4);
    const date = `${formatDayMonth(deadline.date)}${year === today.slice(0, 4) ? '' : `/${year}`}`;
    const needed = deadline.requiredPerWeek === null ? null : formatPace(deadline.requiredPerWeek);
    const versus = fit && status !== 'flat' ? ` (hoje: ${formatPace(fit.perWeek)})` : '';
    const text = {
      passed:
        deadline.daysLeft === 0
          ? `O prazo é hoje, ${date}.`
          : `O prazo de ${date} já passou. Vale escolher outra data.`,
      ahead: `Dentro do prazo de ${date}, mesmo no cenário mais lento.`,
      'on-track': `No ritmo para chegar antes de ${date}, mas o cenário mais lento passa do prazo.`,
      tight: `Prazo de ${date} apertado: só no cenário mais rápido. Seria preciso ${needed}${versus}.`,
      behind: `No ritmo atual, não chega até ${date}. Seria preciso ${needed}${versus}.`,
      unknown: needed ? `Para chegar até ${date}: ${needed}.` : `Prazo: ${date}.`,
    }[deadline.status];
    const tone = { ahead: 'good', 'on-track': 'good', tight: 'warn', behind: 'warn', passed: 'warn' }[deadline.status];
    notes.push({ kind: 'deadline', tone: tone ?? 'neutral', text });
    // Só quando a frase acima fala do ritmo que seria preciso.
    if (deadline.fast && ['tight', 'behind', 'unknown'].includes(deadline.status)) {
      notes.push({
        kind: 'pace',
        tone: 'warn',
        text: `Esse ritmo passa de 1% do peso por semana (${kg(GOAL_FAST_SHARE * current.weight)}), o que costuma ser difícil de manter. Uma data mais distante deixa o caminho mais leve.`,
      });
    }
  }
  if (fastPace && !notes.some((note) => note.kind === 'pace')) {
    notes.push({
      kind: 'pace',
      tone: 'warn',
      text: `O ritmo atual passa de 1% do peso por semana (${kg(fastPace.limit)}), o que costuma ser difícil de manter por muito tempo.`,
    });
  }
  return { headline, detail, notes };
}

// ---- Gráfico -----------------------------------------------------------------------------------

// Histórico mostrado no gráfico da meta: no máximo 26 semanas antes da última pesagem.
const CHART_MAX_HISTORY_DAYS = 182;
const CHART_PATH_STEPS = 36;

// Dados do gráfico da meta: as pesagens recentes, a reta do ajuste, a previsão e as faixas.
// Devolve null sem pesagens. Senão:
// - rows: uma linha por dia com dado ({ day, date?, weight?, trend?, mid?, outer?, inner? });
//   `outer` e `inner` são pares [mínimo, máximo] das faixas de 80% e 50%. Depois de cruzar a
//   meta, a previsão fica na meta (chegou);
// - x: { from, to } em dias; y: { domain, ticks } em kg (inclui a meta);
// - todayDay, deadlineDay (null sem prazo futuro dentro do gráfico), projected (há previsão?).
export function goalChart(projection, points, today) {
  const { current, target, direction, fit, band, eta, deadline } = projection;
  if (!current) return null;
  const todayDay = dayNumber(today);
  const lastDay = current.day;
  const projected = Boolean(band);

  let to = todayDay + 7;
  const deadlineIn = deadline && deadline.daysLeft > 0 ? dayNumber(deadline.date) : null;
  if (projected) {
    const etaEnd = eta ? (eta.late ? dayNumber(eta.late) : 2 * dayNumber(eta.date) - dayNumber(eta.early)) : 0;
    to = Math.max(todayDay + 56, etaEnd + 14);
  }
  if (deadlineIn !== null) to = Math.max(to, deadlineIn + 7);
  to = Math.min(to, todayDay + GOAL_HORIZON_DAYS);

  // Histórico: pelo menos a janela do ajuste; mais, se a previsão for longa (para o passado não
  // ficar espremido num canto), até 26 semanas.
  const fitDays = fit ? lastDay - dayNumber(fit.from) : 28;
  const back = Math.max(fitDays, Math.min(to - lastDay, CHART_MAX_HISTORY_DAYS));
  const from = Math.max(points[0].day, lastDay - back);
  const shown = points.filter((p) => p.day >= from && p.day <= todayDay);

  const rows = new Map(shown.map((p) => [p.day, { day: p.day, date: p.date, weight: p.weight }]));
  const row = (day) => {
    if (!rows.has(day)) rows.set(day, { day });
    return rows.get(day);
  };
  // Chegou: daí em diante o caminho fica na meta.
  const stop = (value) => (direction < 0 ? Math.max(value, target) : direction > 0 ? Math.min(value, target) : value);
  const values = [target, ...shown.map((p) => p.weight)];
  if (projected) {
    const fitFrom = dayNumber(fit.from);
    row(fitFrom).trend = round(band(fitFrom).mid, 2);
    row(lastDay).trend = round(band(lastDay).mid, 2);
    // O caminho central termina onde encontra a meta; as faixas seguem até o cenário lento chegar.
    const arrival = eta ? dayNumber(eta.date) : null;
    const step = Math.max(1, Math.ceil((to - lastDay) / CHART_PATH_STEPS));
    const days = new Set(arrival !== null && arrival <= to ? [arrival] : []);
    for (let day = lastDay; day < to; day += step) days.add(day);
    days.add(to);
    for (const day of [...days].sort((a, b) => a - b)) {
      const at = band(day);
      const point = row(day);
      if (arrival === null || day <= arrival) point.mid = round(stop(at.mid), 2);
      point.outer = [round(stop(at.low), 2), round(stop(at.high), 2)];
      point.inner = [round(stop(at.innerLow), 2), round(stop(at.innerHigh), 2)];
      values.push(...point.outer);
    }
  }
  // Folga para o rótulo da meta, do lado da linha em que o peso não passa.
  const spread = Math.max(...values) - Math.min(...values);
  values.push(target + (direction > 0 ? 1 : -1) * Math.max(0.6, spread * 0.14));

  const axis = weightAxis(
    values.map((weight) => ({ weight })),
    ['weight'],
  );
  return {
    rows: [...rows.values()].sort((a, b) => a.day - b.day),
    x: { from, to },
    y: axis,
    todayDay,
    deadlineDay: deadlineIn !== null && deadlineIn <= to ? deadlineIn : null,
    projected,
  };
}
