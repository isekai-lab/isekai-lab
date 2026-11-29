# 勇者の3DGS比較とIdolによる側面補正

2026年11月29日。**Idolの出力に横顔の資料を足す補正は保留。** 採用候補を決める前に、LGMとの差、Idolのステップ数の影響、後頭部の局所変形を調べた。

## ここまでに分かったこと

| 試作 | 観察と残った課題 |
| --- | --- |
| [公式LGMの公開例と勇者](../lgm-public-repro-001/report.md) | 公開例3件を手元で再現した。少年人形とフィギュアは真横で目がフードや腕・髪に隠れる。勇者では−Xの入力で一つだった瞳とまぶたが出力で複数に見える。公開例との違いから、原因を特定するには至らなかった。 |
| [Idol 10ステップ](../idol-lgm-001/report.md) | 正面絵1枚から生成。LGMより正面と斜めの目元が明瞭で、−Xの二重像は見当たらなかった。背面には灰色の丸い面が出た。 |
| [Idol 50ステップ](../idol-lgm-002/report.md) | 同じ正面絵・seed・65,536粒子で、背面の灰色は89.1%から0.0%に減り、目元も保たれた。横では後頭部が丸く、元絵の長い毛先や目の見え方には差が残った。 |
| Idolの毛束を局所変形 | 正面を保ちながら側面の輪郭を動かせた。変更箇所はまだ丸く、元絵の尖った毛先や横顔の造形を再現するところまでは届かなかった。 |

IdolのSDKは単画像入力。横顔は今回の50ステップ版には与えていない。局所変形では、外側の輪郭端が横と背面とで同じ毛先を指すか確認できず、横の張り出しを主目標にした。保留から再開する際は、同じ毛先として両視点で追える目印を先に選び、対応の確かさを確かめるところから始められる。

## 毛束１本の試作

50ステップ版のPLYから、+Xで見える耳の後ろの毛束を一つ選んだ。正面・真横・背面に加え、判定に使わない斜め前後で変形を目視した。

65,536個中341個を選び、位置を動かした。+Xの640px描画で、対象領域の右端が最大19px伸びた。位置だけ変えた版では毛束の根元に細く白い隙間が出た。同じ粒子の楕円を移動方向に少し広げた版では、その筋が目立たなくなり、輪郭は最大25px伸びた。筋周辺で計測した14×18pxの最小アルファは150から220に上がった。目視では膨らみがまだ丸く、元絵の尖った毛先までは再現していない。[調整後の8方向比較](preview.png)

広げた版でも、正面のレンダーは全画面で画素一致。左右・背面の保護範囲も画素一致で、斜め前では目の二重像が増えていない。反対側からは同じ毛束が後頭部の輪郭に現れる。観察は作業担当者による目視。今回は局所変形の実証として保存する。

## 粒子の選び方と移動

50ステップ版の既存640px描画に、毛束候補と、耳・顔・前髪・襟の保護領域を手で印づけた。[座標と移動目標](tuft.json)

各粒子の画素への寄与を、投影した楕円の不透明度と手前の粒子を透過する量から積算した。+Xと背面の双方で候補領域に寄与する粒子を選び、正面・左右・背面のいずれかで保護領域に寄与する粒子を除外した。投影の計算は既存レンダラーに合わせ、判定には色を使わない。

+Xと背面の輪郭の端を同じ毛先として試しに重ねると、既存GSに対応する粒子がなかった。今回は+Xの基準画像で横に長い毛束がある位置を参考に、20pxの水平移動と4pxの垂直移動を目標にした。背面の目標は水平移動をゼロ、垂直移動を4pxとした。最小二乗解の再投影誤差は+Xで2.81px、背面で2.54px。手描きの対応なので、絶対的な毛先の3D位置には使わない。根元と上下端に向かって移動を滑らかに減衰させた。

