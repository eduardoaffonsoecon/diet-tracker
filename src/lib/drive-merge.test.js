import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MANIFEST_VERSION,
  buildManifest,
  cleanPhotoRecord,
  countPhotos,
  emptyManifest,
  indexFiles,
  manifestFingerprint,
  mergeManifests,
  mergePrivate,
  parseManifest,
  parsePhotoFileName,
  planSync,
  privateIncoming,
  privateSectionOf,
  remoteIndex,
  uploaded,
} from './drive-merge.js';
import { DEFAULT_PRIVATE_PREFS } from './private-prefs.js';

const T1 = '2026-12-20T10:00:00.000Z';
const T2 = '2026-12-21T10:00:00.000Z';
const T3 = '2026-12-22T10:00:00.000Z';

// Foto deste aparelho, como store.list() devolve.
const mine = (date, pose, updatedAt, extra = {}) => ({
  date,
  pose,
  deleted: false,
  updatedAt,
  bytes: 1000,
  width: 1200,
  height: 1600,
  takenAt: updatedAt,
  ...extra,
});
const myTombstone = (date, pose, at) => ({ date, pose, deleted: true, updatedAt: at, deletedAt: at });

// Arquivo de foto na listagem do Drive.
let serial = 0;
const driveFile = (date, pose, updatedAt, extra = {}) => ({
  id: `f${++serial}`,
  name: `${date}_${pose === 'front' ? 'frente' : 'lado'}.jpg`,
  size: '1000',
  createdTime: updatedAt ?? T1,
  modifiedTime: updatedAt ?? T1,
  appProperties: updatedAt ? { updatedAt, takenAt: updatedAt, width: '1200', height: '1600' } : {},
  ...extra,
});

const index = (...records) => new Map(records.map((record) => [`${record.date}|${record.pose}`, record]));
const listed = (date, pose, updatedAt, extra = {}) => ({ date, pose, updatedAt, bytes: 1000, ...extra });
const tombstone = (date, pose, updatedAt) => ({ date, pose, deleted: true, updatedAt });

const keys = (items) => items.map((item) => `${item.date}|${item.pose}`);

test('nome do arquivo de foto: só os do app são reconhecidos', () => {
  assert.deepEqual(parsePhotoFileName('2026-12-22_frente.jpg'), { date: '2026-12-22', pose: 'front' });
  assert.deepEqual(parsePhotoFileName('2026-12-22_lado.jpg'), { date: '2026-12-22', pose: 'side' });
  for (const bad of [
    'manifest.json',
    '2026-12-22_costas.jpg',
    '2026-02-30_frente.jpg',
    '2026-12-22_frente.png',
    null,
    7,
  ]) {
    assert.equal(parsePhotoFileName(bad), null, String(bad));
  }
});

test('registro do índice: valida, normaliza o carimbo e descarta lixo', () => {
  assert.deepEqual(
    cleanPhotoRecord({ date: '2026-12-22', pose: 'front', updatedAt: '2026-12-22T07:00:00-03:00', bytes: 10.4 }),
    {
      date: '2026-12-22',
      pose: 'front',
      updatedAt: '2026-12-22T10:00:00.000Z',
      bytes: 10,
    },
  );
  assert.deepEqual(cleanPhotoRecord({ date: '2026-12-22', pose: 'side', deleted: true, updatedAt: T1, bytes: 5 }), {
    date: '2026-12-22',
    pose: 'side',
    deleted: true,
    updatedAt: T1,
  });
  for (const bad of [
    null,
    'x',
    {},
    { date: '2026-12-22', pose: 'back', updatedAt: T1 },
    { date: '2026-12-22', pose: 'front' },
  ]) {
    assert.equal(cleanPhotoRecord(bad), null);
  }
});

