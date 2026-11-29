import { FIRE_ORB_EVIDENCE_SAMPLES } from './math.ts';

export type Timing={peakTime:number; samples:{time:number;label:string}[]};
export type Entry = { id:string; family:string; title:string; method:string; hypothesis:string; limits:string; hue:string; timing:Timing };
export const entries: Entry[] = [
 ['sigil-vector','結界 / Sigil','ベクター刻印','薄い発光リングと解析的な星形ポリゴン','遠距離でも詠唱の開始点が読める','線幅は低解像度で減衰','#8ec8ff'],
 ['sigil-ink','結界 / Sigil','墨のルーン','透明インク画像を重ねる芸術的ビットマップ','手描きの不均一さで儀式感を出す','素材依存・回転で輪郭が甘い','#bd9cff'],
 ['fire-orb','炎 / Fire','火球コア','手の周囲の小火花が先に集まり、暖色の小さな種火を凝縮して針のような二重炎を高速射出。白熱直撃の後、細根から不揃いな炎冠を上へ広げる','集束→種火→凝縮→高速直線射出→直撃→上方爆発を0.8秒で明瞭に読み分ける','解析的な炎・煙場であり流体シミュレーションではない','#ff954f'],
 ['fire-flipbook','炎 / Fire','炎の壁','CC0 64コマを高さと奥行きの異なる火柱へ展開し、地割れ・火の粉・煙を重ねる','背丈を越える手描きの炎壁を矩形境界なしで保つ','主火炎はカメラ向きの面表現','#ffbc62'],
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
].map(([id,family,title,method,hypothesis,limits,hue]) => ({id,family,title,method,hypothesis,limits,hue,timing:timingFor(id)}));

// These are part of the recipe rather than an exporter convention: a short strike
// should be judged at its strike, while sustained spells get room to breathe.
function timingFor(id:string):Timing {
  const peakTime=({
    'fire-orb':.80,'fire-flipbook':1.05,'lightning-branch':.92,'lightning-cage':1.08,
    'ice-burst':1.18,'ice-shatter':1.12,'heal-helix':1.62,'heal-petals':1.48,
    'portal-vortex':1.5,'portal-runes':1.42,'shield-fresnel':1.1,'shield-impact':1.0,
    'slash-ribbon':.96,'slash-ink':1.02,'sigil-vector':1.2,'sigil-ink':1.28,
  } as Record<string,number>)[id] ?? 1.2;
  const samples={
    strike:[0,.42,.76,.94,1.08,1.34,1.82,3],
    fire:[0,.38,.72,1.04,1.28,1.56,2.08,3],
    ice:[0,.46,.82,1.08,1.22,1.52,2.06,3],
    ritual:[0,.38,.78,1.16,1.5,1.92,2.36,3],
  };
  const family=id.startsWith('fire')?'fire':id.startsWith('ice')?'ice':(id.startsWith('lightning')||id.startsWith('slash')||id==='shield-impact')?'strike':'ritual';
  const labels=['anticipation','gather','commit','release','peak','falloff','afterglow','clear'];
  const custom=({
    'fire-orb':FIRE_ORB_EVIDENCE_SAMPLES.map(([time])=>time),
    'fire-flipbook':[0,.2,.43,.6,1.05,1.65,2.35,3],
    'ice-burst':[0,.2,.48,.58,1.18,1.6,2.1,3],
    'ice-shatter':[0,.3,.8,1.0,1.08,1.5,2.1,3],
  } as Record<string,number[]>)[id];
  const customLabels=({
    'fire-orb':FIRE_ORB_EVIDENCE_SAMPLES.map(([,label])=>label),
    'fire-flipbook':['clear','fissure','heat gathers','columns rise','engulf','sustained wall','smoke mass','clear'],
    'ice-burst':['clear','foot restraint','lances prime','lances strike','hold','cold weight','ground mist','clear'],
    'ice-shatter':['clear','compression','fracture warning','burst','shard launch','ballistic fall','frost tail','clear'],
  } as Record<string,string[]>)[id];
  const frames=(custom||samples[family]).map((time,n)=>({time,label:customLabels?.[n]||labels[n]||`beat ${n+1}`}));
  if(!frames.some(frame=>frame.time===peakTime)) frames.push({time:peakTime,label:'peak'});
  const unique=[...new Map(frames.map(frame=>[frame.time,frame])).values()];
  return {peakTime,samples:unique.sort((a,b)=>a.time-b.time)};
}
export const byId = (id:string) => entries.find((x) => x.id === id) ?? entries[0];
