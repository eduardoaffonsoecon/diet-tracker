import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_PRIVATE_ICON,
  DEFAULT_PRIVATE_LABEL,
  DEFAULT_PRIVATE_PREFS,
  PRIVATE_ICONS,
  PRIVATE_LABEL_MAX,
  PRIVATE_PREFS_KEY,
  cleanLabel,
  createPrivatePrefs,
  identityOf,
  mergeIdentity,
  normalizeIcon,
  normalizeLabel,
  normalizePrefs,
  parsePrefs,
} from './private-prefs.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const stored = (storage) => JSON.parse(storage.getItem(PRIVATE_PREFS_KEY));

// Relógio falso: cada chamada avança um minuto a partir das 12:00 de 22/12/2026 (UTC).
function fakeClock(start = '2026-12-22T12:00:00.000Z') {
  let time = Date.parse(start);
  const now = () => {
    const stamp = new Date(time).toISOString();
    time += 60_000;
    return stamp;
  };
  now.set = (iso) => (time = Date.parse(iso));
  return now;
}
const T1 = '2026-12-22T12:00:00.000Z';
const T2 = '2026-12-22T12:01:00.000Z';
const T3 = '2026-12-22T12:02:00.000Z';
const LEGACY_AT = '2000-01-01T00:00:00.000Z';

test('padrão: registro ligado, números à mostra, nome "Privado" e ainda sem nome escolhido', () => {
  const prefs = createPrivatePrefs({ storage: memoryStorage(), events: null });
  assert.deepEqual(prefs.get(), {
    enabled: true,
    hideNumbers: false,
    label: 'Privado',
    icon: 'star',
    named: false,
    labelAt: null, // enquanto vale o padrão, não há escolha nem hora
    iconAt: null,
  });
  assert.equal(DEFAULT_PRIVATE_LABEL, 'Privado');
  assert.equal(PRIVATE_LABEL_MAX, 20);
  assert.ok(PRIVATE_ICONS.includes(DEFAULT_PRIVATE_ICON));
  assert.deepEqual([...PRIVATE_ICONS], ['star', 'heart', 'flame', 'sparkles', 'lock']);
});

test('cada preferência muda sozinha e fica guardada no aparelho', () => {
  const storage = memoryStorage();
  const prefs = createPrivatePrefs({ storage, events: null });
  assert.equal(prefs.set({ hideNumbers: true }).hideNumbers, true);
  assert.deepEqual(prefs.set({ enabled: false }), { ...DEFAULT_PRIVATE_PREFS, enabled: false, hideNumbers: true });
  assert.deepEqual(stored(storage), { ...DEFAULT_PRIVATE_PREFS, enabled: false, hideNumbers: true });
  // Outra instância (o app reaberto) lê o que ficou guardado.
  assert.deepEqual(createPrivatePrefs({ storage, events: null }).get(), stored(storage));
  assert.deepEqual([...storage.data.keys()], [PRIVATE_PREFS_KEY]);
});

test('nome: espaços aparados e reduzidos a um', () => {
  assert.equal(cleanLabel('  Violão  '), 'Violão');
  assert.equal(cleanLabel('Aula   de \t canto'), 'Aula de canto');
  assert.equal(cleanLabel('linha 1\nlinha 2'), 'linha 1 linha 2');
  assert.equal(cleanLabel('\u0000Oi\u0007'), 'Oi');
  assert.equal(cleanLabel('   '), '');
  assert.equal(cleanLabel(''), '');
  assert.equal(normalizeLabel('   '), 'Privado');
  assert.equal(normalizeLabel(''), 'Privado');
  assert.equal(normalizeLabel(' Meu dia '), 'Meu dia');
});

test('nome: no máximo 20 caracteres, sem cortar letra acentuada nem emoji ao meio', () => {
  assert.equal(cleanLabel('a'.repeat(20)), 'a'.repeat(20));
  assert.equal(cleanLabel('a'.repeat(21)), 'a'.repeat(20));
  assert.equal(cleanLabel('ç'.repeat(30)), 'ç'.repeat(20));
  assert.equal(cleanLabel('🌙'.repeat(25)), '🌙'.repeat(20));
  // O corte não deixa um espaço sobrando no fim.
  assert.equal(cleanLabel('dezenove caracteres x resto'), 'dezenove caracteres');
  assert.equal(Array.from(cleanLabel('Um nome bem comprido demais para caber')).length, 20);
});