test('manifesto: ida e volta, com fotos, lápides e o registro privado', () => {
  const photos = index(listed('2026-12-22', 'front', T3), tombstone('2026-12-20', 'side', T2));
  const section = {
    days: { '2026-12-21': { on: true, at: T2 } },
    label: { value: 'Treino', at: T1 },
    icon: { value: 'flame', at: T1 },
  };
  const built = buildManifest(photos, section, new Date(T3));
  assert.deepEqual(
    { app: built.app, kind: built.kind, version: built.version, writtenAt: built.writtenAt },
    { app: 'diet-tracker', kind: 'drive-backup', version: MANIFEST_VERSION, writtenAt: T3 },
  );
  assert.deepEqual(keys(built.photos), ['2026-12-20|side', '2026-12-22|front']);

  const parsed = parseManifest(JSON.stringify(built));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.damaged, false);
  assert.deepEqual([...parsed.manifest.photos.values()], built.photos);
  assert.deepEqual(privateSectionOf(parsed.manifest.privateLog), section);
  // Gravar de novo o que foi lido dá a mesma impressão: nada a regravar.
  assert.equal(
    manifestFingerprint(parsed.manifest.photos, privateSectionOf(parsed.manifest.privateLog)),
    manifestFingerprint(photos, section),
  );
  assert.equal(countPhotos(parsed.manifest.photos), 1);
});

test('carimbo absurdo é ignorado: não apaga a foto daqui nem vence as mudanças seguintes', () => {
  const absurd = '+275760-09-12T00:00:00.000Z';
  assert.equal(cleanPhotoRecord({ date: '2026-12-22', pose: 'front', deleted: true, updatedAt: absurd }), null);
  assert.notEqual(cleanPhotoRecord({ date: '2026-12-22', pose: 'front', deleted: true, updatedAt: T3 }), null);
});

test('manifesto ausente ou ilegível vale como vazio, e nunca manda apagar nada daqui', () => {
  const missing = parseManifest(null);
  assert.deepEqual({ ok: missing.ok, damaged: missing.damaged }, { ok: true, damaged: false });
  assert.equal(missing.manifest.photos.size, 0);

  for (const garbage of [
    '',
    '{',
    '[]',
    '"texto"',
    '{"app":"outro","kind":"drive-backup","version":1}',
    '{"app":"diet-tracker","kind":"drive-backup","version":"1"}',
  ]) {
    const parsed = parseManifest(garbage);
    assert.deepEqual({ ok: parsed.ok, damaged: parsed.damaged }, { ok: true, damaged: true }, garbage);
    const plan = planSync({
      localPhotos: [mine('2026-12-22', 'front', T3), myTombstone('2026-12-20', 'side', T1)],
      manifestPhotos: parsed.manifest.photos,
      files: indexFiles([]),
    });
    assert.deepEqual(plan.localDeletes, []);
    assert.deepEqual(plan.downloads, []);
    assert.deepEqual(keys(plan.uploads), ['2026-12-22|front']);
  }

  // Itens estragados dentro de um manifesto válido são ignorados; os bons ficam.
  const partial = parseManifest(
    JSON.stringify({
      app: 'diet-tracker',
      kind: 'drive-backup',
      version: 1,
      photos: [listed('2026-12-22', 'front', T3), { date: 'ontem' }, null, listed('2026-12-22', 'front', T1)],
      privateLog: 'lixo',
    }),
  );
  assert.equal(partial.damaged, true);
  assert.deepEqual(
    [...partial.manifest.photos.values()].map((record) => record.updatedAt),
    [T3],
  );
  assert.deepEqual(partial.manifest.privateLog.records, {});
});

test('manifesto de um formato mais novo: para e diz a versão', () => {
  const parsed = parseManifest(
    JSON.stringify({ app: 'diet-tracker', kind: 'drive-backup', version: MANIFEST_VERSION + 1, photos: [] }),
  );
  assert.deepEqual(parsed, { ok: false, reason: 'newer', version: MANIFEST_VERSION + 1 });
});

