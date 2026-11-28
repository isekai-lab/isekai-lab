# レイヤー付き地形パイプライン試作

AI agentが保存可能なマップJSONを作り、以後をルールで生成する試作です。洞窟の足場・川・橋・石段を題材にしています。

最新は [形状研究06](iterations/target-06/index.html) です。研究05の大きな岩塊・尾根・棚を保ち、上面から崖へ折れる縁を局所的に丸めました。土の縁は岩より広く柔らかくし、岩壁へ回り込む形状として独立レビューで局所採用しています。[拡大した前後比較](../dist/terrain-rim-compare.html) も用意しました。質感・照明は固定で、色のブレンドは未実装です。

```text
参考画像・制作指示
  → AI agent：材質マスク／各層の頂点heightmap／構造物の配置をJSON化
  → 検証：寸法・配列長・高さ・材質ID・オブジェクト範囲
  → 決定的コンパイル：地表・露出した崖・水面・UV・法線
  → 材質生成／橋・階段などの部品展開
  → オフライン3D表示・メッシュ／高さ画像の書き出し
```

## 開く

リポジトリルートから実行します。Node.js 24以上、依存は既存のものを使います。

```sh
node hd-2d/terrain-pipeline/scripts/build.mjs
npm run hd2d:preview
```

`http://127.0.0.1:4310/terrain-pipeline.html` を開きます。生成された `hd-2d/dist/terrain-pipeline.html` は直接開くこともできます。外部API・CDN・画像取得は不要です。

画面でレイヤー表示、視点、ワイヤーフレーム、高さ表示を確認し、別のJSONを読み込めます。元データは [洞窟の作例](examples/cave.agent.json) と [上下に重なる足場](examples/stacked.agent.json)。今回のAI段階はこの会話のCodexが担当しました。アプリ内からLLMへ自動接続する機能は今回の範囲に含みません。

## データと生成物

```sh
# JSON → メッシュ・高さPNG・単体HTMLをまとめて生成
node hd-2d/terrain-pipeline/scripts/run.mjs
# コンパイルだけ行う場合
node hd-2d/terrain-pipeline/scripts/compile.mjs
# 任意の入力と出力先
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/examples/stacked.agent.json /tmp/stacked-terrain
```

`run.mjs` は任意のJSONパスと出力ディレクトリを引数に取れます。`generated/viewer.html` を直接開くと、そのJSONを内包した3D画面が動きます。材質は画面起動時にルールで生成し、「Export textures (6 PNG)」で保存できます。`build.mjs [map.json] [output.html]` で任意のJSONだけを単体HTML化することもできます。

`generated/` に地形メッシュJSON、地形OBJ、各層の16bit高さPNG・8bit占有マスク、復号スケールを記録したmanifestを出します。JSONの浮動小数点高さが正本です。16bit画像はmanifestのmin/rangeで復元できる量子化出力です。空セルと高さ0は占有マスクで区別します。

`scene.meshes.json` の構造物はパラメータのまま保持します。橋の板や階段の段などはビューアの共通ルールで展開します。OBJは地形と水面のみです。

| レイヤー | 入力 | 役割 |
| --- | --- | --- |
| terrain | セルごとの材質ID＋共有頂点の高さ＋下面の高さ | 地表、穴、露出した崖、独立した上下の面 |
| water | 占有セル＋水位 | 地形から独立した水面 |
| objects | 種類、中心、基準高さ、寸法、回転 | 橋、階段、灯、結晶、柱、箱、鍾乳石 |

材質IDは0=空、1=岩、2=石、3=土、4=苔、5=木です。セルは `z*width+x`、高さ頂点は `z*(width+1)+x` の順です。高さ配列の長さは `(width+1)*(depth+1)`。セル幅と構造物の寸法は同じワールド単位です。橋はローカルX方向、階段はローカル+Zへ登ります。回転はY軸のラジアンです。

これはTiledを参考にした独自形式です。TMX/TMJの直接読み込み、無限マップ、反転GID、Tiledの全機能互換は未実装です。[型定義](src/contracts.ts)と[JSON Schema](map.schema.json)を参照してください。配列間の整合や総数の上限はコンパイラが追加検証します。

## AI agentで次のマップを作る

[agent向け入力仕様](agent-brief.md)、型定義、Schemaをagentに渡し、別のJSONを作らせます。JSONが検証を通らなければ、エラーメッセージを返してデータを修正させます。その後は同じコンパイラ・材質生成・部品ルールで進みます。

形の表現力が足りない場合は、途中のagentへ「不足する共通ルール」と失敗サンプルを渡す設計です。今回の試作に自律的な追加agent呼び出し・自動修正ループはありません。

## 検証

```sh
npx tsc -p hd-2d/terrain-pipeline/tsconfig.json
node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts
# Playwrightのインストール済みモジュールを指定できる環境で実行
PLAYWRIGHT_MODULE=/path/to/playwright-core node hd-2d/terrain-pipeline/scripts/capture.mjs
PLAYWRIGHT_MODULE=/path/to/playwright-core node hd-2d/terrain-pipeline/scripts/verify-offline.mjs
```

