import type { DataPoint, MachineSettings, RoastEvent, RoastSession, RoastStore } from '../types';
import { calculateRoR, estimateTemperatureTime } from './roast-math';

export const DEFAULT_MACHINE: MachineSettings = { name: 'Loring Smart Roaster', probe: '', gasMax: 100, gasUnit: '%' };
export const PHASE_DEFAULTS = [
    { name: 'Yellow', aliases: ['Yellow', 'Dry End'], temperature: 170 },
    { name: '1st Crack', aliases: ['1st Crack', 'First Crack'], temperature: 203 },
] as const;

export function syncPhaseEvents(session: RoastSession): RoastSession {
    const events = session.events.filter(e => e.source !== 'temperature');
    for (const phase of PHASE_DEFAULTS) {
        if (events.some(e => (phase.aliases as readonly string[]).includes(e.name))) continue;
        const timestamp = estimateTemperatureTime(session.dataPoints, phase.temperature);
        if (timestamp !== null) events.push({ name: phase.name, timestamp, temperature: phase.temperature, type: 'phase_change', source: 'temperature' });
    }
    events.sort((a, b) => a.timestamp - b.timestamp);
    return { ...session, events };
}

export function recordPhase(session: RoastSession, name: string, now = Date.now()): RoastSession {
    const phase = PHASE_DEFAULTS.find(p => p.name === name);
    if (session.status !== 'running' || !phase || session.events.some(e => (phase.aliases as readonly string[]).includes(e.name) && e.source !== 'temperature')) return session;
    const timestamp = elapsed(session, now);
    const event: RoastEvent = { name, timestamp, temperature: session.dataPoints.find(p => p.timestamp === timestamp)?.temperature ?? null, type: 'phase_change', source: 'manual' };
    return syncPhaseEvents({ ...session, events: [...session.events.filter(e => !(phase.aliases as readonly string[]).includes(e.name)), event] });
}

/** Normalize only the active draft/new reference; archived logs keep their original units and data. */
export function asLoringSession(session: RoastSession): RoastSession {
    const percent = (value: number) => session.machine.gasUnit === '%' && session.machine.gasMax === 100
        ? value : Math.round(value / session.machine.gasMax * 10000) / 100;
    const { currentDamper: legacyDamper, ...rest } = session;
    void legacyDamper;
    return {
        ...rest, machine: { ...DEFAULT_MACHINE, probe: session.machine.probe }, currentGas: percent(session.currentGas),
        controls: session.controls.filter(c => c.control === 'gas').map(c => ({ ...c, from: percent(c.from), value: percent(c.value) })),
        dataPoints: session.dataPoints.map(point => {
            const { damper: legacyValue, ...p } = point;
            void legacyValue;
            return { ...p, ...(p.gas === undefined ? {} : { gas: percent(p.gas) }) };
        }),
    };
}
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const formatElapsed = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
export const elapsed = (session: RoastSession, now = Date.now()) => session.status === 'running' && session.startedAt !== null
    ? Math.max(0, Math.floor((now - session.startedAt) / 1000)) : session.duration;

export function newSession(machine = DEFAULT_MACHINE): RoastSession {
    return { id: crypto.randomUUID(), status: 'ready', startedAt: null, duration: 0, beanName: '', beanId: null, beanWeight: '', machine: { ...DEFAULT_MACHINE, probe: machine.probe }, notes: '', dataPoints: [], events: [], controls: [], currentGas: 0 };
}

/** Discard only the current roast. Keep preparation fields; never create an end event or inventory action. */
export function resetSession(session: RoastSession): RoastSession {
    return { ...newSession(session.machine), beanName: session.beanName, beanId: session.beanId, beanWeight: session.beanWeight };
}

export function discardRunningRoast(store: RoastStore): RoastStore {
    return store.draft.status === 'running' ? { ...store, draft: resetSession(store.draft) } : store;
}

export function sessionFromReference(reference: RoastSession): RoastSession {
    const normalized = asLoringSession(reference);
    return {
        ...newSession(reference.machine), beanName: reference.beanName, beanWeight: reference.beanWeight,
        currentGas: normalized.controls.find(c => c.control === 'gas')?.from ?? normalized.dataPoints[0]?.gas ?? normalized.currentGas,
    };
}

