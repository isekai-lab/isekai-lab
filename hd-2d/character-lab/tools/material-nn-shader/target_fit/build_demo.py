#!/usr/bin/env python3
"""Package a finished target-fit run as a self-contained offline demo."""
from __future__ import annotations
import argparse,base64,hashlib,io,json,shutil
from pathlib import Path
from PIL import Image,ImageDraw

HERE=Path(__file__).resolve(); ROOT=next(p for p in HERE.parents if (p/'package.json').is_file() and (p/'hd-2d').is_dir()); ANGLES=(0,45,90,135,180,225,270,315); CARDINAL={0,90,180,270}
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def b64(im): b=io.BytesIO(); im.save(b,'PNG',optimize=True); return base64.b64encode(b.getvalue()).decode()
def read(p): return Image.open(p).convert('RGB')
def crop64(im,box,scale=3): return im.crop(box).resize(((box[2]-box[0])*scale,(box[3]-box[1])*scale),Image.Resampling.NEAREST)

HTML='''<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>R4→S0 教師ありNN回復</title><style>
*{box-sizing:border-box}body{margin:0;background:#11161c;color:#f4f0e8;font:16px/1.6 system-ui,"Hiragino Sans",sans-serif}main{max-width:1280px;margin:auto;padding:26px}h1{font-size:28px;margin:0}.sub{color:#a9bdcc}.panel{background:#1a242e;border:1px solid #405260;border-radius:14px;padding:18px;margin-top:18px}.controls{display:flex;gap:18px;align-items:center;flex-wrap:wrap}select{font-size:16px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.card{background:#0d1217;border-radius:9px;padding:9px;color:#bfd1dc;font-size:14px}.card img{display:block;width:100%;background:white;margin-top:5px}.missing{aspect-ratio:1;display:grid;place-items:center;background:#282f36;color:#ffd38b;margin-top:5px}.zooms img{image-rendering:auto}.metric{display:inline-block;background:#2b3d4c;border-radius:999px;padding:5px 10px;margin:3px}.warn{color:#ffd38b}pre{white-space:pre-wrap;font-size:14px}.authority{display:flex;gap:16px;align-items:center}.authority img{max-width:260px;max-height:280px;object-fit:contain;background:white}@media(max-width:800px){.grid{grid-template-columns:1fr 1fr}.authority{display:block}}@media(max-width:500px){.grid{grid-template-columns:1fr}}
</style></head><body><main><h1>R4からS0教師へ近づける、教師ありNN回復</h1><div class="sub">target-fit-001 · 完全オフライン · 実チェックポイントの事前計算出力</div>
<section class="panel"><div class="controls"><label>視点 <select id="view"></select></label><span id="split" class="metric"></span></div><div class="grid"><div class="card">Raw 3DGS<img id="raw"></div><div class="card">S0 / 教師監査を通過した生成参照<div id="teacherBox"></div></div><div class="card">R4 起点<img id="r4"></div><div class="card">新しい教師ありNN<img id="new"></div></div></section>
<section class="panel"><h2>前面の顔・髪 / 腰まわり</h2><p>列は上と同じく Raw / 教師 / R4 / 新NN。暗い輪郭、髪と服の面、人工的な腰発光を重点確認します。</p><div class="grid zooms" id="face"></div><div class="grid zooms" id="waist"></div></section>
<section class="panel"><h2>数値と判定範囲</h2><div id="metrics"></div><p class="warn">教師は正面・左右・背面の4方向だけです。斜め4視点に正解指標はありません。教師画像は過去の教師監査を通過した生成画調参照で、校正済み3D真値ではありません。</p><details><summary>検証記録</summary><pre id="report"></pre></details></section>
<section class="panel authority"><img id="authority"><div><h2>元絵：画風とキャラクターの基準</h2><p>この原画は別ポーズのため画素教師ではありません。色、人物性、線と塗りの方向を人が比較するために別枠で表示します。新NNの幾何学的な正解を証明するものではありません。</p></div></section>
</main><script>const D={{DATA}},V=document.querySelector('#view'),ids=['raw','r4','new'];D.views.forEach(v=>V.add(new Option(v.angle+(v.train?'°（教師あり）':'°（斜め・教師なし）'),v.angle)));function img(id,src){document.querySelector('#'+id).src='data:image/png;base64,'+src}function show(){let v=D.views.find(x=>x.angle==V.value)||D.views[0];ids.forEach(k=>img(k,v[k]));split.textContent=v.train?'学習視点・教師あり':'保持視点・教師なし';teacherBox.innerHTML=v.teacher?`<img src="data:image/png;base64,${v.teacher}">`:'<div class="missing">この角度の教師なし<br>品質指標なし</div>'}V.onchange=show;for(const [id,rows] of [['face',D.zooms.face],['waist',D.zooms.waist]])for(const x of rows){let d=document.createElement('div');d.className='card';d.innerHTML=`${x.label}<img src="data:image/png;base64,${x.image}">`;document.querySelector('#'+id).append(d)}authority.src='data:image/png;base64,'+D.authority;let b=D.report.baseline_r4_metrics['0'],n=D.report.new_metrics['0'];metrics.innerHTML=`<span class=metric>前面 valid L1 ${b.valid_foreground_l1.toFixed(5)} → ${n.valid_foreground_l1.toFixed(5)}</span><span class=metric>前面 edge ${b.target_edge_l1.toFixed(5)} → ${n.target_edge_l1.toFixed(5)}</span>`;report.textContent=JSON.stringify(D.report,null,2);show();</script></body></html>'''

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--run',type=Path,required=True); ap.add_argument('--output',type=Path,required=True); args=ap.parse_args(); report=json.loads((args.run/'report.json').read_text()); args.output.mkdir(parents=True,exist_ok=True)
    views=[]
    for a in ANGLES:
        row={'angle':a,'train':a in CARDINAL}
        for k in ('raw','r4','new'): row[k]=b64(read(args.run/f'{k}-{a:03d}.png'))
        row['teacher']=b64(read(args.run/f'teacher-{a:03d}.png')) if a in CARDINAL else None; views.append(row)
    front=[('Raw',read(args.run/'raw-000.png')),('S0教師',read(args.run/'teacher-000.png')),('R4',read(args.run/'r4-000.png')),('新NN',read(args.run/'new-000.png'))]
    zooms={'face':[{'label':n,'image':b64(crop64(im,(82,20,174,104)))} for n,im in front],'waist':[{'label':n,'image':b64(crop64(im,(76,92,180,184)))} for n,im in front]}
    auth=read(ROOT/'hd-2d/art-rsi/runs/loop-03/candidate/hero.png'); auth.thumbnail((360,420),Image.Resampling.LANCZOS)
    data=json.dumps({'views':views,'zooms':zooms,'authority':b64(auth),'report':report},ensure_ascii=False); (args.output/'index.html').write_text(HTML.replace('{{DATA}}',data),encoding='utf8')
    # Fair white-canvas contact in requested order.
    sheet=Image.new('RGB',(1024,256*len(ANGLES)),'white')
    for y,a in enumerate(ANGLES):
        paths=[args.run/f'raw-{a:03d}.png',args.run/f'teacher-{a:03d}.png' if a in CARDINAL else None,args.run/f'r4-{a:03d}.png',args.run/f'new-{a:03d}.png']
        for x,p in enumerate(paths):
            if p: sheet.paste(read(p),(x*256,y*256))
            else: ImageDraw.Draw(sheet).text((x*256+62,y*256+120),'NO TEACHER',fill=(90,90,90))
    sheet.save(args.output/'contact-8views.png')
    for name in ('checkpoint.pt','report.json','zoom-face-hair.png','zoom-waist.png'):
        shutil.copy2(args.run/name,args.output/name)
    shutil.copy2(args.run.parent/'train-source.py',args.output/'train-source.py')
    shutil.copy2(HERE.parent/'cache_inputs.py',args.output/'cache-source.py')
    # package.json cannot truthfully hash itself: writing the digest changes the
    # file again. It intentionally inventories every other regular file only.
    manifest={'status':'complete_offline_package','source_run':str(args.run.resolve().relative_to(ROOT)),'files':{p.name:sha(p) for p in args.output.iterdir() if p.is_file() and p.name!='package.json'},'limitations':report['limits']}; (args.output/'package.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'output':str(args.output),'index_sha256':sha(args.output/'index.html')}))
if __name__=='__main__': main()
