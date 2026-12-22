import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { toISODate } from './dates.js';
import {
  CATCH_UP_DAYS,
  DEFAULT_WEIGH_IN_DAY,
  WEIGH_IN_WEEKDAYS,
  describeNextWeighIn,
  isWeighInDay,
  lastWeighInDate,
  lateWeighIn,
  missedWeighIn,
  nextWeighInDate,
  normalizeWeighInDay,
  weightFieldPlacement,
} from './weighin.js';

// Dezembro de 2026: dia 20 é domingo, 21 segunda … 26 sábado, 27 domingo.
const SUN = '2026-12-20';
const MON = '2026-12-21';
const TUE = '2026-12-22';
const WED = '2026-12-23';
const SAT = '2026-12-26';
const NEXT_SUN = '2026-12-27';

const entry = (date, weight) => ({ id: date, date, diet: true, ...(weight !== undefined && { weight }) });
const byDate = (...entries) => new Map(entries.map((e) => [e.date, e]));

const originalTZ = process.env.TZ;
afterEach(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

test('normalizeWeighInDay aceita só um dia da semana (0 a 6); o resto vale domingo', () => {
  assert.equal(DEFAULT_WEIGH_IN_DAY, 0);
  for (let day = 0; day <= 6; day++) assert.equal(normalizeWeighInDay(day), day);
  for (const invalid of [7, -1, 2.5, '3', null, undefined, NaN, {}]) assert.equal(normalizeWeighInDay(invalid), 0);
});

test('os dias da pesagem seguem Date.getDay() e trazem os textos de cada dia', () => {
  assert.deepEqual(
    WEIGH_IN_WEEKDAYS.map((w) => w.day),
    [0, 1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    WEIGH_IN_WEEKDAYS.map((w) => w.initial),
    ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'],
  );
  assert.equal(WEIGH_IN_WEEKDAYS[0].name, 'domingo');
  assert.equal(WEIGH_IN_WEEKDAYS[0].on, 'no domingo');
  assert.equal(WEIGH_IN_WEEKDAYS[0].every, 'todo domingo');
  assert.equal(WEIGH_IN_WEEKDAYS[1].name, 'segunda-feira');
  assert.equal(WEIGH_IN_WEEKDAYS[1].on, 'na segunda');
  assert.equal(WEIGH_IN_WEEKDAYS[3].every, 'toda quarta');
  assert.equal(WEIGH_IN_WEEKDAYS[6].on, 'no sábado');
});

test('isWeighInDay olha o dia da semana da data local', () => {
  assert.equal(isWeighInDay(SUN, 0), true);
  assert.equal(isWeighInDay(MON, 0), false);
  assert.equal(isWeighInDay(SAT, 0), false);
  assert.equal(isWeighInDay(SAT, 6), true);
  assert.equal(isWeighInDay(WED, 3), true);
  // Ajuste ausente ou inválido: domingo.
  assert.equal(isWeighInDay(SUN, undefined), true);
  assert.equal(isWeighInDay(SUN, 9), true);
  assert.equal(isWeighInDay(MON, 9), false);
});

test('lastWeighInDate e nextWeighInDate atravessam semana, mês e ano', () => {
  assert.equal(lastWeighInDate(SUN, 0), SUN);
  assert.equal(lastWeighInDate(MON, 0), SUN);
  assert.equal(lastWeighInDate(SAT, 0), SUN);
  assert.equal(lastWeighInDate(NEXT_SUN, 0), NEXT_SUN);
  // Pesagem no sábado: no domingo e na segunda, a última foi no sábado da semana anterior
  // (a semana do app vai de domingo a sábado; a da pesagem começa no dia da pesagem).
  assert.equal(lastWeighInDate(NEXT_SUN, 6), SAT);
  assert.equal(lastWeighInDate('2026-12-28', 6), SAT);
  assert.equal(lastWeighInDate(SAT, 6), SAT);
  assert.equal(lastWeighInDate('2026-12-25', 6), '2026-12-19');
  // Virada de mês e de ano.
  assert.equal(lastWeighInDate('2027-01-01', 0), NEXT_SUN);
  assert.equal(lastWeighInDate('2026-03-02', 3), '2026-02-25');

  assert.equal(nextWeighInDate(SUN, 0), SUN);
  assert.equal(nextWeighInDate(SUN, 0, { after: true }), NEXT_SUN);
  assert.equal(nextWeighInDate(MON, 0), NEXT_SUN);
  assert.equal(nextWeighInDate(SAT, 0), NEXT_SUN);
  assert.equal(nextWeighInDate(SAT, 0, { after: true }), NEXT_SUN);
  assert.equal(nextWeighInDate('2026-12-28', 5), '2027-01-01');
  assert.equal(nextWeighInDate('2026-02-27', 1), '2026-03-02');
});

test('missedWeighIn: o lembrete vale nos 2 dias depois de um dia de pesagem sem peso', () => {
  assert.equal(CATCH_UP_DAYS, 2);
  // Pesou no domingo anterior (13), mas não no dia 20.
  const entries = byDate(entry('2026-12-13', 83), entry('2026-12-19'), entry(SUN));
  assert.equal(missedWeighIn(SUN, 0, entries), null); // o próprio dia de pesagem: ainda dá tempo
  assert.equal(missedWeighIn(MON, 0, entries), SUN);
  assert.equal(missedWeighIn(TUE, 0, entries), SUN);
  assert.equal(missedWeighIn(WED, 0, entries), null); // 3 dias depois: fica para a próxima
  assert.equal(missedWeighIn(SAT, 0, entries), null);
  // No domingo seguinte começa outra semana de pesagem.
  assert.equal(missedWeighIn(NEXT_SUN, 0, entries), null);
  assert.equal(missedWeighIn('2026-12-28', 0, entries), NEXT_SUN);
});

test('missedWeighIn: sem lembrete quando já houve pesagem no dia certo ou depois dele', () => {
  const before = entry('2026-12-13', 83);
  // Pesou no domingo.
  assert.equal(missedWeighIn(MON, 0, byDate(before, entry(SUN, 82.6))), null);
  // Não pesou no domingo, mas pesou na segunda: na terça não precisa lembrar.
  const caughtUp = byDate(before, entry(SUN), entry(MON, 82.6));
  assert.equal(missedWeighIn(MON, 0, caughtUp), null); // o dia aberto já tem peso
  assert.equal(missedWeighIn(TUE, 0, caughtUp), null);
  // Um peso gravado inválido (texto, fora da faixa) não conta como pesagem.
  assert.equal(missedWeighIn(MON, 0, byDate(before, entry(SUN, '82'))), SUN);
  assert.equal(missedWeighIn(MON, 0, byDate(before, entry(SUN, 5))), SUN);
  // Dia de pesagem sem nenhum registro também conta como perdido.
  assert.equal(missedWeighIn(MON, 0, byDate(before)), SUN);
});

test('missedWeighIn: quem nunca registrou peso não recebe lembrete', () => {
  assert.equal(missedWeighIn(MON, 0, byDate()), null);
  assert.equal(missedWeighIn(MON, 0, byDate(entry('2026-12-13'), entry(SUN))), null);
  // Um peso só depois do dia perdido não é histórico (e já é a pesagem da semana).
  assert.equal(missedWeighIn(TUE, 0, byDate(entry(SUN), entry(MON, 82))), null);
  // Basta uma pesagem antiga.
  assert.equal(missedWeighIn(MON, 0, byDate(entry('2026-01-04', 90))), SUN);
});

test('missedWeighIn acompanha o dia escolhido e atravessa a semana do calendário', () => {
  const entries = byDate(entry('2026-12-12', 83));
  // Pesagem no sábado: domingo e segunda são os 2 dias de lembrete, embora já seja outra semana.
  assert.equal(missedWeighIn(SAT, 6, entries), null);
  assert.equal(missedWeighIn(NEXT_SUN, 6, entries), SAT);
  assert.equal(missedWeighIn('2026-12-28', 6, entries), SAT);
  assert.equal(missedWeighIn('2026-12-29', 6, entries), null);
  // Pesagem na quarta.
  assert.equal(missedWeighIn(WED, 3, entries), null);
  assert.equal(missedWeighIn('2026-12-24', 3, entries), WED);
  assert.equal(missedWeighIn('2026-12-25', 3, entries), WED);
  assert.equal(missedWeighIn(SAT, 3, entries), null);
  // Virada de ano: pesagem na quinta, 31/12.
  assert.equal(missedWeighIn('2027-01-01', 4, entries), '2026-12-31');
  assert.equal(missedWeighIn('2027-01-02', 4, entries), '2026-12-31');
  assert.equal(missedWeighIn('2027-01-03', 4, entries), null);
});

test('as datas são locais: o fuso do aparelho não muda o dia da pesagem', () => {
  const entries = byDate(entry('2026-12-13', 83));
  for (const zone of ['America/Sao_Paulo', 'UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Europe/Lisbon']) {
    process.env.TZ = zone;
    if (zone === 'Pacific/Kiritimati') assert.equal(new Date(2026, 11, 20).getTimezoneOffset(), -14 * 60);
    if (zone === 'Pacific/Pago_Pago') assert.equal(new Date(2026, 11, 20).getTimezoneOffset(), 11 * 60);
    assert.equal(isWeighInDay(SUN, 0), true, zone);
    assert.equal(isWeighInDay(MON, 0), false, zone);
    assert.equal(lastWeighInDate(TUE, 0), SUN, zone);
    assert.equal(nextWeighInDate(MON, 0), NEXT_SUN, zone);
    assert.equal(missedWeighIn(TUE, 0, entries), SUN, zone);
    assert.equal(missedWeighIn(WED, 0, entries), null, zone);
    // "Hoje" vem do relógio local: domingo às 23:30 ainda é domingo, e 00:10 já é segunda,
    // mesmo onde o UTC já está (ou ainda está) em outro dia.
    assert.equal(isWeighInDay(toISODate(new Date(2026, 11, 20, 23, 30)), 0), true, zone);
    assert.equal(isWeighInDay(toISODate(new Date(2026, 11, 20, 0, 10)), 0), true, zone);
    assert.equal(isWeighInDay(toISODate(new Date(2026, 11, 21, 0, 10)), 0), false, zone);
    assert.equal(missedWeighIn(toISODate(new Date(2026, 11, 21, 0, 10)), 0, entries), SUN, zone);
  }
  // Troca de horário (horário de verão em Lisboa, 29/03/2026, um domingo de 23 horas).
  process.env.TZ = 'Europe/Lisbon';
  assert.equal(isWeighInDay('2026-03-29', 0), true);
  assert.equal(lastWeighInDate('2026-03-31', 0), '2026-03-29');
  assert.equal(nextWeighInDate('2026-03-23', 0), '2026-03-29');
  assert.equal(missedWeighIn('2026-03-30', 0, byDate(entry('2026-03-22', 80))), '2026-03-29');
  assert.equal(missedWeighIn('2026-04-01', 0, byDate(entry('2026-03-22', 80))), null);
});

test('lateWeighIn: um peso até 2 dias depois de um dia de pesagem sem peso vale pela pesagem da semana', () => {
  assert.equal(lateWeighIn(SUN, 0, byDate()), null); // o próprio dia de pesagem não está atrasado
  assert.equal(lateWeighIn(MON, 0, byDate()), SUN);
  assert.equal(lateWeighIn(TUE, 0, byDate()), SUN);
  assert.equal(lateWeighIn(WED, 0, byDate()), null);
  // O peso do próprio dia não muda a resposta: é ele que vale pela pesagem (antes e depois de salvar).
  assert.equal(lateWeighIn(MON, 0, byDate(entry(MON, 82.8))), SUN);
  assert.equal(lateWeighIn(TUE, 0, byDate(entry(TUE, 82.8))), SUN);
  // Já houve pesagem no dia certo, ou na véspera: o peso de hoje é uma pesagem extra.
  assert.equal(lateWeighIn(MON, 0, byDate(entry(SUN, 82.6))), null);
  assert.equal(lateWeighIn(TUE, 0, byDate(entry(MON, 82.8))), null);
  // Não depende do histórico (isso é só para o lembrete).
  assert.equal(missedWeighIn(MON, 0, byDate()), null);
  assert.equal(lateWeighIn('2027-01-02', 4, byDate()), '2026-12-31');
});

test('weightFieldPlacement: destaque na pesagem da semana, no cartão de notas na extra, senão só o link', () => {
  const place = (state) => weightFieldPlacement({ weighInDay: false, hasValue: false, revealed: false, ...state });
  assert.equal(place({ weighInDay: true }), 'featured');
  assert.equal(place({ weighInDay: true, hasValue: true }), 'featured');
  assert.equal(place({}), 'hidden');
  // O dia já tem peso: sempre visível, para poder editar.
  assert.equal(place({ hasValue: true }), 'inline');
  // "Registrar peso hoje" abre o campo no próprio cartão.
  assert.equal(place({ revealed: true }), 'inline');
  // Pesagem atrasada: só o lembrete (ou o link) até a pessoa pedir o campo; depois, o destaque,
  // que continua lá com o peso salvo.
  assert.equal(place({ late: true }), 'hidden');
  assert.equal(place({ late: true, revealed: true }), 'featured');
  assert.equal(place({ late: true, hasValue: true }), 'featured');
  assert.equal(place({ late: true, weighInDay: true }), 'featured');
});

test('describeNextWeighIn: hoje, amanhã, o dia da semana ou "que vem"', () => {
  const label = (today, day, weighed) => describeNextWeighIn(today, day, weighed).label;
  assert.deepEqual(describeNextWeighIn(MON, 0), {
    date: NEXT_SUN,
    days: 6,
    label: 'domingo',
    spoken: 'domingo',
  });
  assert.equal(label(WED, 0), 'domingo');
  assert.deepEqual(describeNextWeighIn(SAT, 0), {
    date: NEXT_SUN,
    days: 1,
    label: 'amanhã, domingo',
    spoken: 'amanhã, domingo',
  });
  // No dia da pesagem: hoje, até pesar; depois, só na semana que vem.
  assert.deepEqual(describeNextWeighIn(SUN, 0), { date: SUN, days: 0, label: 'hoje', spoken: 'hoje, domingo' });
  assert.deepEqual(describeNextWeighIn(SUN, 0, true), {
    date: NEXT_SUN,
    days: 7,
    label: 'domingo que vem',
    spoken: 'domingo que vem',
  });
  // Um peso extra fora do dia de pesagem não muda a próxima.
  assert.equal(label(WED, 0, true), 'domingo');
  assert.equal(label(MON, 3), 'quarta-feira');
  assert.equal(label(TUE, 3), 'amanhã, quarta-feira');
  assert.equal(label(WED, 3, true), 'quarta-feira que vem');
  assert.equal(label(MON, undefined), 'domingo');
});
