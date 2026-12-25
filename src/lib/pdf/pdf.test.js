import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FONT_CHARS, FONT_GLYPHS, FONT_WIDTHS } from './font-metrics.js';
import { PAGE_WIDTH, createPage } from './page.js';
import { fitText, pdfText, textWidth, wrapText } from './text.js';
import { writePdf } from './writer.js';

const fonts = Object.fromEntries(
  [500, 700, 800].map((weight) => [weight, readFileSync(new URL(`./fonts/jakarta-${weight}.ttf`, import.meta.url))]),
);

test('as métricas têm um glifo e uma largura por letra, e tudo que o português usa', () => {
  const count = [...FONT_CHARS].length;
  assert.equal(FONT_GLYPHS.length, count);
  assert.equal(new Set(FONT_GLYPHS).size, count);
  for (const weight of [500, 700, 800]) assert.equal(FONT_WIDTHS[weight].length, count);
  for (const char of 'áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇªº“”–…·%+−') assert.ok(FONT_CHARS.includes(char), char);
});

test('pdfText limpa o que a fonte não tem', () => {
  assert.equal(pdfText('Comi pão 🍞 demais\n\nno jantar'), 'Comi pão demais no jantar');
  assert.equal(pdfText('sono ≥ 6 h'), 'sono >= 6 h');
  assert.equal(pdfText('ação'), 'ação'); // acentos separados da letra
  assert.equal(pdfText('Dvořák'), 'Dvorák');
  assert.equal(pdfText('日本'), '');
  assert.equal(pdfText(null), '');
});

test('fitText e wrapText respeitam a largura', () => {
  const long = 'Almoço de domingo na casa da família com sobremesa e refrigerante';
  assert.ok(textWidth(fitText(long, 9, 500, 100), 9, 500) <= 100);
  assert.match(fitText(long, 9, 500, 100), /…$/);
  assert.equal(fitText('curto', 9, 500, 100), 'curto');
  const lines = wrapText(long, 9, 500, 100);
  assert.equal(lines.join(' '), long);
  for (const line of lines) assert.ok(textWidth(line, 9, 500) <= 100);
  const two = wrapText(long, 9, 500, 100, 2);
  assert.equal(two.length, 2);
  assert.match(two[1], /…$/);
  assert.ok(textWidth(two[1], 9, 500) <= 100);
  // Uma palavra maior que a linha é partida, sem perder letras.
  assert.equal(wrapText('a'.repeat(60), 9, 500, 100).join(''), 'a'.repeat(60));
  assert.deepEqual(wrapText('', 9, 500, 100), []);
});

function samplePage() {
  const page = createPage();
  page.rect(40, 40, 100, 50, { fill: '#0a0a0a', radius: 8 });
  page.arc(200, 60, 20, 0, 0.75, { stroke: '#b8892b', width: 4 });
  page.text('Relatório de ação', PAGE_WIDTH - 40, 100, { size: 12, weight: 800, fill: '#0a0a0a', align: 'right' });
  return page;
}

test('writePdf monta um arquivo válido: cada objeto está onde a tabela diz', async () => {
  const bytes = await writePdf({
    pages: [samplePage(), samplePage()],
    fonts,
    title: 'Relatório',
    compress: () => null,
  });
  const text = Buffer.from(bytes).toString('latin1');
  assert.match(text, /^%PDF-1\.7\n/);
  assert.match(text, /%%EOF\n$/);
  const start = Number(/startxref\n(\d+)\n/.exec(text)[1]);
  assert.equal(text.slice(start, start + 4), 'xref');
  const rows = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(rows.length, Number(/\/Size (\d+)/.exec(text)[1]) - 1);
  rows.forEach((offset, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, offset), `objeto ${i + 1}`));
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/Lang \(pt-BR\)/);
  // Só entram as fontes usadas.
  assert.match(text, /\/F800 \d+ 0 R/);
  assert.doesNotMatch(text, /\/F500/);
  // O texto vai como glifos, com o mapa de volta para as letras.
  const glyphs = [...'ação'].map((c) => FONT_GLYPHS[[...FONT_CHARS].indexOf(c)].toString(16).padStart(4, '0')).join('');
  assert.ok(text.includes(`${glyphs}> Tj`));
});

test('writePdf comprime quando o aparelho sabe', async () => {
  const pages = [samplePage()];
  const packed = await writePdf({ pages, fonts, title: 'x' });
  const plain = await writePdf({ pages, fonts, title: 'x', compress: () => null });
  assert.ok(packed.length < plain.length);
  assert.match(Buffer.from(packed).toString('latin1'), /\/FlateDecode/);
});