test('dois manifestos (dois aparelhos criaram ao mesmo tempo) viram um, registro a registro', () => {
  const a = parseManifest(
    JSON.stringify(
      buildManifest(index(listed('2026-12-22', 'front', T1), listed('2026-12-21', 'side', T2)), {
        days: { '2026-12-20': { on: true, at: T1 } },
        label: { value: 'A', at: T1 },
      }),
    ),
  ).manifest;
  const b = parseManifest(
    JSON.stringify(
      buildManifest(index(tombstone('2026-12-22', 'front', T3), listed('2026-12-21', 'side', T1)), {
        days: { '2026-12-20': { on: false, at: T2 }, '2026-12-19': { on: true, at: T1 } },
        label: { value: 'B', at: T2 },
        icon: { value: 'heart', at: T1 },
      }),
    ),
  ).manifest;
  for (const merged of [mergeManifests(a, b), mergeManifests(b, a)]) {
    assert.deepEqual(merged.photos.get('2026-12-22|front'), tombstone('2026-12-22', 'front', T3));
    assert.equal(merged.photos.get('2026-12-21|side').updatedAt, T2);
    assert.deepEqual(privateSectionOf(merged.privateLog), {
      days: { '2026-12-20': { on: false, at: T2 }, '2026-12-19': { on: true, at: T1 } },
      label: { value: 'B', at: T2 },
      icon: { value: 'heart', at: T1 },
    });
  }
  assert.deepEqual(mergeManifests(emptyManifest(), a).photos, a.photos);
});

test('listagem do Drive: manifestos, a melhor versão de cada foto, repetidos e desconhecidos', () => {
  const old = driveFile('2026-12-22', 'front', T1);
  const fresh = driveFile('2026-12-22', 'front', T3);
  const unstamped = driveFile('2026-12-22', 'front', null, { modifiedTime: T3 });
  const side = driveFile('2026-12-22', 'side', T2);
  const manifests = [
    { id: 'm2', name: 'manifest.json', createdTime: T2 },
    { id: 'm1', name: 'manifest.json', createdTime: T1 },
  ];
  const files = indexFiles([
    old,
    unstamped,
    fresh,
    side,
    ...manifests,
    { id: 'x', name: 'notas.txt' },
    { name: 'sem-id.jpg' },
    null,
  ]);
  assert.deepEqual(
    files.manifests.map((file) => file.id),
    ['m1', 'm2'],
  );
  assert.equal(files.photos.get('2026-12-22|front').id, fresh.id);
  assert.deepEqual(files.extras.map((file) => file.id).sort(), [old.id, unstamped.id].sort());
  assert.deepEqual(
    files.other.map((file) => file.id),
    ['x'],
  );
  assert.deepEqual(
    { ...files.photos.get('2026-12-22|side') },
    {
      date: '2026-12-22',
      pose: 'side',
      id: side.id,
      name: '2026-12-22_lado.jpg',
      bytes: 1000,
      updatedAt: T2,
      takenAt: T2,
      width: 1200,
      height: 1600,
      modifiedTime: T2,
    },
  );
  assert.deepEqual(indexFiles(null), { manifests: [], photos: new Map(), extras: [], other: [] });
});

test('aparelho novo: baixa tudo o que o Drive tem, as mais recentes primeiro, e não envia nada', () => {
  const files = indexFiles([
    driveFile('2026-12-20', 'front', T1),
    driveFile('2026-12-22', 'side', T3),
    driveFile('2026-12-21', 'front', T2),
  ]);
  const manifestPhotos = index(
    listed('2026-12-20', 'front', T1),
    listed('2026-12-21', 'front', T2),
    listed('2026-12-22', 'side', T3),
    tombstone('2026-12-19', 'front', T1),
  );
  const plan = planSync({ localPhotos: [], manifestPhotos, files });
  assert.deepEqual(keys(plan.downloads), ['2026-12-22|side', '2026-12-21|front', '2026-12-20|front']);
  assert.deepEqual(plan.downloads[0], {
    date: '2026-12-22',
    pose: 'side',
    updatedAt: T3,
    fileId: files.photos.get('2026-12-22|side').id,
    takenAt: T3,
    bytes: 1000,
  });
  assert.deepEqual([plan.uploads, plan.localDeletes, plan.remoteDeletes, plan.missing], [[], [], [], 0]);
  // A lápide de uma foto que este aparelho nunca teve fica só no manifesto.
  assert.equal(plan.photos.size, 4);
  assert.equal(countPhotos(plan.photos), 3);
});

