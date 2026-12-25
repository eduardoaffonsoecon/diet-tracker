import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AUTH_ERROR_CODES } from './drive-auth.js';
import {
  connectFailureText,
  describeDriveStatus,
  describeErase,
  describeRemote,
  driveCovers,
  eraseFailureText,
  formatAgo,
} from './drive-status.js';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();
const status = (patch) => ({
  available: true,
  connected: true,
  state: 'synced',
  step: null,
  progress: null,
  error: null,
  busy: null,
  lastSyncAt: null,
  remote: null,
  ...patch,
});
const text = (patch) => describeDriveStatus(status(patch), NOW).text;

test('há quanto tempo foi a última sincronização', () => {
  assert.equal(formatAgo(ago(20_000), NOW), 'agora');
  assert.equal(formatAgo(ago(2 * 60_000 + 5000), NOW), 'há 2 min');
  assert.equal(formatAgo(ago(59 * 60_000), NOW), 'há 59 min');
  assert.equal(formatAgo(ago(3 * 3_600_000), NOW), 'há 3 h');
  assert.equal(formatAgo(ago(30 * 3_600_000), NOW), 'ontem');
  assert.equal(formatAgo(ago(5 * 24 * 3_600_000), NOW), 'há 5 dias');
  // Relógio que andou para trás: nunca "no futuro".
  assert.equal(formatAgo(ago(-60_000), NOW), 'agora');
  for (const bad of [null, undefined, '', 'ontem', 42]) assert.equal(formatAgo(bad, NOW), null);
});

test('a situação do backup em palavras simples', () => {
  assert.equal(text({ state: 'synced', lastSyncAt: ago(2 * 60_000) }), 'Tudo salvo no Drive · há 2 min');
  assert.equal(text({ state: 'synced' }), 'Tudo salvo no Drive');
  assert.equal(text({ state: 'syncing', step: 'check' }), 'Sincronizando…');
  assert.equal(text({ state: 'syncing', step: 'upload', progress: { done: 2, total: 12 } }), 'Enviando 3 de 12 fotos');
  assert.equal(text({ state: 'syncing', step: 'download', progress: { done: 0, total: 1 } }), 'Baixando 1 de 1 foto');
  assert.equal(
    text({ state: 'syncing', step: 'download', progress: { done: 11, total: 12 } }),
    'Baixando 12 de 12 fotos',
  );
  assert.equal(text({ state: 'pending' }), 'Mudanças esperando para enviar');
  assert.equal(text({ state: 'offline' }), 'Sem conexão: tento de novo depois');
  assert.deepEqual(describeDriveStatus(status({ state: 'needs_auth' }), NOW), {
    tone: 'warn',
    text: 'Toque para reconectar',
    action: 'reconnect',
  });
  assert.equal(text({ busy: 'connecting', state: 'off' }), 'Conectando…');
  assert.equal(text({ busy: 'disconnecting' }), 'Desconectando…');
  assert.equal(text({ busy: 'erasing' }), 'Apagando a cópia do Drive…');
  assert.equal(text({ busy: 'erasing', progress: { done: 0, total: 3 } }), 'Apagando 1 de 3 arquivos do Drive');
});

test('cada erro tem a sua frase, e o Drive cheio é dito com todas as letras', () => {
  const seen = new Set();
  for (const error of [
    'quota',
    'newer_format',
    'unavailable',
    'misconfigured',
    'api_disabled',
    'device_full',
    'photo_unreadable',
    'server',
    'unknown',
  ]) {
    const described = describeDriveStatus(status({ state: 'error', error }), NOW);
    assert.equal(described.tone, 'error');
    assert.ok(described.text.length > 20, error);
    seen.add(described.text);
  }
  assert.equal(seen.size, 9);
  assert.match(text({ state: 'error', error: 'quota' }), /Google Drive está cheio/);
  assert.match(text({ state: 'error', error: 'newer_format' }), /versão mais nova do app/);
  assert.match(text({ state: 'error', error: 'unavailable' }), /Google Play services/);
  assert.equal(text({ state: 'error', error: 'inventado' }), text({ state: 'error', error: 'unknown' }));
});

