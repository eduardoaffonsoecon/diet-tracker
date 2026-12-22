import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './dates.js';
import { dayNumber } from './weight.js';
import {
  EMPTY_WEIGHT_GOAL,
  GOAL_HORIZON_DAYS,
  GOAL_MIN_HALF_RANGE_DAYS,
  describeEta,
  formatPace,
  goalChart,
  goalMessages,
  hasWeightGoal,
  normalizeWeightGoal,
  projectWeightGoal,
  tQuantile,
  weighIns,
} from './weight-goal.js';

const TODAY = '2026-12-20'; // domingo

// Pesagens semanais terminando em `end`: weights[0] é a mais antiga.
const weekly = (weights, end = TODAY) =>
  weights.map((weight, i) => {
    const date = addDays(end, -7 * (weights.length - 1 - i));
    return { date, day: dayNumber(date), weight };
  });

// Queda de 0,5 kg por semana com um ruído pequeno e fixo (não é uma reta perfeita).
const NOISE = [0.2, -0.3, 0.1, 0.3, -0.2, -0.1, 0.25, -0.25, 0.0];
const falling = (from = 86, perWeek = -0.5, count = 9) =>
  weekly(Array.from({ length: count }, (_, i) => Math.round((from + perWeek * i + NOISE[i % NOISE.length]) * 10) / 10));

const project = (points, goal, today = TODAY) => projectWeightGoal({ points, goal, today });
const days = (from, to) => dayNumber(to) - dayNumber(from);

// ---- Meta ---------------------------------------------------------------------------------------

test('normalizeWeightGoal: sem peso desejado válido não há meta', () => {
  for (const raw of [
    undefined,
    null,
    'x',
    [],
    {},
    { target: null },
    { target: 'abc' },
    { target: 20 },
    { target: 301 },
  ]) {
    assert.deepEqual(normalizeWeightGoal(raw), EMPTY_WEIGHT_GOAL);
    assert.equal(hasWeightGoal(normalizeWeightGoal(raw)), false);
  }
  // A data e o ponto de partida não sobrevivem sem o peso desejado.
  assert.deepEqual(normalizeWeightGoal({ date: '2027-03-01', startWeight: 86 }), EMPTY_WEIGHT_GOAL);
});

test('normalizeWeightGoal: tipos seguros, uma casa decimal e campos opcionais', () => {
  assert.deepEqual(normalizeWeightGoal({ target: 78 }), { target: 78, date: null, startWeight: null, startDate: null });
  assert.deepEqual(normalizeWeightGoal({ target: '78.46', date: '2027-03-01', startWeight: 86.23, startDate: TODAY }), {
    target: 78.5,
    date: '2027-03-01',
    startWeight: 86.2,
    startDate: TODAY,
  });
  // Data que não existe, ponto de partida fora da faixa e data de partida sem o peso: descartados.
  assert.deepEqual(normalizeWeightGoal({ target: 78, date: '2027-02-30', startWeight: 500, startDate: TODAY }), {
    target: 78,
    date: null,
    startWeight: null,
    startDate: null,
  });
  assert.equal(hasWeightGoal(normalizeWeightGoal({ target: 78 })), true);
  // Chaves desconhecidas não passam.
  assert.deepEqual(Object.keys(normalizeWeightGoal({ target: 78, x: 1 })), [
    'target',
    'date',
    'startWeight',
    'startDate',
  ]);
});

test('weighIns: só registros com peso válido, em ordem de data', () => {
  const entries = [
    { date: '2026-12-13', weight: 82.4 },
    { date: '2026-12-06', weight: 83 },
    { date: '2026-12-10' },
    { date: '2026-12-11', weight: 'x' },
    { date: '2026-12-12', weight: 5 },
  ];
  assert.deepEqual(
    weighIns(entries).map((p) => [p.date, p.weight]),
    [
      ['2026-12-06', 83],
      ['2026-12-13', 82.4],
    ],
  );
  assert.equal(weighIns(entries)[0].day, dayNumber('2026-12-06'));
});

