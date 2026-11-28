# HD-2D 洞窟：素材・人工物から地形チームへの引継ぎ（2026-11-29）

## すぐ使う要約

`ad5c5de` の素材チェックポイントは、現行の洞窟ビューアで承認済みの床石、灰褐色の岩、背面石組み、古材の橋を確認するためのものです。最初の接続は地形の一枚の歩行面と、その面に接続する階段または橋一基だけに限定してください。terrain は配置・囲い・高さ・歩行支持を所有し、素材側は見た目と部品化を所有します。既存の viewer、map、geometry をコピーしないで、terrain が出す頂点・法線・UV・surface role と object の寸法を、そのまま Babylon の新規 Mesh と明示的な材質バインドへ渡します。固定照明で旧コントロールとのスクリーンショット／ハッシュを比較し、形と見た目が独立して変わることを確認してから範囲を広げます。

## 目的と境界

- これは統合の実装ではなく、次担当向けの作業境界と証拠の引継ぎである。renderer 統合、既定昇格、地形変更はこの時点で行わない。
- terrain チームの所有物は、レイアウト、閉じた囲い、床高・天井高、地形法線、歩行路・衝突の支持条件、橋／階段の設置位置である。
- 素材チームの所有物は、床石・岩・石組み・木材の見え方、既存の人工物を元にした部品化、材質ごとの texture transform、固定照明下の比較である。
- 現在の terrain は形状能力の採用であり、洞窟美術の最終採用ではない。target-13 は経路、入り江、張り出し、前景の能力を採用し、目標美術は保留している（[state](../hd-2d/terrain-pipeline/iterations/state.json)）。
- 現在の素材承認も最終的な洞窟全景の承認ではない。古材、背面石組み、白／灰／黄土の床石、灰／茶の岩の局所的な見え方が対象である。

## 素材側の凍結点と証拠

- 対象レンダー ID は `3b7da1668b45ca14`。凍結表示は `.local/artifacts/cave-aged-wood-01/candidate-v1/maps.html`。
- 再現 URL は `?map=cave&surfaceStudy=lit&floorStudy=palette&rockStudy=palette&craftStudy=worn&woodStudy=aged`。
- 証拠の正本は `hd-2d/results/2026-11-29/cave-aged-wood-01/{identity,validation,handoff}.json`。先行比較は `hd-2d/results/2026-11-28/cave-{rock-colors,crafted-parts,stone-colors}-01`。
- 最新の利用者承認と保持対象は [user-feedback-2026-11-29.json](../hd-2d/results/2026-11-29/cave-aged-wood-01/user-feedback-2026-11-29.json) に記録する。
- 実施済み検証は root 42、HD-2D 65、native 12（旧コントロール完全一致 10 を含む）、runtime 26、report 10。
- native Chrome の ANGLE/Metal 実レンダーは確認済み。ただし実機スマホ、Safari、GPU 性能計測、独立した美術採点は未実施。自動 runner は停止済みで、既定への昇格はしていない。
- 材質入口と条件の連鎖は [viewer.ts](../hd-2d/src/common/viewer.ts)、表面材質は [cave-surface-materials.ts](../hd-2d/src/maps/cave-surface-materials.ts) を参照する。

## 観測済みの現行 terrain 準備度

- 以下は 2026-11-29 の共有作業ツリーを読んだ状態である。terrain の記録上のチェックポイントは `ef264d0`（target-12）。target-13 を含む未コミットの地形作業は素材コミット `ad5c5de` に含めていない。統合時に terrain 担当の採用点を再確認する。
- [README](../hd-2d/terrain-pipeline/README.md) の地形パイプラインは、JSON から決定的に `CompiledMesh` を生成する。mesh は `positions`、`normals`、`uvs`、`colors`、`indices` を持つ。
- `cave-volume` は `surfaceRole: floor | wall | ceiling` を出せる。通常 terrain は material ID 0〜5、object は bridge / stairs 等の記述子である（[contracts.ts](../hd-2d/terrain-pipeline/src/contracts.ts)）。
- viewer は各 `CompiledMesh` を Babylon `Mesh` にして、surface role のある地形を専用の cave material へ割り当てる（[entry.ts](../hd-2d/terrain-pipeline/src/entry.ts)）。ただし現在の cave material は手続き texture と `backFaceCulling=false` を使う試作表示である。
- target-13 は歩行保護帯、張り出し、低い前景まで検証済みだが、材質ブレンド、PBR、衝突／ナビゲーション出力、橋端点の自動適合は未実装である。
- この段落は現状の観測であり、「terrain schema と素材 API が既に相互運用できる」という意味ではない。

## なぜ単純コピーが危険か