test('nome: o que não é texto volta para "Privado"', () => {
  for (const bad of [null, undefined, 7, true, {}, ['Violão'], () => 'x']) {
    assert.equal(cleanLabel(bad), '');
    assert.equal(normalizeLabel(bad), 'Privado');
  }
});

test('ícone: só os da lista; o resto volta para o padrão', () => {
  for (const icon of PRIVATE_ICONS) assert.equal(normalizeIcon(icon), icon);
  for (const bad of ['skull', '', 'HEART', null, undefined, 3, {}]) assert.equal(normalizeIcon(bad), 'star');
});

test('dar nome ao registro grava nome e ícone, com a hora da escolha, e não pergunta de novo', () => {
  const storage = memoryStorage();
  const prefs = createPrivatePrefs({ storage, events: null, now: fakeClock() });
  assert.equal(prefs.get().named, false);

  const named = {
    enabled: true,
    hideNumbers: false,
    label: 'Violão',
    icon: 'heart',
    named: true,
    labelAt: T1,
    iconAt: T2,
  };
  assert.deepEqual(prefs.rename('  Violão ', 'heart'), named);
  assert.deepEqual(stored(storage), named);

  // Só o nome: o ícone e a hora dele ficam como estavam.
  assert.equal(prefs.rename('Canto').icon, 'heart');
  assert.deepEqual([prefs.get().label, prefs.get().labelAt, prefs.get().iconAt], ['Canto', T3, T2]);
  // Só o ícone: o nome e a hora dele ficam.
  assert.deepEqual(prefs.setIcon('lock').icon, 'lock');
  assert.deepEqual([prefs.get().label, prefs.get().labelAt], ['Canto', T3]);
  assert.ok(prefs.get().iconAt > T3);
  // Nome vazio volta para "Privado"; ícone desconhecido, para o padrão.
  assert.equal(prefs.rename('   ').label, 'Privado');
  assert.equal(prefs.rename('Canto', 'dragão').icon, 'star');
  // Nome comprido demais é cortado em 20 caracteres.
  assert.equal(prefs.rename('x'.repeat(50)).label, 'x'.repeat(20));
  // As outras preferências não mudam.
  assert.deepEqual([prefs.get().enabled, prefs.get().hideNumbers, prefs.get().named], [true, false, true]);
});

test('a hora de uma escolha é sempre mais nova que a anterior, mesmo com o relógio atrasado', () => {
  const now = fakeClock();
  const prefs = createPrivatePrefs({ storage: memoryStorage(), events: null, now });
  prefs.rename('Violão', 'heart');
  now.set('2020-01-01T00:00:00.000Z');
  prefs.rename('Canto', 'flame');
  assert.equal(prefs.get().labelAt, '2026-12-22T12:00:00.001Z');
  assert.equal(prefs.get().iconAt, '2026-12-22T12:01:00.001Z');
});

test('nome e ícone como escolhas com hora (identityOf)', () => {
  assert.deepEqual(identityOf(DEFAULT_PRIVATE_PREFS), { label: null, icon: null });
  assert.deepEqual(identityOf({ ...DEFAULT_PRIVATE_PREFS, named: true }), { label: null, icon: null });
  assert.deepEqual(identityOf({ ...DEFAULT_PRIVATE_PREFS, label: 'Violão', labelAt: T1 }), {
    label: { value: 'Violão', at: T1 },
    icon: null,
  });
  assert.deepEqual(identityOf({ ...DEFAULT_PRIVATE_PREFS, label: 'Violão', labelAt: T1, icon: 'lock', iconAt: T2 }), {
    label: { value: 'Violão', at: T1 },
    icon: { value: 'lock', at: T2 },
  });
});

