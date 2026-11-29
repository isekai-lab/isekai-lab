# 勇者の正面絵1枚をIdolに渡す

2026年11月29日。比較項目は、横から見た瞳の二重化、斜めから見た前髪と眉、背面の髪と衣装。[単画像3DGSの調査](../../../../../docs/single-image-to-3dgs-survey-2026-11.md)

## 結果

Idolは正面から斜めまで、瞳、まぶた、眉、前髪の輪郭をLGMよりくっきり保った。−X付近でLGMに見える目元の縦筋の重なりは、確認したIdolの描画では見当たらない。−Xの真横で見える瞳の幅は狭く、前髪との重なり方にも横顔の資料との差がある。[8方向の顔比較](preview.png)

横や後ろに回ると、Idolでは前髪の奥に濃い灰色の丸い面が広がり、参考の背面絵にある茶色い毛束が大きく欠けた。マントの赤と金の縁は背面にも出るが、横から見たマントの広がりや袖、手の見え方は参考と違う。LGMは提供した横・背面の髪の形と茶色をよく保つ一方、目や衣装の境界ににじみが出る。

640px描画の頭部付近 `x=215..424, y=32..177` で、被覆率200/255以上の画素のうち、RGBの最大と最小の差18以下・各値が40超155未満の灰色を数えた。Idolは正面0.1%、−X60.2%、+X58.8%、背面89.1%。LGMは背面0.0%。この指標は灰色の面が高い不透明度で描かれていることを確認するためのもので、髪らしさの得点ではない。

今回の設定は1枚・seed 42の一回分。Idolは65,536粒子、LGMは33,574粒子。Idolのサンプリングは20分47秒、初期化から書き出しまでの実測は21分56秒だった。Idolの既定設定の画質については別の計測が必要。

## 出力

ローカルから整理した出力の復元は[保管と復元の記録](../idol-hair-refine-001/report.md#保管と復元)を参照。

- `.local/artifacts/idol-lgm-001/review-001/faces.png` は正面・斜め・真横・背面の頭部比較。
- 同じディレクトリの `four-views.png` は正面・左右・背面の参考絵、Idol、LGMを並べた全身比較。
- `idol-input-replay.png` はIdolの前処理画像と推定カメラによる再描画。Idolが推定したpitchは約4.9°。画角と距離をモデルの出力値で使うため、画面上の大きさには差がある。
- 元のIdol PLYは `.local/artifacts/idol-lgm-001/inference-002/hero.ply`。推論・描画レシートにも入力と出力のハッシュを記録した。

## 入力と比較条件

- 既存LGMが実際に受け取った[フラット四面図](../avatar-flat-gs-001/flat-input.png)の左上627×627pxを取り出し、色と座標を保ったままIdolに渡した。LGMには同じ正面と追加の左右・背面の3枚がある。元の立ち絵からポーズなどを作り替えた経緯は[勇者の初期記録](../master-001/report.md)にある。
- IdolはSperidLabsの公式SDKの `synthetic` 設定。最初の試験は10ステップ、65,536粒子、seed 42。論文比較に記載された既定設定は50ステップ、262,144粒子。[公式SDK・MPSの計測条件](https://github.com/speridlabs/idol-sdk)
- まずIdolが推定したyaw、pitch、距離、画角から、入力に対応する視点を描き直す。比較レンダーは両モデルを同じ垂直画角49.1°、水平の正面・左右35°・60°・90°・背面で描く。Idolの正面の向きは推定yawを使用。モデルが別の単位で出力されるため、Idolの表示上の身長をLGMの正面に合わせてカメラの距離を調節する。カメラ行列はレシートに保存する。
- レンダラーはLGMの比較で使ったMetal版。IdolのPLYに含まれる法線列だけを比較用のコピーで除き、位置、回転、スケール、色、不透明度は同じ値を読む。元のPLYを保存する。[Idolのカメラ実装](https://github.com/speridlabs/idol-sdk/blob/52e558a77b8a4d5a59c68dcf1472a3b4f9ecd11a/idol/camera.py) · [PLYの出力](https://github.com/speridlabs/idol-sdk/blob/52e558a77b8a4d5a59c68dcf1472a3b4f9ecd11a/idol/gaussian.py)

先に行った[公式LGMの再現](../lgm-public-repro-001/report.md)では、公開例3件を現在の公式デモで実行し、出力された四面図を同じローカルLGMに通して見え方を確認した。少年人形とアニメ調フィギュアは、真横で目がフードや腕・髪に隠れた。勇者は真横でも目が見え、入力で一つだった目元が−Xの出力では重なった。

## Macでの実行

SDKは `52e558a77b8a4d5a59c68dcf1472a3b4f9ecd11a`。モデル本体をSperidLabsの公開重み、画像エンコーダーをLibreYOLOがライセンス付きで再配布するDINOv3のbfloat16版、VAEをSDKが対応するFLUX.2-klein-4Bの公式配布に固定した。16GiBのMacで、Torch 2.9.1の既存環境にIdol用の依存だけを追加した。勇者の入力画像はローカルで処理した。[Idolの重み](https://huggingface.co/speridlabs/idol) · [DINOv3の配布元と精度](https://huggingface.co/LibreYOLO/LibreDINOv3vith16plus/blob/e849a3492905c6dabc89758042bf1402770fb4e6/README.md) · [公式VAE](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/tree/main/vae)

最初の推論は生成ステップ1のAttentionで、MPSが約4.5GiBの一時領域を確保できずに終了した。再実行ではクエリの行を512行ずつ計算した。各行が参照するキーと値は全件保持し、近似や学習済み重みの変更は加えていない。

## 再実行

既存のローカルSDK・重みと互換依存が揃った状態で、リポジトリルートから実行する。出力には未使用のディレクトリ名を指定する。

```sh
base=.local/artifacts/idol-lgm-001
runtime="$PWD/.local/character-master/idol"
mesh_python=.local/character-master/gs-refine/venv/bin/python
code=hd-2d/character-lab/work/shared-art/idol-lgm-001
candidate="$base/inference-003"

env PYTHONPATH="$runtime/torch29-tensordict:$runtime/overlay" \
  HF_HOME="$runtime/hf" HF_HUB_OFFLINE=1 PYTORCH_ENABLE_MPS_FALLBACK=1 OMP_NUM_THREADS=4 \
  "$mesh_python" -Bu "$code/run_idol.py" "$base/input-001/hero-flat-front.png" "$candidate"

"$mesh_python" -B "$code/compare.py" "$candidate/hero.ply" "$candidate/camera.json" \
  "$candidate/idol-input.png" .local/artifacts/avatar-flat-gs-001/flat.ply \
  hd-2d/character-lab/work/shared-art/avatar-flat-gs-001/flat-input.png "$base/review-002"
```