test('os dois lados mudaram: cada foto segue o carimbo mais novo; no empate, nada se move', () => {
  const remoteNewer = driveFile('2026-12-20', 'front', T3);
  const remoteOlder = driveFile('2026-12-21', 'front', T1);
  const same = driveFile('2026-12-22', 'front', T2);
  const onlyThere = driveFile('2026-12-19', 'side', T1);
  const plan = planSync({
    localPhotos: [
      mine('2026-12-20', 'front', T2),
      mine('2026-12-21', 'front', T2),
      mine('2026-12-22', 'front', T2),
      mine('2026-12-18', 'side', T1),
    ],
    manifestPhotos: index(
      listed('2026-12-20', 'front', T3),
      listed('2026-12-21', 'front', T1),
      listed('2026-12-22', 'front', T2),
      listed('2026-12-19', 'side', T1),
    ),
    files: indexFiles([remoteNewer, remoteOlder, same, onlyThere]),
  });
  assert.deepEqual(keys(plan.downloads), ['2026-12-20|front', '2026-12-19|side']);
  assert.deepEqual(
    plan.uploads.map((item) => [`${item.date}|${item.pose}`, item.fileId]),
    [
      ['2026-12-18|side', null],
      ['2026-12-21|front', remoteOlder.id], // por cima do arquivo antigo
    ],
  );
  assert.deepEqual([plan.localDeletes, plan.remoteDeletes], [[], []]);
  // Antes dos envios, o manifesto diz o que o Drive tem de verdade: a versão antiga, e nada da foto nova.
  assert.equal(plan.photos.get('2026-12-21|front').updatedAt, T1);
  assert.equal(plan.photos.has('2026-12-18|side'), false);
  uploaded(plan.photos, plan.uploads[1].record);
  assert.equal(plan.photos.get('2026-12-21|front').updatedAt, T2);

  // Rodar de novo com os dois lados iguais não pede nada.
  const again = planSync({
    localPhotos: [mine('2026-12-22', 'front', T2)],
    manifestPhotos: index(listed('2026-12-22', 'front', T2)),
    files: indexFiles([same]),
  });
  assert.deepEqual([again.downloads, again.uploads, again.localDeletes, again.remoteDeletes], [[], [], [], []]);
});

test('exclusão contra uma foto refeita: vence a mudança mais nova, dos dois lados', () => {
  // Excluída em outro aparelho (T2) e refeita aqui depois (T3): a foto daqui fica e sobe.
  const retake = planSync({
    localPhotos: [mine('2026-12-22', 'front', T3)],
    manifestPhotos: index(tombstone('2026-12-22', 'front', T2)),
    files: indexFiles([]),
  });
  assert.deepEqual(retake.localDeletes, []);
  assert.deepEqual(keys(retake.uploads), ['2026-12-22|front']);
  assert.deepEqual(retake.photos.get('2026-12-22|front'), tombstone('2026-12-22', 'front', T2));

  // Excluída em outro aparelho (T3) depois da foto daqui (T2): sai daqui também.
  const stale = driveFile('2026-12-22', 'front', T1);
  const deletion = planSync({
    localPhotos: [mine('2026-12-22', 'front', T2)],
    manifestPhotos: index(tombstone('2026-12-22', 'front', T3)),
    files: indexFiles([stale]),
  });
  assert.deepEqual(deletion.localDeletes, [{ date: '2026-12-22', pose: 'front', updatedAt: T3 }]);
  assert.deepEqual(deletion.uploads, []);
  assert.deepEqual(deletion.remoteDeletes, [{ fileId: stale.id, name: '2026-12-22_frente.jpg' }]);

  // Excluída aqui (T3) depois da foto do Drive (T2): a lápide vai para o manifesto e o arquivo sai.
  const there = driveFile('2026-12-22', 'front', T2);
  const mineWins = planSync({
    localPhotos: [myTombstone('2026-12-22', 'front', T3)],
    manifestPhotos: index(listed('2026-12-22', 'front', T2)),
    files: indexFiles([there]),
  });
  assert.deepEqual(mineWins.remoteDeletes, [{ fileId: there.id, name: '2026-12-22_frente.jpg' }]);
  assert.deepEqual(mineWins.photos.get('2026-12-22|front'), tombstone('2026-12-22', 'front', T3));
  assert.deepEqual([mineWins.downloads, mineWins.uploads, mineWins.localDeletes], [[], [], []]);

  // Excluída aqui (T2) e refeita em outro aparelho depois (T3): a foto volta.
  const back = driveFile('2026-12-22', 'front', T3);
  const theirsWins = planSync({
    localPhotos: [myTombstone('2026-12-22', 'front', T2)],
    manifestPhotos: index(listed('2026-12-22', 'front', T3)),
    files: indexFiles([back]),
  });
  assert.deepEqual(keys(theirsWins.downloads), ['2026-12-22|front']);
  assert.deepEqual([theirsWins.remoteDeletes, theirsWins.localDeletes], [[], []]);

  // Uma foto daqui só sai com uma lápide MAIS NOVA: no empate fica.
  const tie = planSync({
    localPhotos: [mine('2026-12-22', 'front', T2)],
    manifestPhotos: index(tombstone('2026-12-22', 'front', T2)),
    files: indexFiles([]),
  });
  assert.deepEqual(tie.localDeletes, []);
});

