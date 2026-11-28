# 洞窟背景の素材・人工物 改善レポート（2026-11-29）

床石・岩の配色、奥の石組み、古い木橋を、地形チームとの統合へ持ち込む基準として保存した。直近の古材は利用者から「良くなった」と評価された。**素材・人工物のチェックポイントは `ad5c5de`**。床石までの先行チェックポイントは `a00d490`。配置・囲い・標高を担当するテライン成果との実装統合は、まだ行っていない。

次担当は [地形チーム向け引き継ぎ](hd2d-material-terrain-handoff-2026-11-29.md) から開始する。本書は改善の経緯と採用状態をまとめる。

## すぐ確認する

リポジトリのルートで実行する。比較ページは画像と凍結版へのリンクを含み、CLI からも開ける。

```sh
open hd-2d/results/2026-11-29/cave-aged-wood-01/index.html
open hd-2d/iterations/index.html
cat docs/hd2d-material-terrain-handoff-2026-11-29.md
```

- [最新の比較ページ](../hd-2d/results/2026-11-29/cave-aged-wood-01/index.html)
- [改善履歴：30レポート](../hd-2d/iterations/index.html)
- [継続する素材方針・学び](../hd-2d/visual-loop/material-color-direction.md)
- [現在の優先方針](../hd-2d/visual-loop/art-priority.md)
- [同じ配置で目指す表面の参考画](../hd-2d/results/2026-11-28/cave-material-sandwich-01/current-material-paintover-v1.png)

最新の実描画。生成した参考画ではなく、操作可能な Babylon シーンのキャプチャである。

![床・岩・石組み・古材を合わせた最新の実描画](../hd-2d/results/2026-11-29/cave-aged-wood-01/aged/cave-standard-landscape.png)

## 改善の経緯と採用状態

当初の自動反復は、配置やオブジェクト数、暗さを変えても、目標へ近づいたと人間に伝わらなかった。そこで同じ配置の参考画を固定し、一つの素材群ずつ、実際の描画で比較する方式に切り替えた。自動ランナーは停止したままである。

| 段階 | 何を試したか・何が分かったか | 引き継ぐ判断 |
| --- | --- | --- |
| 無照明の比較 | 配置と素材を見分けるため、照明・影・輪郭・後処理を切った | 診断用として保存。最終表現の制約ではない |
| 固定照明・法線 | 形状の面の向きによる明暗で、大きい岩と全体のコントラストが改善 | 以降の素材比較の光を固定。法線マップ追加の効果は全景では小さい |
| 床の normal/height/POM | 同じ素材の凹凸を追加したが、目標の中くらいの石面・目地の説得力には不足 | 美術面の採用は保留。強度だけを上げ続けない |
| 床の石単位の色 | 白っぽい石、灰色、黄土色を石ごとにまとめ、静かな面を残した | 利用者が今後の全体方針として承認。`a00d490` に保存済み |
| 岩の面単位の色 | 床より大きく疎らな灰／茶のまとまりを、既存の岩の面・割れ目に合わせた | 床と共に保持する素材基準 |
| 石組み・階段・橋の部品化 | 既存の位置と支持を元に、石の目地・欠け、木の加工面・端面を作った | 奥の石組みは利用者が強く評価。階段単体の美術承認は未確定 |
| 木の経年感 | 新品のような赤橙色を抑え、灰褐色に。直線と広い加工面を残し、角のみ少し丸めた | 最新の利用者評価で改善を確認。統合へ持ち込む古材基準 |

各段階の比較・入力・採否は [法線／コントラスト](../hd-2d/results/2026-11-28/cave-normal-contrast-01/index.html)、[床凹凸](../hd-2d/results/2026-11-28/cave-floor-relief-01/index.html)、[床の色](../hd-2d/results/2026-11-28/cave-stone-colors-01/index.html)、[岩の色](../hd-2d/results/2026-11-28/cave-rock-colors-01/index.html)、[人工物](../hd-2d/results/2026-11-28/cave-crafted-parts-01/index.html)、[古材](../hd-2d/results/2026-11-29/cave-aged-wood-01/index.html) に保存している。

人工物の初回には裏面カリングによる欠落もあり、面順序・法線を修正してから最終評価した。技術修正と絵の改善を混同しない。人工物全体への親の初期保留判断は履歴に残し、その後の「奥の煉瓦はとてもいい」という [利用者評価](../hd-2d/results/2026-11-28/cave-crafted-parts-01/user-feedback-2026-11-29.json) を石組みの現行判断として優先する。最新の古材の [利用者承認](../hd-2d/results/2026-11-29/cave-aged-wood-01/user-feedback-2026-11-29.json) も追記保存した。

## 今後も保持する作り方

- **色を増やす単位を決める。** 床は石ごと、岩はより大きな面・鉱物のまとまりごと。画素単位の斑点や全体へのランダム色で賑やかにしない。明るい色の小面積と、静かな広い面を両方残す。
- **人工物には加工と使用の痕跡を両立させる。** 木は直線の部材・繊維方向を保ち、小さい歪みと丸い角を加える。石は目地や構造を読み取れる状態で欠けを入れる。歪みや欠けの量だけを増やさない。
- **素材色の判断を照明変更で隠さない。** 固定光で配色と形を確認し、統合後の最終照明は別比較にする。現行 palette の主な改善は、追加の光沢やPOMによるものではない。
- **一度に一素材群を比較する。** 同じ画角・光・配置で、全景と寄りを見る。候補、旧コントロール、採否、次に残す疑問をレポートにする。

