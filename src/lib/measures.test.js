import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBackup, planImport, sameEntry, createBackup } from './backup.js';
import { normalizeEntry } from './entries.js';
import { openBackupFile, writeFullBackup } from './full-backup.js';
import {
  MEASURES,
  MEASURE_KEYS,
  MEASURE_TIPS,
  formatMeasure,
  formatMeasureChange,
  hasMeasureInput,
  hasMeasures,
  inputsToMeasures,
  lastMeasuresBefore,
  measureAxis,
  measureError,
  measureHistory,
  measureRecords,
  measuresError,
  measuresProblem,
  measuresToInputs,
  normalizeMeasures,
  sanitizeMeasureInput,
} from './measures.js';
import { createMemoryBackend, createPhotoStore } from './photos.js';
import { describeWeightGoal } from './weight-goal.js';
import { dayNumber } from './weight.js';
import { bytesSource, concatBytes } from './zip.js';

const entry = (date, fields = {}) => ({ id: date, date, diet: true, updatedAt: `${date}T22:00:00.000Z`, ...fields });

test('as cinco medidas, cada uma com onde passar a fita', () => {
  assert.deepEqual(MEASURE_KEYS, ['waist', 'hip', 'chest', 'arm', 'thigh']);
  assert.deepEqual(
    MEASURES.map((measure) => measure.label),
    ['Cintura', 'Quadril', 'Peito', 'Braço', 'Coxa'],
  );
  for (const measure of MEASURES) assert.ok(measure.where.length > 20 && measure.where.endsWith('.'), measure.key);
  assert.equal(MEASURE_TIPS.length, 3);
});

test('normalizeMeasures: só medidas conhecidas e válidas, na ordem da tela, com uma casa decimal', () => {
  assert.deepEqual(normalizeMeasures({ thigh: 58, waist: 84.46, hip: 101 }), { waist: 84.5, hip: 101, thigh: 58 });
  assert.deepEqual(Object.keys(normalizeMeasures({ thigh: 58, waist: 84.5 })), ['waist', 'thigh']);
  // Texto, fora da faixa, null e chave desconhecida ficam de fora.
  assert.deepEqual(normalizeMeasures({ waist: '84', hip: 5, chest: 301, arm: null, neck: 40, thigh: 58 }), {
    thigh: 58,
  });
  for (const raw of [undefined, null, 'x', 84, [84], {}, { waist: 'x' }, { neck: 40 }]) {
    assert.equal(normalizeMeasures(raw), null);
  }
  assert.equal(hasMeasures({ measures: { waist: 84 } }), true);
  assert.equal(hasMeasures({ measures: {} }), false);
  assert.equal(hasMeasures({}), false);
  assert.equal(hasMeasures(undefined), false);
});

test('registro: as medidas viajam com ele e dados antigos ou quebrados não derrubam nada', () => {
  // Registro antigo, sem o campo: continua igual.
  const old = entry('2026-01-10', { weight: 82.4 });
  assert.deepEqual(normalizeEntry(old), old);
  assert.equal('measures' in normalizeEntry(old), false);

  assert.deepEqual(normalizeEntry(entry('2026-01-11', { measures: { hip: 101, waist: 84.5 } })).measures, {
    waist: 84.5,
    hip: 101,
  });
  // Campo com tipo errado (de outro aparelho ou de um backup editado): some, o registro fica.
  for (const measures of ['84', 84, [84], {}, { waist: 'x' }, null]) {
    const normalized = normalizeEntry(entry('2026-01-12', { measures }));
    assert.equal(normalized.date, '2026-01-12');
    assert.equal('measures' in normalized && normalized.measures !== null, false);
  }
});

test('formatos: uma casa decimal, vírgula e sinal tipográfico', () => {
  assert.equal(formatMeasure(84), '84,0');
  assert.equal(formatMeasure(101.5), '101,5');
  assert.equal(formatMeasureChange(-1.5), '−1,5');
  assert.equal(formatMeasureChange(0.5), '+0,5');
  assert.equal(formatMeasureChange(0.04), '0,0');
  assert.equal(sanitizeMeasureInput('84.56 cm'), '84,5');
});

