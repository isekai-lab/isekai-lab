# GS リグ・アニメーション

[デモを開く](implementation/run-008/viewer.html)。歩行から自動再生し、待機・手振り・Tポーズ、関節操作、周回、保存を試せる。外部通信は不要。

[結果と操作](report.md)・[44ケースの比較](comparison.html)・[NN受け渡し](nn-integration-contract.json)・[検証結果](validation.json)を参照。採用範囲は既存M013 Aの実験用リグで、本番用の人体・衣装品質の合格とは分ける。

実装の入口は [build.mjs](../../../tools/gs-rig/build.mjs)。再構成をやり直さず、固定した元GSから重み・リグ・単体HTMLを生成する。変更するときは新しいrunに出力し、この評価と元PLYを上書きしない。