test('tQuantile: confere com a tabela da t de Student', () => {
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.002, `${actual} ≠ ${expected}`);
  near(tQuantile(0.9, 1), 3.0777);
  near(tQuantile(0.9, 2), 1.8856);
  near(tQuantile(0.9, 3), 1.6377);
  near(tQuantile(0.9, 5), 1.4759);
  near(tQuantile(0.9, 10), 1.3722);
  near(tQuantile(0.9, 30), 1.3104);
  near(tQuantile(0.75, 1), 1);
  near(tQuantile(0.75, 2), 0.8165);
  near(tQuantile(0.75, 5), 0.7267);
  near(tQuantile(0.75, 40), 0.6807);
});

// ---- Estados ------------------------------------------------------------------------------------

test('sem meta e sem pesagens', () => {
  assert.deepEqual(project(falling(), null), { status: 'none' });
  assert.deepEqual(project(falling(), { target: null, date: '2027-03-01' }), { status: 'none' });

  const empty = project([], { target: 78 });
  assert.equal(empty.status, 'no-data');
  assert.equal(empty.current, null);
  assert.equal(empty.deadline, null);
  assert.equal(goalMessages(empty, TODAY).headline, 'Registre uma pesagem para acompanhar a meta');
  assert.equal(goalChart(empty, [], TODAY), null);

  // Com prazo e sem pesagem: não há ritmo a calcular.
  const dated = project([], { target: 78, date: '2027-03-01' });
  assert.deepEqual(
    { status: dated.deadline.status, required: dated.deadline.requiredPerWeek },
    { status: 'unknown', required: null },
  );
  assert.deepEqual(goalMessages(dated, TODAY).notes, [
    { kind: 'deadline', tone: 'neutral', text: 'Prazo: 01/03/2027.' },
  ]);
});

test('poucas pesagens: diz o que falta, sem previsão', () => {
  const two = project(weekly([84, 83.6]), { target: 78 });
  assert.equal(two.status, 'insufficient');
  assert.deepEqual(two.needs, { points: 2, days: 14 });
  assert.equal(two.eta, null);
  assert.equal(two.band, null);
  assert.equal(two.remaining, 5.6);
  const text = goalMessages(two, TODAY);
  assert.equal(text.headline, 'Ainda sem previsão');
  assert.equal(text.detail, 'Ela aparece com 4 pesagens em 3 semanas ou mais (faltam 2 pesagens).');

  // Quatro pesagens em menos de 3 semanas: falta tempo, não quantidade.
  const close = ['2026-12-08', '2026-12-12', '2026-12-16', TODAY].map((date, i) => ({
    date,
    day: dayNumber(date),
    weight: 84 - i * 0.3,
  }));
  const short = project(close, { target: 78 });
  assert.equal(short.status, 'insufficient');
  assert.deepEqual(short.needs, { points: 0, days: 9 });
  assert.match(goalMessages(short, TODAY).detail, /faltam 9 dias entre a primeira e a última/);

  // Com prazo, o ritmo necessário aparece mesmo sem previsão.
  const dated = project(weekly([84, 83.6]), { target: 80, date: addDays(TODAY, 70) });
  assert.equal(dated.deadline.status, 'unknown');
  assert.ok(Math.abs(dated.deadline.requiredPerWeek - -0.36) < 1e-9);
  assert.equal(goalMessages(dated, TODAY).notes[0].text, 'Para chegar até 28/02/2027: −0,4 kg por semana.');
});

test('pesagens antigas: a previsão some até haver pesagens recentes', () => {
  const stale = project(falling(), { target: 78 }, addDays(TODAY, 22));
  assert.equal(stale.status, 'stale');
  assert.equal(stale.staleDays, 22);
  assert.equal(stale.eta, null);
  assert.equal(goalMessages(stale, addDays(TODAY, 22)).headline, 'Sem previsão: a última pesagem foi há 22 dias');
  // Com 21 dias ainda vale.
  assert.equal(project(falling(), { target: 78 }, addDays(TODAY, 21)).status, 'toward');
});

