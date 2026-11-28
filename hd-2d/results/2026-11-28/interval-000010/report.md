# 洞窟の階段素材

2026-11-28 JST · interval-000010 · 素材限定方針の第2回

階段素材の初案と修正版を棄却し、前回の採用版 `616d8003873f7cd9` を維持した。初案では横画面の段を追いやすくなったが、明るい四角の反復が目立った。修正版は周囲の石色に近づいたものの、縦画面の斑点の反復が残り、縮小すると踏面と蹴上げが一枚の面に見えた。

## 比較した画面

固定参考画は同じ配置の材質外観を推定した生成画。階段には推定時の平坦な面が残っている。今回の図版はローカルで比較し、実行時の素材は別に制作した。[固定参考画](../cave-material-sandwich-01/current-material-paintover-v1.png)

累積比較の初期実画面は `7772d41a9124fe24`、今回の変更前は `616d8003873f7cd9`。前回のHTMLと撮影記録の同一性を確認し、変更前の6条件を元の撮影時刻のまま再利用した。[初期の横画面](../cave-surface-02/candidate/cave-standard-landscape.png) · [初期の縦画面](../cave-surface-02/candidate/cave-light-portrait.png) · [前回の撮影記録](baseline/manifest.json)

候補の初案は `bfb248b707aca198`、修正版は `02a7665940e3e350`。横は1280×720の標準、縦は393×852の軽量。どちらもDPR 1、静止時刻0、素材色と形のみ。既存の素材画像に含まれる描き込みは残る。[初案の横](variants/pass1/capture/cave-standard-landscape.png) · [初案の縦](variants/pass1/capture/cave-light-portrait.png) · [修正版の横](candidate/cave-standard-landscape.png) · [修正版の縦](candidate/cave-light-portrait.png)

## 段の見え方と判定

- 初案は小さな石畳粒を4つの広い色面に描き替えた。横は段を追いやすくなったが、縦では直角の塗り分けが市松模様に見えた。横384px・縦168pxの縮小でも、明るい階段だけが周囲の石から浮いた。[初案の横の拡大](variants/pass1/crops/landscape-stairs.png) · [初案の縦の拡大](variants/pass1/crops/portrait-stairs.png)
- 一度の修正で四分割を除き、暖灰色の地に大小の色むらと短い擦れを置いた。横は地色の差が弱まったが、上面と側面に同じ丸い斑点が繰り返された。縦の側面では特に斑点が目につき、縮小した両画角で段の境目を読めなかった。[修正版の横の拡大](variants/repair1/crops/landscape-stairs.png) · [修正版の縦の拡大](variants/repair1/crops/portrait-stairs.png) · [横の縮小](variants/repair1/crops/landscape-small.png) · [縦の縮小](variants/repair1/crops/portrait-small.png)

二案とも同じボックスUVを各面で使うため、段鼻に対応する座標へ置いた擦れだけで面の読み分けを作るのは難しかった。今回の候補は採用基準に届かなかった。橋や石積み、経路に新たな欠落は見当たらなかった。

## 制作方法と出自

石階段の角へ欠けを集中させる方法と、上面を一つの色域として扱う方法を調べた。修正時は、中間色を重ねて面の内部にむらを作る方法を試した。[制作調査](research.json) · [修正時の調査](research-repair1.json)

画像2点はオリジナルの手続き的な石材色。再生成スクリプトと出自を保存した。既存の石畳と足場を目視で色の基準にした。固定参考画と調査図版の画素は使用していない。既存のPoly Haven岩素材とCC0ライセンスは従来のものを使用した。[初案の出自](implementation/PROVENANCE-stair-stone-v1.md) · [修正版の出自](implementation/PROVENANCE-stair-stone-v2.md)

## 検証と復元

- 固定ソースと参照のSHA-256が一致した。候補2案の洞窟の横・縦で、素材適用前後の形状ハッシュは前回と同じ `b95c7217916f0743`。これは素材適用時の局所検査。[比較JSON](comparison.json) · [初案の比較JSON](variants/pass1/comparison-cave.json)
- ChromeのANGLE/Metalで各案の洞窟2画面を撮影した。美術判定は親の目視。棄却後の新規の街・森4画面、PCとモバイルのUI・人物回帰、スマホ実機、独立採点は未実施。[撮影記録](candidate/manifest.json)
- ルートのビルド・型検査・42テスト、修正版の隔離環境でHD-2D全3ページのビルド・型検査・65テストが通過した。隔離環境のマップHTMLは撮影した修正版とバイト一致した。[検証記録](validation.json)
- 通常の `dist/maps.html` は前回採用版のまま保持し、作業した素材ヘルパーだけを凍結済みの採用ソースに戻した。新規の2テクスチャはハッシュを照合して結果側へ保存し、実行側から外した。[復元記録](selection.json) · [棄却した修正版の単体HTML](maps.html)

制作スキルは今回の開始時点の版を保存した。参照プロバイダーのコミットは記録と一致し、既存の変更済みノートは参照しなかった。任意の日本語文章スキル2件は利用できなかった。

## 次の試行

前回採用版を基準に、洞窟の足場側面の既存UVに大小の角張った岩面と短い斜めの割れを描く素材を1案作る。素材色のみの横・縦画面で、細い縦筋の反復が弱まり、足場の縁が読みやすくなるかを確かめる。方針の第3回で初期版・固定参考画に対する累積結果を確認する。[次の素材の調査](research-next.json)