- 現行 [viewer.ts](../hd-2d/src/common/viewer.ts) は `createWorld()` の固定洞窟名、walk、actor、比較クエリ、ライトの停止までを一体で組み立てる。terrain の JSON renderer を置換するものではない。
- `applyCaveSurfaceMaterials()` は `caveSoil`、`caveStep`、`masonry`、`wood`、`caveModuleRock`、`caveBoulderRock` と、固有の mesh 名を直接探す。terrain の material ID と object 名には対応しない。
- 床比較は `south-approach-shelf-top`、`middle-route-shelf-top`、`raised-destination-shelf-top`、`dirt-joined-path` の四つだけを固定名で選ぶ（[cave-floor-relief.ts](../hd-2d/src/maps/cave-floor-relief.ts)）。
- 人工物比較は `stairs`、`wood-bridge`、`ruin` の親と、`stair-step`、`bridge-deck`、`bridge-rail`、`bridge-post`、`bridge-pier`、`broken-wall`、`ruin-column`、`fallen-stone` の接頭辞を必要とする（[cave-crafted-parts.ts](../hd-2d/src/maps/cave-crafted-parts.ts)）。
- よって map／geometry／viewer のコピーは、terrain の高さ・支持・UV・ライフサイクルを上書きし、偶然の名前一致に依存する。接続用の明示 adapter を小さく作る方が安全である。

## 提案する最小 adapter 境界

- 入力は terrain の一つの `CompiledMesh` と、対応する `surfaceRole`、material ID、元の `uvs`／`normals`、および一つの `TerrainObject` に限定する。
- adapter は `Mesh` を作り、元の position/index/normal/UV を無変更で投入する。材質選択だけを role と ID から行う。
- 最初の対応表は `floor + stone/dirt → 床石 palette`、任意の `wall/ceiling + rock → 別途用意する tileable な role material` とする。その材質がない間は terrain の既存材質を保つ。
- `RockFace` と `Boulder` の palette は、元の authored mesh と atlas UV にだけ結び付く（現行材質名は `caveModuleRock` と `caveBoulderRock`）。任意の terrain wall/ceiling や片方の atlas へ流用しない（[cave-rock-colors.ts](../hd-2d/src/maps/cave-rock-colors.ts)）。
- bridge/stairs は terrain object の中心、幅、奥行、高さ、回転を source support とする。素材側の古材／石積みは、その transform の複製を親にして置き、元 object を非表示にするか明示した proxy に置換する。歩行データは変更しない。
- 既存の人工物置換は end ring を固定し、支柱も元 support transform から導出する。新しい橋端点や支柱位置を素材側で推測しない。
- 現行 cave の bridge pier は比較上 `centerY=-0.84`、高さ `2.04` だったが、これは source-derived な一例である。terrain の実際の support をこの値で上書き・固定しない。

## 呼出しと破棄の順序

1. terrain を compile し、対象一枚の Mesh と一つの stairs または bridge proxy を生成する。
2. 地形側が root、walk／支持、元材質、Mesh の所有者となる。ここで position、normal、UV、親 transform を記録する。
3. 人工物を使う場合だけ、source proxy を作って `applyCaveCraftStudy(world, "aged", agedWoodUrl)` と同等の置換を適用する。現行関数をそのまま呼ぶには上記の名前契約を満たす必要がある。
4. 次に `applyCaveSurfaceStudy(world, "lit", "palette", "palette")` と同等の表面バインドを適用する。craft を先に入れる理由は、material guard が部品の元ロールも通常の洞窟 geometry として検査するためである。
5. 固定の directional + hemispheric light を設定し、local cave light、fog、shadow、postprocess、bloom、DOF、AA は停止する。これは現在の比較基準であり、最終照明ではない。
6. 現行で確立した teardown 順は craft dispose、surface-study dispose、terrain root／world dispose である。これは適用順の逆だからではなく、各 handle の所有物を安全に戻す順である。texture を共有した material clone を先に破棄して元 texture を dispose しない。

比較用の光は directional 方向 `[-0.48, -1, 0.30]`、強度 `1.65`、色 `#fff0cc`、hemispheric 強度 `0.18`、色 `#b7d0d0`、ground `#40535a`。specular／reflection は黒／無効とし、光沢を加えない。数値の正本は [cave-normal-study.ts](../hd-2d/src/maps/cave-normal-study.ts)。

## UV、法線、面の注意

- geometry の UV は不変に保つ。adapter は terrain の UV 規約から texture transform へ明示的に変換し、床の目標密度を `0.359375 repeat/gameunit`（約 `2.7826 gameunit/tile`）として合わせる。任意入力に source transform をそのまま複写するだけではない。
- 現行の床は洞窟 prism top が world / 3.2、joined path が world / 7.5 であるため、表面材質は `1.15` と path 用 `2.6953125` の別 transform で上記密度を揃える。この数値を terrain 全体の定数にしてはいけない。
- rock palette は source texture の `u/v scale`、offset、角度、wrap、gamma、level、sampling を複写する。atlas の UV 領域と wrap を変えない。
- terrain compiler は Babylon 向けの面順序と法線を既に出す。人工物の生成面は `builtinBox` の前面 winding を基準にし、法線を計算する。見えない面の対症療法として全材質を両面表示にしない。
- terrain viewer が cave surface に限定して `backFaceCulling=false` としているのは現状の表示設計であり、統合後の blanket double-side の根拠ではない。閉じた面、裏面、断面を slice ごとに確認する。

