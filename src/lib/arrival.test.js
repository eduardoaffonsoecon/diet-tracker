import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrivalSide } from './arrival.js';

const at = (view, page = null) => ({ view, page });

test('as abas seguem a ordem da navegação: para a direita entra da direita, e vice-versa', () => {
  assert.equal(arrivalSide(at('input'), at('history')), 'forward');
  assert.equal(arrivalSide(at('history'), at('report')), 'forward');
  assert.equal(arrivalSide(at('report'), at('input')), 'back');
  assert.equal(arrivalSide(at('history'), at('input')), 'back');
});

test('Ajustes fica depois de todas as abas, e cada página dele, mais fundo que o menu', () => {
  assert.equal(arrivalSide(at('report'), at('settings')), 'forward');
  assert.equal(arrivalSide(at('settings'), at('settings', 'metas')), 'forward');
  assert.equal(arrivalSide(at('settings', 'metas'), at('settings')), 'back');
  assert.equal(arrivalSide(at('settings'), at('input')), 'back');
  // Atalho de outra tela direto para uma página, e a volta dele.
  assert.equal(arrivalSide(at('input'), at('settings', 'conta')), 'forward');
  assert.equal(arrivalSide(at('settings', 'conta'), at('input')), 'back');
  // De uma página direto para outra.
  assert.equal(arrivalSide(at('settings', 'conta'), at('settings', 'backup')), 'forward');
});

test('sem mudar de tela, nada entra', () => {
  assert.equal(arrivalSide(at('input'), at('input')), null);
  assert.equal(arrivalSide(at('settings', 'metas'), at('settings', 'metas')), null);
});
