#!/usr/bin/env python3
"""Package the saved projection-paint proof as one offline, inspectable page."""
from pathlib import Path
import argparse, base64, hashlib, io, json
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[5]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def embed(path, limit=None, matte_features=None):
    with Image.open(path) as source:
        im = source.convert('RGB')
        if matte_features is not None:
            with np.load(matte_features, allow_pickle=False) as archive:
                alpha = archive['reference_alpha'].squeeze()
            pixels = np.asarray(im, np.float32)/255
            if alpha.shape != pixels.shape[:2]:
                raise ValueError('Matte alpha dimensions differ')
            # The saved image has a white background. Replace only its background
            # contribution, keeping the recorded white material unchanged.
            grey = np.array([.82,.84,.87], np.float32)
            pixels = np.clip(pixels-(1-alpha[...,None])*(1-grey),0,1)
            im = Image.fromarray(np.rint(pixels*255).astype(np.uint8))
        if limit:
            im.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        stream = io.BytesIO()
        im.save(stream, 'WEBP', lossless=True, method=6)
    return 'data:image/webp;base64,' + base64.b64encode(stream.getvalue()).decode()


def bound(item):
    path = ROOT / item['path']
    if digest(path) != item['sha256']:
        raise ValueError(f'Image binding failed: {item["path"]}')
    return path