## 安全な材質・texture 所有権

- `StandardMaterial.clone()` 前に texture slot を外し、clone 後に元 texture を共有する既存方式を保つ。RawTexture の余分な GPU allocation を残さない。
- adapter が作った palette／floor／aged wood texture は adapter が所有し、dispose 時にだけ破棄する。terrain の手続き texture、source material、Mesh は terrain 側の所有物である。
- rock palette は置換前の diffuse texture を保存して復元してから replacement texture を dispose する。floor clone も material と owned texture を区別する。
- `guardCaveMaterialBinding` 相当の geometry invariant を統合 slice にも残す。材質 pass が transform、geometry、normal、UV、source alpha を変えないことを確認する。

## 最初の統合 proof（範囲を増やさない）

1. 採用済み target-12、または terrain 担当が選んだ後続候補の、一つの歩行可能 floor slice と、その端にある stairs または bridge 一基を選ぶ。別の洞窟面、遠景、追加の岩 scatter は含めない。
2. slice の `CompiledMesh` と object descriptor を adapter へ渡し、床石 palette、必要なら aged wood を適用する。任意の地形壁には既存材質を保持し、RockFace/Boulder palette は元モデルが対象に含まれる場合だけ使う。囲い、標高、歩行路、support transform は不変量比較で維持する。
3. 同じ camera、固定光、同じ viewport で、材質なし／表面のみ／人工物ありを撮影する。旧コントロールのスクリーンショットと hash を記録し、floor/normal/wire view も残す。
4. native layout 比較では、位置・高さ・歩行帯・bridge/stair 支持が変わらないことを見る。look 比較では、色・atlas・木材・石積みだけが変わることを見る。
5. `npm run build`、`npm test`、`npm run typecheck` に加え、HD-2D の `npm run hd2d:build`、`npm run hd2d:typecheck`、`npm run hd2d:test`、terrain の `npx tsc -p hd-2d/terrain-pipeline/tsconfig.json` と `node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts` を実行する。必要なら README の capture／offline verify を追加する。
6. fixed-light proof が通ってから、別作業として最終 lighting を導入する。材質・形状・照明を同一比較で同時に変えない。

proof の合格条件は次だけである。

- 対象 slice の position、index、normal、UV、親 transform と walkway/support の不変量に差がない。
- adapter が作った Mesh と texture を dispose しても、terrain を再描画できる。
- native layout と look の比較画像、hash、使用した query／camera／viewport を同じ evidence に残す。
- build、typecheck、両方の test が通る。これらは最終洞窟美術、実機性能、ゲーム衝突の合格を代替しない。

## 参照、出自、保存

- terrain の入口は [README](../hd-2d/terrain-pipeline/README.md)、大容量成果物の復元表は [ARTIFACTS.md](../hd-2d/terrain-pipeline/ARTIFACTS.md)、現状判断は [state.json](../hd-2d/terrain-pipeline/iterations/state.json)。
- 地形の mesh 契約は [contracts.ts](../hd-2d/terrain-pipeline/src/contracts.ts)、描画の実装境界は [entry.ts](../hd-2d/terrain-pipeline/src/entry.ts)。
- 素材 source とライセンス／hash は floor/rock coverage と上記 evidence JSON に記録する。記録済みの Poly Haven CC0 入力／derivative と、この試作で生成・記録した wood/floor asset は使用できる。既存ゲーム画像や参照画像の pixel、出自未記録の素材をコピーしない。
- 大きい HTML、capture、generated mesh、OBJ は Git に追加せず `.local/artifacts/<experiment-id>/` に保存し、[実験バックアップ手順](../docs/experiment-backups.md) に登録する。Git には source、判断、hash、代表画像だけを残す。

## 未解決事項と次担当への確認

- terrain object descriptor は現行 craft の名前付き source hierarchy を提供しない。そのため craft 関数を呼ぶための小さな proxy adapter が必要で、既存 schema の相互運用は未確認である。
- `surfaceRole` は cave-volume にあり、通常 terrain の床／崖を同じ粒度で分類する API は未確定である。最初の slice で role mapping を明文化する。
- 物理 collision／navigation は terrain README で未実装である。ここでいう「歩行支持」は geometry/walkway 検証を指し、ゲーム内衝突の合格を意味しない。
- 実機スマホ・Safari・GPU 性能計測・独立美術評価は未実施のままである。統合 proof の合格後にも、最終洞窟美術の承認を宣言しない。
