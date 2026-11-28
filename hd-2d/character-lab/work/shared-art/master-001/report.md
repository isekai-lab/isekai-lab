# 高品質マスター試行 master-001

2026-11-27。**制作・推論・描画・評価を完了。GS方向の研究を継続し、高品質3Dマスターの本採用は保留。** 元絵と各方式へ渡す共通原型は更新していない。

元絵の勇者をTポーズ化し、4方向の設計図から実際のGaussian Splattingを2案生成した。Mac上で実行できる制作経路と、再開できるCLI・固定モデル・画像・推論receipt・独立評価を残した。PLYには位置だけでなく、色、透明度、異方性スケールと回転があり、ビューアはそれを実描画する。

| 候補 | 入力と実結果 | 独立した美術判断 |
| --- | --- | --- |
| [初回GS](viewer.html) | [4方向図](hero-tpose-views-v1.png) → 31,297 splats / 1,752,993 bytes。MPSワークフロー12.45秒。 | [不採用](gs-review.json)。顔のノイズ、輪郭の二重化、画風の損失、ポーチの左右矛盾。 |
| [入力修正版GS](candidate-002/viewer.html) | [修正版4方向図](candidate-002/hero-tpose-views-v2.png) → 34,366 splats / 1,924,857 bytes。同条件のMPSワークフロー18.56秒。 | [不採用](candidate-002/gs-review.json)。入力の画風とポーチ配置は改善したが、顔のぼけ、斜めのマントの残像、側面の筋や外縁の乱れが残る。 |

時間はファイル確認・前処理・モデル読込・推論・書出しを含む各receiptの値で、純粋なGPU forward時間や性能ベンチマークではない。両案ともモデル側のdriver割当観測値は約5.05GBで、ピーク測定ではない。GPU不足による失敗ではなく、今回は元絵の外観を保つ品質が問題になった。

## 元絵とTポーズ

[元絵](../../../../art-rsi/runs/loop-03/candidate/hero.png)は不変の魅力・顔・画風の基準。[正面Tポーズ案](hero-tpose-front-v2.png)を作り、剣は別部品とするため手から外した。マントに隠れる身体と背面の形は補完であり、原画から観測した形ではない。

生成した正面PNGには低いalphaの背景残りがある。透過修正の再生成でも完全には解消しなかったため、今回のGSには白背景の4方向図を使った。四分割・縮小・正規化はモデルの入力処理としてメモリ内で行い、原PNGは変更していない。[入力レビュー](input-review.json)、[カメラ規約による追加監査](input-camera-audit.json)、[画像・指示一覧](art-assets.json)に根拠を残した。最初のレビューの誤った横顔判定も削除せず訂正を保存している。

今回の画像生成は内蔵imagegenを4回使用した。指示は [正面](prompt-tpose.txt)、[透過修正](prompt-cleanup.txt)、[初回4方向](prompt-views.txt)、[4方向修正](candidate-002/prompt.txt)。元絵の既存RSI実行とは別の制作記録である。

## 手法と比較の限界

[既存手法の比較](methods.md)を踏まえ、Macで実行可能なLGMを今回の経路に選んだ。公開標準実装はCUDA向けなので、学習済みGaussian推定器を変えず、CUDA描画器を必要としないMPSラッパーを用意した。重み・コード・関連ソースを固定し、strictな重み読込と注意機構の数値整合を検証した。

4方向図は生成された設計参照で、校正済みカメラの撮影データではない。初回のポーチはカメラ方位で見ると左右が矛盾し、修正版で直した。画像生成に元絵の描画感と複数の整合性修正を同時要求したため、改善があっても一要因の効果とは断定できない。

1枚直接生成方式と多視点方式の実出力比較、GSと曲面の比較は未実施。今回の結果から多視点の優位性、GS一般の限界、ローポリより優れることを証明していない。静止GSであり、リグ、アニメーション、パーツ差し替え、LoD、メッシュ抽出、再照明も未検証。

## 検証と採否

- [推論receipt](inference-receipt.json)、[修正版receipt](candidate-002/hero-gs-v2.receipt.json)、[PLYの実データ検証](ply-validation.json): 正しいスキーマ・データ長・有限値・ほぼ単位長の回転を確認。
- [初回撮影](capture-receipt.json)、[修正版撮影](candidate-002/capture-receipt.json): 各6枚、PC1280×900と縦390×844、方位0/45/90/180/270。ページ例外・外部通信・横はみ出し0。物理スマホや実機FPSは未測定。
- [操作確認](candidate-002/interaction-qa.json): マウスとタッチエミュレーションで方位選択・回転を確認、背景ボタンを操作。初回の固定待機による不明な判定失敗と、撮影時のCSP待機・カメラ符号の修正は [attempts](attempts/) に保全。
- root build/typecheckと42テストは通過。テストのlocalhost待受が最初サンドボックスで拒否されたため制限外で再実行。GSビューアのTypeScript検査・bundle生成・モデルsetupのcheck-onlyも通過。

実行用ラッパーは研究用として採用し、修正版4方向図は暫定入力として保持する。独立担当は両GSを厳しいマスター基準では不採用とした。一方、ユーザーは「GSすごいクォリティー高いね」と評価し、二重像の除去を次の課題に挙げた。親はこの評価を受け、**GS方向の研究は継続、本採用は保留**とする。[親レビュー](parent-review.json)は元の独立判定を変更しない。盲検ではない。元絵の静止画を現在の美術基準に保ち、旧ローポリ実験や3方式の既存証拠を更新しない。

## 次の一周と再開

同じプロンプト修正を繰り返す段階は終える。ユーザーの指摘を受け、次は元GSを保存したまま、弱い除去で浮遊成分が減るかを先に比較する。[フィルタリング調査](cleanup-research.md)で、薄い点の除去と不整合な像の再構成を分ける。フィルタ済みGSの実験はまだ行っていない。局所的なSuperSplat編集も候補にし、対応環境なら公式WebMCP、そうでなければcomputer useでのGUI操作を検証する。こちらも未実行。残る二重像には再最適化・表面拘束・別のGSモデルを検討する。[次の計画](next-plan.json)ではTRELLISの1枚/複数画像入力を候補に挙げた。別モデルの品質、無料GPUへの適合、拡張機能の利用条件は未検証。Colabは [現行の制限と運用案](resource-options.md) を確認してから通常のノートブックで試す。今回はクラウド実行・有料利用を行っていない。

モデルの準備・依存条件は [LGM CLIのREADME](../../../tools/lgm-mps/README.md)。固定済み入力で再生成する場合の例:

```sh
python3 hd-2d/character-lab/tools/lgm-mps/setup.py --check-only
python3 hd-2d/character-lab/tools/lgm-mps/lgm_mps.py infer \
  --sheet hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-tpose-views-v2.png \
  --output /tmp/hero-master-next.ply --device mps
```

既存のPLY・receipt・画像・評価へ上書きせず、次の候補用ディレクトリを作る。ビューア生成は `node .../master-001/build-viewer.mjs <PLY> <出力ディレクトリ> <4方向PNG>`、撮影は `python3 .../master-001/capture.py <出力ディレクトリ>`。共通の[handoff](../handoff.json)と[スコアカード](../../../SCORECARD.md)から続ける。
