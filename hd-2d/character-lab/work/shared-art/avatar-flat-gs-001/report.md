# NN描画の下ごしらえを使った勇者4面図とGS

## 入力をフラットにする工程

[NN描画で使ったM013の入力工程](../master-013/report.md)を参照し、[透視補正した線あり4面図](../avatar-2d-002/projection-002/perspective-views.png)を内蔵ImageGenで編集した。M013のフラット4面図を地色と取り除く線の参照にした。影、ハイライト、外周線、服の素材境界の暗い描線を地色に置き換え、虹彩・まぶた・眉・口を残す。[使用した指示](prompt.txt) · [編集直後の画像](imagegen-flat.png)

生成直後に前回の3Dの目印と照合すると、LGMの256px入力で虹彩の最大誤差は4.32px。最も大きいのは−X横顔だった。フラットな色と先に調整した配置を両方保つため、GS化の前にフラット画像側の位置を補正した。[生成直後の入力検査](input-audit-imagegen-001/input-audit.json)

目元の小領域に限って位置を補正し、前回の目標点からの最大誤差を0.42pxまで戻した。計測にはLGMが実際に前処理した256pxの4面図を使い、正面の両目と左右側面の可視の目を確認した。ImageGenの編集で輪郭や色境界も少し動いており、この数値が確認するのは虹彩の中心位置。[採用した4面図](flat-input.png) · [位置補正の記録](flat-input.registration.json) · [実入力の計測](lgm-input-audit.json)

## 3DGSの見え方

線あり版と同じLGMチェックポイントとカメラ設定で、フラット入力から3DGSを生成した。標準の不透明度フィルタを通ったスプラットは33,574個。ビューア内の `baseline` が線あり版で、`candidate` がフラット版。[LGM実行記録](flat.receipt.json) · [PLY](../../../../../.local/artifacts/avatar-flat-gs-001/flat.ply) · [比較ビューア](../../../../../.local/artifacts/avatar-flat-gs-001/viewer/viewer.html)

- 正面と斜めでは、頬から顎、首元に走っていた黒い筋が大きく減った。服やマントにも濃い線がにじむ箇所が減った。斜め後ろのマントには色面の乱れが残る。[固定カメラの比較](capture-001/lined-to-flat-angles.png)
- 眉とまぶたはGSでも輪郭が重なり、特に−X横顔では目と耳の周辺がぼやける。−Xの固定256px画像では、同じ色閾値で虹彩の青を拾うとフラット版は28画素から9画素に減り、その重心が画面右に4.95px移る。線あり版での重心の移動は画面左に0.58pxだった。採用した−Xの2D入力では見えなかった重なりが、GSの描画に現れる。深度のずれと、色や不透明度の重なりの寄与は、この画像比較からは判定できない。[各入力と再構成の比較](capture-001/input-to-gs-face.png) · [固定カメラと描画の記録](capture-001/receipt.json)

配布ビューアをChromiumで開き、線あり版とフラット版の正面・−35°が固定カメラで描画されることを確認した。[ビューアの比較画像](browser-002/comparison.png) · [ブラウザ検証の記録](browser-002/receipt.json)

## 再現手順

既存GS環境のPythonで `prepare.py register imagegen-flat.png <新しいPNG>` を実行すると、採用した入力画像とバイト単位で一致する。`tools/lgm-mps/lgm_mps.py infer --device mps --sheet <採用PNG> --output <新しいPLY> --receipt <記録>` でGSを作成した。`capture.py <採用PLY> <採用PNG> <新しい撮影先>` で以前の線ありGSと比較できる。ビルド、基本とキャラクターの型検査、既存テスト42件と13件が通過した。
