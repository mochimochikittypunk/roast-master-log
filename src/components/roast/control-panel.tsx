'use client';

import { useState, useRef } from 'react';
import { useIntegrationAuth } from '@/context/integration-context';
import { toPng } from 'html-to-image';
import { useRoast } from '@/context/roast-context';
import { createSupabaseClient } from '@/lib/supabase-client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export function ControlPanel() {
    const { session, isRunning, start, stop, discard, logPhase, currentGas, setGas, beanId, beanWeight, newRoast, setNotes } = useRoast();
    const { getToken, userId } = useIntegrationAuth();
    const [busy, setBusy] = useState(false);
    const [discardOpen, setDiscardOpen] = useState(false);
    const endingRef = useRef(false);
    const [message, setMessage] = useState('');
    if (!session) return null;
    const ended = session.status === 'ended';
    const machine = session.machine;

    async function handleStop() {
        if (endingRef.current) return;
        endingRef.current = true;
        if (!stop()) { endingRef.current = false; return; }
        setBusy(true);
        setMessage('焙煎を終了しました。在庫連携を確認中…');
        try {
            if (userId && beanId && Number(beanWeight) > 0) {
                const token = await getToken({ template: 'supabase' });
                const supabase = await createSupabaseClient(token);
                const { data, error } = await supabase.from('inventory').select('stock_weight_kg, name').eq('id', beanId).single();
                if (error || !data) throw new Error(error?.message ?? '在庫が見つかりません');
                const amount = Number(beanWeight) / 1000;
                if (!Number.isFinite(data.stock_weight_kg) || data.stock_weight_kg < amount) throw new Error('在庫が不足しています');
                const { data: updated, error: updateError } = await supabase.from('inventory').update({ stock_weight_kg: data.stock_weight_kg - amount }).eq('id', beanId).eq('stock_weight_kg', data.stock_weight_kg).select('id');
                if (updateError) throw updateError;
                if (!updated?.length) throw new Error('別の操作で在庫が変更されました');
                const { error: historyError } = await supabase.from('inventory_history').insert({ user_id: userId, inventory_item_id: beanId, item_name: data.name, type: 'CONSUME', amount_delta: -amount });
                if (historyError) { setMessage('在庫は更新しましたが、在庫履歴の記録に失敗しました。焙煎ログは履歴で確認できます。'); return; }
            }
            setMessage('焙煎を終了しました。「履歴・データ」から確認・書き出しできます。');
        } catch {
            setMessage('焙煎を終了しました。在庫連携は完了していません。在庫を確認してください。');
        } finally { setBusy(false); endingRef.current = false; }
    }
    async function savePng() {
        setBusy(true);
        try {
            const target = document.getElementById('roast-workspace');
            if (!target) throw new Error('画面が見つかりません');
            const dataUrl = await toPng(target, { cacheBust: true });
            const link = document.createElement('a');
            link.download = `roast-log-${session!.id}.png`;
            link.href = dataUrl;
            link.click();
            setMessage('PNGを書き出しました。時系列データはJSONから書き出せます。');
        } catch { setMessage('PNGの書き出しに失敗しました。焙煎データは履歴から確認できます。'); }
        finally { setBusy(false); }
    }
    const events = session.events;
    return <div className="space-y-2">
        <Dialog open={discardOpen && isRunning} onOpenChange={setDiscardOpen}>
            <DialogContent className="bg-slate-950 text-slate-100 border-slate-700">
                <DialogHeader><DialogTitle>保存せずに終了しますか？</DialogTitle><DialogDescription className="text-slate-300">今回の温度・イベント・火力の記録を破棄し、タイマーを0:00に戻します。履歴への保存と在庫の減算は行いません。保存済み履歴と豆・機材の設定は残ります。</DialogDescription></DialogHeader>
                <DialogFooter>
                    <DialogClose asChild><Button variant="outline">記録を続ける</Button></DialogClose>
                    <Button variant="destructive" onClick={() => {
                        if (discard()) {
                            setDiscardOpen(false);
                            setMessage('保存せず終了し、リセットしました。在庫は変更していません。');
                        }
                    }}>保存せずリセット</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
        <fieldset disabled={ended || busy} className="space-y-1">
            <label htmlFor="gas-value" className="block text-xs text-slate-300">{ended ? '火力' : 'Loring 火力'}（{machine.gasUnit}）</label>
            <div className="flex items-center gap-2">
                <Button aria-label="火力を1%下げる" variant="outline" onClick={() => setGas(Math.max(0, currentGas - 1))}>−1</Button>
                <Input id="gas-value" aria-label="火力（%）" type="number" inputMode="decimal" min={0} max={100} step="any" key={currentGas} defaultValue={currentGas}
                    onBlur={e => {
                        const value = Number(e.currentTarget.value);
                        if (!e.currentTarget.value.trim() || !Number.isFinite(value) || value < 0 || value > 100) {
                            e.currentTarget.value = String(currentGas);
                            setMessage('火力は0〜100%で入力してください。');
                            return;
                        }
                        setGas(value);
                    }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} className="h-9 min-w-0 flex-1 text-center text-lg font-mono" />
                <span>{machine.gasUnit}</span>
                <Button aria-label="火力を1%上げる" variant="outline" onClick={() => setGas(Math.min(100, currentGas + 1))}>+1</Button>
            </div>
            <p className="text-xs text-slate-400">{ended ? '保存された火力の値です。' : '0〜100% · Enterまたは欄外で確定'}</p>
        </fieldset>
        {session.status === 'ready' && <Button onClick={() => { setMessage(''); setDiscardOpen(false); start(); }} className="w-full h-10 bg-green-700 text-base">焙煎を開始</Button>}
        {isRunning && <>
            <div className="grid grid-cols-2 gap-2">
                <Button disabled={events.some(e => ['Yellow', 'Dry End'].includes(e.name) && e.source !== 'temperature')} onClick={() => logPhase('Yellow')} className="h-10 bg-yellow-700">黄変</Button>
                <Button disabled={events.some(e => ['1st Crack', 'First Crack'].includes(e.name) && e.source !== 'temperature')} onClick={() => logPhase('1st Crack')} className="h-10 bg-red-700">1ハゼ開始</Button>
            </div>
            <p className="text-xs text-slate-400">未入力なら黄変170℃・1ハゼ203℃で自動記録。</p>
            <Button onClick={handleStop} disabled={busy} variant="destructive" className="h-10 w-full text-sm">排出・保存して終了</Button>
            <Button onClick={() => setDiscardOpen(true)} disabled={busy} variant="outline" className="h-9 w-full border-slate-600">保存せず終了・リセット</Button>
            <p className="text-[10px] leading-4 text-amber-200">閉じる・再読み込みで未保存の記録はリセットされます。</p>
        </>}
        {events.some(e => e.source === 'temperature') && <p role="status" className="text-xs text-amber-200">{events.filter(e => e.source === 'temperature').map(e => `${e.name === 'Yellow' ? '黄変' : '1ハゼ'} ${e.temperature}℃（温度から自動推定）`).join(' / ')}</p>}
        {ended && <>
            <p className="text-sm text-emerald-400">終了済み · 履歴に記録しています</p>
            <Dialog><DialogTrigger asChild><Button variant="outline" className="w-full">味・評価・次回のメモ</Button></DialogTrigger>
                <DialogContent className="bg-slate-950 border-slate-700 text-slate-100"><DialogHeader><DialogTitle>味・評価・次回のメモ</DialogTitle><DialogDescription>入力内容は保存済みの焙煎に反映されます。</DialogDescription></DialogHeader>
                    <textarea aria-label="味・評価・次回のメモ" value={session.notes} onChange={e => setNotes(e.target.value)} maxLength={10000} rows={5} className="w-full rounded border border-slate-700 bg-slate-900 p-3 text-sm" />
                </DialogContent>
            </Dialog>
            <div className="grid grid-cols-2 gap-2">
                <Button onClick={savePng} disabled={busy} variant="outline">PNG保存</Button>
                <Button onClick={() => { setMessage(''); newRoast(); }} disabled={busy}>次の焙煎</Button>
            </div>
        </>}
        {message && <p role="status" className="text-xs text-slate-300">{message}</p>}
    </div>;
}
