'use client';

import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { ControlPanel } from '@/components/roast/control-panel';
import { ChartBoard } from '@/components/roast/chart-board';
import { MetricsPanel } from '@/components/roast/metrics-panel';
import { ManualInput } from '@/components/roast/manual-input';
import { GuideDialog } from '@/components/roast/guide-dialog';
import { BeanInfoInput } from '@/components/roast/bean-info-input';
import { RoastHistory, GhostPanel } from '@/components/roast/roast-history';
import { MachineSettingsDialog, CurrentTimelineDialog } from '@/components/roast/workspace-dialogs';
import { useRoast } from '@/context/roast-context';
import packageJson from '../../../package.json';

const STORAGE_KEY = 'roast-view-mode';
function subscribe(callback: () => void) {
    window.addEventListener('resize', callback);
    window.addEventListener('storage', callback);
    window.addEventListener('roast-view-change', callback);
    return () => {
        window.removeEventListener('resize', callback);
        window.removeEventListener('storage', callback);
        window.removeEventListener('roast-view-change', callback);
    };
}
function getView(): 'simple' | 'live' {
    try { const saved = localStorage.getItem(STORAGE_KEY); if (saved === 'simple' || saved === 'live') return saved; } catch { /* Use the responsive default. */ }
    return window.innerWidth < 768 ? 'simple' : 'live';
}

export default function RoastPage() {
    const viewMode = useSyncExternalStore(subscribe, getView, () => 'live');
    const { undoLast, canUndo, session, isRunning, isPersisted } = useRoast();
    return <main id="roast-workspace" className={`roast-dashboard ${viewMode === 'simple' ? 'is-simple' : ''}`}>
        <header className="roast-toolbar">
            <div className="flex shrink-0 items-baseline gap-2"><h1 className="text-lg font-bold text-amber-500">Roast Master</h1><span className="text-[10px] text-slate-500">v{packageJson.version}</span></div>
            <nav aria-label="焙煎ツール" className="flex flex-wrap items-center gap-1.5">
                <Button variant="outline" size="sm" onClick={undoLast} disabled={!canUndo}>取り消す</Button>
                <RoastHistory /><CurrentTimelineDialog /><MachineSettingsDialog /><GuideDialog compact />
                <Button variant="outline" size="sm" onClick={() => {
                    try { localStorage.setItem(STORAGE_KEY, viewMode === 'live' ? 'simple' : 'live'); window.dispatchEvent(new Event('roast-view-change')); } catch { /* Keep the current view when storage is unavailable. */ }
                }}>{viewMode === 'live' ? '数値表示' : 'グラフ表示'}</Button>
            </nav>
        </header>
        <div className="roast-preparation"><BeanInfoInput /><span title={session?.machine.probe || '測定位置は機材設定から登録'} className="min-w-0 max-w-[40%] truncate text-[11px] text-slate-500">{session?.machine.probe || '測定位置は機材設定から登録'}</span></div>
        <MetricsPanel />
        <GhostPanel />
        <div className="roast-content">
            <section aria-label="焙煎グラフ" className="roast-chart-area rounded-lg border border-slate-800 bg-slate-900 p-2"><ChartBoard fill /></section>
            <aside aria-label="焙煎の記録と操作" className="roast-operation-area rounded-lg border border-slate-800 bg-slate-900 p-3"><ManualInput /><ControlPanel /></aside>
        </div>
        <footer className={`text-[11px] ${!isPersisted ? 'text-amber-300' : 'text-slate-500'}`}>{!isPersisted ? '端末への保存に失敗しています。JSONでバックアップしてください。' : isRunning ? '記録中：残したいログは「保存して終了」。閉じる・再読み込みは未保存の記録をリセットします。' : '保存済みのログは「履歴・データ」から確認できます。'}</footer>
    </main>;
}