test('mergeIdentity: em cada um, vale a escolha mais nova; no empate, a local', () => {
  const mine = { ...DEFAULT_PRIVATE_PREFS, label: 'Canto', labelAt: T2, icon: 'lock', iconAt: T2, named: true };
  const choice = (value, at) => ({ value, at });
  // Mais novas: entram, com a hora de lá.
  assert.deepEqual(mergeIdentity(mine, { label: choice('Violão', T3), icon: choice('heart', T3) }), {
    label: 'Violão',
    labelAt: T3,
    icon: 'heart',
    iconAt: T3,
  });
  // Mais velhas ou com a mesma hora: nada muda.
  assert.deepEqual(mergeIdentity(mine, { label: choice('Violão', T1), icon: choice('heart', T1) }), {});
  assert.deepEqual(mergeIdentity(mine, { label: choice('Violão', T2), icon: choice('heart', T2) }), {});
  // Cada um por si.
  assert.deepEqual(mergeIdentity(mine, { label: choice('Violão', T3), icon: choice('heart', T1) }), {
    label: 'Violão',
    labelAt: T3,
  });
  // Um aparelho que ainda não escolheu adota qualquer escolha, por mais antiga que seja.
  assert.deepEqual(mergeIdentity(DEFAULT_PRIVATE_PREFS, { label: choice('Violão', LEGACY_AT) }), {
    label: 'Violão',
    labelAt: LEGACY_AT,
  });
  // O nome que chega é aparado e limitado como qualquer outro.
  assert.equal(mergeIdentity(mine, { label: choice(`  ${'z'.repeat(40)}  `, T3) }).label, 'z'.repeat(20));
});

test('mergeIdentity: lixo é ignorado', () => {
  const mine = { ...DEFAULT_PRIVATE_PREFS, label: 'Canto', labelAt: T1, named: true };
  for (const garbage of [null, undefined, 7, 'texto', [], {}, { label: 'Violão' }, { label: null, icon: 3 }]) {
    assert.deepEqual(mergeIdentity(mine, garbage), {});
  }
  assert.deepEqual(mergeIdentity(mine, { label: { value: '   ', at: T3 }, icon: { value: 'dragão', at: T3 } }), {});
  assert.deepEqual(mergeIdentity(mine, { label: { value: 'Violão' }, icon: { value: 'heart', at: 'ontem' } }), {});
  assert.deepEqual(mergeIdentity(mine, { label: { value: 42, at: T3 } }), {});
});

test('applyIdentity grava a escolha mais nova e marca a pergunta como respondida', () => {
  const storage = memoryStorage();
  const prefs = createPrivatePrefs({ storage, events: null, now: fakeClock() });
  assert.deepEqual(prefs.applyIdentity({ label: { value: 'Violão', at: T1 }, icon: { value: 'heart', at: T1 } }), {
    label: true,
    icon: true,
  });
  assert.deepEqual(stored(storage), {
    enabled: true,
    hideNumbers: false,
    label: 'Violão',
    icon: 'heart',
    named: true,
    labelAt: T1,
    iconAt: T1,
  });
  // Mais velho ou igual: nada muda; lixo também não.
  assert.deepEqual(prefs.applyIdentity({ label: { value: 'Piano', at: T1 } }), { label: false, icon: false });
  assert.deepEqual(prefs.applyIdentity(null), { label: false, icon: false });
  assert.equal(prefs.get().label, 'Violão');
  // O mesmo nome com uma hora mais nova atualiza a hora, mas não conta como mudança.
  assert.deepEqual(prefs.applyIdentity({ label: { value: 'Violão', at: T3 } }), { label: false, icon: false });
  assert.equal(prefs.get().labelAt, T3);
  // Sem nada a aplicar, a pergunta do primeiro uso continua por fazer.
  const fresh = createPrivatePrefs({ storage: memoryStorage(), events: null });
  fresh.applyIdentity({});
  assert.equal(fresh.get().named, false);
});

test('"agora não" mantém o nome e marca a pergunta como respondida', () => {
  const prefs = createPrivatePrefs({ storage: memoryStorage(), events: null });
  assert.deepEqual(prefs.dismissNaming(), { ...DEFAULT_PRIVATE_PREFS, named: true });
});

