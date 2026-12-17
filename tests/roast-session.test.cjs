/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test loader for the actual TypeScript modules. */
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { test } = require('node:test');
const assert = require('node:assert/strict');
// Run the actual TypeScript domain functions without adding a test-runner dependency.
require.extensions['.ts'] = (module, filename) => {
    const actualRequire = module.require.bind(module);
    module.require = id => actualRequire(id.startsWith('@/') ? path.join(__dirname, '../src', id.slice(2)) : id);
    module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
};
const { newSession, resetSession, discardRunningRoast, restoreStore, loadStoredRoasts, saveStoredRoasts, asLoringSession, recordPhase, sessionFromReference, startSession, endSession, elapsed, recordReading, submitReading, changeControl, referenceTemperature, chartPoints, parseStore, parseImport } = require('../src/lib/roast-session.ts');
const { createPredictionModel, predictTemperature, PREDICTION_LIMIT_SECONDS } = require('../src/lib/roast-prediction.ts');
const { calculateDTR, calculateRoR, calculatePhaseRatios } = require('../src/lib/roast-math.ts');
const { buildChartRows } = require('../src/lib/roast-chart.ts');
const { useRoastingMath } = require('../src/hooks/useRoastingMath.ts');
const running = () => startSession({ ...newSession(), currentGas: 60 }, 180, 100000);
const ended = () => endSession(recordReading(running(), 60, 120, 160000), 220000);

test('opening a stored unfinished roast resets its clock instead of resuming after browser close', () => {
    const previous = { version: 1, draft: running(), logs: [], ghostId: null };
    const storage = memoryStorage(JSON.stringify(previous));
    const loaded = loadStoredRoasts(storage, 'roasts');
    assert.equal(loaded.store.draft.status, 'ready');
    assert.equal(elapsed(loaded.store.draft, 999999999), 0);
    assert.equal(loaded.store.draft.dataPoints.length, 0);
    assert.match(loaded.notice, /リセット/);
});
test('start and end are idempotent; completed logs do not resume', () => {
    const s = running();
    assert.equal(startSession(s, 200, 200000), s);
    const done = endSession(s, 170000);
    assert.equal(done.duration, 70);
    assert.equal(endSession(done, 200000), done);
    assert.equal(elapsed(done, 999999), 70);
    assert.equal(startSession(done, 200, 999999), done);
});
test('starting without a temperature retains control baselines and nullable event temperature', () => {
    const s = startSession({ ...newSession(), currentGas: 50 }, null, 100000);
    assert.equal(s.dataPoints.length, 0);
    assert.equal(s.events[0].temperature, null);
    assert.equal(chartPoints(s)[0].gas, 50);
    assert.equal(chartPoints(s)[0].temperature, undefined);
});
test('backdated measurement retains measurement time and actual confirmation time', () => {
    const s = recordReading(running(), 30, 100, 145000);
    assert.equal(s.dataPoints[1].timestamp, 30);
    assert.equal(s.dataPoints[1].recordedAt, 145000);
});
test('control changes record their actual time without fabricating temperature', () => {
    const s = changeControl(running(), 'gas', 40, 130000);
    assert.deepEqual(s.controls.at(-1), { id: s.controls.at(-1).id, timestamp: 30, control: 'gas', from: 60, value: 40 });
    assert.equal(s.dataPoints.length, 1);
    assert.equal(chartPoints(s).at(-1).temperature, undefined);
    assert.equal(chartPoints(s).at(-1).gas, 40);
});
test('backdated measurements use control values at their measurement time', () => {
    const s = changeControl(running(), 'gas', 30, 140000);
    const next = recordReading(s, 30, 100, 150000);
    assert.equal(next.dataPoints.at(-1).gas, 60);
});
test('same-second correction replaces one measurement and recomputes RoR', () => {
    let s = recordReading(running(), 60, 120, 160000);
    s = recordReading(s, 30, 100, 170000);
    s = recordReading(s, 30, 110, 170000);
    assert.deepEqual(s.dataPoints.map(p => p.timestamp), [0, 30, 60]);
    assert.equal(s.dataPoints[1].temperature, 110);
    assert.equal(s.dataPoints[2].ror, -60);
});
test('rejects non-finite, out-of-range, fractional and future measurements', () => {
    const s = running();
    for (const [time, temp] of [[0, NaN], [0, Infinity], [0, -1], [0, 501], [1.5, 100], [-1, 100], [61, 100]]) assert.equal(recordReading(s, time, temp, 160000), s);
});
test('controls respect machine limits and cannot change ended sessions', () => {
    const s = running();
    for (const v of [-1, 101, NaN]) assert.equal(changeControl(s, 'gas', v), s);
    assert.equal(changeControl(s, 'damper', 50), s);
    const done = ended();
    assert.equal(changeControl(done, 'gas', 1), done);
});
test('ghost interpolates only within measured range', () => {
    const points = [{ timestamp: 30, temperature: 100 }, { timestamp: 60, temperature: 130 }];
    assert.equal(referenceTemperature(points, 45), 115);
    assert.equal(referenceTemperature(points, 30), 100);
    assert.equal(referenceTemperature(points, 0), null);
    assert.equal(referenceTemperature(points, 61), null);
});
test('JSON export/import preserves events, controls, machine, notes and measurements', () => {
    const s = { ...ended(), notes: '甘みがある', machine: { name: 'Loring Smart Roaster', probe: '豆層', gasMax: 100, gasUnit: '%' } };
    const [restored] = parseImport(JSON.stringify({ version: 1, logs: [s] }));
    assert.deepEqual(restored, s);
});
test('invalid imports do not partially succeed', () => {
    const s = ended();
    for (const root of [{ version: 2, logs: [s] }, { version: 1, logs: [running()] }, { version: 1, logs: [s, {}] }, { version: 1, logs: [{ ...s, duration: 10 }] }, { version: 1, logs: [{ ...s, dataPoints: [{ ...s.dataPoints[0], isInterpolated: true }] }] }]) assert.throws(() => parseImport(JSON.stringify(root)));
    assert.throws(() => parseImport('{broken'));
    assert.throws(() => parseImport(' '.repeat(5 * 1024 * 1024 + 1)));
});
test('malformed temperatures and duplicate timestamps are rejected on import', () => {
    const s = ended();
    for (const dataPoints of [[{ ...s.dataPoints[0], temperature: '180' }], [s.dataPoints[0], s.dataPoints[0]]]) assert.throws(() => parseImport(JSON.stringify({ version: 1, logs: [{ ...s, dataPoints }] })));
});