test('rodada interrompida: o que já subiu não sobe de novo, e o que falta continua na conta', () => {
  // A rodada anterior enviou duas fotos e parou antes de gravar o manifesto.
  const sent = driveFile('2026-12-20', 'front', T1);
  const alsoSent = driveFile('2026-12-21', 'front', T2);
  const local = [mine('2026-12-20', 'front', T1), mine('2026-12-21', 'front', T2), mine('2026-12-22', 'front', T3)];
  const plan = planSync({ localPhotos: local, manifestPhotos: new Map(), files: indexFiles([sent, alsoSent]) });
  assert.deepEqual(keys(plan.uploads), ['2026-12-22|front']);
  assert.deepEqual(plan.downloads, []);
  // As duas que já estão lá entram no manifesto mesmo sem ele ter sido gravado antes.
  assert.deepEqual([...plan.photos.keys()].sort(), ['2026-12-20|front', '2026-12-21|front']);

  // Outro aparelho, novo, vê as duas fotos mesmo sem manifesto e as baixa.
  const other = planSync({ localPhotos: [], manifestPhotos: new Map(), files: indexFiles([sent, alsoSent]) });
  assert.deepEqual(keys(other.downloads), ['2026-12-21|front', '2026-12-20|front']);

  // O manifesto lista uma foto cujo arquivo não está no Drive: quem a tem envia de novo; quem não
  // tem não consegue baixar (e não apaga nada por isso).
  const ghost = index(listed('2026-12-22', 'front', T3));
  const owner = planSync({
    localPhotos: [mine('2026-12-22', 'front', T3)],
    manifestPhotos: ghost,
    files: indexFiles([]),
  });
  assert.deepEqual(keys(owner.uploads), ['2026-12-22|front']);
  const stranger = planSync({ localPhotos: [], manifestPhotos: ghost, files: indexFiles([]) });
  assert.deepEqual([stranger.downloads, stranger.localDeletes, stranger.missing], [[], [], 1]);
});

