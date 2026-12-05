'use client';

import { useState } from 'react';
import type { RoastSession } from '@/types';
import { useRoast } from '@/context/roast-context';
import { endSession, formatElapsed, MAX_FILE_BYTES, referenceTemperature } from '@/lib/roast-session';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';
import { RoastChart } from './chart-board';

function download(content: string, name: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportJson(logs: RoastSession[]) {
    download(JSON.stringify({ version: 1, logs }, null, 2), `roast-${logs.length === 1 ? logs[0].id : 'backup'}.json`, 'application/json');
}
function timeline(session: RoastSession) {
    return [
        ...session.dataPoints.map(p => ({ timestamp: p.timestamp, kind: '温度', value: `${p.temperature.toFixed(1)}℃`, detail: `火力 ${p.gas} ${session.machine.gasUnit}`, recordedAt: p.recordedAt ? new Date(p.recordedAt).toLocaleString('ja-JP') : '' })),
        ...session.events.map(e => ({ timestamp: e.timestamp, kind: 'イベント', value: `${e.name}${e.source === 'temperature' ? '（自動）' : ''}`, detail: `${e.temperature === null ? '温度未記録' : `${e.temperature}℃`}${e.source === 'temperature' ? ' · 温度到達時刻を推定' : ''}`, recordedAt: '' })),
        ...session.controls.filter(c => c.control === 'gas').map(c => ({ timestamp: c.timestamp, kind: '火力', value: `${c.from} → ${c.value}`, detail: session.machine.gasUnit, recordedAt: '' })),
    ].sort((a, b) => a.timestamp - b.timestamp);
}
function exportCsv(session: RoastSession) {
    const cell = (value: string | number) => {
        const str = String(value);
        return `"${(/^[\s]*[=+\-@]/.test(str) ? "'" : '') + str.replaceAll('"', '""')}"`;
    };
    const rows = [['経過秒', '経過時間', '種別', '値', '補足', '入力確定日時'], ...timeline(session).map(r => [r.timestamp, formatElapsed(r.timestamp), r.kind, r.value, r.detail, r.recordedAt])];
    download('\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n'), `roast-${session.id}.csv`, 'text/csv;charset=utf-8');
}

export function RoastTimeline({ session }: { session: RoastSession }) {
    return <div className="max-h-72 overflow-auto rounded border border-slate-700">
        <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-800"><tr><th className="p-2">経過</th><th className="p-2">記録</th><th className="p-2">値</th><th className="p-2">補足</th></tr></thead>
            <tbody>{timeline(session).map((r, i) => <tr key={i} className="border-t border-slate-800"><td className="whitespace-nowrap p-2 font-mono">{formatElapsed(r.timestamp)}</td><td className="p-2">{r.kind}</td><td className="p-2">{r.value}</td><td className="p-2 text-slate-400">{r.detail}</td></tr>)}</tbody>
        </table>
    </div>;
}

