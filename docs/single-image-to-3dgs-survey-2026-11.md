# イラスト1枚からの3DGS生成とLGMの比較

調査基準日は2026年11月29日（JST）。

画質を優先するなら **TripoSplat**、手元のMacで試すなら **Idol** が第一候補。線画とフラット塗りに近い条件では、第三者の評価で **初代TRELLIS** がLGMより形状誤差を抑えた。3方式とも、既存のビューアで比較できる3D Gaussian Splatting（3DGS）の `.ply` を出力する。 [TripoSplat](https://github.com/VAST-AI-Research/TripoSplat) · [Idol](https://github.com/speridlabs/idol-sdk) · [TRELLIS](https://github.com/microsoft/TRELLIS) · [Cue3D](https://papers.nips.cc/paper_files/paper/2025/file/976cc04f0cbaad7790ce0d665e44f90f-Paper-Conference.pdf)

## LGMとの直接比較

LGMの単画像パイプラインは、入力から4視点の画像を生成し、それを使って3DGSを再構成する。表の数値は各資料内での **LGM → 比較方式**。評価対象や計測条件は資料ごとに異なる。LPIPSとChamfer距離は低いほど良く、CLIP-IとPSNRは高いほど良い。 [LGM論文](https://arxiv.org/html/2402.05054#S3)

| 方式 | LGMとの比較結果 | 公開実装と動作条件 |
|---|---|---|
| **TripoSplat**（SIGGRAPH 2026） | 入力絵と複数視点のレンダリングの類似度（CLIP-I）が **80.49 → 92.26**。細部に粒子を多く配分し、出力時に粒子数を選べる。 | 推論コードと重みはMIT。公式サンプルはCUDA指定。 [論文・表2](https://arxiv.org/html/2605.16355v1#S4.SS3) · [公式実装](https://github.com/VAST-AI-Research/TripoSplat) |
| **Idol**（SperidLabs、2026） | 開発元の比較で、入力視点のLPIPSが **0.237 → 0.213**。新規7視点の画像類似度と鮮鋭さの指標も改善。同じ比較でH100の処理時間は **1.1秒 → 6.8秒**。 | Apple Silicon対応。公式のM4 MacBook Air計測では、10ステップ・65,536粒子で約4分、既定の50ステップ・262,144粒子で約18分。既定設定には24GBのメモリが必要と記載。 [比較結果・Macでの計測](https://github.com/speridlabs/idol-sdk#benchmark) |
| **初代TRELLIS**（CVPR 2025） | 第三者のCue3DがToys4Kの画像を画風変換して比較。Chamfer距離×1,000は、フラット塗りで **78.25 → 43.76**、線画で **81.51 → 48.04**。 | 公式の検証環境はLinux＋NVIDIA GPU。公式READMEではVRAM 16GB以上が必要。 [Cue3D・付録](https://papers.nips.cc/paper_files/paper/2025/file/976cc04f0cbaad7790ce0d665e44f90f-Paper-Conference.pdf) · [公式実装](https://github.com/microsoft/TRELLIS#prerequisites) |
| **DiffusionGS**（ICCV 2025） | 物体ベンチマークGSOでLPIPSが **0.3003 → 0.1115**。論文内の生成時間は **4.1秒 → 5.8秒**。 | 公開版は著者による再実装・再学習版。上記は論文版の数値。 [論文・表1](https://openaccess.thecvf.com/content/ICCV2025/papers/Cai_Baking_Gaussian_Splatting_into_Diffusion_Denoiser_for_Fast_and_Scalable_ICCV_2025_paper.pdf) · [公開実装](https://github.com/caiyuanhao1998/Open-DiffusionGS) |
| **DiffSplat**（ICLR 2025） | GSOでPSNRが **18.25 → 22.91 dB**、LPIPSが **0.166 → 0.107**。単画像から3DGSを直接生成する。 | 公式コードと学習済み重みを公開。 [論文・表2](https://proceedings.iclr.cc/paper_files/paper/2025/file/6518f9339196e172fa0ceef48a85543a-Paper-Conference.pdf) · [公式実装](https://github.com/chenguolin/DiffSplat) |

## キャラクターラボでの比較案

現行の4面入力LGMでは、入力の目元を揃えても横顔の虹彩の二重像が残った。TripoSplatの論文にも、入力視点はよく合う一方で、人物の背面が暗く崩れた例がある。既存の正面絵をIdolとTripoSplatに入力し、現行の4面入力LGMと同じカメラで次の3点を見比べる。 [現行LGMの検証記録](../hd-2d/character-lab/work/shared-art/avatar-lgm-input-001/report.md) · [TripoSplatの失敗例](https://arxiv.org/html/2605.16355v1#A3)

1. 横顔で虹彩が二重に見えないか。
2. 正面から斜めに回り込んだとき、前髪と眉を見分けられるか。
3. 背面の髪と衣装が、既存の背面絵の形・色・意匠を保つか。

勇者の絵を使ったIdolとLGMの比較を実施した。Idolの50ステップ版は目元と背面の色が改善したが、横顔と髪の形には元絵との差が残った。側面資料を使った局所補正は試作を保留。TripoSplatは実験していない。[実作業と復元の記録](../hd-2d/character-lab/work/shared-art/idol-hair-refine-001/report.md)