横1280×720・縦393×852の実レンダー、読込と書出しの確認結果は [試作レポート](evidence/index.html) に保存しています。[独立レビュー](evidence/review.json)は機能試作として採用、美術目標への到達は保留です。ファイルURLによるオフライン起動と、別入力JSONを内包したHTMLも確認しています。ヘッドレスChromeによる描画で、スマホ実機の性能検証ではありません。

## 現段階の制約

- 参考画像の美術水準には未到達です。格子由来の岸の輪郭、大きな平面、岩の造形・材質の反復が残ります。
- 各地形層は高さ場＋周囲の断面です。下面の蓋は未生成です。複雑な洞窟天井、横穴、連続した張り出しを自由に彫るボリューム地形ではありません。
- 高さPNGの外部読込、法線／roughnessテクスチャ、PBR、地形LOD、衝突／ナビゲーション出力は未実装です。
- 経路接続はagentが配置します。橋・階段の端点を地形に自動適合させる仕組みや意味的な経路検証は次段階です。

生成素材は今回のコードによるオリジナルの手続き的テクスチャです。参考画像のピクセル、既存ゲームのアセット、既存洞窟の素材は使っていません。Babylon.jsはApache-2.0で、単体HTMLにライセンスを内包しています。既存の洞窟背景、自動改善ランナー、キャラクター作業には統合していません。

## 形状の規則と担当の境界

`terrain.profile` の `contour` はセル中心の内外情報から輪郭を再構成します。`section` は `[{at:0,offset:0}, ... , {at:1,offset:0}]` という降下割合・実寸オフセットの列で、崖の断面を指定します。正が外への張り出し、負が内へのえぐれです。穴や薄い足場を壊さないよう、同じ領域の境界から許容幅を計算します。断面の折れ目は法線を分け、隣接する面の位置は一致させます。値は [型定義](src/contracts.ts) と [Schema](map.schema.json) を参照してください。

`edgeScale` / `edgeStrength` による境界調整は、法線表示で細かな縦筋が増えたため不採用です。再現用に任意の実験パラメータとして残していますが、現在の作例では使用しません。

今回の採用メッシュは [形状研究06の生成出力](../../.local/artifacts/terrain-shape-target-06/generated/manifest.json) です。質感担当は同ディレクトリの `scene.meshes.json` の `positions` / `normals` / `uvs` / `indices` と材質IDを利用できます。形状の不具合は [形状の引継ぎ](iterations/state.json) に分けて記録し、任意の3Dオブジェクト追加で埋め合わせない方針です。


`selectiveSection` は任意の実験機能です。`span`（実寸幅）、`coverage`（外周に占める範囲上限）、`maxEvents`、`minRunLength`、`baseInset` で広い境界断面を限定します。ただし [研究04](iterations/target-04/review.json) では、棚を消して単純な押出しへ戻る結果になり、美術上は不採用です。現在の既定作例では使いません。機能・テストの合格を、そのまま自然な岩の証拠にはしません。

細かな連続ノイズの材質別の効かせ方と、同じ上面内の異材質の馴染ませは [将来の形状案](iterations/target-04/user-shape-ideas.json) に記録しています。外周の土→岩の縁の形状は研究06で試作しましたが、一般的な材質ブレンドは未実装です。


`profile.rim` は露出した上端の実寸の丸めです。`width` が内側へ影響する幅、`drop` が縁を下げる量、`variation` が連続した強弱です。岩の大きな切断面や石造物の角を保ちつつ、土の上面が岩壁へ接する縁を丸くできます。元の高さ場とマスクは保持し、実際の丸め後の高さは生成メッシュに入ります。同じ上面内の異材質を色で混ぜる機能ではありません。詳細は [agent仕様](agent-brief.md) と [06の引継ぎ](iterations/target-06/geometry-handoff.json) を参照してください。

## 祭壇横の二層テスト

チェックポイント `de0e2f4` の洞窟を保ち、別作例として下の床・四本柱・上の床・横階段を追加しました。上下で35セルの範囲が重なり、床間の最小空間は約2.21、上階の厚みは0.25です。[記録](iterations/target-07/index.html)。これは多層形状の機能試験で、歩行・衝突判定の実装ではありません。

```sh
node hd-2d/terrain-pipeline/iterations/target-07/author-multilevel.mjs
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/examples/cave-multilevel.agent.json hd-2d/dist/terrain-multilevel.html
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/examples/multilevel.fixture.json hd-2d/dist/terrain-multilevel-isolated.html
```

プレビュー起動後のURL：`http://127.0.0.1:4310/terrain-multilevel.html`。単体の下面は `http://127.0.0.1:4310/terrain-multilevel-isolated.html?view=under`。`Underside` ボタンでも下から確認でき、`test-upper-floor` のチェックを外すと下層を見られます。

床の下面は `terrain.bottomCap:true` で生成します。対象は `profile` のない石造などの地形層で、岩の変形済み下面を閉じる機能ではありません。フラグ省略時の形は変わりません。
