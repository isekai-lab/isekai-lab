export type Entry = { id:string; family:string; title:string; method:string; hypothesis:string; limits:string; hue:string };
export const entries: Entry[] = [
 ['sigil-vector','結界 / Sigil','ベクター刻印','薄い発光リングと解析的な星形ポリゴン','遠距離でも詠唱の開始点が読める','線幅は低解像度で減衰','#8ec8ff'],
 ['sigil-ink','結界 / Sigil','墨のルーン','透明インク画像を重ねる芸術的ビットマップ','手描きの不均一さで儀式感を出す','素材依存・回転で輪郭が甘い','#bd9cff'],
 ['fire-orb','炎 / Fire','火球コア','白熱核・大きな尾流・細い揺らぎを分けた飛翔火炎','ため→飛翔→衝突→煙まで3秒の質量変化を読める','流体シミュレーションではない','#ff954f'],
 ['fire-flipbook','炎 / Fire','火炎フリップブック','CC0 64コマを正立・セル内補間し、火の粉と冷たい煙を重ねる','手描きの炎冠を矩形境界なしで保つ','主火炎はカメラ向きの面表現','#ffbc62'],
 ['lightning-branch','雷 / Lightning','分岐稲妻','太い白熱幹・細い分枝・接触火花の時間固定チューブ','強弱と伝播が一撃の方向を明確にする','枝分かれはシード固定の造形','#b7e9ff'],
 ['lightning-cage','雷 / Lightning','雷檻','芯と淡い外光を持つ七本柱・拘束環・走査火花','敵を囲む立体範囲をどの視点でも読む','近接では線密度が高い','#d3b3ff'],
 ['ice-burst','氷 / Ice','氷晶バースト','三段階の結晶成長と小さな霜片を陰影付き多面体で描く','高さと値の差で硬い放射シルエットを作る','屈折と破片衝突は簡略化','#a8f5ff'],
 ['ice-shatter','氷 / Ice','砕氷の尾','崩れる基部から大小の陰影付き破片と霜を時間差で飛ばす','破砕後も方向と素材感を残せる','破片衝突なし','#78b8ff'],
 ['heal-helix','回復 / Heal','回復螺旋','解析ヘリックス粒子','上昇と回復の方向性を両立','過剰に使うと画面を覆う','#8dffb4'],
 ['heal-petals','回復 / Heal','花弁の祈り','回転する花弁メッシュ','単なる緑粒子より固有性がある','花弁は平面表現','#d7ff9b'],
 ['portal-vortex','門 / Portal','深度渦','縦向きの同心円を奥行きに分散','奥へ吸い込む入口に見える','実際の屈折なし','#a475ff'],
 ['portal-runes','門 / Portal','軌道ルーン','縦向きの門を周回する抽象ルーン','開門の意図を示せる','文字は抽象記号','#e492ff'],
 ['shield-fresnel','盾 / Shield','フレネル盾','視線方向を使う半透明球面の縁発光','正面以外でも防壁の輪郭が残る','画面空間の屈折はない','#67d8ff'],
 ['shield-impact','盾 / Shield','衝撃波シールド','拡大する命中リング','ヒット位置を瞬時に伝える','連続ヒットは簡略化','#fff19c'],
 ['slash-ribbon','斬撃 / Slash','軌跡リボン','解析曲線に沿う帯メッシュ','速度と方向を面積で見せる','武器追従は未実装','#ff8ebf'],
 ['slash-ink','斬撃 / Slash','墨裂き','インク板と鋭角スパイク','和風の強い一撃に向く','半透明の並び順に注意','#ffdf9d'],
].map(([id,family,title,method,hypothesis,limits,hue]) => ({id,family,title,method,hypothesis,limits,hue}));
export const byId = (id:string) => entries.find((x) => x.id === id) ?? entries[0];
