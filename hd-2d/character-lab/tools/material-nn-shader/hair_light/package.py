#!/usr/bin/env python3
"""Build the standalone offline Japanese review for hair-light-001."""
from __future__ import annotations
import argparse, base64, hashlib, io, json, shutil, sys
from pathlib import Path
from PIL import Image

ANGLES=("000","022p5","045","067p5","090","112p5","135","157p5","180","202p5","225","247p5","270","292p5","315","337p5")
CARDINAL={"000","090","180","270"}
def root_from(here):
    for p in (here,*here.parents):
        if (p/'package.json').is_file() and (p/'hd-2d').is_dir(): return p
    raise RuntimeError('repository root not found')
ROOT=root_from(Path(__file__).resolve()); TEACHERS=ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/teacher'
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def uri(path,crop=None):
    im=Image.open(path).convert('RGB')
    if crop: im=im.crop(crop).resize(((crop[2]-crop[0])*2,(crop[3]-crop[1])*2),Image.Resampling.NEAREST)
    b=io.BytesIO();im.save(b,'PNG',optimize=True);return 'data:image/png;base64,'+base64.b64encode(b.getvalue()).decode()

TEMPLATE='''<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>髪の構造化ライティング比較</title><style>
*{box-sizing:border-box}body{margin:0;background:#111923;color:#f3eee6;font:16px/1.65 system-ui,-apple-system,"Hiragino Sans",sans-serif}main{max-width:1320px;margin:auto;padding:26px 18px 60px}h1{line-height:1.25;margin:0;font-size:clamp(1.6rem,4vw,2.35rem)}h2{font-size:1.25rem;margin:28px 0 10px}.lead{max-width:88ch}.note{border-left:4px solid #d39755;padding:8px 14px;background:#1b2632}.controls{display:flex;gap:14px;flex-wrap:wrap;align-items:center;background:#243342;padding:13px;border-radius:10px;margin:18px 0}button,select{font:inherit;padding:8px 12px;background:white;color:#17222c;border:0;border-radius:6px}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.card{margin:0;background:#22303d;padding:9px;border-radius:9px}.card figcaption{min-height:2.9em}.card img{display:block;width:100%;background:white;border-radius:3px}.missing{aspect-ratio:1.03;display:grid;place-items:center;text-align:center;background:#18232d;color:#e4bd86;padding:12px}.full{display:none}.inspect{grid-template-columns:repeat(3,minmax(0,1fr))}.pill{display:inline-block;background:#31485b;padding:4px 9px;border-radius:99px;margin:2px}.muted{color:#b8c6d2;font-size:.9rem}table{border-collapse:collapse;width:100%;max-width:900px}th,td{padding:6px 9px;border-bottom:1px solid #405361;text-align:right}th:first-child,td:first-child{text-align:left}details{background:#1d2935;padding:12px 15px;border-radius:8px;margin-top:16px}code{color:#f1c48f}@media(max-width:800px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.inspect{grid-template-columns:1fr 1fr}}@media(max-width:430px){.grid,.inspect{grid-template-columns:1fr}}
</style></head><body><main><h1>髪だけを分け、構造化した光で塗る比較</h1><p class="lead">既存の身体の塗りは変えず、髪だけに<strong>二次の球面調和関数（SH）</strong>と、共有する細いハイライト帯を試しました。既定表示は髪の拡大です。正面・左右・背面の4方向だけをR4へ適合し、残る12方向は教師なしの確認です。</p>
<p class="note"><strong>結論：</strong>SHは大きな明暗面をR4へ近づけましたが、髪束の細部はR4・教師より少ないままです。追加帯は4方向平均で僅かに改善した一方、正面では悪化し、見た目の差も小さいため明確な勝者ではありません。</p>
<div class="controls"><label>角度 <select id="angle"></select></label><button id="play">回転を再生</button><label><input type="checkbox" id="full">全身で表示</label><span id="state" class="pill"></span></div>
<section class="grid"><figure class="card"><figcaption>Raw</figcaption><img id="raw"></figure><figure class="card"><figcaption>固定対照：以前の塗り</figcaption><img id="prior"></figure><figure class="card"><figcaption>SH-only</figcaption><img id="sh"></figure><figure class="card"><figcaption>SH＋共有ハイライト帯</figcaption><img id="band"></figure></section>
<h2>参照と固定外周線</h2><section class="grid"><figure class="card"><figcaption>R4（学習方向のみ適合対象）</figcaption><img id="r4"></figure><figure class="card"><figcaption>実教師（4方向のみ）</figcaption><img id="teacher"><div id="missing" class="missing">この方向の教師なし<br>品質スコアなし</div></figure><figure class="card"><figcaption>SH＋帯＋固定外周線</figcaption><img id="combined"></figure><figure class="card"><figcaption>SH補正 / 帯成分</figcaption><img id="component"></figure></section>
<h2>ゲートと近似形状</h2><section class="grid inspect"><figure class="card"><figcaption>髪gate</figcaption><img id="mask"></figure><figure class="card"><figcaption>ellipsoid proxy normal</figcaption><img id="normal"></figure><figure class="card"><figcaption>帯成分</figcaption><img id="highlight"></figure></section>
<h2>同じhair maskでの4方向平均</h2><div id="summary"></div><table><thead><tr><th>参照</th><th>Raw</th><th>以前の塗り</th><th>SH</th><th>SH＋帯</th></tr></thead><tbody id="metrics"></tbody></table>
<details open><summary>R4の自由特徴＋2D CNNと、今回のモデルは何が違うか</summary><p>R4は各Gaussianに学習可能な8値を持たせ、画面へ投影して2D CNNで色へ変換します。表現力は高い一方、4方向だけで自由特徴と画面近傍処理を決めるため、未学習角度で投影の対応が崩れる余地があります。これは観察に基づく推定で、完全な因果アブレーションではありません。</p><p>今回のSHは、髪gate内の<strong>固定された世界座標系proxy normal</strong>から滑らかな明暗を学びます。帯は同じ共有light、幅、強さを全方向で使います。学ぶ自由度を光らしい形に制限するため滑らかですが、SHなら常に汎化するわけではありません。ellipsoid normalとtangentは近似であり、真のGS法線・毛流れ・物理照明ではありません。</p></details>
<details><summary>検証範囲</summary><p>適合対象はnative 256×256のR4 cardinal 4方向だけです。教師は二次評価のみで、推論入力には使いません。明・中・暗はR4残差の実quantileを同じ固定mask上で等重み化し、分散floorやglow報酬は使っていません。髪外のpaintは16方向すべて8bit完全一致、保存parameter再読込一致、固定外周線の再合成は全16方向で1LSB以内です。内部線は変更していません。</p><p class="muted">R4はmodel-image参照、教師は生成style参照であり、どちらも物理的な光・形状の真値ではありません。未学習12方向にGT指標はありません。</p></details>
</main><script>const D=__DATA__,q=x=>document.getElementById(x);let n=0,timer=null;D.frames.forEach((f,i)=>q('angle').add(new Option(f.angle+'° '+(f.trained?'（学習方向）':'（未学習方向）'),i)));function show(){n=+q('angle').value;const f=D.frames[n],full=q('full').checked;for(const k of ['raw','prior','sh','band','r4','combined','mask','normal','highlight'])q(k).src=full?f[k]:f.zoom[k];q('teacher').hidden=!f.teacher;q('missing').hidden=!!f.teacher;if(f.teacher)q('teacher').src=full?f.teacher:f.zoom.teacher;q('component').src=full?f.diffuse:f.zoom.diffuse;q('state').textContent=f.angle+'°・'+(f.trained?'学習方向':'未学習方向（教師なし）')}q('angle').onchange=show;q('full').onchange=show;q('play').onclick=()=>{if(timer){clearInterval(timer);timer=null;q('play').textContent='回転を再生'}else{timer=setInterval(()=>{q('angle').value=(n+1)%D.frames.length;show()},700);q('play').textContent='停止'}};for(const row of D.metricRows){const tr=document.createElement('tr');tr.innerHTML='<td>'+row.label+'</td>'+row.values.map(x=>'<td>'+x.toFixed(5)+'</td>').join('');q('metrics').append(tr)}q('summary').innerHTML='<span class=pill>R4平均: prior '+D.aggregate.r4.prior.toFixed(5)+' → SH '+D.aggregate.r4.sh.toFixed(5)+' → 帯 '+D.aggregate.r4.band.toFixed(5)+'</span><span class=pill>教師平均: prior '+D.aggregate.teacher.prior.toFixed(5)+' → SH '+D.aggregate.teacher.sh.toFixed(5)+' → 帯 '+D.aggregate.teacher.band.toFixed(5)+'</span>';q('angle').value=0;show();</script></body></html>'''

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--candidate',type=Path,required=True);ap.add_argument('--output',type=Path,required=True);a=ap.parse_args();c=a.candidate.resolve();out=a.output.resolve();out.mkdir(parents=True,exist_ok=True);(out/'source').mkdir(exist_ok=True)
    shutil.copy2(Path(__file__),out/'source'/'package.py');report=json.loads((c/'report.json').read_text());crop=(64,4,192,126);frames=[];embedded={}
    for tag in ANGLES:
        v=c/'views'; row={'angle':float(tag.replace('p5','.5')),'trained':tag in CARDINAL,'zoom':{}}
        mapping={'raw':v/f'raw-{tag}.png','prior':v/f'prior-{tag}.png','sh':v/f'sh-{tag}.png','band':v/f'band-{tag}.png','r4':v/f'r4-{tag}.png','combined':v/f'combined-band-{tag}.png','mask':v/f'mask-{tag}.png','normal':v/f'normal-{tag}.png','highlight':v/f'highlight-component-{tag}.png','diffuse':v/f'diffuse-component-{tag}.png'}
        for k,p in mapping.items(): row[k]=uri(p);row['zoom'][k]=uri(p,crop);embedded[str(p.relative_to(ROOT))]=sha(p)
        teacher=TEACHERS/f'teacher-{tag}.png'
        if tag in CARDINAL: row['teacher']=uri(teacher);row['zoom']['teacher']=uri(teacher,crop);embedded[str(teacher.relative_to(ROOT))]=sha(teacher)
        else: row['teacher']=None;row['zoom']['teacher']=None
        frames.append(row)
    def avg(ref,model):return sum(report['metrics'][t][ref][model]['hair_l1'] for t in CARDINAL)/4
    aggregate={ref:{m:avg(ref,m) for m in ('raw','prior','sh','band')} for ref in ('r4_model_image','teacher_style_check')};aggregate={'r4':aggregate['r4_model_image'],'teacher':aggregate['teacher_style_check']}
    metric_rows=[]
    for ref,label in [('r4_model_image','R4 model-image'),('teacher_style_check','教師 style-check')]: metric_rows.append({'label':label,'values':[aggregate['r4' if ref.startswith('r4') else 'teacher'][m] for m in ('raw','prior','sh','band')]})
    data={'frames':frames,'aggregate':aggregate,'metricRows':metric_rows};html=TEMPLATE.replace('__DATA__',json.dumps(data,ensure_ascii=False,separators=(',',':')));(out/'index.html').write_text(html)
    decision={'experiment':'material-hair-light-001','candidate':'candidate-001','decision':'retain both; SH is structured control, band is only a marginal aggregate candidate and not a clear visual win','aggregate':aggregate,'band_delta_vs_sh_r4':aggregate['r4']['band']-aggregate['r4']['sh'],'band_delta_vs_sh_teacher':aggregate['teacher']['band']-aggregate['teacher']['sh'],'front_band_worse_than_sh':report['metrics']['000']['r4_model_image']['band']['hair_l1']>report['metrics']['000']['r4_model_image']['sh']['hair_l1'],'source_sha256':sha(out/'source'/'package.py')};(out/'delivery-report.json').write_text(json.dumps(decision,ensure_ascii=False,indent=2)+'\n')
    provenance={'experiment':'material-hair-light-001','candidate_report_sha256':sha(c/'report.json'),'parameters_sha256':sha(c/'parameters.json'),'preflight_report_sha256':sha(out/'preflight-001'/'report.json'),'index_sha256':sha(out/'index.html'),'delivery_report_sha256':sha(out/'delivery-report.json'),'package_source_sha256':sha(out/'source'/'package.py'),'embedded_sources':embedded,'training_source_sha256':report['source']['sha256'],'note':'No self-hash. All display assets are embedded; no network dependency.'};(out/'provenance.json').write_text(json.dumps(provenance,indent=2)+'\n')
    print(json.dumps({'index_sha256':sha(out/'index.html'),'frames':len(frames),'embedded':len(embedded),'aggregate':aggregate}))
if __name__=='__main__':main()