TEMPLATE = r'''<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>形に合わせて描いた絵をモデルへ投影する</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#ede9e1;color:#292821;font:16px/1.7 system-ui,sans-serif}main{max-width:1160px;margin:auto;padding:24px 16px 64px}h1{font-size:clamp(24px,4vw,34px);line-height:1.4}h2{font-size:21px;margin-top:32px}p{max-width:85ch}button,select{font:inherit;padding:8px 12px;border:1px solid #aaa08b;border-radius:6px;background:#fff;color:inherit}button{cursor:pointer}button:hover{background:#f2e2be}.controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:16px 0}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.three{grid-template-columns:repeat(3,minmax(0,1fr))}figure{margin:0;padding:12px;background:#fff;border:1px solid #d0c7b8;border-radius:10px;min-width:0}figcaption{font-weight:600;margin-bottom:8px}canvas,img{display:block;max-width:100%;height:auto;margin:auto}canvas{width:100%;max-width:384px;image-rendering:pixelated}small,.muted{color:#665f52}pre{font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;background:#fff;padding:12px}details{margin:18px 0}summary{cursor:pointer;font-weight:600}code{overflow-wrap:anywhere}.notice{background:#fff5d8;border-left:4px solid #9c742b;padding:12px 16px}.tag{font-size:13px;color:#645d4e}.metrics{font-variant-numeric:tabular-nums}a{color:#6b4226}#status{min-height:1.7em}.zoom canvas{max-width:352px}.sources img{max-height:240px}.atlas img{max-height:360px}#error{color:#9c2828} @media(max-width:700px){.grid,.three{grid-template-columns:1fr}main{padding:12px 12px 40px}.controls{gap:6px}h2{margin-top:24px}}
</style><main>
<div class="tag">ai-projection-001 / 形に合わせた投影用ペイント・一方向の試作</div>
<h1>形に合わせて描いた絵をモデルへ投影する</h1>
<p><strong>45°のモデル画像と元絵の塗りを参照して、この形に合う投影用画像をAIで描きました。</strong> 頭頂から毛先へ流れる毛束と、肩から裾へ続くマントの描き込みを作り、その髪・マントだけをUVへ焼き込んでいます。</p>
<p class="notice">一方向からの投影テストです。裏側など、投影で塗れなかった部分は白く残します。生成画像の顔や服の変更は採用せず、元のモデルの髪・マントの色だけを更新しています。別角度の正解画像は用意していません。</p>
<h2>1. モデルを見て描く → 対象部位だけ採用 → UVへ焼く</h2>
<p>すべて投影元の45°です。生成画像は全体の位置と大きさを保ち、毛束の流れをこの頭の形に合わせて描いています。貼り付けるのは、元の素材分けで指定された髪と赤いマントだけです。</p>
<div class="grid"><figure><figcaption>① 元のモデル（45°）</figcaption><img id="anchor-raw" alt="投影の形状基準となる元モデル"></figure><figure><figcaption>② AIが形に合わせて描いた投影元</figcaption><img id="ai-source" alt="形に沿った毛束とマントを描いた投影元"></figure><figure><figcaption>③ 髪・マントだけを採用した目標</figcaption><img id="anchor-goal" alt="元の顔と体を保って髪とマントだけ更新した目標"></figure><figure><figcaption>④ 固定UVから読み戻した結果</figcaption><img id="anchor-baked" alt="焼き込み済みテクスチャで描画したモデル"></figure></div>
<p id="metrics" class="metrics"></p>
<h2>2. 固定したテクスチャを回して確認</h2>
<p>左は前回の汎用柄を投影した結果、右は今回の形に合わせた絵を投影した結果です。形状・カメラ・素材分け・焼き込み方はそろえ、投影元の絵だけを変えています。回転中にAI画像から塗り直す処理はありません。</p>
<div class="controls"><label>角度 <select id="angle" aria-label="角度"></select></label><button id="play">5°刻みで回転</button><button id="stop">停止</button><label><input type="checkbox" id="diagnostics"> 白いモデル・塗れた範囲を表示</label></div>
<p id="status" aria-live="polite"></p><p id="error" role="alert"></p>
<div class="grid"><figure><figcaption>前回：汎用の柄を投影</figcaption><canvas id="naive" width="256" height="256" aria-label="前回の汎用柄方式"></canvas></figure><figure><figcaption>今回：形に合わせた絵を投影</figcaption><canvas id="baked" width="256" height="256" aria-label="投影ペイント方式"></canvas></figure></div>
<h3 id="zoom-title">現在角度の拡大</h3><div class="grid zoom"><figure><figcaption>髪：前回 / 今回</figcaption><canvas id="hair" width="512" height="256"></canvas></figure><figure><figcaption>マント：前回 / 今回</figcaption><canvas id="cape" width="512" height="256"></canvas></figure></div>
<div id="diagnostic-box" hidden><div class="grid"><figure><figcaption>現在角度の白いモデル</figcaption><canvas id="white" width="256" height="256"></canvas></figure><figure><figcaption>焼き込んだ範囲（白＝塗装済み、黒＝未塗装）</figcaption><canvas id="coverage" width="256" height="256"></canvas></figure></div><p>範囲はUV上の書き込み記録から表示しています。現在の3DGSは点群で、表面座標には近似を含みます。隠れた面への完全な塗り分けや、回転時の厳密な表面対応を保証するものではありません。</p></div>
<details><summary>投影に使った画像と、焼き込んだテクスチャ</summary><p>生成画像は組み込み画像生成ツールで作成しました。位置合わせは正方形全体を256pxへ縮小するだけで、部分的な変形は行っていません。白い部分は未塗装です。焼き込んだ画像がUV上で歪んでいても、モデル上で目標に戻れば意図した結果です。</p><div class="grid sources"><figure><figcaption>投影元：今回生成した画像</figcaption><img id="source-hair" alt="今回生成した投影用画像"></figure><figure><figcaption>参照した元絵（塗りの参考）</figcaption><img id="source-cape" alt="元絵の塗りの参照"></figure></div><div class="grid atlas"><figure><figcaption>髪のUVへ焼いた画像</figcaption><img id="atlas-hair" alt="髪の焼き込み済みUV画像"></figure><figure><figcaption>マントのUVへ焼いた画像</figcaption><img id="atlas-cape" alt="マントの焼き込み済みUV画像"></figure></div></details>
<details><summary>実際に使った生成プロンプト</summary><pre id="prompt"></pre></details><h2>今回わかること・残る課題</h2><p>投影した方向で、頭や布の形に沿って描いた毛束・ひだを再現できるか確認します。形に合う投影元画像を作る工程と、UVへ正しく焼く工程は別々に確認しています。裏側の仕上げには、別方向からの追加ペイントと継ぎ目の調整が必要です。さらに、現在の円筒状の座標には重なりや歪みがあり、投影だけで良いUV展開や正確な表面が得られるわけではありません。</p><p>既存のMetal描画で保存した80方向の座標データを再利用し、CPUで焼き込み・読み戻しを行った試作です。投影用画像はAI生成し、元のモデルから得た素材の範囲で採用しています。生成した濃淡は固定の塗りとして保存しています。形状・不透明度は元のままです。光や視線に応じて変わる照明・ハイライト、NN学習、ゲーム用GPUシェーダーへの組み込みは後工程です。</p>
<details><summary>式・検査結果・出自</summary><pre id="provenance"></pre><p><a href="https://docs.blender.org/manual/en/3.0/sculpt_paint/texture_paint/tool_settings/options.html">Blenderの投影ペイント</a>、<a href="https://www.lessvrong.com/cs/gstex/">GStex</a>を参照しました。この試作はBlenderやGStexの実装ではありません。</p></details>
</main><script id="payload" type="application/json">__PAYLOAD__</script><script>
const data=JSON.parse(document.getElementById('payload').textContent),el=id=>document.getElementById(id),images=new Map();let ticket=0,timer=null;
function load(src){if(!images.has(src))images.set(src,new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('画像を読み込めませんでした'));image.src=src}));return images.get(src)}
function draw(id,image){const c=el(id),ctx=c.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height)}
function zoom(id,left,right,box){const c=el(id),ctx=c.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,c.width,c.height);const[x,y,w,h]=box,side=c.width/2;ctx.drawImage(left,x,y,w,h,0,0,side,c.height);ctx.drawImage(right,x,y,w,h,side,0,side,c.height)}
async function show(value){const angle=Number(value),frame=data.frames[String(angle)];if(!frame)throw Error('角度がありません');const request=++ticket;el('angle').value=String(angle);el('status').textContent=angle+'° / 読み込み中';el('error').textContent='';try{const keys=['naive','baked','white','coverage'],ready=await Promise.all(keys.map(key=>load(frame.images[key])));if(request!==ticket)return;keys.forEach((key,i)=>draw(key,ready[i]));zoom('hair',ready[0],ready[1],frame.crops.hair);zoom('cape',ready[0],ready[1],frame.crops.cape);el('zoom-title').textContent='現在角度の拡大（'+angle+'°、左＝前回の汎用柄／右＝今回AI原画）';el('status').textContent=angle+'° / '+(angle===45?'投影元の方向':'投影に使っていない方向')+' / '+frame.coverage_text}catch(error){if(request===ticket)el('error').textContent=error.message}}
function stop(){if(timer!==null){clearInterval(timer);timer=null}}
for(const angle of data.angles){const option=document.createElement('option');option.value=String(angle);option.textContent=angle+'°';el('angle').append(option)}
el('angle').onchange=event=>{stop();show(event.target.value)};el('play').onclick=()=>{stop();timer=setInterval(()=>{const current=Number(el('angle').value),next=data.orbit.find(angle=>angle>current)??data.orbit[0];show(next)},350)};el('stop').onclick=stop;el('diagnostics').onchange=()=>{el('diagnostic-box').hidden=!el('diagnostics').checked};
for(const[id,src]of Object.entries(data.static_images))el(id).src=src;el('prompt').textContent=data.prompt;el('metrics').textContent=data.metrics_text;el('provenance').textContent=JSON.stringify(data.provenance,null,2);show(45);
</script></html>'''


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--run', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    run = args.run.resolve()
    output = args.output.resolve()
    if output.exists() or output.with_suffix('.receipt.json').exists():
        raise ValueError('Refuse to overwrite a viewer or receipt')
    report_path = run / 'report.json'
    report = json.loads(report_path.read_text())
    prior_path = ROOT / 'hd-2d/character-lab/work/material-nn-shader/object-paint-001/field-orbit-001/report.json'
    prior = json.loads(prior_path.read_text())
    bindings = []

    def picture(item, role, limit=None, matte=None):
        path = bound(item)
        bindings.append({'role': role, 'path': item['path'], 'sha256': item['sha256'], 'thumbnail_limit': limit, 'matte_features':matte})
        return embed(path, limit, bound(matte) if matte else None)

    frames = {}
    for tag, row in report['rows'].items():
        angle = float(row['angle'])
        key = f'{angle:g}'
        old = prior['rows'][tag]
        feature = bound(old['features'])
        with np.load(feature, allow_pickle=False) as archive:
            weight = archive['material_weight']
        crops = {}
        for channel, name in enumerate(('hair', 'cape')):
            yy, xx = np.where(weight[..., channel] > .3)
            if len(xx):
                side = min(256, max(int(xx.max()-xx.min()+1), int(yy.max()-yy.min()+1)) + 8)
                x = min(256-side, max(0, int(round((xx.min()+xx.max()+1-side)/2))))
                y = min(256-side, max(0, int(round((yy.min()+yy.max()+1-side)/2))))
                crops[name] = [x, y, side, side]
            else:
                crops[name] = [0, 0, 256, 256]
        frames[key] = {
            'images': {kind: picture(row['pngs'][kind], f'frames.{key}.{kind}', matte=old['features'] if kind=='white' else None) for kind in ('naive','baked','white','coverage')},
            'crops': crops,
            'coverage_text': '白い部分は未塗装です',
        }
    anchor = next(row for row in report['rows'].values() if float(row['angle']) == 45)
    static = {
        'anchor-raw': picture(anchor['pngs']['raw'], 'static.anchor-raw'),
        'ai-source': picture(report['inputs']['patterns']['hair'], 'static.ai-source', 384),
        'anchor-goal': picture(report['anchor_goal'], 'static.anchor-goal'),
        'anchor-baked': picture(anchor['pngs']['baked'], 'static.anchor-baked'),
    }
    for name, stem in (('hair','hair'), ('cape','cloth')):
        path = ROOT / ('.local/artifacts/material-ai-projection-001/generated/projection-source-045-v1.png' if name=='hair' else 'hd-2d/character-lab/work/nn-render/cycle-002/teacher/teacher-090.png')
        static[f'source-{name}'] = picture({'path':str(path.relative_to(ROOT)), 'sha256':digest(path)}, f'static.source-{name}', 320)
        static[f'atlas-{name}'] = picture(report['atlas']['files'][name]['atlas'], f'static.atlas-{name}', 512)
    angles = sorted(float(key) for key in frames)
    metrics = anchor['metrics']
    covered = metrics.get('covered_interior_pixels')
    total = metrics.get('material_interior_pixels')
    metrics_text = ('投影元の素材内部 '+str(total)+'画素中、'+str(covered)+'画素で塗装を確認しました。端の白い穴も含めた誤差は、末尾の検査結果に残しています。'
                    if covered is not None and total else '投影元45°の再現誤差・塗装範囲は、ページ末尾の検査結果に記録しています。')
    payload = {
        'angles': angles,
        'orbit': [angle for angle in angles if abs(angle/5-round(angle/5)) < 1e-8],
        'frames': frames,
        'static_images': static,
        'prompt':(ROOT/'.local/artifacts/material-ai-projection-001/generated/projection-source-045-v1.prompt.txt').read_text(),
        'metrics_text': metrics_text,
        'provenance': {
            'report':str(report_path.relative_to(ROOT)), 'report_sha256':digest(report_path),
            'coordinate_source':str(prior_path.relative_to(ROOT)), 'coordinate_source_sha256':digest(prior_path),
            'inputs':report['inputs'],
            'atlas':report['atlas'], 'anchor_metrics':anchor['metrics'],
            'formula':'White=Raw-sum(baseContribution)+sum(W*1); RGB=Raw-sum(baseContribution)+sum(W*sample(savedAtlas,UV)). Unpainted atlas is white.',
            'scope':'Shape-aware generated source camera45 paint; per-material GS canonical UV approximation, not mesh ray intersections; no NN training/runtime lighting.',
        },
    }
    html = TEMPLATE.replace('__PAYLOAD__', json.dumps(payload, ensure_ascii=False, separators=(',', ':')).replace('<','\\u003c'))
    if '/Users/' in html or 'file://' in html:
        raise ValueError('Absolute machine path in viewer')
    if len(html.encode()) >= 10*1024*1024:
        raise ValueError('Viewer exceeds 10MiB')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(html)
    receipt = {'source_sha256':digest(Path(__file__)), 'report_sha256':digest(report_path), 'output_sha256':digest(output), 'bytes':output.stat().st_size, 'frames':len(frames), 'orbit_frames':len(payload['orbit']), 'embedding':'lossless WebP; atlas/source previews explicitly resized', 'bindings':bindings}
    output.with_suffix('.receipt.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2)+'\n')
    print(json.dumps({k:v for k,v in receipt.items() if k != 'bindings'}, indent=2))


if __name__ == '__main__':
    main()