test('reference clone uses initial controls even when the first temperature is recorded later', () => {
    let s = startSession({ ...newSession(), beanId: 'inventory-id', beanName: 'テスト豆', beanWeight: '200', currentGas: 60 }, null, 100000);
    s = changeControl(s, 'gas', 30, 130000);
    s = recordReading(s, 60, 120, 160000);
    const clone = sessionFromReference(endSession(s, 220000));
    assert.equal(clone.currentGas, 60);
    assert.equal(clone.currentDamper, undefined);
    assert.equal(clone.beanName, 'テスト豆');
    assert.equal(clone.beanWeight, '200');
    assert.equal(clone.beanId, null);
    assert.equal(clone.status, 'ready');
    assert.equal(clone.dataPoints.length, 0);
    assert.notEqual(clone.id, s.id);
});


test('Loring sessions record only burner percentages, with no exhaust data', () => {
    let s = running();
    s = changeControl(s, 'gas', 75, 120000);
    s = recordReading(s, 30, 120, 130000);
    assert.deepEqual(s.machine, { name: 'Loring Smart Roaster', probe: '', gasMax: 100, gasUnit: '%' });
    assert.equal(s.currentDamper, undefined);
    assert.ok(s.controls.every(c => c.control === 'gas'));
    assert.ok(s.dataPoints.every(p => !Object.hasOwn(p, 'damper')));
    assert.equal(s.dataPoints.at(-1).gas, 75);
});

test('yellow defaults to 170C and first crack to 203C on rising crossings', () => {
    let s = startSession(newSession(), 100, 100000);
    s = recordReading(s, 60, 160, 160000);
    s = recordReading(s, 120, 180, 220000);
    const yellow = s.events.find(e => e.name === 'Yellow');
    assert.equal(yellow.timestamp, 90);
    assert.equal(yellow.temperature, 170);
    assert.equal(yellow.source, 'temperature');
    s = recordReading(s, 180, 200, 280000);
    s = recordReading(s, 240, 206, 340000);
    const crack = s.events.find(e => e.name === '1st Crack');
    assert.equal(crack.timestamp, 210);
    assert.equal(crack.temperature, 203);
    assert.equal(crack.source, 'temperature');
    const done = endSession(s, 400000);
    assert.deepEqual(parseImport(JSON.stringify({ version: 1, logs: [done] }))[0], done);
});

test('hot charge and downward crossings do not trigger automatic phases', () => {
    let s = startSession(newSession(), 220, 100000);
    assert.equal(s.events.length, 1);
    s = recordReading(s, 30, 190, 130000);
    s = recordReading(s, 60, 150, 160000);
    assert.equal(s.events.length, 1);
    s = recordReading(s, 120, 170, 220000);
    assert.equal(s.events.find(e => e.name === 'Yellow').timestamp, 120);
    assert.ok(!s.events.some(e => e.name === '1st Crack'));
});

test('a sparse reading can add both thresholds, each exactly once', () => {
    let s = startSession(newSession(), 160, 100000);
    s = recordReading(s, 100, 210, 200000);
    assert.equal(s.events.find(e => e.name === 'Yellow').timestamp, 20);
    assert.equal(s.events.find(e => e.name === '1st Crack').timestamp, 86);
    s = recordReading(s, 120, 215, 220000);
    assert.equal(s.events.filter(e => e.name === 'Yellow').length, 1);
    assert.equal(s.events.filter(e => e.name === '1st Crack').length, 1);
});

test('manual phase before threshold is preserved and suppresses automatic defaults', () => {
    let s = startSession(newSession(), 150, 100000);
    s = recordPhase(s, 'Yellow', 130000);
    s = recordPhase(s, '1st Crack', 140000);
    s = recordReading(s, 120, 210, 220000);
    assert.equal(s.events.find(e => e.name === 'Yellow').timestamp, 30);
    assert.equal(s.events.find(e => e.name === '1st Crack').timestamp, 40);
    assert.ok(s.events.filter(e => e.type === 'phase_change').every(e => e.source === 'manual'));
});

test('manual record can replace an automatic phase without duplicates', () => {
    let s = startSession(newSession(), 160, 100000);
    s = recordReading(s, 60, 180, 160000);
    s = recordPhase(s, 'Yellow', 170000);
    s = recordReading(s, 120, 210, 220000);
    assert.equal(s.events.filter(e => e.name === 'Yellow').length, 1);
    assert.equal(s.events.find(e => e.name === 'Yellow').timestamp, 70);
    assert.equal(s.events.find(e => e.name === 'Yellow').source, 'manual');
    assert.equal(recordPhase(s, 'Yellow', 230000), s);
});