test('campos do formulário: ida e volta, só o que foi preenchido e é válido', () => {
  assert.deepEqual(measuresToInputs(undefined), { waist: '', hip: '', chest: '', arm: '', thigh: '' });
  assert.deepEqual(measuresToInputs({ waist: 84.5, hip: 101 }), {
    waist: '84,5',
    hip: '101',
    chest: '',
    arm: '',
    thigh: '',
  });
  assert.deepEqual(inputsToMeasures({ waist: '84,5', hip: '101', chest: '', arm: ' ', thigh: '58.2' }), {
    waist: 84.5,
    hip: 101,
    thigh: 58.2,
  });
  assert.equal(inputsToMeasures({ waist: '', hip: '' }), undefined);
  assert.equal(inputsToMeasures(undefined), undefined);
  assert.equal(inputsToMeasures({ waist: '5' }), undefined); // fora da faixa não é gravado
  assert.equal(hasMeasureInput({ waist: '', arm: '3' }), true);
  assert.equal(hasMeasureInput({ waist: '', arm: '' }), false);
  assert.equal(hasMeasureInput(undefined), false);

  assert.equal(measureError(''), null);
  assert.equal(measureError('84,5'), null);
  assert.equal(measureError('10'), null);
  assert.equal(measureError('300'), null);
  assert.equal(measureError('9,9'), 'Entre 10 e 300 cm');
  assert.equal(measureError('301'), 'Entre 10 e 300 cm');
  assert.equal(measuresError({ waist: '84', hip: '' }), null);
  assert.equal(measuresError({ waist: '84', arm: '3' }), 'Braço: entre 10 e 300 cm.');
});

const HISTORY = [
  entry('2026-11-01', { measures: { waist: 88, hip: 104, arm: 34 } }),
  entry('2026-11-08', { weight: 84 }),
  entry('2026-11-15', { measures: { waist: 86.5, hip: 103.5 } }),
  entry('2026-11-29', { measures: { waist: 85, chest: 99 } }),
];

test('measureRecords: só os dias com medidas, em ordem de data', () => {
  const records = measureRecords([...HISTORY].reverse());
  assert.deepEqual(
    records.map((record) => record.date),
    ['2026-11-01', '2026-11-15', '2026-11-29'],
  );
  assert.equal(records[0].day, dayNumber('2026-11-01'));
  assert.deepEqual(measureRecords([entry('2026-11-08', { weight: 84 })]), []);
});

test('lastMeasuresBefore: a última de cada medida antes da data', () => {
  assert.deepEqual(lastMeasuresBefore(HISTORY, '2026-11-29'), {
    waist: { date: '2026-11-15', value: 86.5 },
    hip: { date: '2026-11-15', value: 103.5 },
    arm: { date: '2026-11-01', value: 34 },
  });
  assert.deepEqual(lastMeasuresBefore(HISTORY, '2026-11-01'), {});
  assert.equal(lastMeasuresBefore(HISTORY, '2026-12-06').waist.value, 85);
});

test('measureHistory: pontos, variação desde o registro anterior e desde o primeiro', () => {
  const history = measureHistory(HISTORY);
  assert.deepEqual(
    history.map((measure) => measure.key),
    ['waist', 'hip', 'chest', 'arm'],
  );
  const [waist, hip, chest] = history;
  assert.equal(waist.label, 'Cintura');
  assert.deepEqual(
    waist.points.map((point) => [point.date, point.value]),
    [
      ['2026-11-01', 88],
      ['2026-11-15', 86.5],
      ['2026-11-29', 85],
    ],
  );
  assert.deepEqual(
    { latest: waist.latest.value, previous: waist.previous.date, first: waist.first.date },
    { latest: 85, previous: '2026-11-15', first: '2026-11-01' },
  );
  assert.deepEqual([waist.sincePrevious, waist.sinceFirst], [-1.5, -3]);
  // Com dois registros, o anterior é o primeiro.
  assert.deepEqual([hip.sincePrevious, hip.sinceFirst], [-0.5, -0.5]);
  // Um registro só: nada para comparar.
  assert.deepEqual([chest.previous, chest.sincePrevious, chest.sinceFirst], [null, null, null]);
  assert.deepEqual(measureHistory([entry('2026-11-08', { weight: 84 })]), []);
  assert.deepEqual(measureHistory([]), []);
});

test('measureAxis: centímetros inteiros com passo redondo', () => {
  assert.deepEqual(measureAxis([{ value: 88 }, { value: 86.5 }, { value: 85 }]), {
    domain: [84, 90],
    ticks: [84, 86, 88, 90],
  });
  assert.deepEqual(measureAxis([{ value: 34 }]).domain, [33, 35]);
});

// ---- Backup ---------------------------------------------------------------------------------

const file = (entries, extra = {}) => JSON.stringify({ app: 'diet-tracker', version: 1, entries, ...extra });

test('backup: as medidas vão e voltam com o registro', () => {
  const entries = [entry('2026-11-01', { weight: 84, measures: { waist: 88, hip: 104 } }), entry('2026-11-02')];
  const backup = createBackup(entries, {}, new Date('2026-12-01T10:00:00.000Z'), {}, null);
  assert.deepEqual(backup.entries[0].measures, { waist: 88, hip: 104 });

  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.backup.entries[0].measures, { waist: 88, hip: 104 });
  assert.equal('measures' in parsed.backup.entries[1], false);

  // Importar no mesmo aparelho: nada muda. Com outra cintura: o registro é substituído.
  assert.equal(planImport(parsed.backup.entries, entries).writes.length, 0);
  const changed = [entry('2026-11-01', { weight: 84, measures: { waist: 87, hip: 104 } }), entry('2026-11-02')];
  const plan = planImport(parsed.backup.entries, changed);
  assert.deepEqual(
    plan.replaced.map((e) => [e.date, e.measures.waist]),
    [['2026-11-01', 88]],
  );
  assert.equal(sameEntry(entries[0], changed[0]), false);
});