test('lixo no armazenamento volta ao padrão, campo a campo', () => {
  assert.deepEqual(parsePrefs(null), DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(parsePrefs(''), DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(parsePrefs('não é JSON'), DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(parsePrefs('[]'), DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(parsePrefs('"off"'), DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(parsePrefs('42'), DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(normalizePrefs(null), DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(parsePrefs('{"enabled":"não","hideNumbers":true}'), { ...DEFAULT_PRIVATE_PREFS, hideNumbers: true });
  assert.deepEqual(parsePrefs('{"enabled":false,"hideNumbers":1,"outro":true}'), {
    ...DEFAULT_PRIVATE_PREFS,
    enabled: false,
  });
  // Nome e ícone guardados com lixo: cada um volta ao padrão sem derrubar o outro.
  // (Sem hora guardada, uma escolha diferente do padrão ganha a hora antiga e fixa.)
  assert.deepEqual(parsePrefs('{"label":123,"icon":"heart","named":true}'), {
    ...DEFAULT_PRIVATE_PREFS,
    icon: 'heart',
    iconAt: LEGACY_AT,
    named: true,
  });
  assert.deepEqual(parsePrefs('{"label":"  Violão  ","icon":["heart"],"named":"sim"}'), {
    ...DEFAULT_PRIVATE_PREFS,
    label: 'Violão',
    labelAt: LEGACY_AT,
  });
  // Horas: válidas viram ISO em UTC; lixo é descartado.
  assert.deepEqual(
    parsePrefs('{"label":"Canto","labelAt":"2026-12-22T09:00:00-03:00","icon":"lock","iconAt":"ontem"}'),
    { ...DEFAULT_PRIVATE_PREFS, label: 'Canto', labelAt: T1, icon: 'lock', iconAt: LEGACY_AT },
  );
  assert.deepEqual(parsePrefs('{"labelAt":7,"iconAt":{}}'), DEFAULT_PRIVATE_PREFS);
  // O padrão escolhido de propósito (com hora) continua sendo uma escolha.
  assert.equal(parsePrefs(`{"label":"Privado","labelAt":"${T2}"}`).labelAt, T2);
  assert.equal(parsePrefs(JSON.stringify({ label: 'y'.repeat(500) })).label, 'y'.repeat(20));
  assert.equal(parsePrefs('{"label":"\\n\\t "}').label, 'Privado');
  assert.equal(parsePrefs('{"label":null}').label, 'Privado');
  assert.equal(parsePrefs('{"label":{"toString":"x"}}').label, 'Privado');
  assert.ok(Object.isFrozen(parsePrefs('{"label":"Canto"}')));
});

test('armazenamento bloqueado: as preferências valem em memória', () => {
  const blocked = {
    getItem: () => {
      throw new Error('bloqueado');
    },
    setItem: () => {
      throw new Error('bloqueado');
    },
  };
  const prefs = createPrivatePrefs({ storage: blocked, events: null, now: fakeClock() });
  assert.deepEqual(prefs.get(), DEFAULT_PRIVATE_PREFS);
  prefs.set({ enabled: false });
  prefs.rename('Canto', 'flame');
  assert.deepEqual(prefs.get(), {
    enabled: false,
    hideNumbers: false,
    label: 'Canto',
    icon: 'flame',
    named: true,
    labelAt: T1,
    iconAt: T2,
  });
});

test('subscribe avisa as telas abertas, inclusive quando outra aba muda', () => {
  const storage = memoryStorage();
  const events = new EventTarget();
  const prefs = createPrivatePrefs({ storage, events });
  let calls = 0;
  const unsubscribe = prefs.subscribe(() => (calls += 1));
  prefs.set({ hideNumbers: true });
  assert.equal(calls, 1);
  prefs.rename('Canto', 'heart');
  assert.equal(calls, 2);

  storage.setItem(PRIVATE_PREFS_KEY, JSON.stringify({ enabled: false, hideNumbers: true, label: 'Piano' }));
  events.dispatchEvent(Object.assign(new Event('storage'), { key: PRIVATE_PREFS_KEY, storageArea: storage }));
  assert.equal(calls, 3);
  assert.deepEqual(prefs.get(), {
    enabled: false,
    hideNumbers: true,
    label: 'Piano',
    icon: 'star',
    named: false,
    labelAt: LEGACY_AT,
    iconAt: null,
  });

  unsubscribe();
  prefs.set({ enabled: true });
  assert.equal(calls, 3);
});