test('a caminho: data provável com faixa tirada da dispersão das pesagens', () => {
  const points = falling(); // 86 → ~82, −0,5 kg por semana
  const p = project(points, { target: 78, startWeight: 86.2, startDate: points[0].date });
  assert.equal(p.status, 'toward');
  assert.equal(p.direction, -1);
  assert.equal(p.current.weight, points.at(-1).weight);
  assert.ok(Math.abs(p.fit.perWeek - -0.5) < 0.06, `ritmo ${p.fit.perWeek}`);
  assert.equal(p.fit.n, 9);
  assert.equal(p.fit.days, 56);
  assert.ok(p.fit.sigma >= 0.2);

  // 4 kg a −0,5 kg/semana: cerca de 8 semanas.
  const toMid = days(TODAY, p.eta.date);
  assert.ok(toMid > 45 && toMid < 70, `data central em ${toMid} dias`);
  // A faixa contém a data central, tem pelo menos 1 semana para cada lado e é assimétrica para o
  // lado lento (a incerteza do ritmo pesa mais quando ele é menor).
  assert.ok(p.eta.early < p.eta.date && p.eta.date < p.eta.late);
  assert.ok(days(p.eta.early, p.eta.date) >= GOAL_MIN_HALF_RANGE_DAYS);
  assert.ok(days(p.eta.date, p.eta.late) >= days(p.eta.early, p.eta.date));
  // A borda lenta é onde a faixa de 80% cruza a meta; a rápida cruzaria a menos de uma semana da
  // data central, e por isso vale o mínimo de uma semana.
  const late = p.band(dayNumber(p.eta.late));
  assert.ok(late.high <= 78 && p.band(dayNumber(p.eta.late) - 1).high > 78);
  assert.equal(days(p.eta.early, p.eta.date), GOAL_MIN_HALF_RANGE_DAYS);
  assert.ok(p.band(dayNumber(p.eta.early)).low > 78);

  // Progresso do ponto de partida até a meta.
  assert.equal(p.remaining, Math.round((points.at(-1).weight - 78) * 10) / 10);
  assert.ok(Math.abs(p.progress - (86.2 - points.at(-1).weight) / 8.2) < 1e-9);
  assert.equal(p.fastPace, null);
  assert.equal(p.deadline, null);

  const text = goalMessages(p, TODAY);
  assert.match(
    text.headline,
    /^No ritmo atual, por volta (do início de|de meados de|do fim de) (fevereiro|março) de 2027$/,
  );
  assert.match(
    text.detail,
    /^Faixa provável: entre \d\d\/\d\d(?:\/\d{4})? e \d\d\/\d\d(?:\/\d{4})? · −0,5 kg por semana\.$/,
  );
  assert.deepEqual(text.notes, []);
});

test('a faixa do leque abre com a distância e a de 50% fica dentro da de 80%', () => {
  const p = project(falling(), { target: 78 });
  const today = dayNumber(TODAY);
  const width = (day) => p.band(day).high - p.band(day).low;
  assert.ok(width(today + 7) < width(today + 28));
  assert.ok(width(today + 28) < width(today + 84));
  const at = p.band(today + 28);
  assert.ok(at.low < at.innerLow && at.innerLow < at.mid && at.mid < at.innerHigh && at.innerHigh < at.high);
});

