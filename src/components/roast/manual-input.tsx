'use client';

import { useRoast } from '@/context/roast-context';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export function ManualInput() {
    const { manualTemp, setManualTemp, handleManualAdd, measurementTime, setMeasurementTime, resetMeasurementTime, time, formatTime, session, isRunning } = useRoast();
    const overdue = isRunning && time - (session?.dataPoints.at(-1)?.timestamp ?? 0) >= 30;
    const ended = session?.status === 'ended';
    return <div className="space-y-1 border-b border-slate-800 pb-2">
        <p className="text-xs font-medium text-slate-300">温度を記録</p>
        <div className="flex items-center gap-2">
            <Input aria-label="豆の温度（℃）" type="number" inputMode="decimal" min={0} max={500} step="0.1" placeholder="豆の温度" value={manualTemp} disabled={ended}
                onChange={e => setManualTemp(e.target.value)}
                className="bg-slate-950 border-slate-700 text-lg h-10 min-w-0 flex-1 font-mono text-right"
                onKeyDown={e => { if (e.key === 'Enter' && isRunning) { e.preventDefault(); handleManualAdd(); } }} />
            <Button disabled={!isRunning || !manualTemp} onClick={handleManualAdd} className="h-10 bg-slate-700 font-bold px-4">記録</Button>
        </div>
        {isRunning && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <label className="flex items-center gap-1">計測秒
                <input aria-label="計測時刻（開始からの秒数）" type="number" min={0} max={time} step={1} value={measurementTime ?? time}
                    onChange={e => setMeasurementTime(Number(e.target.value))} className="w-16 rounded border border-slate-700 bg-slate-950 p-1" />
            </label>
            <span>{formatTime(measurementTime ?? time)}</span>
            <span>{measurementTime === null ? '確定時刻で保存' : '指定時刻で保存'}</span>
            {measurementTime !== null && <button type="button" onClick={resetMeasurementTime} className="underline">現在時刻に戻す</button>}
        </div>}
        {isRunning && measurementTime !== null && time - measurementTime >= 30 && <p role="status" className="text-[11px] leading-4 text-amber-300">指定した計測時刻が30秒以上前です。今の温度なら「現在時刻に戻す」を押してください。</p>}
        {overdue && <p role="status" className="text-[11px] leading-4 text-amber-300">前回の計測から30秒以上。温度を記録してください。</p>}
        {!isRunning && !ended && <p className="text-xs text-slate-400">投入温度を入力して開始（省略可）</p>}
    </div>;
}