export function startSession(session: RoastSession, temperature: number | null, now = Date.now()): RoastSession {
    if (session.status !== 'ready' || (temperature !== null && (!Number.isFinite(temperature) || temperature < 0 || temperature > 500))) return session;
    let next: RoastSession = {
        ...session, status: 'running', startedAt: now,
        events: [{ name: 'Start', timestamp: 0, temperature, type: 'start' }],
        controls: [{ id: crypto.randomUUID(), timestamp: 0, control: 'gas', from: session.currentGas, value: session.currentGas }],
    };
    if (temperature !== null) next = recordReading(next, 0, temperature, now);
    return next;
}

export function endSession(session: RoastSession, now = Date.now()): RoastSession {
    if (session.status !== 'running') return session;
    const duration = elapsed(session, now);
    return { ...session, status: 'ended', duration, events: [...session.events, { name: 'Drop', timestamp: duration, temperature: session.dataPoints.find(p => p.timestamp === duration)?.temperature ?? null, type: 'end' }] };
}

/** Use confirmation time unless the operator explicitly selected a historical measurement time. */
export function submitReading(session: RoastSession, temperature: number, measurementTime: number | null = null, now = Date.now()): RoastSession {
    return recordReading(session, measurementTime ?? elapsed(session, now), temperature, now);
}

export function recordReading(session: RoastSession, timestamp: number, temperature: number, now = Date.now()): RoastSession {
    if (session.status !== 'running' || !Number.isFinite(temperature) || temperature < 0 || temperature > 500 || !Number.isInteger(timestamp) || timestamp < 0 || timestamp > elapsed(session, now)) return session;
    // A corrected reading at the same second replaces the old reading. Recompute RoR after backdated entries.
    const gas = session.controls.filter(c => c.control === 'gas' && c.timestamp <= timestamp).at(-1)?.value ?? session.currentGas;
    const sorted = [...session.dataPoints.filter(p => p.timestamp !== timestamp), { timestamp, temperature, recordedAt: now, gas }].sort((a, b) => a.timestamp - b.timestamp);
    const dataPoints: DataPoint[] = [];
    for (const point of sorted) dataPoints.push({ ...point, ror: calculateRoR(point.temperature, point.timestamp, dataPoints, 60) });
    return syncPhaseEvents({ ...session, dataPoints });
}

export function changeControl(session: RoastSession, control: 'gas', value: number, now = Date.now()): RoastSession {
    if (control !== 'gas' || session.status === 'ended' || !Number.isFinite(value) || value < 0 || value > 100 || session.currentGas === value) return session;
    return { ...session, currentGas: value, controls: session.status === 'running' ? [...session.controls, { id: crypto.randomUUID(), timestamp: elapsed(session, now), control, from: session.currentGas, value }] : session.controls };
}

// Reference values are only interpolated BETWEEN actual readings, never extrapolated past them.
export function referenceTemperature(points: DataPoint[], time: number): number | null {
    const exact = points.find(p => p.timestamp === time);
    if (exact) return exact.temperature;
    const right = points.findIndex(p => p.timestamp > time);
    if (right <= 0) return null;
    const a = points[right - 1], b = points[right];
    return a.temperature + (b.temperature - a.temperature) * (time - a.timestamp) / (b.timestamp - a.timestamp);
}

export function chartPoints(session: RoastSession): (Omit<DataPoint, 'temperature'> & { temperature?: number })[] {
    // Control-only entries deliberately have no temperature; connectNulls preserves the measured temperature curve.
    const controls = session.controls.filter(c => c.control === 'gas').sort((a, b) => a.timestamp - b.timestamp);
    const readings = new Map(session.dataPoints.map(point => [point.timestamp, point]));
    const times = [...new Set([...readings.keys(), ...controls.map(c => c.timestamp)])].sort((a, b) => a - b);
    let index = 0;
    let gas = session.dataPoints[0]?.gas ?? 0;
    return times.map(timestamp => {
        while (index < controls.length && controls[index].timestamp <= timestamp) gas = controls[index++].value;
        return { ...readings.get(timestamp), timestamp, gas };
    });
}