test('mais dispersão nas pesagens, faixa de datas mais larga', () => {
  const calm = project(falling(), { target: 78 });
  const noisy = falling().map((p, i) => ({ ...p, weight: Math.round((p.weight + (i % 2 ? 0.9 : -0.9)) * 10) / 10 }));
  const rough = project(noisy, { target: 78 });
  assert.equal(rough.status, 'toward');
  assert.ok(rough.fit.sigma > calm.fit.sigma);
  const width = (p) => (p.eta.late ? days(p.eta.early, p.eta.late) : Infinity);
  assert.ok(width(rough) > 2 * width(calm), `${width(rough)} > 2 × ${width(calm)}`);
  // Aqui as duas bordas vêm da faixa de 80%: é onde ela cruza a meta.
  const early = dayNumber(rough.eta.early);
  const late = dayNumber(rough.eta.late);
  assert.ok(rough.band(early).low <= 78 && rough.band(early - 1).low > 78);
  assert.ok(rough.band(late).high <= 78 && rough.band(late - 1).high > 78);
  // E o texto fica mais grosso: meses, não dias.
  assert.equal(goalMessages(rough, TODAY).headline, 'No ritmo atual, por volta de fevereiro de 2027');
  assert.match(goalMessages(rough, TODAY).detail, /^Faixa provável: entre janeiro e março de 2027 · /);
});

test('pesagens numa reta perfeita não viram certeza: o piso de dispersão mantém a faixa', () => {
  const p = project(weekly([84, 83.5, 83, 82.5, 82]), { target: 80 });
  assert.equal(p.status, 'toward');
  assert.equal(p.fit.sigma, 0.2);
  assert.ok(days(p.eta.early, p.eta.late) >= 2 * GOAL_MIN_HALF_RANGE_DAYS);
});

test('ritmo que não se distingue de zero: sem data para o cenário lento', () => {
  // Queda pequena com muito ruído: a reta desce, mas a borda lenta da faixa não chega à meta.
  const points = weekly([83.9, 82.6, 84.1, 82.9, 83.8, 82.7, 83.6, 82.8, 83.3]);
  const p = project(points, { target: 82 });
  assert.equal(p.status, 'toward');
  assert.equal(p.eta.late, null);
  const text = goalMessages(p, TODAY);
  assert.match(
    text.detail,
    /^Faixa provável: não antes de .+; as pesagens ainda variam demais para dizer até quando · /,
  );
});

test('peso estável e peso se afastando da meta', () => {
  const flat = project(weekly([83, 83.1, 82.9, 83, 83.1, 82.9, 83]), { target: 78 });
  assert.equal(flat.status, 'flat');
  assert.equal(flat.eta, null);
  assert.equal(typeof flat.band, 'function');
  const flatText = goalMessages(flat, TODAY);
  assert.equal(flatText.headline, 'Peso estável nas últimas 6 semanas');
  assert.equal(flatText.detail, 'Nesse ritmo, a meta não tem data prevista.');

  const away = project(weekly([82, 82.4, 82.5, 82.9, 83.3, 83.5]), { target: 78 });
  assert.equal(away.status, 'away');
  assert.equal(away.eta, null);
  assert.equal(away.progress, 0);
  const awayText = goalMessages(away, TODAY);
  assert.equal(awayText.headline, 'O peso está se afastando da meta');
  assert.equal(awayText.detail, '+0,3 kg por semana nas últimas 5 semanas.');

  // Meta de ganhar peso: subir é ir a caminho, descer é se afastar.
  assert.equal(project(weekly([82, 82.4, 82.5, 82.9, 83.3, 83.5]), { target: 86 }).status, 'toward');
  assert.equal(project(weekly([70, 69.6, 69.5, 69.1, 68.7, 68.5]), { target: 74 }).status, 'away');
});

test('ritmo lento demais: mais de um ano', () => {
  const slow = project(weekly([83, 82.95, 82.85, 82.8, 82.7, 82.65, 82.55, 82.5, 82.4]), { target: 70 });
  assert.equal(slow.status, 'far');
  assert.equal(slow.eta, null);
  assert.equal(goalMessages(slow, TODAY).headline, 'No ritmo atual, levaria mais de um ano');
  assert.ok(12.4 / Math.abs(slow.fit.perWeek) > GOAL_HORIZON_DAYS / 7);
});