test('relógio errado: a conta só compara os carimbos das mudanças, nunca a hora de agora', () => {
  // Um aparelho com o relógio um ano adiantado gravou uma foto "no futuro". Ela vence a daqui
  // (carimbo maior), e uma mudança nova aqui recebe do acervo um carimbo depois dela (localStamp),
  // então volta a vencer. O plano não consulta relógio nenhum.
  const future = '2027-12-22T10:00:00.000Z';
  const file = driveFile('2026-12-22', 'front', future);
  const behind = planSync({
    localPhotos: [mine('2026-12-22', 'front', T3)],
    manifestPhotos: index(listed('2026-12-22', 'front', future)),
    files: indexFiles([file]),
  });
  assert.deepEqual(keys(behind.downloads), ['2026-12-22|front']);
  const retaken = planSync({
    localPhotos: [mine('2026-12-22', 'front', '2027-12-22T10:00:00.001Z')],
    manifestPhotos: index(listed('2026-12-22', 'front', future)),
    files: indexFiles([file]),
  });
  assert.deepEqual(keys(retaken.uploads), ['2026-12-22|front']);
  assert.equal(retaken.uploads[0].fileId, file.id);

  // Carimbos com fuso diferente são o mesmo instante.
  const same = planSync({
    localPhotos: [mine('2026-12-22', 'front', T3)],
    manifestPhotos: new Map(),
    files: indexFiles([driveFile('2026-12-22', 'front', '2026-12-22T07:00:00-03:00')]),
  });
  assert.deepEqual([same.uploads, same.downloads], [[], []]);
});

test('arquivos repetidos e sem carimbo: sobra só um, e o do manifesto vale', () => {
  const kept = driveFile('2026-12-22', 'front', T3);
  const copy = driveFile('2026-12-22', 'front', T2);
  const plan = planSync({
    localPhotos: [mine('2026-12-22', 'front', T3)],
    manifestPhotos: index(listed('2026-12-22', 'front', T3)),
    files: indexFiles([copy, kept]),
  });
  assert.deepEqual(plan.remoteDeletes, [{ fileId: copy.id, name: copy.name }]);
  assert.deepEqual([plan.uploads, plan.downloads], [[], []]);

  // Arquivo sem propriedades: vale o carimbo que o manifesto dá a ele.
  const bare = driveFile('2026-12-21', 'side', null);
  const remote = remoteIndex(index(listed('2026-12-21', 'side', T2, { width: 900 })), indexFiles([bare]).photos);
  assert.deepEqual(remote.get('2026-12-21|side'), {
    date: '2026-12-21',
    pose: 'side',
    updatedAt: T2,
    bytes: 1000,
    width: 900,
    fileId: bare.id,
  });
});

test('registro privado: junta por dia e por escolha, e diz para que lado há novidade', () => {
  const prefs = { ...DEFAULT_PRIVATE_PREFS, label: 'Daqui', labelAt: T2 };
  const records = { '2026-12-20': { on: true, at: T1 }, '2026-12-21': { on: true, at: T3 } };
  const remote = parseManifest(
    JSON.stringify(
      buildManifest([], {
        days: { '2026-12-21': { on: false, at: T2 }, '2026-12-19': { on: true, at: T1 } },
        label: { value: 'De lá', at: T1 },
        icon: { value: 'heart', at: T1 },
      }),
    ),
  ).manifest.privateLog;

  const merged = mergePrivate(records, prefs, remote);
  assert.deepEqual(merged.section, {
    days: {
      '2026-12-20': { on: true, at: T1 },
      '2026-12-21': { on: true, at: T3 },
      '2026-12-19': { on: true, at: T1 },
    },
    label: { value: 'Daqui', at: T2 },
    icon: { value: 'heart', at: T1 },
  });
  assert.deepEqual([merged.incoming, merged.outgoing], [true, true]);
  assert.deepEqual(privateIncoming(remote).days, remote.records);

  // Iguais dos dois lados: nada entra, nada sai.
  const settled = parseManifest(JSON.stringify(buildManifest([], merged.section))).manifest.privateLog;
  const after = mergePrivate(merged.section.days, { ...prefs, icon: 'heart', iconAt: T1 }, settled);
  assert.deepEqual([after.incoming, after.outgoing], [false, false]);

  // Nada em lugar nenhum: sem seção.
  const none = mergePrivate({}, DEFAULT_PRIVATE_PREFS);
  assert.deepEqual(none, { section: null, incoming: false, outgoing: false });

  // Só aqui: sai, não entra.
  const outgoing = mergePrivate(records, DEFAULT_PRIVATE_PREFS);
  assert.deepEqual([outgoing.incoming, outgoing.outgoing], [false, true]);
});