これは局所的に有効だった制作知識であり、任意の地形での再現性や目標全体と同等の品質を確認したものではない。

## 実装と再現の凍結点

最新レンダー ID は **`3b7da1668b45ca14`**。前段の人工物版は `cfa66e8bfa42d8b1`。ソースと素材の SHA-256、ページのサイズとハッシュは [identity.json](../hd-2d/results/2026-11-29/cave-aged-wood-01/identity.json) を正本とする。

凍結された操作用HTMLは `.local/artifacts/cave-aged-wood-01/candidate-v1/maps.html`。最新の比較状態は次で開ける。

```sh
open "file://$PWD/.local/artifacts/cave-aged-wood-01/candidate-v1/maps.html?map=cave&surfaceStudy=lit&floorStudy=palette&rockStudy=palette&craftStudy=worn&woodStudy=aged"
```

ファイルURLのクエリを扱えない環境では、最初の比較ページ内のリンクを使う。ビルド後の表示にも同じクエリを渡すが、共有 `hd-2d/dist` は他セッションが更新するため、凍結版と同一と仮定しない。単体 maps HTML は **65,749,433 bytes**。Git外の大容量成果物と再現用ハーネスは `.local/artifacts/cave-aged-wood-01/` に置き、実験バックアップへ登録している。別端末ではバックアップの復元が必要となる。

| 担当 | 主なファイル |
| --- | --- |
| 比較クエリ・適用順・ライフサイクル | [viewer.ts](../hd-2d/src/common/viewer.ts) |
| 固定光・材質クローン・既存モード保持 | [cave-normal-study.ts](../hd-2d/src/maps/cave-normal-study.ts) |
| 床の配色・UV設定 | [cave-floor-relief.ts](../hd-2d/src/maps/cave-floor-relief.ts) |
| 岩のdiffuse差し替え・元atlas維持 | [cave-rock-colors.ts](../hd-2d/src/maps/cave-rock-colors.ts) |
| 元の寸法と配置に基づく石・木の部品 | [cave-crafted-parts.ts](../hd-2d/src/maps/cave-crafted-parts.ts) |
| 共通の表面材質・出自 | [cave-surface-materials.ts](../hd-2d/src/maps/cave-surface-materials.ts) と各assetsのPROVENANCE／LICENSES |

palette/craft/aged は opt-in で、通常表示への既定昇格は行っていない。最新では固定 directional + hemispheric light を使い、fog・影・輪郭・post・DoF・光沢を追加していない。NNによるトゥーン処理も今回の範囲外である。

## 検証の範囲

最終ソースで root の build・typecheck・42 tests、HD-2D の build・typecheck・65 tests が通過。[validation.json](../hd-2d/results/2026-11-29/cave-aged-wood-01/validation.json) にログとハッシュを記録した。今回のコミット／文書化ではソースがその検証済みハッシュと一致することを再確認した。

- native Chrome の実描画は最終12画面。古材の横・縦2画面に加え、旧人工物・raw・町／森・旧litの10コントロールが以前のPNGと完全一致した。
- 古材の画像差分は木橋の領域内に限定され、広めに取った橋領域の外は変更0。石のgeometry hashは旧／default／agedで一致した。
- runtime 26項目、report 10項目を通過。4回の再構築でもtexture数44、live buffer数757が増加しないことを確認した。
- 古材は自作木材画像を元に生成した1候補。彩度と角の形状を同時に変更しており、それぞれの寄与を独立に証明した実験ではない。

スマホ実機、Safari、GPU性能・ロード時間、別の地形への再現性、独立した美術採点は未検証。木口の年輪、接合部の割れ、踏み面の摩耗は専用に描き分けていない。画像には描かれた明暗があり、厳密なアルベド分離や物理的経年再現は主張しない。

## テライン側へ渡す際の要点

**次の作業は一地点の統合確認。** テラインが生成する歩行面一枚と階段または橋一基に、今回の素材と部品を適用し、囲い・高さ・通路・支持を保った実描画を出す。床の色、岩atlas、木材の方向がその地形で正しく読めた後に範囲を広げる。

現行コードは既存洞窟のmaterial/mesh名を使うため、そのまま任意のterrainへ適用できない。特に床のUV密度と、元の岩モデル専用のatlasを切り分ける必要がある。共通化する境界、元の支持寸法、適用・破棄順、必要な検証は [引き継ぎ本文](hd2d-material-terrain-handoff-2026-11-29.md) に具体化した。

素材の出自は、記録済みCC0写真ベースの石／岩と、プロジェクト独自の生成素材を区別して管理する。ゲームのスクリーンショットは目標の観察に使い、テクスチャとして切り出していない。古材の入力と生成プロンプトは [asset-provenance.json](../hd-2d/results/2026-11-29/cave-aged-wood-01/asset-provenance.json) と [image-prompts.json](../hd-2d/results/2026-11-29/cave-aged-wood-01/image-prompts.json) に残した。
