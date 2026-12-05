'use client';

import { useRoast } from '@/context/roast-context';

const phases = { drying: '乾燥', maillard: 'メイラード', development: 'デベロップメント', cooling: '冷却', ended: '終了' };
export function TimerDisplay({ compact = false }: { compact?: boolean }) {
    const { time, formatTime, currentPhase, session } = useRoast();
    return <div className={compact ? 'space-y-0.5' : 'flex items-center justify-between gap-3'}>
        <p className="metric-label"><span className="mr-2 text-slate-400">経過時間</span><span className={currentPhase === 'ended' ? 'text-slate-400' : 'text-emerald-400'}>{session?.status === 'ready' ? '開始前' : phases[currentPhase]}</span></p>
        <p className={`font-mono font-bold tabular-nums tracking-tight text-slate-100 ${compact ? 'text-3xl leading-none' : 'text-4xl'}`}>{formatTime(time)}</p>
        {compact && <p className="metric-note">{session?.status === 'running' ? '記録中' : session?.status === 'ended' ? '保存済み' : '投入温度を入力して開始'}</p>}
    </div>;
}