test('meta atingida, nos dois sentidos', () => {
  const lost = project(falling(), { target: 82.5, startWeight: 86 });
  assert.equal(lost.status, 'reached');
  assert.equal(lost.remaining, 0);
  assert.equal(lost.progress, 1);
  assert.equal(lost.eta, null);
  assert.equal(goalMessages(lost, TODAY).headline, 'Meta atingida');
  assert.match(goalMessages(lost, TODAY).detail, /^Você está em 82,\d kg, 0,\d kg além da meta\.$/);

  const gained = project(weekly([68, 68.5, 69, 69.6, 70]), { target: 70, startWeight: 68 });
  assert.equal(gained.status, 'reached');
  assert.equal(goalMessages(gained, TODAY).detail, 'Você está em 70,0 kg.');

  // Passou do ponto de partida para o lado errado: progresso zero, nunca negativo.
  const worse = project(weekly([86, 86.4, 86.9, 87.2]), { target: 80, startWeight: 86 });
  assert.equal(worse.progress, 0);
  assert.equal(worse.remaining, 7.2);

  // Com prazo, a meta atingida não fala mais dele.
  const dated = project(falling(), { target: 82.5, date: addDays(TODAY, 30) });
  assert.equal(dated.deadline.status, 'reached');
  assert.deepEqual(goalMessages(dated, TODAY).notes, []);
});

test('sem ponto de partida gravado, vale a primeira pesagem do histórico', () => {
  const points = falling();
  const p = project(points, { target: 78 });
  assert.deepEqual(p.start, { weight: points[0].weight, date: points[0].date });
  assert.equal(p.direction, -1);
});

// ---- Prazo --------------------------------------------------------------------------------------

test('prazo: com folga, no ritmo, apertado e fora de alcance', () => {
  const points = falling();
  const free = project(points, { target: 78 });
  const goalBy = (date) => project(points, { target: 78, date });

  const ahead = goalBy(addDays(free.eta.late, 10));
  assert.equal(ahead.deadline.status, 'ahead');
  assert.match(
    goalMessages(ahead, TODAY).notes[0].text,
    /^Dentro do prazo de \d\d\/\d\d(?:\/\d{4})?, mesmo no cenário mais lento\.$/,
  );
  assert.equal(goalMessages(ahead, TODAY).notes[0].tone, 'good');

  const onTrack = goalBy(addDays(free.eta.date, 2));
  assert.equal(onTrack.deadline.status, 'on-track');
  assert.match(
    goalMessages(onTrack, TODAY).notes[0].text,
    /^No ritmo para chegar antes de \d\d\/\d\d(?:\/\d{4})?, mas o cenário mais lento passa do prazo\.$/,
  );

  const tight = goalBy(addDays(free.eta.date, -3));
  assert.equal(tight.deadline.status, 'tight');
  assert.match(
    goalMessages(tight, TODAY).notes[0].text,
    /^Prazo de \d\d\/\d\d(?:\/\d{4})? apertado: só no cenário mais rápido\. Seria preciso −0,\d kg por semana \(hoje: −0,5 kg por semana\)\.$/,
  );

  const behind = goalBy(addDays(TODAY, 21));
  assert.equal(behind.deadline.status, 'behind');
  // 4 kg (ou quase) em 3 semanas: o ritmo necessário é a distância dividida pelo tempo.
  assert.ok(Math.abs(behind.deadline.requiredPerWeek - (78 - points.at(-1).weight) / 3) < 1e-9);
  const notes = goalMessages(behind, TODAY).notes;
  assert.match(
    notes[0].text,
    /^No ritmo atual, não chega até \d\d\/\d\d(?:\/\d{4})?\. Seria preciso −1,\d kg por semana/,
  );
  assert.equal(notes[0].tone, 'warn');
  // Mais de 1% do peso por semana: aviso sem sermão, com o número.
  assert.equal(behind.deadline.fast, true);
  assert.equal(notes[1].kind, 'pace');
  assert.match(
    notes[1].text,
    /^Esse ritmo passa de 1% do peso por semana \(0,8 kg\), o que costuma ser difícil de manter\./,
  );
});