test('backdated corrections recompute automatic events and remove unsupported crossings', () => {
    let s = startSession(newSession(), 150, 100000);
    s = recordReading(s, 100, 210, 200000);
    s = recordReading(s, 50, 170, 210000);
    assert.equal(s.events.find(e => e.name === 'Yellow').timestamp, 50);
    assert.equal(s.events.find(e => e.name === '1st Crack').timestamp, 91.25);
    s = recordReading(s, 100, 190, 220000);
    assert.ok(!s.events.some(e => e.name === '1st Crack'));
});

test('legacy archives retain original units and exhaust; only active drafts/references normalize', () => {
    const legacy = { ...ended(), machine: { name: '旧設定', probe: '豆層', gasMax: 2.6, gasUnit: 'kPa' }, currentGas: 1.3, currentDamper: 40,
        dataPoints: ended().dataPoints.map(p => ({ ...p, gas: 1.3, damper: 40 })),
        controls: [{ id: 'old-gas', timestamp: 0, control: 'gas', from: 1.3, value: 1.3 }, { id: 'old-damper', timestamp: 0, control: 'damper', from: 40, value: 40 }] };
    const restored = parseImport(JSON.stringify({ version: 1, logs: [legacy] }))[0];
    assert.equal(restored.currentDamper, 40);
    assert.equal(restored.machine.gasUnit, 'kPa');
    const normalized = asLoringSession(restored);
    assert.equal(normalized.currentGas, 50);
    assert.equal(normalized.currentDamper, undefined);
    assert.equal(normalized.machine.gasUnit, '%');
    assert.equal(normalized.controls.length, 1);
    assert.ok(normalized.dataPoints.every(p => !Object.hasOwn(p, 'damper')));
    assert.equal(sessionFromReference(restored).currentGas, 50);
});


