#!/usr/bin/env python3
"""Package the frozen two-pass experiment as a single offline HTML review."""
import base64
import hashlib
import json
import shutil
from pathlib import Path

ROOT = next(p for p in Path(__file__).resolve().parents if (p / 'package.json').is_file() and (p / 'hd-2d').is_dir())
OUT = ROOT / 'hd-2d/character-lab/work/material-nn-shader/two-pass-001'
TEACHERS = ROOT / 'hd-2d/character-lab/work/nn-render/cycle-002/teacher'
TAGS = ['000', '022p5', '045', '067p5', '090', '112p5', '135', '157p5', '180', '202p5', '225', '247p5', '270', '292p5', '315', '337p5']
CARDINAL = {'000', '090', '180', '270'}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    sources = {}

    def embedded(path):
        data = path.read_bytes()
        sources[str(path.relative_to(ROOT))] = hashlib.sha256(data).hexdigest()
        return 'data:image/png;base64,' + base64.b64encode(data).decode('ascii')

    frames = []
    for tag in TAGS:
        v = OUT / 'candidate-001/views'
        line = OUT / 'line-review-001/views'
        frames.append({
            'angle': float(tag.replace('p5', '.5')),
            'trained': tag in CARDINAL,
            'raw': embedded(v / f'raw-{tag}.png'),
            'paint': embedded(v / f'paint-{tag}.png'),
            'line': embedded(line / f'line-{tag}.png'),
            'combined': embedded(line / f'combined-{tag}.png'),
            'combined_proxy': embedded(line / f'combined-proxy-{tag}.png'),
            'rawline': embedded(line / f'raw-line-{tag}.png'),
            'r4': embedded(v / f'r4-{tag}.png'),
            'teacher': embedded(TEACHERS / f'teacher-{tag}.png') if tag in CARDINAL else None,
        })
    template = '''<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>塗りと線を分ける実験</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#141d27;color:#f3eee6;font:16px/1.65 system-ui,-apple-system,"Hiragino Sans",sans-serif}main{max-width:1280px;margin:auto;padding:28px 20px 60px}h1{font-size:clamp(1.5rem,4vw,2.2rem);margin:0 0 10px;line-height:1.3}h2{font-size:1.2rem;margin:28px 0 12px}p{max-width:84ch}.muted{color:#bdc9d4;font-size:.875rem}.controls{display:flex;flex-wrap:wrap;gap:16px;align-items:center;background:#233140;padding:14px;border-radius:10px;margin:20px 0 14px}button,select{font:inherit;padding:8px 12px;background:#fff;color:#1b2632;border:1px solid #8e9ba6;border-radius:6px}button{cursor:pointer}.select-wrap{position:relative;display:inline-block}.select-wrap:after{content:"";position:absolute;right:13px;top:43%;width:7px;height:7px;border-right:2px solid #354657;border-bottom:2px solid #354657;transform:rotate(45deg);pointer-events:none}select{appearance:none;padding-right:34px}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.refs{grid-template-columns:repeat(3,minmax(0,1fr))}figure{margin:0;padding:10px;background:#253342;border-radius:9px}figcaption{font-size:1rem;margin-bottom:8px}img{display:block;width:100%;background:#fff;border-radius:3px}.missing{aspect-ratio:1;display:grid;place-items:center;text-align:center;background:#1b2733;color:#e9c58f;padding:20px}.missing[hidden]{display:none}img[hidden]{display:none}.note{border-left:3px solid #d49b5f;padding-left:14px}details{margin-top:20px;padding:14px;background:#202d3a;border-radius:8px}summary{cursor:pointer}label{cursor:pointer}@media(max-width:800px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.refs{grid-template-columns:1fr}}@media(max-width:420px){main{padding:20px 12px 40px}.grid{gap:8px}figure{padding:7px}figcaption{font-size:.875rem}}
</style></head><body><main>
<h1>塗りと線を分ける実験</h1>
<p>元の色と3D位置を手がかりにする<strong>塗りNN</strong>と、形から描く<strong>外周線</strong>を分けました。正面・左右・背面の4方向で学習し、残る12方向でも確認します。</p>
<p class="note">大きな色面はRawより教師へ近づきました。外周線も独立して描けています。一方、髪や布の描き込みはまだR4より少なく、目標の画風への到達は限定的です。</p>
<div class="controls"><label>角度 <span class="select-wrap"><select id="angle" aria-label="表示する角度"></select></span></label><button id="play" type="button">回転を再生</button></div>
<section class="grid" aria-label="二つの描画処理の比較"><figure><figcaption>Raw入力</figcaption><img id="raw" alt="元の3DGS描画"></figure><figure><figcaption>塗りだけ</figcaption><img id="paint" alt="塗りNNの出力"></figure><figure><figcaption>外周線だけ</figcaption><img id="line" alt="独立した外周線"></figure><figure><figcaption>塗り＋線</figcaption><img id="combined" alt="塗りと線を重ねた結果"></figure></section>
<p id="state" class="muted" aria-live="polite"></p>
<h2>線だけの効果と、目標画像を比べる</h2>
<section class="grid refs"><figure><figcaption>Raw＋同じ外周線</figcaption><img id="rawline" alt="塗りNNを使わず同じ外周線を追加"></figure><figure><figcaption>比較基準：R4</figcaption><img id="r4" alt="元のR4モデルの同じ角度の出力"></figure><figure><figcaption id="teacherLabel">教師画像：S0正面</figcaption><img id="teacher" alt="この角度に対応する教師画像"><div id="missingTeacher" class="missing" hidden>この角度の教師画像はありません</div></figure></section>
<details><summary>重なり線の候補を試す</summary><p>内部の線は、合成された3D位置の変化から推定した候補です。正確な奥行きや法線から求めた遮蔽線ではありません。</p><label><input id="proxy" type="checkbox"> 「塗り＋線」に重なり候補も追加する</label><p class="muted">この切替は右上の合成画像だけに適用します。「外周線だけ」と「Raw＋同じ外周線」は外周線の比較用です。</p></details>
<details><summary>実験の範囲と検証</summary><p>固定ポーズ・固定照明で、水平に回った16方向の保存済み出力です。ブラウザ内でNNを実行しているわけではありません。教師は監査済みの生成画像で、校正済みの3D真値ではありません。</p><p>塗りNNは元のRGBと合成済みの3D位置の6値を入力にする2,003パラメータのモデルです。視点の角度、R4の学習特徴、画面上の座標は入力していません。RGBを固定して3D位置だけを変えた検査でも、NNの補正が変わることを確認しました。3D位置を使う近似であり、厳密な表面の一貫性を保証するものではありません。</p><p>学習は400ステップで終了。数値比較は4方向の同じ有効領域と、5ピクセル幅で平滑化した近似の塗り教師に限ります。モデル再読込の一致、元のRaw画像16方向の一致、線と塗りの再合成16方向の一致を確認しています。</p><p class="muted">外周線は透明度0.5の境界をまたぐ帯に暖色の濃い線を重ねています。元のGSにある足の欠けや形の問題、細い髪束の再現は今回の対象外です。画像は全てこのHTMLに埋め込んであります。</p></details>
</main><script>
const F=__FRAMES__;const q=id=>document.getElementById(id);let n=0,timer=null;
F.forEach((f,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=f.angle+'°'+(f.trained?'（学習方向）':'（未学習方向）');q('angle').append(o)});
function show(){n=Number(q('angle').value);const f=F[n];for(const k of ['raw','paint','line','rawline','r4'])q(k).src=f[k];q('combined').src=q('proxy').checked?f.combined_proxy:f.combined;q('teacher').hidden=!f.teacher;q('missingTeacher').hidden=!!f.teacher;if(f.teacher)q('teacher').src=f.teacher;else q('teacher').removeAttribute('src');q('teacherLabel').textContent=f.angle===0?'教師画像：S0正面':'対応する教師画像';q('state').textContent=f.angle+'°・'+(f.trained?'学習方向（対応する教師あり）':'未学習方向（教師なし）')+'。固定ポーズ・固定照明の保存済み出力です。'}
q('angle').value='0';q('angle').onchange=show;q('proxy').onchange=show;q('play').onclick=()=>{if(timer!==null){clearInterval(timer);timer=null;q('play').textContent='回転を再生';return}timer=setInterval(()=>{q('angle').value=String((n+1)%F.length);show()},700);q('play').textContent='回転を停止'};show();
</script></body></html>'''
    html = template.replace('__FRAMES__', json.dumps(frames, ensure_ascii=False, separators=(',', ':')))
    prior = OUT / 'index-initial.html'
    if not prior.exists():
        shutil.copy2(OUT / 'index.html', prior)
    (OUT / 'index.html').write_text(html)
    snapshot = OUT / 'delivery-source.py'
    if snapshot.resolve() != Path(__file__).resolve():
        shutil.copy2(__file__, snapshot)
    provenance_path = OUT / 'provenance.json'
    provenance = json.loads(provenance_path.read_text())
    provenance['parent_delivery'] = {
        'source_sha256': sha(snapshot),
        'index_sha256': sha(OUT / 'index.html'),
        'embedded_sources': sources,
        'teacher_reference': 'Actual admitted cardinal teachers; front is S0-v2. No S0 NN inference is labelled as teacher.',
        'old_page': 'index-initial.html preserves the initial delivery before parent review corrections.',
    }
    provenance_path.write_text(json.dumps(provenance, indent=2) + '\n')
    print(json.dumps({'html_bytes': len(html.encode()), 'embedded_images': len(sources), 'frames': len(frames), 'index_sha256': sha(OUT / 'index.html')}))


if __name__ == '__main__':
    main()
