'use client';

import { useMemo } from 'react';
import { useRoast } from '@/context/roast-context';
import type { RoastSession } from '@/types';
import { formatElapsed } from '@/lib/roast-session';
import { buildChartRows } from '@/lib/roast-chart';
import { PREDICTION_LIMIT_SECONDS, type TemperaturePrediction } from '@/lib/roast-prediction';
import { ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts';

export function RoastChart({ session, ghost, prediction, fill = false }: { session: RoastSession; ghost?: RoastSession | null; prediction?: TemperaturePrediction; fill?: boolean }) {
    const data = useMemo(() => buildChartRows(session, ghost, prediction?.points), [session, ghost, prediction?.points]);
    return <div className={fill ? "min-h-0 w-full flex-1" : "h-[360px] w-full"} aria-label="経過時間と実測温度・予測温度・火力のグラフ">
        <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 24, right: 8, bottom: 16, left: 0 }}>
                <CartesianGrid stroke="#334155" strokeDasharray="3 3" />
                <XAxis dataKey="timestamp" type="number" domain={[0, 'dataMax']} tickFormatter={formatElapsed} stroke="#94a3b8" minTickGap={25} />
                <YAxis yAxisId="temp" domain={['auto', 'auto']} unit="℃" stroke="#fbbf24" width={60} />
                <YAxis yAxisId="ror" orientation="right" stroke="#60a5fa" width={52} />
                <YAxis yAxisId="gas" domain={[0, session.machine.gasMax * 2]} hide />
                <Tooltip labelFormatter={label => `経過 ${formatElapsed(Number(label))}`} contentStyle={{ background: '#0f172a', border: '1px solid #475569', borderRadius: 8 }} formatter={(value, name) => [typeof value === 'number' ? value.toFixed(1) : value, name]} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="temp" type="monotoneX" dataKey="temperature" name="実測温度（℃）" stroke="#fbbf24" strokeWidth={3} connectNulls dot={{ r: 3 }} isAnimationActive={false} />
                {!!prediction?.points.length && <Line yAxisId="temp" type="monotoneX" dataKey="predictedTemperature" name="予測温度（℃）" stroke="#fb923c" strokeWidth={3} strokeDasharray="5 4" connectNulls dot={false} isAnimationActive={false} />}
                {!!prediction?.points.length && <Line yAxisId="ror" dataKey="predictedRoR" name="予測用RoR（℃/分）" stroke="#38bdf8" strokeDasharray="3 4" connectNulls dot={false} isAnimationActive={false} />}
                {ghost && <Line yAxisId="temp" type="monotoneX" dataKey="ghostTemperature" name="参考ログ実測温度（℃）" stroke="#c4b5fd" strokeDasharray="6 4" strokeWidth={2} connectNulls dot={{ r: 2 }} isAnimationActive={false} />}
                <Line yAxisId="ror" type="monotoneX" dataKey="ror" name="RoR（℃/分）" stroke="#60a5fa" connectNulls dot={false} isAnimationActive={false} />
                <Line yAxisId="gas" dataKey="gas" name={`火力（${session.machine.gasUnit}）`} stroke="#94a3b8" type="stepAfter" connectNulls dot={false} isAnimationActive={false} />
                {session.events.map((event, i) => <ReferenceLine key={i} x={event.timestamp} yAxisId="temp" stroke="#f87171" strokeDasharray="3 3" label={{ value: `${event.name}${event.source === 'temperature' ? '（自動）' : ''}`, fill: '#f87171', position: 'insideTopLeft', fontSize: 10 }} />)}
            </ComposedChart>
        </ResponsiveContainer>
    </div>;
}

export function ChartBoard({ fill = false }: { fill?: boolean }) {
    const { session, ghost, phaseRatios, phaseOrderInvalid, prediction, isRunning } = useRoast();
    if (!session) return null;
    return <div className={fill ? "flex h-full min-h-0 flex-col gap-1" : ""}>
        <RoastChart session={session} ghost={ghost} prediction={prediction} fill={fill} />
        <p className="px-2 text-[11px] leading-4 text-slate-400">黄の点＝実測、曲線＝点間の補間、オレンジ点線＝予測、紫破線＝ゴースト。</p>
        {isRunning && <p role="status" className="px-2 text-[11px] leading-4 text-orange-300">
            {prediction.status === 'waiting' ? '予測の準備中：5秒以上の間隔がある実測温度を2点以上記録してください。'
                : prediction.status === 'stale' ? `最後の実測から${prediction.age}秒経過。予測線は${PREDICTION_LIMIT_SECONDS}秒で止めています。温度を記録すると再開します。`
                : prediction.status === 'bounded' ? '予測温度が表示範囲（0〜500℃）を超えるため延長を止めています。実測温度を確認してください。'
                : `直近最大60秒のRoRで毎秒予測（最大${PREDICTION_LIMIT_SECONDS}秒）。`}
        </p>}
        {phaseOrderInvalid && <p role="alert" className="px-2 text-[11px] leading-4 text-amber-300">黄変の時刻が1ハゼより後になっています。フェーズ比率は表示できません。記録時刻を確認してください。</p>}
        {phaseRatios.development > 0 && <p className="px-2 text-[11px] leading-4 text-slate-300">乾燥 {phaseRatios.drying.toFixed(1)}% / メイラード {phaseRatios.maillard.toFixed(1)}% / デベロップメント {phaseRatios.development.toFixed(1)}%{session.events.some(e => e.source === 'temperature') && '（自動イベントは温度到達から推定）'}</p>}
    </div>;
}
