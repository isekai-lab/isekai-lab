# tensei-lab

- サークル名: 転生魔法研究所。リポジトリの設置先は `~/git/isekai-lab`。
- 短編ゲームの試作は `3min-rpg/`、HD-2D実験は `hd-2d/`。概要・実行方法は各READMEとルート `README.md`。
- 各作品はTypeScriptのES modulesで開発し、配布時は外部通信不要の単体HTMLにする。
- 共通の見た目、葉、描画、素材は `3min-rpg/common/`。固有のルールは各 `gameN/src/`。
- マウス・タッチ操作を主にし、スマホとPCで確認する。
- 共通アセットは既存作品から流用せず、出自・ライセンスを記録する。
- `npm run build` と `npm test` を実行する。型検査環境があれば `npm run typecheck`。
- 公開物に実名・個人アカウント・端末の絶対パスを入れない。
- 初期の試作では記憶の葉は記念品。ゲームをまたぐ能力継承は未決定。
- 公式メールアドレス: isekai.lab.games@gmail.com
  - 各種アカウントに利用

## 実験データのバックアップ

- Git にはビルドに必要な採用素材と、計画・採否・引き継ぎ・代表画像を残す。新規の大容量出力は出力先を指定できる場合 `.local/artifacts/<実験ID>/` にまとめる。単体 10 MiB 以上の新規ファイルは、ステージ前にビルドでの必要性と再生成方法を確認する。
- 完了済みの背景反復と `art-rsi` は完了記録から定期バックアップに登録する。手動実験やキャラクターラボは、書き込みが止まった時点で `npm run backup:experiments -- enqueue <実験の相対パス>` を実行する。外部ストレージの接続状況にかかわらず、制作と登録を続けられる。
- `npm run backup:experiments -- status` で保存状況を確認する。原本を整理するときは、同じ実験 ID でバックアップを照合し、復元と既存参照を確認する。再生成できない原本は別媒体にも保全する。[運用と復元の手順](docs/experiment-backups.md)

## 魔法エフェクト制作

- RPGの魔法・戦闘エフェクトの制作や改善では、[game-magic-vfx](hd-2d/skills/game-magic-vfx/SKILL.md) を読む。属性の作用、命中、緩急、材質を設計し、実画面から改善する。
- `hd-2d/vfx-lab` では同スキルの `references/lab-workflow.md` を参照する。過去の採用形状・数値は事例として扱い、小さい変更に毎回全標本の画像再撮影を義務づけない。

## 背景マップ制作

- HD-2D背景の新規制作・改善、または「街」「村」「洞窟」などのキーワードからの背景依頼には、[hd2d-background-map](hd-2d/skills/hd2d-background-map/SKILL.md) を読む。制作手順と人間の作画方法の調査を、実画面の評価から育てる。
- 継続作業は `npm run hd2d:iterate -- status` と [スコアカード](hd-2d/iterations/SCORECARD.md) から再開する。評価基準・証拠・採否・次の担当を引き継ぐ。
- 現在は [絵作りの優先方針](hd-2d/visual-loop/art-priority.md) に従い、新しいマップ種別より既存背景の美術品質を優先する。スキル改善のアイデア出しでは毎回、日本の制作者・開発者の一次資料を中心に検索し、照会語・出典・採用／不採用理由を残す。キャラ美術の成果からの転用も調べ、元の画像・評価は変更しない。
- 回数上限なしの反復は [継続ランナー](hd-2d/visual-loop/continuous-README.md) を使う。ランナーの運用状態と作品の評価を分け、動作中は別セッションから同じ背景ソースを並行編集しない。

## キャラクター美術の継続

- キャラクター静止画の制作・改善は [研究記録](docs/character-art-rsi-2026-11.md)、[スコアカード](hd-2d/art-rsi/iterations/SCORECARD.md)、対象runの `handoff.json` から再開する。
- [継続CLIの手順](hd-2d/art-rsi/iterations/README.md) に従い、次の問いと評価基準を固定してから制作する。`npm run art:iterate -- status --run <ID>` で状態と証拠を確認し、生成・独立判定は担当者が行う。完了済みの評価は上書きせず、採用判断と運用上の完了を分ける。

- キャラクターの動作・差し替え・三方式比較は [character-lab](hd-2d/character-lab/README.md) とその [所有権・並行作業規約](hd-2d/character-lab/AGENTS.md) に従う。共通基盤は統合担当、方式別の実装と記録は別セッションが所有し、背景の自律改善ソースを変更しない。

- 現在のキャラクター優先方針は、方式別の追加開発より先に共通原型の造形・動作・描画の魅力を改善すること。仮素体による技術検証の合格を美術品質の合格とせず、[共通美術の記録](hd-2d/character-lab/work/shared-art/) で変更前後・評価・採否を残す。
