import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTH_FAILURE_REASONS, normalizeAuthResult, normalizeLockStatus, normalizePrompt } from './lock.js';

test('normalizeLockStatus: só available === true é disponível', () => {
  assert.deepEqual(normalizeLockStatus({ available: true, reason: 'no_screen_lock' }), {
    available: true,
    reason: null,
  });
  for (const raw of [{ available: 'true' }, { available: 1 }, {}, null, undefined, 'ok']) {
    assert.deepEqual(normalizeLockStatus(raw), { available: false, reason: 'unavailable' });
  }
});

test('normalizeLockStatus: mantém os motivos conhecidos', () => {
  for (const reason of ['no_screen_lock', 'unsupported', 'unavailable']) {
    assert.deepEqual(normalizeLockStatus({ available: false, reason }), { available: false, reason });
  }
  assert.deepEqual(normalizeLockStatus({ available: false, reason: 'outro' }), {
    available: false,
    reason: 'unavailable',
  });
});

test('normalizeAuthResult: só "success" explícito desbloqueia', () => {
  assert.deepEqual(normalizeAuthResult({ result: 'success', reason: 'x' }), { result: 'success', reason: null });
  for (const raw of [null, undefined, {}, { result: true }, { result: 'SUCCESS' }, { success: true }, 'success']) {
    assert.deepEqual(normalizeAuthResult(raw), { result: 'failed', reason: 'error' });
  }
});

test('normalizeAuthResult: cancelado guarda só o motivo "background"', () => {
  assert.deepEqual(normalizeAuthResult({ result: 'cancelled' }), { result: 'cancelled', reason: null });
  assert.deepEqual(normalizeAuthResult({ result: 'cancelled', reason: 'background' }), {
    result: 'cancelled',
    reason: 'background',
  });
  assert.deepEqual(normalizeAuthResult({ result: 'cancelled', reason: 'lockout' }), {
    result: 'cancelled',
    reason: null,
  });
});

test('normalizeAuthResult: falha mantém os motivos conhecidos; o resto vira "error"', () => {
  for (const reason of AUTH_FAILURE_REASONS) {
    assert.deepEqual(normalizeAuthResult({ result: 'failed', reason }), { result: 'failed', reason });
  }
  assert.deepEqual(normalizeAuthResult({ result: 'failed', reason: 'background' }), {
    result: 'failed',
    reason: 'error',
  });
  assert.deepEqual(normalizeAuthResult({ result: 'failed' }), { result: 'failed', reason: 'error' });
});

test('normalizePrompt: só texto curto; o resto fica com os padrões do app Android', () => {
  assert.deepEqual(normalizePrompt({ title: '  Desbloquear  ', subtitle: 'Confirme que é você' }), {
    title: 'Desbloquear',
    subtitle: 'Confirme que é você',
  });
  assert.deepEqual(normalizePrompt({ title: '   ', subtitle: 42 }), { title: undefined, subtitle: undefined });
  assert.deepEqual(normalizePrompt(), { title: undefined, subtitle: undefined });
  assert.equal(normalizePrompt({ title: 'a'.repeat(200) }).title.length, 80);
});
