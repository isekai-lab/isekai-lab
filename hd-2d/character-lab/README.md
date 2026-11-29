# キャラクター三方式の並行比較

このセッションで共通基盤を固定し、3つの別セッションで方式別の実装とRSIを進める。最終的な2D／3D表示は、同じ入力・動作・場面の結果を見て選ぶ。

通常ビルドに必要なソースと素材は Git に含める。過去の `work/` にあるビューア・モデル・全撮影画像を開く場合は、欠けている実験ディレクトリを同じ相対パスのアーカイブから復元する。[バックアップと復元](../../docs/experiment-backups.md)

2026-11-29に[GSのメッシュ化と穴埋め実験を区切った](../../docs/character-gs-mesh-repair-2026-11-29.md)。[共通ビュアー](paint-viewer/index.html)で元GS・メッシュ化直後・首と肩の局所補修後を同じ角度で比較できる。小さな隙間は縮んだが、薄い形状と凹凸が残り美術採用は保留。自動ループは停止したまま、再開時の入力・実装・検証記録をレポートに残した。

現在の共通画面は元絵の静止画を美術基準として表示する。ローポリ版は `?sharedModel=v2` から見る比較実験に留め、各方式の必須入力にしない。[共通美術 第1周の結果](work/shared-art/cycle-001/report.html) と [ガウシアン等の次の調査](work/shared-art/cycle-001/research-direction.md) を参照。

[マントと手のパーツ実験 rig-002](work/shared-art/rig-002/report.md)を実施した。[単体HTML](work/shared-art/rig-002/implementation/run-004/viewer.html)でマントを着脱し、自然・開いた掌・握り手をモーションと時刻に合わせて交換できる。アバター側のマントなし身体と独立マントを統合し、腕が布を引っ張る誤結合を避けた。手GSは試作品として別ファイルにも保存。最終32ケースとPC／タッチ58操作が合格し、表情・装備の新しい握り位置は次段階に分けた。

[リグ・アニメ rig-001](work/shared-art/rig-001/report.md)を完成した。[単体HTML](work/shared-art/rig-001/implementation/run-008/viewer.html)で既存A1の歩行・待機・手振り、関節操作と保存を試せる。最終44ケースとPC／タッチ画面の34操作チェックが合格。マントの筋や足元の乱れなど元GS由来の限界を保持し、本番美術の合格とは分ける。

2026-11-28の次工程は[入力・リグ・パーツ・NN描画の計画](../../docs/character-gs-development-plan-2026-11-28.md)。既存A案でリグを試し、顔ランドマークを含む入力ガイド改善と別セッションの小規模NN学習を並行する。先に座標・ID・変形と描画マップの契約を揃え、大量の教師生成は小さな結合テスト後に行う。このセッションでの従来の陰影・輪郭追加は停止する。

3方式は仮素体で最初の技術検証を実施した。一方、共通素体の美術品質は目標に届いていない。現在は方式別の拡張を待ち、**元絵の魅力を保持できる制作経路を先に確かめる**。

[高品質マスター試行 master-001](work/shared-art/master-001/report.md) では、Tポーズ4方向図から実GSを2案生成し、Macで再実行できる [LGM CLI](tools/lgm-mps/README.md) と [回転ビューア](work/shared-art/master-001/candidate-002/viewer.html) を作った。独立担当は両案を厳しいマスター基準では不採用としたが、ユーザーはGSの見た目を高く評価した。GS研究を継続し、本採用は保留する。元絵を現在の美術基準として維持し、[次の計画](work/shared-art/master-001/next-plan.json) では二重像・浮遊成分の控えめな除去を先に検証する。別モデルや1枚/複数画像の比較は後続候補として保持する。無料Colabは現行の利用条件に沿って後続で検証する。

[GS追加最適化 master-002](work/shared-art/master-002/report.md) では、4方向図を先に点検し、透明度だけを参照画像へ合わせ込むMac用CLIと[前後比較ビューア](work/shared-art/master-002/viewer.html)を用意した。参照誤差は下がったが、見た目の改善は明確でなく候補は保留。GS路線を継続し、[次は広がりだけの小さな補正](work/shared-art/master-002/next-plan.json)を検討する。

[master-003](work/shared-art/master-003/report.md) では、上下を含む[固定40視点の左右比較](work/shared-art/master-003/paired-captures/comparison.html)と[実GSの回転比較](work/shared-art/master-003/comparison/viewer.html)を用意した。外周線を除いた入力では黒い縁が減ったが形状改善は保留。新たな下方向画像は2案とも投影が合わず学習へ入れなかった。[球面評価](tools/gs-orbit/README.md)と[監査付き追加最適化](tools/gs-refine-mv/README.md)を再利用し、次は投影を拘束した参照生成から再開する。