test('prazo vencido e prazo com peso estável', () => {
  const past = project(falling(), { target: 78, date: addDays(TODAY, -1) });
  assert.equal(past.deadline.status, 'passed');
  assert.equal(past.deadline.requiredPerWeek, null);
  assert.equal(goalMessages(past, TODAY).notes[0].text, 'O prazo de 19/12 já passou. Vale escolher outra data.');
  // O prazo é hoje e a meta não foi atingida: também passou, mas a frase diz que é hoje.
  const last = project(falling(), { target: 78, date: TODAY });
  assert.equal(last.deadline.status, 'passed');
  assert.equal(goalMessages(last, TODAY).notes[0].text, 'O prazo é hoje, 20/12.');

  const flat = project(weekly([83, 83.1, 82.9, 83, 83.1, 82.9, 83]), { target: 81, date: addDays(TODAY, 70) });
  assert.equal(flat.deadline.status, 'behind');
  assert.equal(flat.deadline.fast, false);
  assert.equal(
    goalMessages(flat, TODAY).notes[0].text,
    'No ritmo atual, não chega até 28/02/2027. Seria preciso −0,2 kg por semana.',
  );
});

test('ritmo atual acima de 1% do peso por semana: aviso discreto', () => {
  const fast = project(weekly([90, 88.9, 88.1, 86.8, 86, 84.9]), { target: 78 });
  assert.equal(fast.status, 'toward');
  assert.ok(fast.fastPace.perWeek < -0.9);
  assert.ok(Math.abs(fast.fastPace.limit - 0.849) < 1e-9);
  const notes = goalMessages(fast, TODAY).notes;
  assert.equal(notes.length, 1);
  assert.equal(
    notes[0].text,
    'O ritmo atual passa de 1% do peso por semana (0,8 kg), o que costuma ser difícil de manter por muito tempo.',
  );
  // Um ritmo comum não gera aviso.
  assert.equal(project(falling(), { target: 78 }).fastPace, null);
});

// ---- Textos -------------------------------------------------------------------------------------

test('describeEta: a precisão do texto acompanha a largura da faixa', () => {
  // Faixa de poucas semanas: parte do mês e datas.
  assert.deepEqual(describeEta({ early: '2027-03-08', date: '2027-03-16', late: '2027-03-27' }, TODAY), {
    when: 'por volta de meados de março de 2027',
    range: 'entre 08/03 e 27/03',
  });
  assert.equal(
    describeEta({ early: '2027-01-25', date: '2027-02-03', late: '2027-02-20' }, TODAY).when,
    'por volta do início de fevereiro de 2027',
  );
  assert.equal(
    describeEta({ early: '2027-01-12', date: '2027-01-25', late: '2027-02-10' }, '2027-01-02').when,
    'por volta do fim de janeiro',
  );
  // Faixa de meses: só os meses.
  assert.deepEqual(describeEta({ early: '2027-02-10', date: '2027-03-20', late: '2027-05-30' }, TODAY), {
    when: 'por volta de março de 2027',
    range: 'entre fevereiro e maio de 2027',
  });
  // No mesmo ano de hoje, sem o ano.
  assert.deepEqual(describeEta({ early: '2027-03-10', date: '2027-04-20', late: '2027-06-30' }, '2027-01-05'), {
    when: 'por volta de abril',
    range: 'entre março e junho',
  });
  // Já chegando: sem data.
  assert.deepEqual(describeEta({ early: TODAY, date: '2026-12-24', late: '2027-01-05' }, TODAY), {
    when: 'nas próximas semanas',
    range: 'até 05/01',
  });
  // Cenário lento sem data.
  assert.deepEqual(describeEta({ early: '2027-02-10', date: '2027-04-20', late: null }, TODAY), {
    when: 'por volta de abril de 2027',
    range: 'não antes de fevereiro de 2027',
  });
});

test('formatPace: sinal tipográfico e nada de "0,0"', () => {
  assert.equal(formatPace(-0.42), '−0,4 kg por semana');
  assert.equal(formatPace(0.36), '+0,4 kg por semana');
  assert.equal(formatPace(-0.03), 'menos de 0,1 kg por semana');
});

