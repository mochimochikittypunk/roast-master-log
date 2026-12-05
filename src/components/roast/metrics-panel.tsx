'use client';

import { useRoast } from '@/context/roast-context';
import { TimerDisplay } from './timer-display';

export function MetricsPanel() {
    const { dtr, currentGas, currentRoRPerSecond, session, formatTime, prediction, isRunning } = useRoast();
    const latest = session?.dataPoints.at(-1);
    return <div className="roast-metrics rounded-lg border border-slate-800 bg-slate-900">
        <div className="roast-metric"><TimerDisplay compact /></div>
        <div className="roast-metric"><p className="metric-label">実測温度</p><p className="metric-value text-amber-400">{latest ? latest.temperature.toFixed(1) : '—'}<span className="metric-unit">℃</span></p><p className="metric-note">{latest ? `計測 ${formatTime(latest.timestamp)}` : '記録待ち'}</p></div>
        <div className="roast-metric" title="予測温度はRoRからの推定です。実測値として保存しません。"><p className="metric-label text-orange-300">予測温度</p><p className="metric-value text-orange-400">{isRunning && prediction.estimatedTemperature !== null ? prediction.estimatedTemperature.toFixed(1) : '—'}<span className="metric-unit">℃</span></p><p className="metric-note">{!isRunning ? '焙煎中に自動予測' : prediction.status === 'stale' || prediction.status === 'bounded' ? '実測を更新してください' : prediction.estimatedAt !== null ? `${formatTime(prediction.estimatedAt)} 時点の推定` : '実測2点・5秒以上で開始'}</p></div>
        <div className="roast-metric"><p className="metric-label">RoR</p><p className="metric-value text-blue-400">{currentRoRPerSecond === null ? '—' : (currentRoRPerSecond * 60).toFixed(1)}</p><p className="metric-note">℃ / 分</p></div>
        <div className="roast-metric"><p className="metric-label">DTR</p><p className="metric-value text-violet-400">{dtr.toFixed(1)}<span className="metric-unit">%</span></p><p className="metric-note">デベロップメント</p></div>
        <div className="roast-metric"><p className="metric-label">火力</p><p className="metric-value text-slate-100">{currentGas.toFixed(1)}<span className="metric-unit">{session?.machine.gasUnit}</span></p><p className="metric-note">Loring Smart Roaster</p></div>
    </div>;
}