[master-004](work/shared-art/master-004/report.md) では、真上と手・顔の接写へ評価を組み直し、[35視点の前後比較](work/shared-art/master-004/inspection/paired-gallery-001/comparison.html)を作った。手だけに71点を追加したが、裂け目が残るため独立判定も不採用。次は連続した部位表面を形状の支えにし、その上にGSの質感を載せる。撮影の描画同期を改善した一方、カメラごとの奥行きソート要求の確認は追加強化が必要。元の基準GSを保持する。

[master-005](work/shared-art/master-005/report.md) では、閉じた手の表面からGSを初期化し、Macで実際に色を最適化した。自由な色学習は未知方向にむらを作り、材質・連続性を制約した案で軽減したが、手の造形が単純なため美術面は不合格。[元GSとの比較](work/shared-art/master-005/inspection/gallery-baseline-vs-regularized-001/comparison.html) と [学習方法の比較](work/shared-art/master-005/inspection/gallery-naivefinal-vs-regularized-001/comparison.html) を残した。全身素体や形状最適化は未実施。次は初期形状そのものを改善する。

[手の5周比較](work/shared-art/hand-study-001/README.md)では、一定の肌色、カプセル初期形状、監査した上下図による被覆学習、丸い厚み、GS密度を順に検証した。[comparison.html](work/shared-art/comparison.html)を各周の撮影・評価後に更新する。平坦な肌色で色むらを除去し、GS密度追加で薄い抜けを減らした一方、指が塊状に見えるため美術採用は不合格。元表面メッシュはGS初期化用に限り、ランタイムでのメッシュ混在はユーザー指示で行わない。

[master-013](work/shared-art/master-013/report.md)で全身を一体のまま2案実行した。[3D比較](work/shared-art/master-013/implementation/official-run-001/viewer-final-001/viewer.html)で、A「線・陰影を除いた画像からGS化」とB「元GSの形を固定して全点RGB合わせ」を切り替えられる。63枚の独立撮影ではAが比較的すっきりし、Bは色の筋・白い縁が残った。Aを次の共通描画実験の候補として保持する。後付け陰影・輪郭は今回まだ追加していない。

[master-012の報告を訂正](work/shared-art/audit-m012-fullbody-001/claim-correction.md)：渡したHTMLと検査した版は一致したが、手以外の身体は元の陰影・線をほぼ残し、弱い色補正を重ねただけだった。「全身適用できた」という完了報告と、顔だけへ進む判断を取り消す。[比較表](work/shared-art/comparison.html)も訂正済み。3Dの周回操作は実装された一方、全身の地色・陰影・輪郭の分離は未達。

[master-011](work/shared-art/master-011/report.md)では、ユーザーが許容したミトンを固定し、[GSのまま陰影・輪郭を切り替える試作](work/shared-art/master-011/implementation/viewer.html)を作った。手の色だけを照明で変えられる一方、現在の全体輪郭は既存の線や透けを強調するため、元絵の復元としては不採用。次は描くべき線の選別と、全身の地色・法線・描線を分ける条件を整える。

初回の[共通基盤の検証記録](work/foundation/report.md) と [各方式と共通改善の現在地](SCORECARD.md) を区別している。

## 担当を分ける

| セッション | 所有する実装 | 初回の作業 | 依頼書 |
| --- | --- | --- | --- |
| このセッション：統合 | 共通素体・動作・契約・カメラ・照明・ビルド・比較基準 | 各方式が受け取る共通入力を固定し、成果を統合する | このREADMEと [契約](AGENTS.md) |
| 1：ランタイム2Dパーツ | `src/tracks/parts-2d/`、`work/parts-2d/` | 部位画像・支点・描画順で共通動作を再生する | [parts-2d](handoffs/parts-2d.md) |
| 2：ランタイム3D | `src/tracks/realtime-3d/`、`work/realtime-3d/` | 共通の部位別3D素体を直接再生する | [realtime-3d](handoffs/realtime-3d.md) |
| 3：3Dから事前レンダーして2D表示 | `src/tracks/prerender-2d/`、`work/prerender-2d/` | 共通素体を事前に連番化し、画像だけで再生する | [prerender-2d](handoffs/prerender-2d.md) |

同じチェックアウトで、ディレクトリの所有権を分ける。各依頼書を新しいセッションに渡せる。各担当は他担当の変更を戻さず、共通ファイルの変更はこのセッションへ提案する。依存追加・共通設定・配信も統合担当が扱う。背景の自律改善や、キャラクター静止画の既存記録には手を入れない。

## 共通基盤と最初の比較

最初の入力は、出自を記録したオリジナルの簡単な人物素体。高さ1、足元中央が原点、右手系・Y上・前方+Zとし、待機・歩行・手振り、4方向、2つの外見差分を共有する。時刻を外から指定でき、停止・巻き戻し・同じ時刻の再表示ができることを先に確かめる。

人物の目標表示は高さ96 CSS pxで、寄り表示も確認する。固定した斜めカメラ、基準照明、床と遮蔽確認の柱を使い、照明変更は別の診断条件として扱う。初回の2つの外見は配色差分で、髪形や装備形状の交換、服のフィットを実証するものではない。それらは方式別の次のサイクルで扱う。最終的な骨格をこの素体へ固定するものではない。大型モンスターは人物の比較後に、体型ごとの構造で別に試す。