// ---- Gráfico ------------------------------------------------------------------------------------

test('goalChart: histórico, reta do ajuste, previsão e faixas até depois da meta', () => {
  const points = falling();
  const p = project(points, { target: 78, date: '2027-02-28' });
  const chart = goalChart(p, points, TODAY);
  const today = dayNumber(TODAY);
  assert.equal(chart.projected, true);
  assert.equal(chart.todayDay, today);
  assert.equal(chart.deadlineDay, dayNumber('2027-02-28'));
  assert.equal(chart.x.from, points[0].day);
  assert.ok(chart.x.to >= dayNumber(p.eta.late) + 14);
  assert.ok(chart.x.to <= today + GOAL_HORIZON_DAYS);

  // Em ordem de dia, com as 9 pesagens.
  const daysOf = chart.rows.map((row) => row.day);
  assert.deepEqual(
    daysOf,
    [...daysOf].sort((a, b) => a - b),
  );
  assert.deepEqual(
    chart.rows.filter((row) => row.weight !== undefined).map((row) => row.weight),
    points.map((point) => point.weight),
  );
  // A reta do ajuste vai da primeira à última pesagem da janela.
  assert.deepEqual(
    chart.rows.filter((row) => row.trend !== undefined).map((row) => row.day),
    [points[0].day, points.at(-1).day],
  );
  // O caminho central começa na última pesagem e termina onde encontra a meta (a data provável).
  const path = chart.rows.filter((row) => row.mid !== undefined);
  assert.equal(path[0].day, points.at(-1).day);
  assert.equal(path.at(-1).day, dayNumber(p.eta.date));
  assert.ok(Math.abs(path.at(-1).mid - 78) < 0.06, String(path.at(-1).mid));
  for (const row of path) assert.ok(row.mid >= 78, JSON.stringify(row));
  // As faixas vão até o fim do eixo, paradas na meta depois que o cenário lento chega.
  const bands = chart.rows.filter((row) => row.outer !== undefined);
  assert.equal(bands[0].day, points.at(-1).day);
  assert.equal(bands.at(-1).day, chart.x.to);
  assert.deepEqual(bands.at(-1).outer, [78, 78]);
  assert.deepEqual(bands.at(-1).inner, [78, 78]);
  for (const row of bands) {
    assert.ok(row.outer[0] <= row.inner[0] && row.inner[0] <= row.inner[1] && row.inner[1] <= row.outer[1]);
    assert.ok(row.outer[0] >= 78, JSON.stringify(row));
    if (row.mid !== undefined) assert.ok(row.inner[0] <= row.mid && row.mid <= row.inner[1], JSON.stringify(row));
  }
  // O eixo de peso cobre as pesagens e a meta, com folga abaixo dela para o rótulo.
  assert.ok(chart.y.domain[0] <= 77.4 && chart.y.domain[1] >= 86.2);
});

test('goalChart: sem previsão, só o histórico e a meta', () => {
  const points = weekly([84, 83.6]);
  const chart = goalChart(project(points, { target: 78 }), points, TODAY);
  assert.equal(chart.projected, false);
  assert.equal(chart.rows.length, 2);
  assert.ok(chart.rows.every((row) => row.mid === undefined && row.trend === undefined));
  assert.equal(chart.deadlineDay, null);
  assert.equal(chart.x.to, dayNumber(TODAY) + 7);
  assert.ok(chart.y.domain[0] <= 78);
});

test('goalChart: peso se afastando mostra a faixa sem chegar à meta', () => {
  const points = weekly([82, 82.4, 82.5, 82.9, 83.3, 83.5]);
  const chart = goalChart(project(points, { target: 78 }), points, TODAY);
  assert.equal(chart.projected, true);
  const last = chart.rows.at(-1);
  assert.ok(last.mid > 83.5);
  assert.equal(chart.x.to, dayNumber(TODAY) + 56);
});
