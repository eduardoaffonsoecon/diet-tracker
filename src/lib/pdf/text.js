// Medida e quebra de texto para as páginas do PDF, com as larguras das fontes embutidas
// (font-metrics.js): o resultado é o mesmo no navegador, no celular e nos testes.
import { FONT_CHARS, FONT_METRICS, FONT_WIDTHS } from './font-metrics.js';

const INDEX = new Map([...FONT_CHARS].map((char, i) => [char, i]));

export const glyphIndex = (char) => INDEX.get(char);

// Troca o que as fontes não têm: outros traços e espaços, letras com acentos de fora do português
// (ficam sem o acento) e, no resto (emojis, outros alfabetos), nada.
export function pdfText(value) {
  let result = '';
  for (const char of String(value ?? '').normalize('NFC')) {
    if (INDEX.has(char)) result += char;
    else if (/\s/.test(char)) result += ' ';
    else if (/[‐‑‒―]/.test(char)) result += '-';
    else if (char === '≥') result += '>=';
    else if (char === '→') result += '–';
    else {
      const plain = char.normalize('NFKD').replace(/\p{M}/gu, '');
      if ([...plain].every((c) => INDEX.has(c))) result += plain;
    }
  }
  return result.replace(/ {2,}/g, ' ').trim();
}

// Largura de um texto já limpo (pdfText), em pontos.
export function textWidth(text, size, weight = 500, spacing = 0) {
  const widths = FONT_WIDTHS[weight];
  let total = 0;
  let count = 0;
  for (const char of text) {
    total += widths[INDEX.get(char)] ?? 0;
    count++;
  }
  return (total * size) / 1000 + Math.max(0, count - 1) * spacing;
}

export const capHeight = (size, weight = 500) => (FONT_METRICS[weight].capHeight * size) / 1000;

// Corta o texto com reticências para caber na largura.
export function fitText(value, size, weight, width) {
  const text = pdfText(value);
  if (textWidth(text, size, weight) <= width) return text;
  const chars = [...text];
  while (chars.length && textWidth(`${chars.join('').trimEnd()}…`, size, weight) > width) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

// Quebra em linhas pela largura. Uma palavra maior que a linha é partida; com `maxLines`, o que
// sobra vira reticências na última linha.
export function wrapText(value, size, weight, width, maxLines = Infinity) {
  const lines = [];
  let line = '';
  const fits = (text) => textWidth(text, size, weight) <= width;
  for (let word of pdfText(value).split(' ')) {
    if (fits(line ? `${line} ${word}` : word)) {
      line = line ? `${line} ${word}` : word;
      continue;
    }
    if (line) lines.push(line);
    while (!fits(word)) {
      let cut = [...word];
      while (cut.length > 1 && !fits(cut.join(''))) cut = cut.slice(0, -1);
      lines.push(cut.join(''));
      word = [...word].slice(cut.length).join('');
    }
    line = word;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitText(`${kept[maxLines - 1]} ${lines[maxLines]}…`, size, weight, width);
  return kept;
}