test('o que está no Drive e o que "apagar a cópia" apaga', () => {
  assert.equal(describeRemote(null), null);
  assert.equal(describeRemote({ photos: 12, privateLog: true }), '12 fotos e o registro privado');
  assert.equal(describeRemote({ photos: 1, privateLog: false }), '1 foto');
  assert.equal(describeRemote({ photos: 0, privateLog: true }), 'o registro privado');
  assert.equal(describeRemote({ photos: 0, privateLog: false }), 'nada ainda');
  assert.equal(describeErase({ photos: 12, privateLog: true }), '12 fotos de progresso e o registro privado');
  assert.equal(describeErase({ photos: 1, privateLog: false }), '1 foto de progresso');
  // Sem saber o que há lá, a frase cobre tudo o que o backup guarda.
  assert.match(describeErase(null), /todas as fotos \(de progresso e de refeições\) e o registro privado/);
  assert.match(describeErase({ photos: 0, privateLog: false }), /vazia/);
  // Com o diário de refeições na cópia.
  assert.equal(
    describeRemote({ photos: 12, meals: 30, privateLog: true }),
    '12 fotos, 30 refeições e o registro privado',
  );
  assert.equal(describeRemote({ photos: 0, meals: 1, privateLog: false }), '1 refeição');
  assert.equal(describeRemote({ photos: 2, meals: 0, privateLog: true }), '2 fotos e o registro privado');
  assert.equal(describeRemote({ photos: 0, meals: 0, privateLog: false }), 'nada ainda');
  assert.equal(
    describeErase({ photos: 12, meals: 30, privateLog: true }),
    '12 fotos de progresso, 30 fotos de refeições e o registro privado',
  );
  assert.equal(describeErase({ photos: 0, meals: 1, privateLog: false }), '1 foto de refeição');
  assert.equal(describeErase({ photos: 2, meals: 0, privateLog: true }), '2 fotos de progresso e o registro privado');
});

test('todo motivo de falha ao conectar e ao apagar tem uma frase', () => {
  for (const code of AUTH_ERROR_CODES) assert.ok(connectFailureText(code).length > 20, code);
  assert.equal(connectFailureText('inventado'), connectFailureText('error'));
  assert.match(connectFailureText('popup_blocked'), /pop-ups/);
  assert.match(eraseFailureText({ state: 'offline', error: null }), /Sem conexão/);
  assert.match(eraseFailureText({ state: 'needs_auth', error: null }), /reconectar/);
  assert.match(eraseFailureText({ state: 'error', error: 'server' }), /não respondeu/);
  assert.match(eraseFailureText({ state: 'error', error: 'unknown' }), /continua ligado\.$/);
  assert.match(eraseFailureText(), /continua ligado/);
});

test('o backup no Drive só cobre o que fica no aparelho quando está ligado, já sincronizou e está em dia', () => {
  const at = ago(60_000);
  assert.equal(driveCovers(status({ state: 'synced', lastSyncAt: at })), true);
  // Os segundos entre uma mudança e o envio não acendem o lembrete.
  assert.equal(driveCovers(status({ state: 'pending', lastSyncAt: at })), true);
  assert.equal(driveCovers(status({ state: 'syncing', step: 'upload', lastSyncAt: at })), true);
  // Nunca sincronizou, ou o que mudou pode não ter chegado ao Drive.
  assert.equal(driveCovers(status({ state: 'syncing', lastSyncAt: null })), false);
  for (const state of ['offline', 'needs_auth', 'error', 'off']) {
    assert.equal(driveCovers(status({ state, lastSyncAt: at })), false, state);
  }
  assert.equal(driveCovers(status({ connected: false, state: 'off', lastSyncAt: null })), false);
  assert.equal(driveCovers(status({ available: false, state: 'synced', lastSyncAt: at })), false);
  assert.equal(driveCovers(status({ busy: 'erasing', state: 'synced', lastSyncAt: at })), false);
  assert.equal(driveCovers(null), false);
});

test('os textos são frases simples, sem travessão', () => {
  const source = readFileSync(new URL('drive-status.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /[\u2014\u2013]/);
});
