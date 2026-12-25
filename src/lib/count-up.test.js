import assert from 'node:assert/strict';
import test from 'node:test';
import { countFrame } from './count-up.js';

test('countFrame: parte do início, desacelera e termina em null', () => {
  assert.equal(countFrame(0, 4870, 0), 0);
  const middle = countFrame(0, 4870, 0.5);
  assert.ok(middle > 4870 / 2 && middle < 4870, 'na metade do tempo já passou da metade do caminho');
  assert.equal(countFrame(0, 4870, 1), null);
  assert.equal(countFrame(0, 4870, 1.2), null);
});

test('countFrame: nunca passa do destino, na subida e na descida', () => {
  for (let step = 0; step < 100; step += 1) {
    const up = countFrame(10, 90, step / 100);
    assert.ok(up >= 10 && up <= 90);
    const down = countFrame(90, 10, step / 100);
    assert.ok(down >= 10 && down <= 90);
  }
});

test('countFrame: arredonda nas casas pedidas', () => {
  assert.equal(countFrame(0, 100, 0.5), 88);
  assert.equal(countFrame(80, 82.4, 0.5, 1), 82.1);
  assert.ok(Number.isInteger(countFrame(0, 61, 0.37)));
});

test('countFrame: progresso negativo ou inválido', () => {
  assert.equal(countFrame(5, 50, -1), 5);
  assert.equal(countFrame(5, 50, Number.NaN), null);
});