共通ソースは `src/seed.ts`。`CHARACTER_SOURCE`、`APPEARANCE_PRESETS`、`MOTION_CLIPS`、`samplePose` と、3D用の `createSeed3D`／`applySeedPose` を公開する。実際の型は `src/contracts.ts` を読む。カメラ・光源・表示寸法は `src/presets.ts` の `PRESENTATION_PRESET` と `orthographicHalfSpan` を共用する。初回の素体は硬い部位を動かす技術用の仮素材で、スキニング・既存モーションのリターゲット・元絵の立体化を実証するものではない。

**3担当はこの同じ入力から同時に始められる。** 事前レンダー担当は、ランタイム3D担当の実装を待つ必要がない。共通の素体と動作を直接使って書き出す。新しい造形や動作を採用するときは、統合担当が次の共通版を固定し、対象方式を同じ版で再比較する。

初回の仮素材には、歩行時の接地や関節の連続性を保証する仕組みがない。隙間・浮き・足滑りは共通素材由来の限界も含めて記録し、各方式の欠点として一括しない。

この段階で答えるのは「受け渡し、再生、差し替え、照明・遮蔽が成立するか」。仮素材の見栄えから最終方式を選ばない。技術がつながったら、現在の村人・勇者を美術基準として、分割・隠れた部分の補完・立体化の研究を各方式へ接続する。

## ビルドと確認

リポジトリのルートから実行する。

```sh
npm run character:build -- --track shared
npm run character:preview
npm run character:typecheck
npm run character:test
```

共通確認用は `http://127.0.0.1:4312/character-shared.html`。配布物はこのlabの `dist/` に生成する単体HTMLで、背景の `hd-2d/dist/` とは分ける。背景のCloudflare配信へ自動では追加しない。

各方式が `src/tracks/<ID>/adapter.ts` に名前付き `adapterFactory` を公開すると、ビルドが自動で検出する。共有レジストリを編集する必要はない。

```sh
npm run character:build -- --track parts-2d
npm run character:build -- --track realtime-3d
npm run character:build -- --track prerender-2d
npm run character:build -- --track all
```

方式別HTMLはそれぞれ `dist/character-<ID>.html`。ローカル配信は1つのサーバーを共有して各HTMLを開ける。別サーバーが必要なら `PORT=4313 npm run character:preview` のようにポートを変える。未実装の方式を指定したビルドは失敗として扱い、共通の仮人形をその方式の実装として表示しない。ビルドは排他制御を使うため、競合したら先の処理が終わってから再実行する。ロックを勝手に削除しない。

## 方式ごとのRSIと統合評価

固定した初回条件は [technical-v1.json](protocols/technical-v1.json)、共有入力の固定版は [shared-inputs-v1.json](protocols/shared-inputs-v1.json)、現在地は [統合スコアカード](SCORECARD.md) を読む。各方式のサイクルは自分の `work/<ID>/` に保存する。

1. 問い、基準、共通入力と自分の素材のハッシュ、今回の変更、採用条件を保存する。
2. 範囲を限定して実装し、失敗した素材や準備処理も残す。
3. 同じ動作時刻・カメラ・向きで撮影し、関節、接地、読みやすさ、照明、遮蔽を観察する。
4. 実測できた容量・テクスチャメモリ・再生負荷・準備時間を、条件付きで記録する。未測定は不明とし、0で埋めない。
5. 候補の採否と理由、未解決点、次の一手と担当をスコアカード・引き継ぎへ残す。

初回は各方式1サイクルで区切る。担当の自己レビューと独立評価は区別し、独立評価が未実施なら美術面の方式選定を保留する。親の統合比較は、各担当が都合よく変更した場面ではなく、同じ固定条件で行う。

事前レンダーの準備時間とランタイムの描画負荷は別に計測する。基準照明での見栄えと、照明変更への対応力も分ける。スマホ実機を使っていなければ実機性能は未検証とする。候補の採用、運用上の完了、最終方式の選択を一つの判断へまとめない。

既存の `art:iterate` は静止画3題材の固定形式なので、この方式比較の結果をそこへ無理に入れない。初回は同じ反復の考え方と最小の記録を使い、共通化できた機械的な検査を後からツールへ移す。

## 最初の共同到達点

**2つの外見を持つ人物が、同じ待機・歩行・手振りを、3方式それぞれで再生できること。** その結果から、元絵を使う次の実験を選ぶ。既存の元絵研究・評価校正は独立に継続でき、その完了を技術研究の開始条件にはしない。

従来の[共通の陰影・輪郭仕様](protocols/gs-illustration-pipeline.md)は研究記録として残す。現在はM013 Aのリグが完了し、後付けの画風は別セッションのNN描画へ接続する。[固定A1の受け渡し](work/shared-art/rig-001/nn-integration-contract.json)から、小さな同一ポーズの結合確認へ進める。

