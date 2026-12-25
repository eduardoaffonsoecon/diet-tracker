import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commonFoods, noteThemes, themesOf } from './note-themes.js';

test('themesOf acha os temas sem depender de acento nem de maiúsculas', () => {
  assert.deepEqual(themesOf('Muita FOME à noite, fiquei ansioso'), ['hunger', 'stress']);
  assert.deepEqual(themesOf('Aniversário da minha mãe, comi bolo e tomei cerveja'), ['sweets', 'events', 'alcohol']);
  assert.deepEqual(themesOf('dormi mal e pulei o café'), ['tired', 'skipped']);
  assert.deepEqual(themesOf('Dia normal'), []);
  assert.deepEqual(themesOf(''), []);
  assert.deepEqual(themesOf(undefined), []);
});

test('themesOf não confunde palavras parecidas', () => {
  assert.deepEqual(themesOf('comi amendoim adorei'), []); // "dor" dentro de "adorei"
  assert.deepEqual(themesOf('sono de 8 horas, com abdominal'), ['tired']);
  assert.deepEqual(themesOf('arroz doce'), ['sweets']);
  assert.deepEqual(themesOf('adocei o café'), []);
});

test('themesOf entende a negação simples', () => {
  for (const note of [
    'sem fome',
    'não senti fome',
    'não tive muita fome',
    'Hoje não estava com fome',
    'zero ansiedade',
  ])
    assert.deepEqual(themesOf(note), [], note);
  // A negação de uma parte não vale para a outra.
  assert.deepEqual(themesOf('não treinei. muita fome'), ['hunger']);
  assert.deepEqual(themesOf('não consegui, sem energia'), ['tired']);
  assert.deepEqual(themesOf('sem fome de manhã, mas com fome à noite'), ['hunger']);
});

test('noteThemes conta anotações, separa as de dias fora da dieta e só mostra o que se repete', () => {
  const note = (date, text, diet) => ({ date, text, diet });
  const notes = [
    note('2026-12-01', 'Ansiedade no fim do dia', false),
    note('2026-12-03', 'ansiosa, mas segurei', true),
    note('2026-12-05', 'Fome fome fome', false),
    note('2026-12-08', 'Estresse no trabalho', false),
    note('2026-12-09', 'fome de madrugada', false),
  ];
  const themes = noteThemes(notes);
  assert.deepEqual(
    themes.map(({ key, count, offDiet }) => [key, count, offDiet]),
    [
      ['stress', 3, 2],
      ['hunger', 2, 2],
    ],
  );
  assert.deepEqual(
    themes[0].examples.map((n) => n.date),
    ['2026-12-08', '2026-12-01'],
  );
  assert.deepEqual(noteThemes([]), []);
});

test('commonFoods junta as descrições parecidas das refeições livres', () => {
  assert.deepEqual(
    commonFoods(['Pizza e refrigerante', 'pizza', 'Hambúrguer + batata', 'pizzas, sorvete', 'hamburguer']),
    [
      { label: 'Pizza', count: 3 },
      { label: 'Hambúrguer', count: 2 },
    ],
  );
  assert.deepEqual(commonFoods([null, '', 'x']), []);
});