移動だけの版は選択された行のXYZだけを変更した。隙間を減らした版は同じ行の共分散に、各粒子の移動ベクトルの0.18倍を標準偏差とする成分を足し、スケールと回転へ戻した。両版とも全粒子の色・不透明度と、選択されなかった行の全属性を維持した。

## 保管と復元

Gitにはレポート、再実行コード、基準にしたフラット四面図、各実験の代表画像を置いた。元のPLY、描画画像、計測レシートと、公式デモが返した四面図・PLY・動画は `/Volumes/HOME/isekai-lab/experiments/` 以下のアーカイブにある。外付けのアーカイブは[リポジトリの復元手順](../../../../../docs/experiment-backups.md)で読み出せる。

Idolの627px正面入力も、既存のローカル実行スクリプトが読むため元の場所に残した。

| アーカイブのリポジトリ相対パス | 復元後の主なファイル |
| --- | --- |
| `.local/artifacts/lgm-public-repro-001` | `capture-002/faces-same-cameras.png`、各公式デモのPLYと四面WebP |
| `.local/artifacts/idol-lgm-001` | `input-001/hero-flat-front.png`、`inference-002/hero.ply`、`review-001/four-views.png` |
| `.local/artifacts/idol-lgm-002` | `inference-001/hero.ply`、`review-001/receipt.json`、`step-review-001/faces-10-vs-50.png` |
| `.local/artifacts/idol-hair-refine-001` | `selection-003/selection.png`、`edit-001/hero.ply`、`edit-002/hero.ply` と `comparison.png` |
| `.local/artifacts/idol-weight-cache-001` | Idol SDKの実行に使うHugging Faceの `hub` キャッシュの内容 |

たとえば50ステップ版と毛束試作の元のファイルは、リポジトリルートから次のように復元する。ここでは実験ごとに新規ディレクトリを使用する。

```sh
npm run backup:experiments -- restore .local/artifacts/idol-lgm-002 --to /tmp/isekai-idol-50
npm run backup:experiments -- restore .local/artifacts/idol-hair-refine-001 --to /tmp/isekai-idol-hair
```

Idol自体を再実行する場合は、最後の重みアーカイブの内容を `.local/character-master/idol/hf/hub/` に戻す。SDKと重みのリビジョン、依存関係、生成コマンドは[10ステップ版の記録](../idol-lgm-001/report.md)にある。50ステップ版は同じコマンドに `--steps 50` を指定する。生成の元になった勇者の[フラット四面図](../avatar-flat-gs-001/flat-input.png)はGitにあり、比較に使った勇者のLGM出力はアーカイブ `.local/artifacts/avatar-flat-gs-001` の `flat.ply`。公式LGMの再取得時にはデモの版が変わる可能性があるため、今回と同じ比較には保存した四面図とPLYを使う。

```sh
npm run backup:experiments -- restore .local/artifacts/idol-weight-cache-001 --to /tmp/isekai-idol-weights
idol_hub=.local/character-master/idol/hf/hub
test ! -e "$idol_hub" &&
  mv /tmp/isekai-idol-weights/.local/artifacts/idol-weight-cache-001 "$idol_hub"
```

毛束の試作は、50ステップ版を復元すれば生成済みのPLYから再実行できる。Metalが使える環境でリポジトリルートから実行する。

```sh
idol_base=/tmp/isekai-idol-50/.local/artifacts/idol-lgm-002
idol_output=.local/artifacts/idol-hair-replay-001
idol_python=.local/character-master/gs-refine/venv/bin/python
idol_script=hd-2d/character-lab/work/shared-art/idol-hair-refine-001/experiment.py

"$idol_python" -B "$idol_script" propose "$idol_base/inference-001/hero.ply" \
  "$idol_base/review-001" "$idol_output/selection"
"$idol_python" -B "$idol_script" apply "$idol_base/inference-001/hero.ply" \
  "$idol_base/review-001" "$idol_output/edit" --proposal "$idol_output/selection" --stretch 0.18
```
