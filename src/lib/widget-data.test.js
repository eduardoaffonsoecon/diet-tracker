import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recentDietDays, WIDGET_DAYS_WINDOW } from './widget-data.js';

const TODAY = '2026-12-24';

test('recentDietDays devolve os dias recentes com registro, em ordem, só com a dieta', () => {
  const entries = [
    { date: '2026-12-24', diet: true, weight: 80.5, note: 'anotação' },
    { date: '2026-12-22', diet: false, cheatMeal: true },
    { date: '2026-12-23', diet: true },
  ];
  const days = recentDietDays(entries, TODAY);
  assert.deepEqual(days, { '2026-12-22': false, '2026-12-23': true, '2026-12-24': true });
  assert.deepEqual(Object.keys(days), ['2026-12-22', '2026-12-23', '2026-12-24']);
  // Só a data e um booleano saem daqui: nada do resto do registro.
  assert.ok(Object.values(days).every((value) => typeof value === 'boolean'));
});

test('recentDietDays fica na janela de 14 dias e ignora dias futuros', () => {
  assert.equal(WIDGET_DAYS_WINDOW, 14);
  const entries = [
    { date: '2026-12-10', diet: true }, // 15º dia: fora
    { date: '2026-12-11', diet: true }, // o mais antigo da janela
    { date: '2026-12-25', diet: true }, // amanhã
  ];
  assert.deepEqual(recentDietDays(entries, TODAY), { '2026-12-11': true });
  assert.deepEqual(recentDietDays(entries, TODAY, 1), {});
});

test('recentDietDays trata dieta sem valor como não cumprida e registros estranhos como ausentes', () => {
  const entries = [
    { date: '2026-12-24' },
    { date: '2026-12-23', diet: 'sim' },
    { date: 'ontem', diet: true },
    { diet: true },
    null,
  ];
  assert.deepEqual(recentDietDays(entries, TODAY), { '2026-12-23': false, '2026-12-24': false });
});

test('recentDietDays: com dois registros no mesmo dia, vale o último', () => {
  const entries = [
    { id: '2026-12-24-1', date: '2026-12-24', diet: false },
    { id: '2026-12-24-2', date: '2026-12-24', diet: true },
  ];
  assert.deepEqual(recentDietDays(entries, TODAY), { '2026-12-24': true });
});

test('recentDietDays devolve vazio com dados inválidos', () => {
  assert.deepEqual(recentDietDays(null, TODAY), {});
  assert.deepEqual(recentDietDays([{ date: TODAY, diet: true }], 'hoje'), {});
});
