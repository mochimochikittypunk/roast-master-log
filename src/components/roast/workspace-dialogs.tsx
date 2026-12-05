'use client';

import { useRoast } from '@/context/roast-context';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { RoastTimeline } from './roast-history';

export function MachineSettingsDialog() {
    const { session, setMachine } = useRoast();
    if (!session) return null;
    return <Dialog><DialogTrigger asChild><Button variant="outline" size="sm">機材設定</Button></DialogTrigger>
        <DialogContent className="bg-slate-950 border-slate-700 text-slate-100"><DialogHeader><DialogTitle>焙煎機・温度計の設定</DialogTitle><DialogDescription>設定は焙煎開始前に変更できます。</DialogDescription></DialogHeader>
            <p className="text-sm">Loring Smart Roaster · 火力 0〜100%</p>
            <label className="text-sm text-slate-300">温度計・測定位置<Input disabled={session.status !== 'ready'} value={session.machine.probe} maxLength={200} onChange={e => setMachine({ ...session.machine, probe: e.target.value })} className="mt-2" /></label>
        </DialogContent>
    </Dialog>;
}
export function CurrentTimelineDialog() {
    const { session } = useRoast();
    if (!session) return null;
    return <Dialog><DialogTrigger asChild><Button variant="outline" size="sm">時系列ログ</Button></DialogTrigger>
        <DialogContent className="sm:max-w-3xl max-h-[85dvh] overflow-auto bg-slate-950 border-slate-700 text-slate-100"><DialogHeader><DialogTitle>今回の時系列ログ</DialogTitle><DialogDescription>実測温度、イベント、火力の変更を時刻順に表示します。</DialogDescription></DialogHeader><RoastTimeline session={session} /></DialogContent>
    </Dialog>;
}
