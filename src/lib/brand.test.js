import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  APP_NAME,
  MARK_ACCENT,
  MARK_BACKGROUND,
  MARK_GRADIENT,
  MARK_OFFSET_Y,
  MARK_STROKES,
  strokePath,
} from './brand.js';
import { BACKUP_APP } from './backup.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('o desenho do app é o mesmo de assets/icon.svg', () => {
  const icon = read('assets/icon.svg');
  for (const stroke of MARK_STROKES) {
    const color = stroke.accent ? MARK_ACCENT : 'url(#gold)';
    assert.ok(icon.includes(`<path d="${strokePath(stroke)}" stroke="${color}" stroke-width="${stroke.width}" />`));
  }
  for (const [offset, color] of MARK_GRADIENT.stops) {
    assert.ok(icon.includes(`<stop offset="${offset}" stop-color="${color}" />`));
  }
  const [x1, y1, x2, y2] = [...MARK_GRADIENT.from, ...MARK_GRADIENT.to];
  assert.ok(icon.includes(`x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`));
  assert.ok(icon.includes(`translate(0 ${MARK_OFFSET_Y})`));
  assert.ok(icon.includes(`fill="${MARK_BACKGROUND}"`));
});

test('o nome novo está no site, no app instalado e no Android; os identificadores não mudaram', () => {
  assert.equal(JSON.parse(read('capacitor.config.json')).appName, APP_NAME);
  assert.ok(read('index.html').includes(`<title>${APP_NAME}</title>`));
  assert.ok(read('vite.config.js').includes(`name: '${APP_NAME}'`));
  const strings = read('android/app/src/main/res/values/strings.xml');
  assert.ok(strings.includes(`<string name="app_name">${APP_NAME}</string>`));

  // Trocar estes faria o Android instalar outro app ao lado e os backups antigos não abririam.
  assert.equal(JSON.parse(read('capacitor.config.json')).appId, 'com.diettracker.app');
  assert.ok(read('android/app/build.gradle').includes('com.diettracker.app'));
  assert.equal(BACKUP_APP, 'diet-tracker');
});

test('o nome antigo não aparece mais em nenhuma tela', () => {
  const files = ['index.html', 'public/privacidade.html', 'android/app/src/main/res/values/strings.xml'];
  for (const file of files) assert.doesNotMatch(read(file), /diet tracker/i, file);
});