function legacyReadyStore() {
    return { version: 1, draft: { ...newSession(), beanName: 'テスト豆', beanWeight: '6000', machine: { name: '', probe: '', gasMax: 2.6, gasUnit: 'kPa' }, currentGas: 4.7, currentDamper: 0 }, logs: [], ghostId: null };
}
function memoryStorage(raw) {
    const data = new Map([['roasts', raw]]);
    return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('regression: legacy ready draft with gas 4.7 and max 2.6 restores without losing metadata', () => {
    const raw = JSON.stringify(legacyReadyStore());
    assert.throws(() => parseStore(raw));
    const storage = memoryStorage(raw);
    const restored = loadStoredRoasts(storage, 'roasts');
    assert.equal(restored.store.draft.machine.gasUnit, '%');
    assert.equal(restored.store.draft.machine.gasMax, 100);
    assert.equal(restored.store.draft.currentGas, 0);
    assert.equal(restored.store.draft.beanName, 'テスト豆');
    assert.equal(restored.store.draft.beanWeight, '6000');
    assert.match(restored.notice, /再入力/);
    assert.ok([...storage.data].some(([key, value]) => key.startsWith('roasts:before-loring-recovery:') && value === raw));
    const size = storage.data.size;
    const secondReload = loadStoredRoasts(storage, 'roasts');
    assert.equal(secondReload.notice, '');
    assert.equal(storage.data.size, size);
    assert.deepEqual(secondReload.store, restored.store);
});

test('recovery backup failure never overwrites the original', () => {
    const raw = JSON.stringify(legacyReadyStore());
    const storage = memoryStorage(raw);
    storage.setItem = () => { throw new Error('QuotaExceededError'); };
    assert.throws(() => loadStoredRoasts(storage, 'roasts'));
    assert.equal(storage.getItem('roasts'), raw);
});

test('replacement failure retains original and its recovery backup', () => {
    const raw = JSON.stringify(legacyReadyStore());
    const storage = memoryStorage(raw);
    storage.setItem = (key, value) => { if (key === 'roasts') throw new Error('QuotaExceededError'); storage.data.set(key, value); };
    assert.throws(() => loadStoredRoasts(storage, 'roasts'));
    assert.equal(storage.getItem('roasts'), raw);
    assert.equal(storage.data.size, 2);
});

test('recovery does not reinterpret invalid values in recorded logs', () => {
    const store = legacyReadyStore();
    store.draft = { ...store.draft, status: 'running', startedAt: 100000 };
    assert.throws(() => restoreStore(JSON.stringify(store)));
});

test('completed legacy draft displays percent while original archive remains intact', () => {
    const legacy = { ...ended(), machine: { name: '', probe: '', gasMax: 2.6, gasUnit: 'kPa' }, currentGas: 1.3,
        dataPoints: ended().dataPoints.map(p => ({ ...p, gas: 1.3 })),
        controls: [{ id: 'baseline', timestamp: 0, control: 'gas', from: 1.3, value: 1.3 }] };
    const raw = JSON.stringify({ version: 1, draft: legacy, logs: [legacy], ghostId: null });
    const restored = restoreStore(raw).store;
    assert.equal(restored.draft.machine.gasUnit, '%');
    assert.equal(restored.draft.currentGas, 50);
    assert.equal(restored.logs[0].machine.gasUnit, 'kPa');
    assert.equal(restored.logs[0].currentGas, 1.3);
});

test('percent precision is stable after reload and does not create repeated migrations', () => {
    const store = { version: 1, draft: { ...newSession(), currentGas: 44.12345 }, logs: [], ghostId: null };
    const raw = JSON.stringify(store);
    const restored = restoreStore(raw);
    assert.equal(restored.store.draft.currentGas, 44.12345);
    assert.equal(restored.changed, false);
});


const readings = (...entries) => entries.map(([timestamp, temperature]) => ({ timestamp, temperature }));

test('forecast follows measured RoR and reaches the current elapsed second', () => {
    const model = createPredictionModel(readings([0, 100], [60, 112]));
    assert.equal(model.rorPerMinute, 12);
    const forecast = predictTemperature(model, 70, true);
    assert.equal(forecast.estimatedTemperature, 114);
    assert.equal(forecast.estimatedAt, 70);
    assert.equal(forecast.points.length, 11);
    assert.equal(forecast.points[0].predictedTemperature, 112);
    assert.equal(forecast.points.at(-1).timestamp, 70);
});

test('60 second window boundary is interpolated for uneven sample spacing', () => {
    const model = createPredictionModel(readings([0, 100], [45, 109], [90, 118]));
    assert.equal(model.rorPerMinute, 12);
});

test('short-interval noise is smoothed by the full available window', () => {
    const model = createPredictionModel(readings([0, 100], [59, 110], [60, 112]));
    assert.equal(model.rorPerMinute, 12);
});

test('forecast supports declining and zero RoR without non-finite values', () => {
    assert.equal(predictTemperature(createPredictionModel(readings([0, 200], [60, 188])), 70, true).estimatedTemperature, 186);
    assert.equal(predictTemperature(createPredictionModel(readings([0, 100], [60, 100])), 70, true).estimatedTemperature, 100);
});

test('forecast waits for valid measurements and a useful time span', () => {
    assert.equal(createPredictionModel([]), null);
    assert.equal(createPredictionModel(readings([0, 100])), null);
    assert.equal(createPredictionModel(readings([0, 100], [1, 110])), null);
    assert.equal(createPredictionModel(readings([0, 100], [0, 110])), null);
    assert.equal(predictTemperature(null, 70, true).status, 'waiting');
});

test('prediction never feeds on predicted points, invalid numbers or input array mutation', () => {
    const points = [...readings([60, 112], [0, 100]), { timestamp: 100, temperature: 400, isInterpolated: true }, { timestamp: 200, temperature: NaN }];
    const original = structuredClone(points);
    assert.equal(createPredictionModel(points).rorPerMinute, 12);
    assert.deepEqual(points, original);
});

test('long gaps retain a bounded curve instead of growing forever or disappearing', () => {
    const model = createPredictionModel(readings([0, 100], [60, 112]));
    const forecast = predictTemperature(model, 10000, true);
    assert.equal(forecast.status, 'stale');
    assert.equal(forecast.points.length, PREDICTION_LIMIT_SECONDS + 1);
    assert.equal(forecast.points.at(-1).timestamp, 180);
    assert.equal(forecast.estimatedTemperature, null);
    assert.equal(forecast.estimatedAt, null);
});

test('new or corrected actual readings replace the prediction anchor', () => {
    const before = predictTemperature(createPredictionModel(readings([0, 100], [60, 112])), 90, true);
    const after = predictTemperature(createPredictionModel(readings([0, 100], [60, 112], [80, 114])), 90, true);
    assert.equal(before.points[0].timestamp, 60);
    assert.equal(after.points[0].timestamp, 80);
    assert.equal(after.points[0].predictedTemperature, 114);
    assert.equal(after.points.at(-1).timestamp, 90);
});

test('forecast does not appear before the latest reading or after roast end', () => {
    const model = createPredictionModel(readings([0, 100], [60, 112]));
    assert.equal(predictTemperature(model, 50, true).points.length, 0);
    assert.equal(predictTemperature(model, 60, true).status, 'ready');
    assert.equal(predictTemperature(model, 90, false).points.length, 0);
    assert.equal(predictTemperature(model, Infinity, true).points.length, 0);
});

test('out-of-range forecast stops at physical display bounds with a warning state', () => {
    const model = createPredictionModel(readings([0, 490], [5, 499]));
    const forecast = predictTemperature(model, 20, true);
    assert.equal(forecast.status, 'bounded');
    assert.equal(forecast.estimatedTemperature, null);
    assert.ok(forecast.points.every(p => Number.isFinite(p.predictedTemperature) && p.predictedTemperature >= 0 && p.predictedTemperature <= 500));
});

test('forecast, measurements, ghost and control-only rows remain distinct at shared timestamps', () => {
    let session = startSession(newSession(), 150, 100000);
    session = recordReading(session, 60, 160, 160000);
    session = changeControl(session, 'gas', 50, 170000);
    const raw = JSON.stringify(session);
    const forecast = predictTemperature(createPredictionModel(session.dataPoints), 90, true);
    const ghost = { ...session, dataPoints: readings([60, 158], [80, 165], [100, 170]) };
    const rows = buildChartRows(session, ghost, forecast.points);
    const overlap = rows.find(p => p.timestamp === 80);
    assert.equal(overlap.temperature, undefined);
    assert.equal(overlap.ghostTemperature, 165);
    assert.ok(overlap.predictedTemperature > 160);
    assert.equal(rows.find(p => p.timestamp === 70).gas, 50);
    assert.equal(rows.find(p => p.timestamp === 70).temperature, undefined);
    assert.equal(rows.length, new Set(rows.map(p => p.timestamp)).size);
    assert.equal(JSON.stringify(session), raw);
    assert.ok(!session.events.some(e => e.name === 'Yellow'));
    assert.ok(forecast.points.at(-1).predictedTemperature >= 165);
});

test('forecast crossing a phase threshold cannot generate events or persisted readings', () => {
    let session = startSession(newSession(), 160, 100000);
    session = recordReading(session, 60, 169, 160000);
    const forecast = predictTemperature(createPredictionModel(session.dataPoints), 90, true);
    assert.ok(forecast.estimatedTemperature > 170);
    assert.equal(session.events.filter(e => e.type === 'phase_change').length, 0);
    assert.equal(session.dataPoints.length, 2);
    const exported = JSON.stringify({ version: 1, logs: [endSession(session, 190000)] });
    assert.ok(!exported.includes('predictedTemperature'));
    assert.equal(parseImport(exported)[0].dataPoints.length, 2);
});


test('turning point resets the prediction window to the new temperature direction', () => {
    const model = createPredictionModel(readings([0, 220], [60, 100], [70, 110]));
    assert.equal(model.rorPerMinute, 60);
    assert.equal(predictTemperature(model, 75, true).estimatedTemperature, 115);
    assert.equal(createPredictionModel(readings([0, 220], [60, 100], [61, 101])), null);
});


test('review regression: uneven RoR samples interpolate the exact 60-second boundary', () => {
    const history = readings([0, 100], [45, 120]);
    assert.ok(Math.abs(calculateRoR(125, 90, history, 60) - 11.66666666666667) < 1e-10);
    assert.equal(calculateRoR(120, 120, readings([0, 100]), 60), 10);
    assert.equal(calculateRoR(120, 120, readings([0, 100]), NaN), 0);
});

test('review regression: RoR ignores display predictions and preserves sorted input', () => {
    const history = [...readings([45, 120], [0, 100]), { timestamp: 80, temperature: 300, isInterpolated: true }];
    const copy = structuredClone(history);
    assert.ok(Math.abs(calculateRoR(125, 90, history, 60) - 11.66666666666667) < 1e-10);
    assert.deepEqual(history, copy);
});

test('review regression: Drop and event-only timestamps remain inside the chart domain', () => {
    let s = running();
    s = recordPhase(s, 'Yellow', 145000);
    s = endSession(s, 190000);
    const rows = buildChartRows(s);
    assert.equal(rows.at(-1).timestamp, 90);
    assert.equal(rows.find(p => p.timestamp === 45).temperature, undefined);
    assert.equal(rows.find(p => p.timestamp === 90).temperature, undefined);
    assert.equal(s.dataPoints.length, 1);
});

test('review regression: event rows preserve ghost and forecast columns without duplicating time', () => {
    let s = startSession(newSession(), 150, 100000);
    s = recordReading(s, 60, 160, 160000);
    s = recordPhase(s, 'Yellow', 170000);
    const prediction = predictTemperature(createPredictionModel(s.dataPoints), 80, true);
    const rows = buildChartRows(s, null, prediction.points);
    assert.equal(rows.filter(p => p.timestamp === 70).length, 1);
    assert.ok(rows.find(p => p.timestamp === 70).predictedTemperature > 160);
    assert.equal(rows.find(p => p.timestamp === 70).temperature, undefined);
});

test('review regression: phase ratios reject missing or reversed events instead of exceeding 100%', () => {
    assert.equal(calculatePhaseRatios(120, 80, 60), null);
    assert.equal(calculatePhaseRatios(120, null, 60), null);
    assert.equal(calculatePhaseRatios(120, 60, 130), null);
    const ratios = calculatePhaseRatios(120, 30, 90);
    assert.deepEqual(ratios, { drying: 25, maillard: 50, development: 25 });
});

test('review regression: an empty corrupted storage value is never replaced with an empty roast', () => {
    const storage = memoryStorage('');
    assert.throws(() => loadStoredRoasts(storage, 'roasts'));
    assert.equal(storage.getItem('roasts'), '');
});

test('review regression: invalid dates and ready drafts with hidden measurements are rejected', () => {
    assert.throws(() => parseImport(JSON.stringify({ version: 1, logs: [{ ...ended(), startedAt: 8640000000000001 }] })));
    const draft = { ...newSession(), dataPoints: [{ timestamp: 0, temperature: 150, gas: 0 }] };
    assert.throws(() => parseStore(JSON.stringify({ version: 1, draft, logs: [], ghostId: null })));
});


test('review regression: storage failure is reported without changing the last saved snapshot', () => {
    const initial = { version: 1, draft: newSession(), logs: [], ghostId: null };
    const raw = JSON.stringify(initial);
    const storage = memoryStorage(raw);
    storage.setItem = () => { throw new Error('QuotaExceededError'); };
    const next = { ...initial, draft: startSession(initial.draft, 150, 100000) };
    assert.deepEqual(saveStoredRoasts(storage, 'roasts', raw, next), { status: 'failed' });
    assert.equal(storage.getItem('roasts'), raw);
    assert.equal(next.draft.dataPoints.length, 1);
});

test('review regression: conflicting tab writes never overwrite the newer record', () => {
    const storage = memoryStorage('newer-tab-data');
    const store = { version: 1, draft: newSession(), logs: [], ghostId: null };
    assert.deepEqual(saveStoredRoasts(storage, 'roasts', 'older-tab-data', store), { status: 'conflict' });
    assert.equal(storage.getItem('roasts'), 'newer-tab-data');
});

test('review regression: a subsequent successful save can clear the unsaved status', () => {
    const storage = memoryStorage(null);
    const store = { version: 1, draft: newSession(), logs: [], ghostId: null };
    const saved = saveStoredRoasts(storage, 'roasts', null, store);
    assert.equal(saved.status, 'saved');
    assert.deepEqual(parseStore(saved.raw), store);
    assert.equal(storage.getItem('roasts'), saved.raw);
});


test('discard resets timer, readings, events, controls and notes but preserves preparation settings', () => {
    let draft = startSession({ ...newSession({ probe: '豆層' }), beanName: 'テスト豆', beanId: 'inventory-bean', beanWeight: '6000', currentGas: 50, notes: '操作ミス' }, 150, 100000);
    draft = changeControl(draft, 'gas', 70, 130000);
    draft = recordReading(draft, 60, 180, 160000);
    const reset = resetSession(draft);
    assert.equal(reset.status, 'ready');
    assert.equal(reset.startedAt, null);
    assert.equal(reset.duration, 0);
    assert.equal(elapsed(reset, 9999999), 0);
    assert.deepEqual(reset.dataPoints, []);
    assert.deepEqual(reset.events, []);
    assert.deepEqual(reset.controls, []);
    assert.equal(reset.notes, '');
    assert.equal(reset.currentGas, 0);
    assert.equal(reset.beanName, 'テスト豆');
    assert.equal(reset.beanId, 'inventory-bean');
    assert.equal(reset.beanWeight, '6000');
    assert.equal(reset.machine.probe, '豆層');
    assert.notEqual(reset.id, draft.id);
});

test('discard cannot archive a roast or modify saved logs and the selected ghost', () => {
    const archived = ended();
    const current = { version: 1, draft: running(), logs: [archived], ghostId: archived.id };
    const snapshot = structuredClone(current);
    const reset = discardRunningRoast(current);
    assert.equal(reset.logs, current.logs);
    assert.equal(reset.logs.length, 1);
    assert.equal(reset.logs[0].id, archived.id);
    assert.equal(reset.ghostId, archived.id);
    assert.deepEqual(current, snapshot);
    assert.equal(discardRunningRoast(reset), reset);
    const finished = { ...current, draft: archived };
    assert.equal(discardRunningRoast(finished), finished);
});

test('running measurements stay only in page memory even if the browser never sends a close event', () => {
    const archived = ended();
    const draft = recordReading(running(), 60, 190, 160000);
    const current = { version: 1, draft, logs: [archived], ghostId: archived.id };
    const storage = memoryStorage(null);
    const saved = saveStoredRoasts(storage, 'roasts', null, current);
    assert.equal(saved.status, 'saved');
    const persisted = parseStore(saved.raw);
    assert.equal(current.draft.status, 'running');
    assert.equal(current.draft.dataPoints.length, 2);
    assert.equal(persisted.draft.status, 'ready');
    assert.equal(persisted.draft.startedAt, null);
    assert.equal(persisted.draft.dataPoints.length, 0);
    assert.equal(persisted.logs.length, 1);
    const reopened = loadStoredRoasts(storage, 'roasts');
    assert.equal(reopened.store.draft.status, 'ready');
    assert.equal(elapsed(reopened.store.draft, 99999999), 0);
    assert.deepEqual(reopened.store.logs, current.logs);
});

test('explicit save still persists completed measurements after switching off auto-resume', () => {
    const draft = ended();
    const store = { version: 1, draft, logs: [draft], ghostId: null };
    const storage = memoryStorage(null);
    const saved = saveStoredRoasts(storage, 'roasts', null, store);
    assert.equal(saved.status, 'saved');
    const reopened = loadStoredRoasts(storage, 'roasts');
    assert.equal(reopened.store.logs.length, 1);
    assert.equal(reopened.store.logs[0].dataPoints.length, 2);
    assert.equal(reopened.store.logs[0].events.at(-1).type, 'end');
});

test('discarded roast can start again with a new ID and time zero', () => {
    const first = running();
    const next = startSession(resetSession(first), null, 900000);
    assert.notEqual(next.id, first.id);
    assert.equal(elapsed(next, 900000), 0);
    assert.equal(next.events.length, 1);
    assert.equal(next.dataPoints.length, 0);
    assert.equal(predictTemperature(createPredictionModel(next.dataPoints), 0, true).status, 'waiting');
});

test('external integrations default off and require an explicit true flag', () => {
    const modulePath = require.resolve('../src/lib/features.ts');
    const previous = process.env.NEXT_PUBLIC_ENABLE_CLERK_SUPABASE;
    try {
        for (const [value, expected] of [[undefined, false], ['', false], ['false', false], ['1', false], ['TRUE', false], ['true', true]]) {
            if (value === undefined) delete process.env.NEXT_PUBLIC_ENABLE_CLERK_SUPABASE;
            else process.env.NEXT_PUBLIC_ENABLE_CLERK_SUPABASE = value;
            delete require.cache[modulePath];
            assert.equal(require(modulePath).CLERK_SUPABASE_ENABLED, expected);
        }
    } finally {
        if (previous === undefined) delete process.env.NEXT_PUBLIC_ENABLE_CLERK_SUPABASE;
        else process.env.NEXT_PUBLIC_ENABLE_CLERK_SUPABASE = previous;
        delete require.cache[modulePath];
    }
});

test('disabled Supabase integration rejects before constructing a client or requesting data', async () => {
    const key = 'NEXT_PUBLIC_ENABLE_CLERK_SUPABASE';
    const previous = process.env[key];
    const featuresPath = require.resolve('../src/lib/features.ts');
    const clientPath = require.resolve('../src/lib/supabase-client.ts');
    try {
        process.env[key] = 'false';
        delete require.cache[featuresPath];
        delete require.cache[clientPath];
        await assert.rejects(require(clientPath).createSupabaseClient(null), /integration is disabled/);
    } finally {
        if (previous === undefined) delete process.env[key];
        else process.env[key] = previous;
        delete require.cache[featuresPath];
        delete require.cache[clientPath];
    }
});


// Run the application's actual React calculation hook, not a duplicate implementation of its formula.
function inspectRoastingMath(currentTime, events, dataPoints = []) {
    let result;
    function Probe() {
        result = useRoastingMath(currentTime, events, dataPoints);
        return null;
    }
    renderToStaticMarkup(React.createElement(Probe));
    return result;
}
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`); }

const manualCrack = { name: '1st Crack', timestamp: 510, temperature: null, type: 'phase_change', source: 'manual' };

test('DTR uses development seconds divided by total seconds: 1:30 / 10:00 = 15%', () => {
    assert.equal(calculateDTR(90, 600), 15);
    const result = inspectRoastingMath(600, [manualCrack]);
    assert.equal(result.dtr, 15);
    assert.equal(result.currentPhase, 'development');
});

test('DTR tracks successive elapsed seconds without requiring a new temperature or event', () => {
    const events = [manualCrack];
    for (const [time, expected] of [[509, 0], [510, 0], [540, 5.555555555555555], [600, 15], [601, 15.1414309484193], [660, 22.727272727272727]]) {
        near(inspectRoastingMath(time, events).dtr, expected);
    }
});

test('DTR denominator continues growing: 2:00 development at 10:30 total is 19.047619%', () => {
    near(inspectRoastingMath(630, [manualCrack]).dtr, 19.047619047619047);
    assert.notEqual(inspectRoastingMath(630, [manualCrack]).dtr, 20);
});

test('DTR waits for first crack and does not depend on yellow-point availability', () => {
    assert.equal(inspectRoastingMath(0, []).dtr, 0);
    assert.equal(inspectRoastingMath(600, []).dtr, 0);
    assert.equal(inspectRoastingMath(600, [{ name: 'Yellow', timestamp: 300, temperature: 170, type: 'phase_change' }]).dtr, 0);
    assert.equal(inspectRoastingMath(600, [manualCrack]).dtr, 15);
    assert.equal(inspectRoastingMath(600, [{ ...manualCrack, name: 'First Crack' }]).dtr, 15);
});

test('automatic 203C crossing establishes the same DTR origin as a manual first crack at that time', () => {
    let draft = startSession(newSession(), 100, 100000);
    draft = recordReading(draft, 480, 200, 580000);
    draft = recordReading(draft, 540, 206, 640000);
    const crack = draft.events.find(e => e.name === '1st Crack');
    assert.equal(crack.timestamp, 510);
    assert.equal(crack.source, 'temperature');
    assert.equal(inspectRoastingMath(600, draft.events, draft.dataPoints).dtr, 15);
    near(inspectRoastingMath(630, draft.events, draft.dataPoints).dtr, 19.047619047619047);
});

test('automatic first crack preserves fractional crossing time instead of rounding the DTR origin', () => {
    let draft = startSession(newSession(), 100, 100000);
    draft = recordReading(draft, 500, 202, 600000);
    draft = recordReading(draft, 510, 206, 610000);
    assert.equal(draft.events.find(e => e.name === '1st Crack').timestamp, 502.5);
    assert.equal(inspectRoastingMath(600, draft.events, draft.dataPoints).dtr, 16.25);
});

test('RoR forecast crossing 203C alone cannot silently start the DTR clock', () => {
    let draft = startSession(newSession(), 190, 100000);
    draft = recordReading(draft, 60, 202, 160000);
    const forecast = predictTemperature(createPredictionModel(draft.dataPoints), 90, true);
    assert.equal(forecast.estimatedTemperature, 208);
    assert.equal(inspectRoastingMath(90, draft.events, draft.dataPoints).dtr, 0);
});

test('manual first-crack override updates the origin once, with subsequent measurements leaving it intact', () => {
    let draft = startSession(newSession(), 100, 100000);
    draft = recordReading(draft, 480, 200, 580000);
    draft = recordReading(draft, 540, 206, 640000);
    assert.equal(inspectRoastingMath(600, draft.events, draft.dataPoints).dtr, 15);
    draft = recordPhase(draft, '1st Crack', 640000);
    assert.equal(inspectRoastingMath(600, draft.events, draft.dataPoints).dtr, 10);
    draft = recordReading(draft, 570, 209, 670000);
    assert.equal(inspectRoastingMath(600, draft.events, draft.dataPoints).dtr, 10);
    assert.equal(draft.events.filter(e => e.name === '1st Crack').length, 1);
});

test('DTR freezes at drop, survives JSON round trip, and resets on discard', () => {
    let draft = startSession(newSession(), 100, 100000);
    draft = recordPhase(draft, '1st Crack', 610000);
    const completed = endSession(draft, 700000);
    assert.equal(completed.duration, 600);
    assert.equal(inspectRoastingMath(elapsed(completed, 4000000), completed.events).dtr, 15);
    const [restored] = parseImport(JSON.stringify({ version: 1, logs: [completed] }));
    assert.equal(inspectRoastingMath(elapsed(restored, 5000000), restored.events).dtr, 15);
    const reset = resetSession(draft);
    assert.equal(inspectRoastingMath(elapsed(reset, 5000000), reset.events).dtr, 0);
});

test('DTR equals development share in phase ratios and the full phase sum is 100%', () => {
    const events = [{ name: 'Yellow', timestamp: 300, temperature: 170, type: 'phase_change' }, manualCrack];
    for (const time of [510, 540, 600, 660, 720]) {
        const result = inspectRoastingMath(time, events);
        near(result.phaseRatios.development, result.dtr);
        near(result.phaseRatios.drying + result.phaseRatios.maillard + result.phaseRatios.development, 100);
    }
});

test('9:30 total with 1:00 development reports 10.526%, with the same origin and seconds for display', () => {
    const result = inspectRoastingMath(570, [manualCrack]);
    assert.equal(result.developmentTime, 60);
    assert.equal(result.firstCrack, manualCrack);
    near(result.dtr, 60 / 570 * 100);
});

test('an early automatic crack can explain almost 20% at 9:30 and manual correction returns 10.526%', () => {
    let draft = startSession(newSession(), 100, 100000);
    draft = recordReading(draft, 450, 202, 550000);
    // A reading captured at an old time can move the automatic 203C crossing earlier.
    draft = recordReading(draft, 462, 204, 610000);
    const automatic = inspectRoastingMath(570, draft.events, draft.dataPoints);
    assert.equal(automatic.firstCrack.timestamp, 456);
    assert.equal(automatic.firstCrack.source, 'temperature');
    assert.equal(automatic.developmentTime, 114);
    assert.equal(automatic.dtr, 20);
    draft = recordPhase(draft, '1st Crack', 610000);
    const corrected = inspectRoastingMath(570, draft.events, draft.dataPoints);
    assert.equal(corrected.developmentTime, 60);
    near(corrected.dtr, 60 / 570 * 100);
});

test('ETN timing reproduction: 203C saved at 7:42 but confirmed at 8:36.889 inflates DTR', () => {
    // Relative times only; the original user export is not a test fixture.
    const origin = 100000;
    let draft = startSession(newSession(), 240, origin);
    for (const [timestamp, temperature, confirmation] of [
        [5, 67, 65.298], [93, 80, 94.987], [105, 88, 109.854],
        [176, 130, 181.226], [297, 170, 313.555], [416, 190, 433.505],
        [462, 203, 516.889], [556, 208, 557.519],
    ]) draft = recordReading(draft, timestamp, temperature, origin + confirmation * 1000);
    const finished = endSession(draft, origin + 587000);
    const result = inspectRoastingMath(elapsed(finished), finished.events, finished.dataPoints);
    assert.equal(result.firstCrack.timestamp, 462);
    assert.equal(result.developmentTime, 125);
    near(result.dtr, 21.29471890971039);
    // The screenshot at 9:44 follows the same saved event, without needing a stalled timer.
    near(inspectRoastingMath(584, draft.events).dtr, 20.89041095890411);
    const reading = draft.dataPoints.find(p => p.temperature === 203);
    near((reading.recordedAt - draft.startedAt) / 1000 - reading.timestamp, 54.889);
    // Confirmation is not necessarily measurement time. Do not silently rewrite the saved log.
    assert.equal(reading.timestamp, 462);
});

test('HNW reproduction: the stored 8:24 crack yields 16.4% at 10:03, despite confirmation at 9:14', () => {
    const origin = 100000;
    let draft = startSession(newSession(), 240, origin);
    for (const [timestamp, temperature, confirmation] of [
        [56, 65, 57.174], [82, 76, 87.187], [219, 140, 221.979],
        [291, 170, 339.727], [369, 185, 430.978], [450, 195, 497.368],
        [504, 203, 554.204],
    ]) draft = recordReading(draft, timestamp, temperature, origin + confirmation * 1000);
    const finished = endSession(draft, origin + 603000);
    const result = inspectRoastingMath(elapsed(finished), finished.events, finished.dataPoints);
    assert.equal(result.firstCrack.timestamp, 504);
    assert.equal(result.developmentTime, 99);
    near(result.dtr, 16.417910447761194);
    const last = finished.dataPoints.at(-1);
    near((last.recordedAt - origin) / 1000 - last.timestamp, 50.204);
    // A counterfactual, not an automatic correction of the user's measurement time.
    near(calculateDTR(603 - 554.204, 603), 8.092205638474304);
});

test('confirmation-time default records HNW 203C at 9:14 and DTR at 8.1%, with no implicit backdating', () => {
    const origin = 100000;
    let draft = startSession(newSession(), 100, origin);
    draft = submitReading(draft, 195, null, origin + 497368);
    draft = submitReading(draft, 203, null, origin + 554204);
    assert.equal(draft.dataPoints.at(-1).timestamp, 554);
    assert.equal(draft.dataPoints.at(-1).recordedAt, origin + 554204);
    const done = endSession(draft, origin + 603000);
    const result = inspectRoastingMath(done.duration, done.events, done.dataPoints);
    assert.equal(result.firstCrack.timestamp, 554);
    assert.equal(result.developmentTime, 49);
    near(result.dtr, 49 / 603 * 100);
    assert.equal(result.dtr.toFixed(1), '8.1');
});

test('only explicit historical times backdate readings; returning to current time uses the next confirmation', () => {
    const origin = 100000;
    let draft = startSession(newSession(), 100, origin);
    draft = submitReading(draft, 195, 450, origin + 497368);
    assert.equal(draft.dataPoints.at(-1).timestamp, 450);
    draft = submitReading(draft, 203, null, origin + 554204);
    assert.equal(draft.events.find(e => e.name === '1st Crack').timestamp, 554);
    assert.equal(submitReading(draft, 204, 600, origin + 555000), draft);
});
