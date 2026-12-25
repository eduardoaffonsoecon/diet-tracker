import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextPhotoDate, photoPlan, photoReminderDate } from './photo-schedule.js';

const SUNDAY = 0;

test('nextPhotoDate: duas semanas depois, no dia da pesagem', () => {
  assert.equal(nextPhotoDate('2026-12-27', SUNDAY), '2027-01-10'); // domingo a domingo
  // Fora do dia da pesagem, o domingo mais perto de 14 dias à frente.
  assert.equal(nextPhotoDate('2026-12-25', SUNDAY), '2027-01-10'); // sexta: 16 dias
  assert.equal(nextPhotoDate('2026-12-24', SUNDAY), '2027-01-10'); // quinta: 17 dias
  assert.equal(nextPhotoDate('2026-12-23', SUNDAY), '2027-01-03'); // quarta: 11 dias
  assert.equal(nextPhotoDate('2026-12-21', SUNDAY), '2027-01-03'); // segunda: 13 dias
  assert.equal(nextPhotoDate('2026-12-23', 3), '2027-01-06'); // pesagem na quarta
});

test('photoPlan: pede na primeira vez e depois de duas semanas; no meio, diz quando', () => {
  assert.deepEqual(photoPlan([], '2026-12-25', SUNDAY), { due: true, next: null });
  const dates = ['2026-12-27', '2026-12-13'];
  assert.deepEqual(photoPlan(dates, '2026-12-30', SUNDAY), { due: false, next: '2027-01-10' });
  assert.deepEqual(photoPlan(dates, '2027-01-09', SUNDAY), { due: false, next: '2027-01-10' });
  assert.deepEqual(photoPlan(dates, '2027-01-10', SUNDAY), { due: true, next: '2027-01-10' });
  // Passou do dia: continua pedindo até ter a foto.
  assert.equal(photoPlan(dates, '2027-01-14', SUNDAY).due, true);
  // Um dia do passado: as fotos que vieram logo depois já valem por ele.
  assert.deepEqual(photoPlan(dates, '2026-12-20', SUNDAY), { due: false, next: '2026-12-27' });
  assert.deepEqual(photoPlan(dates, '2026-12-12', SUNDAY), { due: false, next: '2026-12-13' });
  assert.equal(photoPlan(dates, '2026-11-20', SUNDAY).due, true);
});

test('photoReminderDate: o próximo dia de fotos; sem nenhuma foto, o dia da pesagem', () => {
  assert.equal(photoReminderDate([], '2026-12-25', SUNDAY), '2026-12-27');
  assert.equal(photoReminderDate([], '2026-12-27', SUNDAY), '2026-12-27');
  assert.equal(photoReminderDate(['2026-12-27', '2026-12-13'], '2026-12-28', SUNDAY), '2027-01-10');
});