function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('データ形式が正しくありません。');
    return value as Record<string, unknown>;
}
function number(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error('数値または時刻が不正です。');
    return value;
}
function text(value: unknown, max = 10000): string {
    if (typeof value !== 'string' || value.length > max) throw new Error('文字列が不正です。');
    return value;
}
function array(value: unknown): unknown[] {
    if (!Array.isArray(value) || value.length > 20000) throw new Error('記録の形式または件数が不正です。');
    return value;
}

export function parseSession(value: unknown): RoastSession {
    const s = object(value), m = object(s.machine);
    if (!['ready', 'running', 'ended'].includes(String(s.status))) throw new Error('焙煎状態が不正です。');
    const gasMax = number(m.gasMax, 0.01, 10000);
    const machine = { name: text(m.name, 200), probe: text(m.probe, 200), gasMax, gasUnit: text(m.gasUnit, 30) };
    const duration = number(s.duration);
    const dataPoints = array(s.dataPoints).map(value => {
        const p = object(value);
        if (p.isInterpolated) throw new Error('実測値以外の温度は読み込めません。');
        return { timestamp: number(p.timestamp), temperature: number(p.temperature, 0, 500), recordedAt: p.recordedAt === undefined ? undefined : number(p.recordedAt), gas: number(p.gas, 0, gasMax), ...(p.damper === undefined ? {} : { damper: number(p.damper, 0, 100) }) };
    }).sort((a, b) => a.timestamp - b.timestamp);
    if (dataPoints.some((p, i) => i > 0 && p.timestamp === dataPoints[i - 1].timestamp)) throw new Error('同じ時刻の温度が重複しています。');
    const recalculated: DataPoint[] = [];
    for (const p of dataPoints) recalculated.push({ ...p, ror: calculateRoR(p.temperature, p.timestamp, recalculated, 60) });
    const events = array(s.events).map(value => {
        const e = object(value);
        if (!['start', 'phase_change', 'user_note', 'end'].includes(String(e.type))) throw new Error('イベント形式が不正です。');
        if (e.source !== undefined && e.source !== 'manual' && e.source !== 'temperature') throw new Error('イベントの記録方法が不正です。');
        return { name: text(e.name, 200), timestamp: number(e.timestamp), temperature: e.temperature === null ? null : number(e.temperature, 0, 500), type: e.type as RoastSession['events'][number]['type'], ...(e.source === undefined ? {} : { source: e.source as RoastEvent['source'] }) };
    });
    const controls = array(s.controls).map(value => {
        const c = object(value);
        if (c.control !== 'gas' && c.control !== 'damper') throw new Error('操作履歴が不正です。');
        const max = c.control === 'gas' ? gasMax : 100;
        return { id: text(c.id, 200), timestamp: number(c.timestamp), control: c.control as 'gas' | 'damper', from: number(c.from, 0, max), value: number(c.value, 0, max) };
    }).sort((a, b) => a.timestamp - b.timestamp);
    const startedAt = s.startedAt === null ? null : number(s.startedAt, 0, 8640000000000000);
    if (s.status === 'ready' && (startedAt !== null || duration !== 0 || dataPoints.length || events.length || controls.length)) throw new Error('開始前の焙煎に記録が含まれています。');
    if (s.status !== 'ready' && startedAt === null) throw new Error('開始日時がありません。');
    if (s.status === 'ended' && [...dataPoints, ...events, ...controls].some(p => p.timestamp > duration)) throw new Error('終了時刻より後の記録があります。');
    return { id: text(s.id, 200), status: s.status as RoastSession['status'], startedAt, duration, machine, beanName: text(s.beanName, 300), beanId: s.beanId === null ? null : text(s.beanId, 200), beanWeight: text(s.beanWeight, 30), notes: text(s.notes), dataPoints: recalculated, events, controls, currentGas: number(s.currentGas, 0, gasMax), ...(s.currentDamper === undefined ? {} : { currentDamper: number(s.currentDamper, 0, 100) }) };
}