test('backup antigo, sem medidas e sem meta, continua valendo', () => {
  const old = parseBackup(file([entry('2026-01-10', { weight: 82.4, note: 'ok' })], { settings: { stepGoal: 9000 } }));
  assert.equal(old.ok, true);
  assert.deepEqual(old.backup.entries[0], entry('2026-01-10', { weight: 82.4, note: 'ok' }));
  assert.deepEqual(old.backup.settings, { stepGoal: 9000 });
});

test('backup: medidas inválidas recusam o arquivo, com o motivo', () => {
  const errorOf = (measures) => {
    const result = parseBackup(file([entry('2026-11-01', { measures })]));
    assert.equal(result.ok, false);
    return result.error;
  };
  assert.equal(
    errorOf('88'),
    'Registro 1 inválido: campo "measures" deve ser um objeto com as medidas em centímetros.',
  );
  assert.equal(
    errorOf([88]),
    'Registro 1 inválido: campo "measures" deve ser um objeto com as medidas em centímetros.',
  );
  assert.equal(errorOf({ waist: '88' }), 'Registro 1 inválido: medida "waist" deve ser um número de 10 a 300.');
  assert.equal(errorOf({ waist: 88, hip: 900 }), 'Registro 1 inválido: medida "hip" deve ser um número de 10 a 300.');
  assert.match(errorOf({ 'a.b': 88 }), /nome de campo inválido/);
  // null (ou ausente) é "sem medidas"; uma medida de uma versão mais nova do app passa se for número.
  assert.equal(measuresProblem(null), null);
  assert.equal(measuresProblem(undefined), null);
  assert.equal(measuresProblem({ waist: 88, neck: 40, hip: null }), null);
  assert.equal(parseBackup(file([entry('2026-11-01', { measures: null })])).ok, true);
});

test('backup: a meta de peso vai nos ajustes e só volta quando o arquivo tem uma', () => {
  const goal = { target: 78, date: '2027-03-01', startWeight: 86.2, startDate: '2026-11-01' };
  const withGoal = createBackup([], { weightGoal: goal }, new Date('2026-12-01T10:00:00.000Z'), {}, null);
  assert.deepEqual(withGoal.settings.weightGoal, goal);
  assert.deepEqual(parseBackup(JSON.stringify(withGoal)).backup.settings.weightGoal, goal);

  const withoutGoal = createBackup([], {}, new Date('2026-12-01T10:00:00.000Z'), {}, null);
  assert.equal(withoutGoal.settings.weightGoal.target, null);
  assert.equal('weightGoal' in parseBackup(JSON.stringify(withoutGoal)).backup.settings, false);
  // Meta quebrada no arquivo: fica de fora, sem recusar o resto.
  const broken = parseBackup(file([], { settings: { stepGoal: 9000, weightGoal: { target: 'muito' } } }));
  assert.deepEqual(broken.backup.settings, { stepGoal: 9000 });
});

test('backup completo (.zip): as medidas e a meta de peso vão dentro do backup.json e voltam iguais', async () => {
  const goal = { target: 78, date: '2027-03-01', startWeight: 86.2, startDate: '2026-11-01' };
  const entries = [
    entry('2026-11-01', { weight: 86.2, measures: { waist: 88, hip: 104, chest: 99.5, arm: 34, thigh: 58 } }),
    entry('2026-11-08', { weight: 85.6 }),
  ];
  const now = new Date('2026-12-01T10:00:00.000Z');
  const photoStore = createPhotoStore({ backend: createMemoryBackend(), now: () => now, storage: null });
  const parts = [];
  await writeFullBackup({
    backup: createBackup(entries, { weightGoal: goal }, now, {}, null),
    photoStore,
    sink: { write: async (bytes) => void parts.push(bytes.slice()) },
    now,
  });

  const opened = await openBackupFile(bytesSource(concatBytes(parts)));
  assert.equal(opened.kind, 'full');
  assert.deepEqual(opened.backup.entries[0].measures, { waist: 88, hip: 104, chest: 99.5, arm: 34, thigh: 58 });
  assert.equal('measures' in opened.backup.entries[1], false);
  assert.deepEqual(opened.backup.settings.weightGoal, goal);
  // A prévia da importação descreve a meta do arquivo junto das outras.
  assert.equal(describeWeightGoal(opened.backup.settings.weightGoal), 'meta de peso de 78,0 kg até 01/03/2027');
  assert.equal(describeWeightGoal({ ...goal, date: null }), 'meta de peso de 78,0 kg');
  // Restaurar no mesmo aparelho não muda nenhum registro.
  assert.equal(planImport(opened.backup.entries, entries).writes.length, 0);
});
