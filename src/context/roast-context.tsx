'use client';

import React, { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { useIntegrationAuth } from '@/context/integration-context';
import { useInterpolation } from '@/hooks/useInterpolation';
import { useRoastingMath } from '@/hooks/useRoastingMath';
import { RoastSession, RoastStore, MachineSettings } from '@/types';
import { asLoringSession, recordPhase, changeControl, chartPoints, endSession, startSession, elapsed, formatElapsed, newSession, sessionFromReference, parseImport, loadStoredRoasts, saveStoredRoasts, discardRunningRoast, recordReading } from '@/lib/roast-session';

const EMPTY_READINGS: RoastSession['dataPoints'] = [];

function useRoastSession(storageKey: string) {
    const [store, setStore] = useState<RoastStore | null>(null);
    const storeRef = useRef<RoastStore | null>(null);
    const savedRawRef = useRef<string | null>(null);
    const undoRef = useRef<RoastSession[]>([]);
    const [undoCount, setUndoCount] = useState(0);
    const [error, setError] = useState('');
    const [storageError, setStorageError] = useState('');
    const [storageBlocked, setStorageBlocked] = useState(false);
    const blockedRef = useRef(false);
    const [now, setNow] = useState(0);
    const [manualTemp, setTemp] = useState('');
    const [measurementTime, setMeasurementTime] = useState<number | null>(null);
    const measurementRef = useRef<number | null>(null);

    useEffect(() => {
        let cancelled = false;
        queueMicrotask(() => {
            if (cancelled) return;
            try {
                const loaded = loadStoredRoasts(localStorage, storageKey);
                storeRef.current = loaded.store;
                savedRawRef.current = loaded.raw;
                blockedRef.current = false;
                setStorageBlocked(false);
                setStore(loaded.store);
                setError(loaded.notice);
                setNow(Date.now());
            } catch (cause) {
                blockedRef.current = true;
                setStorageBlocked(true);
                setError(`保存データを読み込めません。元のデータは変更していません。詳細：${cause instanceof Error ? cause.message : '保存領域へのアクセスに失敗しました。'}`);
            }
        });
        const onStorage = (event: StorageEvent) => {
            if (event.key === storageKey || event.key === null) {
                blockedRef.current = true;
                setStorageBlocked(true);
                setError('別のタブで保存データが変更されました。上書きを防ぐため、再読み込みしてから操作してください。');
            }
        };
        window.addEventListener('storage', onStorage);
        return () => { cancelled = true; window.removeEventListener('storage', onStorage); };
    }, [storageKey]);

    useEffect(() => {
        if (store?.draft.status !== 'running') return;
        const timer = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(timer);
    }, [store?.draft.status]);

    useEffect(() => {
        const resetPage = () => {
            const current = storeRef.current;
            if (!current || current.draft.status !== 'running') return;
            const next = discardRunningRoast(current);
            storeRef.current = next;
            undoRef.current = [];
            measurementRef.current = null;
            setStore(next);
            setUndoCount(0);
            setTemp('');
            setMeasurementTime(null);
            setNow(Date.now());
        };
        // pagehide covers close/navigation; pageshow also handles a back-forward-cache restoration.
        const restorePage = (event: PageTransitionEvent) => { if (event.persisted) resetPage(); };
        window.addEventListener('pagehide', resetPage);
        window.addEventListener('pageshow', restorePage);
        return () => {
            window.removeEventListener('pagehide', resetPage);
            window.removeEventListener('pageshow', restorePage);
        };
    }, []);

    function commit(next: RoastStore) {
        if (blockedRef.current) return false;
        // Ended-session metadata edits update the archived copy too.
        if (next.draft.status === 'ended') {
            const archived = next.logs.find(l => l.id === next.draft.id);
            const log = archived ? { ...archived, notes: next.draft.notes } : next.draft;
            next = { ...next, logs: [log, ...next.logs.filter(l => l.id !== log.id)] };
        }
        const saved = saveStoredRoasts(localStorage, storageKey, savedRawRef.current, next);
        if (saved.status === 'conflict') {
            blockedRef.current = true;
            setStorageBlocked(true);
            setError('別のタブで保存データが変更されました。再読み込みしてから操作してください。');
            return false;
        }
        if (saved.status === 'saved') {
            savedRawRef.current = saved.raw;
            setError('');
            setStorageError('');
        } else {
            setStorageError('端末への保存に失敗しました。画面上の記録は保持しています。履歴からJSONを書き出してバックアップしてください。');
        }
        storeRef.current = next;
        setStore(next);
        setNow(Date.now());
        return true;
    }
    function update(fn: (session: RoastSession) => RoastSession, undo = false) {
        const previous = storeRef.current;
        if (!previous || blockedRef.current) return false;
        const base = previous.draft.machine.gasUnit === '%' && previous.draft.machine.gasMax === 100
            ? previous.draft : asLoringSession(previous.draft);
        const draft = fn(base);
        if (draft === base) return false;
        if (undo) { undoRef.current.push(previous.draft); setUndoCount(undoRef.current.length); }
        return commit({ ...previous, draft });
    }
    const session = store?.draft;
    const time = session ? elapsed(session, now) : 0;
    const math = useRoastingMath(time, session?.events ?? [], session?.dataPoints ?? []);
    const prediction = useInterpolation(session?.dataPoints ?? EMPTY_READINGS, time, session?.status === 'running');
    function setManualTemp(value: string) {
        if (value && measurementRef.current === null) {
            const t = storeRef.current ? elapsed(storeRef.current.draft) : 0;
            measurementRef.current = t;
            setMeasurementTime(t);
        }
        if (!value) { measurementRef.current = null; setMeasurementTime(null); }
        setTemp(value);
    }
    function captureMeasurement() {
        const t = storeRef.current ? elapsed(storeRef.current.draft) : 0;
        measurementRef.current = t;
        setMeasurementTime(t);
    }
    function handleManualAdd() {
        const s = storeRef.current?.draft;
        const value = Number(manualTemp);
        const timestamp = measurementRef.current ?? (s ? elapsed(s) : 0);
        if (!s || !manualTemp.trim() || !Number.isFinite(value) || value < 0 || value > 500 || !Number.isInteger(timestamp) || timestamp < 0 || timestamp > elapsed(s)) {
            setError('温度は0〜500℃、計測時刻は開始から現在までで入力してください。');
            return;
        }
        if (update(s => recordReading(s, timestamp, value), true)) setManualTemp('');
    }
    function start() {
        const weight = storeRef.current?.draft.beanWeight;
        if (weight && (!Number.isFinite(Number(weight)) || Number(weight) <= 0)) { setError('投入量は正の数で入力するか、省略してください。'); return; }
        const val = manualTemp.trim() ? Number(manualTemp) : null;
        if (val !== null && (!Number.isFinite(val) || val < 0 || val > 500)) { setError('投入温度は0〜500℃で入力してください。'); return; }
        const started = update(s => startSession(s, val));
        if (started) { undoRef.current = []; setUndoCount(0); setManualTemp(''); }
    }
    function stop() {
        const done = update(s => endSession(s));
        if (done) { undoRef.current = []; setUndoCount(0); setManualTemp(''); }
        return done;
    }
    function logPhase(name: string) {
        update(s => recordPhase(s, name), true);
    }
    function newRoast(ghost?: RoastSession) {
        const previous = storeRef.current;
        if (!previous || previous.draft.status === 'running') return;
        const draft = ghost ? sessionFromReference(ghost) : newSession(previous.draft.machine);
        if (commit({ ...previous, draft, ghostId: ghost?.id ?? previous.ghostId })) { undoRef.current = []; setUndoCount(0); setManualTemp(''); }
    }
    function discard() {
        const current = storeRef.current;
        if (!current || current.draft.status !== 'running' || blockedRef.current) return false;
        if (!commit(discardRunningRoast(current))) return false;
        undoRef.current = [];
        setUndoCount(0);
        setManualTemp('');
        return true;
    }
    const latest = session?.dataPoints.at(-1);
    const previous = session?.dataPoints.at(-2);
    return {
        downloadRecovery: () => {
            const raw = localStorage.getItem(storageKey);
            if (!raw) return;
            const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
            const link = document.createElement('a');
            link.href = url; link.download = 'roast-recovery-original.json'; link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
        ready: !!store, session, prediction, logs: store?.logs ?? [], error: storageError || error, isPersisted: !storageError, storageBlocked,
        isRunning: session?.status === 'running', time, formatTime: formatElapsed, start, stop, discard, newRoast,
        dataPoints: session?.dataPoints ?? [], chartDataPoints: session ? chartPoints(session) : [], events: session?.events ?? [],
        controls: session?.controls ?? [], currentGas: session?.currentGas ?? 0,
        setGas: (v: number) => update(s => changeControl(s, 'gas', v), true),
        beanName: session?.beanName ?? '', beanId: session?.beanId ?? null, beanWeight: session?.beanWeight ?? '',
        setBeanName: (v: string) => update(s => s.status !== 'ready' ? s : ({ ...s, beanName: v.slice(0, 300) })),
        setBeanId: (v: string | null) => update(s => s.status !== 'ready' ? s : ({ ...s, beanId: v })),
        setBeanWeight: (v: string) => update(s => s.status !== 'ready' ? s : ({ ...s, beanWeight: v.slice(0, 30) })),
        setNotes: (v: string) => update(s => ({ ...s, notes: v.slice(0, 10000) })),
        setMachine: (machine: MachineSettings) => update(s => s.status !== 'ready' ? s : ({ ...s, machine: { ...s.machine, probe: machine.probe } })),
        manualTemp, setManualTemp, measurementTime, captureMeasurement,
        setMeasurementTime: (t: number) => { measurementRef.current = t; setMeasurementTime(t); }, handleManualAdd, logPhase,
        canUndo: !!session && session.status === 'running' && undoCount > 0,
        undoLast: () => {
            if (blockedRef.current) return;
            const current = storeRef.current;
            const draft = undoRef.current.pop();
            setUndoCount(undoRef.current.length);
            if (current?.draft.status === 'running' && draft) commit({ ...current, draft });
        },
        ghost: store?.logs.find(l => l.id === store.ghostId) ?? null,
        selectGhost: (id: string | null) => { if (storeRef.current) commit({ ...storeRef.current, ghostId: id }); },
        importLogs: (raw: string) => {
            const imported = parseImport(raw);
            const current = storeRef.current;
            if (!current || blockedRef.current) throw new Error('保存領域を読み込めていません。');
            // Re-key imported logs to avoid replacing local records through colliding IDs.
            const logs = imported.map(log => ({ ...log, id: crypto.randomUUID(), beanId: null }));
            if (!commit({ ...current, logs: [...logs, ...current.logs] })) throw new Error('別タブの変更を読み込んでから再度お試しください。');
            return logs.length;
        },
        ...math,
        currentRoRPerSecond: latest && previous ? (latest.ror ?? 0) / 60 : null,
    };
}

type RoastContextType = ReturnType<typeof useRoastSession>;
const RoastContext = createContext<RoastContextType | null>(null);
function SessionProvider({ children, storageKey }: { children: ReactNode; storageKey: string }) {
    const value = useRoastSession(storageKey);
    return <RoastContext.Provider value={value}>
        {value.error && <div role="alert" className="mb-3 rounded border border-amber-600 bg-slate-900 p-3 text-sm text-amber-200">{value.error}</div>}
        {value.ready ? <fieldset disabled={value.storageBlocked} className="min-w-0">{children}</fieldset> : <p role="status">{value.error ? '保存データを確認してから再読み込みしてください。' : '焙煎ログを読み込み中…'}</p>}
        {!value.ready && value.error && <button type="button" onClick={value.downloadRecovery} className="mt-3 rounded border border-slate-600 px-4 py-2">元データをJSONで保存</button>}
        {!value.ready && value.error && <button type="button" onClick={() => window.location.reload()} className="ml-3 mt-3 rounded border border-slate-600 px-4 py-2">再読み込みして再試行</button>}
    </RoastContext.Provider>;
}
export function RoastProvider({ children }: { children: ReactNode }) {
    const { userId, isLoaded } = useIntegrationAuth();
    if (!isLoaded) return <p role="status">読み込み中…</p>;
    const storageKey = `roast-master:v1:${userId ?? 'guest'}`;
    return <SessionProvider key={storageKey} storageKey={storageKey}>{children}</SessionProvider>;
}
export function useRoast() {
    const value = useContext(RoastContext);
    if (!value) throw new Error('useRoast must be used within a RoastProvider');
    return value;
}