export function parseStore(raw: string): RoastStore {
    const root = object(JSON.parse(raw));
    if (root.version !== 1) throw new Error('対応していないデータバージョンです。');
    const logs = array(root.logs).map(parseSession);
    if (logs.some(s => s.status !== 'ended') || new Set(logs.map(s => s.id)).size !== logs.length) throw new Error('保存済み履歴が不正です。');
    return { version: 1, draft: parseSession(root.draft), logs, ghostId: root.ghostId === null ? null : text(root.ghostId, 200) };
}

/** Repair the known pre-Loring ready-draft mismatch before strict validation.
 * Never infer a measurement/unit or discard recorded roast data. Caller must back up raw first.
 */
export function restoreStore(raw: string): { store: RoastStore; notice: string; changed: boolean } {
    const root = object(JSON.parse(raw));
    let notice = '';
    if (root.version === 1) {
        const draft = object(root.draft);
        const machine = object(draft.machine);
        const noRecords = [draft.dataPoints, draft.events, draft.controls].every(value => Array.isArray(value) && value.length === 0);
        if (draft.status === 'ready' && noRecords && machine.gasUnit === 'kPa'
            && typeof machine.gasMax === 'number' && machine.gasMax > 0
            && typeof draft.currentGas === 'number' && Number.isFinite(draft.currentGas)
            && draft.currentGas > machine.gasMax && draft.currentGas <= 100) {
            // This value may be a percent entered while HMR retained kPa metadata. Do not guess its unit.
            draft.currentGas = 0;
            notice = '旧設定と初期火力の単位に不整合があったため復旧しました。元データはバックアップ済みです。豆名・投入量は保持しています。初期火力を%で再入力してください。';
        }
    }
    const store = parseStore(JSON.stringify(root));
    const before = JSON.stringify(store);
    const draft = asLoringSession(store.draft);
    store.draft = draft.status === 'running' ? resetSession(draft) : draft;
    if (draft.status === 'running') notice = '前回の未保存の焙煎を終了し、タイマーをリセットしました。保存済み履歴と豆・機材の設定は保持しています。';
    const changed = JSON.stringify(store) !== before || !!notice;
    return { store, notice, changed };
}

/** Backup is written before replacement. A failed write never erases the original data. */
export function loadStoredRoasts(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string): { store: RoastStore; raw: string | null; notice: string } {
    const raw = storage.getItem(key);
    if (raw === null) return { store: { version: 1, draft: newSession(), logs: [], ghostId: null }, raw, notice: '' };
    const restored = restoreStore(raw);
    if (!restored.changed) return { store: restored.store, raw, notice: restored.notice };
    const backupKey = `${key}:before-loring-recovery:${Date.now()}:${crypto.randomUUID()}`;
    storage.setItem(backupKey, raw);
    if (storage.getItem(key) !== raw) throw new Error('復旧中に別タブで記録が変更されました。再読み込みしてください。');
    const replacement = JSON.stringify(restored.store);
    storage.setItem(key, replacement);
    return { store: restored.store, raw: replacement, notice: restored.notice };
}

export function saveStoredRoasts(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string, expectedRaw: string | null, store: RoastStore):
    { status: 'saved'; raw: string } | { status: 'conflict' } | { status: 'failed' } {
    try {
        if (storage.getItem(key) !== expectedRaw) return { status: 'conflict' };
        // A running roast exists only in page memory. Saved history and preparation settings persist.
        // This also handles force quit/crashes where the browser never sends a pagehide event.
        const raw = JSON.stringify(discardRunningRoast(store));
        storage.setItem(key, raw);
        return { status: 'saved', raw };
    } catch {
        return { status: 'failed' };
    }
}

export function parseImport(raw: string): RoastSession[] {
    if (new Blob([raw]).size > MAX_FILE_BYTES) throw new Error('ファイルは5MB以下にしてください。');
    const root = object(JSON.parse(raw));
    if (root.version !== 1) throw new Error('対応していないデータバージョンです。');
    const logs = array(root.logs).map(parseSession);
    if (!logs.length || logs.some(s => s.status !== 'ended')) throw new Error('終了済みの焙煎ログを指定してください。');
    return logs;
}