export function RoastHistory() {
    const { session, logs, importLogs, newRoast, selectGhost, isRunning } = useRoast();
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [message, setMessage] = useState('');
    const [open, setOpen] = useState(false);
    const selected = logs.find(l => l.id === selectedId) ?? logs[0];
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline" size="sm" className="border-slate-700">履歴・データ</Button></DialogTrigger>
        <DialogContent className="sm:max-w-5xl max-h-[90vh] overflow-y-auto bg-slate-950 border-slate-700 text-slate-100">
            <DialogHeader><DialogTitle>焙煎の履歴・データ</DialogTitle><DialogDescription className="text-slate-400">このブラウザ・現在のアカウントに保存します。端末の変更やデータ消去に備え、JSONをバックアップしてください。クラウド同期は行いません。</DialogDescription></DialogHeader>
            <div className="flex flex-wrap gap-2">
                <Button disabled={!logs.length} variant="outline" onClick={() => exportJson(logs)}>全履歴JSON</Button>
                {session?.status === 'running' && <Button variant="outline" onClick={() => exportJson([endSession(session)])}>途中データJSON</Button>}
                <label className="cursor-pointer rounded border border-slate-700 px-3 py-2 text-sm">JSON読み込み
                    <input type="file" accept=".json,application/json" className="sr-only" onChange={async e => {
                        const file = e.target.files?.[0]; e.target.value = '';
                        if (!file) return;
                        try {
                            if (file.size > MAX_FILE_BYTES) throw new Error('ファイルは5MB以下にしてください。');
                            const count = importLogs(await file.text());
                            setMessage(`${count}件を読み込みました。`);
                        } catch (error) { setMessage(error instanceof Error ? error.message : '読み込みに失敗しました。'); }
                    }} />
                </label>
            </div>
            {session?.status === 'running' && <p className="text-xs text-slate-400">途中データJSONは、現在までの記録を終了済みのログとして書き出します。</p>}
            {message && <p role="status" className="text-sm text-amber-300">{message}</p>}
            {!logs.length && <p className="py-6 text-slate-400">焙煎を終了すると、ここに保存されます。</p>}
            {!!logs.length && <>
                <label className="text-sm">保存した焙煎
                    <select value={selected?.id ?? ''} onChange={e => setSelectedId(e.target.value)} className="mt-1 block w-full rounded border border-slate-700 bg-slate-900 p-2">
                        {logs.map(l => <option key={l.id} value={l.id}>{new Date(l.startedAt!).toLocaleString('ja-JP')} · {l.beanName || '名称なし'} · {l.beanWeight || '—'}g · {formatElapsed(l.duration)}</option>)}
                    </select>
                </label>
                {selected && <>
                    <p className="text-xs text-slate-400">機材：{selected.machine.name || '未設定'} / 測定位置：{selected.machine.probe || '未設定'} / 火力最大：{selected.machine.gasMax} {selected.machine.gasUnit}</p>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => exportJson([selected])}>JSON保存</Button>
                        <Button variant="outline" onClick={() => exportCsv(selected)}>CSV保存</Button>
                        <Button variant="outline" onClick={() => { selectGhost(selected.id); setOpen(false); }}>ゴーストに表示</Button>
                        <Button disabled={isRunning} onClick={() => { newRoast(selected); setOpen(false); }}>この条件で次の焙煎</Button>
                    </div>
                    {isRunning && <p className="text-xs text-slate-400">焙煎中は新しい焙煎を開始できません。</p>}
                    <RoastChart session={selected} />
                    <RoastTimeline session={selected} />
                    {selected.notes && <p className="whitespace-pre-wrap rounded bg-slate-900 p-3 text-sm">{selected.notes}</p>}
                    {session?.status === 'ended' && session.id === selected.id && <p className="text-xs text-slate-400">メモは焙煎画面から編集できます。</p>}
                </>}
            </>}
        </DialogContent>
    </Dialog>;
}

export function GhostPanel() {
    const { ghost, selectGhost, time, dataPoints, isRunning, session } = useRoast();
    if (!ghost) return null;
    const latest = dataPoints.at(-1);
    const target = referenceTemperature(ghost.dataPoints, time);
    const atReading = latest ? referenceTemperature(ghost.dataPoints, latest.timestamp) : null;
    const next = [
        ...ghost.controls.filter(c => c.control === 'gas').map(c => ({ timestamp: c.timestamp, label: `火力 ${c.from} → ${c.value}${ghost.machine.gasUnit}` })),
        ...ghost.events.filter(e => e.type !== 'start').map(e => ({ timestamp: e.timestamp, label: `${e.name}${e.source === 'temperature' ? '（自動）' : ''}` })),
    ].sort((a, b) => a.timestamp - b.timestamp).find(e => e.timestamp > time);
    const mismatch = session && (session.machine.name !== ghost.machine.name || session.machine.probe !== ghost.machine.probe || session.machine.gasMax !== ghost.machine.gasMax || session.machine.gasUnit !== ghost.machine.gasUnit || session.beanWeight !== ghost.beanWeight);
    return <div className="roast-ghost-panel rounded-lg border border-violet-800 bg-slate-900 px-3 py-2 text-xs break-words">
        <div className="flex items-center justify-between gap-2"><span className="text-violet-300">参考：{ghost.beanName || '名称なし'} · {formatElapsed(ghost.duration)}</span><button onClick={() => selectGhost(null)} className="text-xs underline">解除</button></div>
        <p>同じ経過時刻の参考温度：{target === null ? '記録範囲外' : `${target.toFixed(1)}℃（記録間は補間）`}</p>
        {latest && <p className="text-xs text-slate-300">最新実測 {formatElapsed(latest.timestamp)}：{latest.temperature.toFixed(1)}℃{atReading !== null && ` / 同時刻の参考との差 ${(latest.temperature - atReading).toFixed(1)}℃`}</p>}
        {next ? <p role="status" className={isRunning && next.timestamp - time <= 15 ? 'font-bold text-amber-300' : 'text-slate-300'}>次の参考操作：{formatElapsed(next.timestamp)} {next.label}{isRunning && `（あと${next.timestamp - time}秒）`}</p> : <p className="text-xs text-slate-400">これ以降の参考操作はありません。</p>}
        {mismatch && <p className="text-xs text-amber-300">機材・測定位置・投入量・火力設定に違いがあります。参考ログの条件を確認してください。</p>}
    </div>;
}
