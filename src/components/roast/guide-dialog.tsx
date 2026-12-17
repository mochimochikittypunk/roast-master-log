'use client';

import { Dialog, DialogContent, DialogTrigger, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function GuideDialog({ compact = false }: { compact?: boolean }) {
    return <Dialog>
        <DialogTrigger asChild><Button variant="outline" size={compact ? 'sm' : 'default'} className="border-slate-700">使い方</Button></DialogTrigger>
        <DialogContent className="max-h-[90vh] overflow-auto bg-slate-950 text-slate-100 border-slate-700">
            <DialogHeader><DialogTitle>焙煎ログの使い方</DialogTitle><DialogDescription className="text-slate-400">記録して、振り返って、次の焙煎に活かせます。</DialogDescription></DialogHeader>
            <ol className="list-decimal space-y-4 pl-5 text-sm text-slate-300">
                <li>豆・投入量と、必要なら焙煎機・温度計の設定を入力します。投入温度を入力して「焙煎を開始」を押します。温度は省略もできます。</li>
                <li>温度を入力し「記録」またはEnterを押した時刻で保存します。過去に測った温度を入力するときだけ計測秒を指定してください。「現在時刻に戻す」で通常の記録に戻せます。</li>
                <li>「黄変」「1ハゼ開始」は温度なしで即記録します。手動記録がなければ、温度が上昇して170℃・203℃に達した時刻を自動記録します。火力は0〜100%で入力し、Enterまたは欄外で確定します。±1ボタンは即記録します。間違いは「取り消す」で戻せます。</li>
                <li>「排出・保存して終了」で履歴に追加します。味のメモを残し、「履歴・データ」でグラフや時系列を確認できます。PNG・JSON・CSVを書き出せます。</li>
                <li>履歴から「この条件で次の焙煎」を選ぶと、豆・投入量・測定位置と初期火力を引き継ぎます。参考曲線と次の操作を見ながら記録できます。在庫の豆は改めて選択してください。</li>
            </ol>
            <p className="text-xs text-amber-200">「保存せず終了・リセット」で操作ミスの記録を破棄できます。在庫は減算しません。ブラウザを閉じる・ページ離脱・再読み込みでも進行中の記録はリセットされます。残したい場合は必ず保存して終了してください。</p>
            <p className="text-xs text-orange-300">RoR予測：実測2点以上・5秒以上の間隔から、最新実測以降の予測温度をオレンジの点線で毎秒描きます。最後の実測から120秒で延長を止め、新しい実測で再開します。予測値は保存や自動イベント判定には使いません。</p>
            <p className="text-xs text-amber-200">保存先はこのブラウザです。認証・在庫連携は現在停止中です。クラウド同期はしません。JSONを定期的にバックアップしてください。別端末ではJSONを読み込めます。</p>
            <p className="text-xs text-slate-400">自動イベントは記録した温度間から到達時刻を推定し、「自動」と表示します。投入直後の高温や下降中には記録しません。自動記録後も手動ボタンで時刻を変更できます。</p>
            <p className="text-xs text-slate-400">再読み込み後に未保存の焙煎は再開しません。グラフの点は実測で、参考温度の数値は記録間の補間です。機材や測定位置が違う場合は、同じ数値をそのまま再現目標にしないでください。</p>
        </DialogContent>
    </Dialog>;
}
