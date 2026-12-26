import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkAdvice, linkArrivals, linkDoubt, linkRows, momentLabel } from './health-link.js';

const now = new Date(2026, 11, 25, 15, 0);
const at = (hoursAgo) => now.getTime() - hoursAgo * 60 * 60 * 1000;
const got = (hoursAgo, extra) => ({ granted: true, at: at(hoursAgo), samsung: true, failed: false, ...extra });
const none = { granted: true, at: null, samsung: false, failed: false };
const off = { granted: false, at: null, samsung: false, failed: false };
const link = (types = {}, samsungHealth = true) => ({
  samsungHealth,
  types: { steps: got(1), heart: got(2), sleep: got(8), exercise: none, weight: off, ...types },
});
const key = (value, options) => linkAdvice(value, { now, ...options }).key;

test('momentLabel: hoje, ontem e outro dia', () => {
  assert.equal(momentLabel(at(1), now), 'hoje às 14:00');
  assert.equal(momentLabel(at(20), now), 'ontem às 19:00');
  assert.equal(momentLabel(at(24 * 7), now), '18/12 às 15:00');
});

test('linkRows: uma linha por tipo, com a hora do último dado', () => {
  const rows = linkRows(link({ heart: none, sleep: got(40), exercise: off, steps: got(1, { samsung: false }) }), now);
  assert.deepEqual(
    rows.map(({ type, state, text }) => [type, state, text]),
    [
      ['steps', 'ok', 'Hoje às 14:00 · de outro app'],
      ['heart', 'empty', 'Nada nos últimos 30 dias'],
      ['sleep', 'old', '23/12 às 23:00'],
      ['exercise', 'off', 'Não permitido no Áureo'],
    ],
  );
  // O peso só aparece para quem o conectou.
  assert.equal(linkRows(link({ weight: none }), now).at(-1).name, 'Peso');
  assert.equal(linkRows(link({ steps: { ...none, failed: true } }), now)[0].state, 'failed');
});

test('linkAdvice: aponta o primeiro ponto em que o caminho parou', () => {
  assert.equal(key(null), 'unknown');
  assert.equal(key(link({}, false)), 'missing');
  assert.equal(key(link({ heart: off })), 'permission');
  assert.equal(key(link({ steps: { ...none, failed: true } })), 'unknown');
  assert.equal(key(link({ steps: none, heart: none, sleep: none })), 'silent');
  // Passos do próprio celular, sem nada do Samsung Health: o relógio continua sem mandar.
  assert.equal(key(link({ steps: got(1, { samsung: false }), heart: none, sleep: none })), 'silent');
  assert.equal(key(link({ steps: got(50), heart: got(60) })), 'stopped');
  assert.equal(key(link({ heart: none })), 'heart');
  assert.equal(key(link({ heart: got(30) })), 'heart');
  assert.equal(key(link({ steps: got(30) })), 'steps');
  assert.equal(key(link()), 'ok');
});

test('linkAdvice: quem não quis o sono ainda sabe por que os passos pararam', () => {
  assert.equal(key(link({ sleep: off, steps: got(70), heart: got(70) })), 'stopped');
  assert.equal(key(link({ sleep: off, heart: none })), 'heart');
  assert.equal(key(link({ sleep: off })), 'permission');
});

test('linkAdvice: sem sono nem exercício, continua tudo certo', () => {
  assert.equal(key(link({ sleep: none, exercise: none })), 'ok');
  assert.equal(key(link({ sleep: got(200) })), 'ok');
});

test('linkAdvice: depois de o Android parar de perguntar, leva às permissões', () => {
  const value = link({ heart: off, sleep: off });
  assert.equal(linkAdvice(value, { now }).title, 'Falta permitir: batimentos e sono');
  assert.deepEqual(linkAdvice(value, { now }).actions, ['connect']);
  assert.deepEqual(linkAdvice(value, { now, refused: true }).actions, ['aureoPermissions']);
});

test('linkArrivals: o que chegou entre duas conferências', () => {
  assert.equal(linkArrivals(link(), link()), null);
  assert.equal(linkArrivals(null, link()), null);
  assert.equal(linkArrivals(link({ heart: none }), link({ steps: got(0) })), 'passos e batimentos');
});

test('linkDoubt: só oferece a conferência quando algo parece faltar', () => {
  const today = '2026-12-25';
  const steps = { [today]: { count: 900 } };
  assert.equal(linkDoubt({ steps: {}, heart: {}, heartAllowed: false, today }), 'Nada do relógio hoje.');
  assert.equal(linkDoubt({ steps, heart: {}, heartAllowed: false, today }), null);
  assert.equal(linkDoubt({ steps, heart: {}, heartAllowed: true, today }), 'Batimentos ainda não chegaram.');
  assert.equal(linkDoubt({ steps, heart: { '2026-12-24': { avg: 70 } }, heartAllowed: true, today }), null);
});
