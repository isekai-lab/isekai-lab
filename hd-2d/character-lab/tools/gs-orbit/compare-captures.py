"""Create a standalone paired contact sheet from two verified raw orbit captures."""
import argparse, base64, hashlib, html, json
from pathlib import Path
from PIL import Image


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(directory):
    receipt_path = directory / 'capture-receipt.json'
    receipt = json.loads(receipt_path.read_text())
    frames = receipt['captures']
    if len(frames) != 40 or receipt['errors'] or receipt['externalRequests']:
        raise ValueError('Expected 40 clean captures')
    if not receipt['sourcePly']['unchangedFromBuiltBaseline']:
        raise ValueError('Source PLY differs from built viewer')
    ids = [item['id'] for item in frames]
    if len(set(ids)) != 40:
        raise ValueError('Duplicate pose IDs')
    for item in frames:
        path = directory / item['path']
        if sha(path) != item['sha256'] or Image.open(path).size != (384, 384):
            raise ValueError(f'Frame hash or resolution mismatch: {path}')
        if item['snapshot']['camera']['maxPositionError'] >= .0001:
            raise ValueError('Camera verification failed')
    return receipt, {item['id']: item for item in frames}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', type=Path, required=True)
    parser.add_argument('--candidate', type=Path, required=True)
    parser.add_argument('--out-dir', type=Path, required=True)
    args = parser.parse_args()
    if args.out_dir.exists():
        raise FileExistsError('Choose a fresh output directory')
    baseline, left = load(args.baseline)
    candidate, right = load(args.candidate)
    if baseline['protocol'] != candidate['protocol'] or left.keys() != right.keys():
        raise ValueError('Protocol/pose sets differ')
    cards = []
    for pose in sorted(baseline['protocol']['poses'], key=lambda p: (p['elevation'], p['azimuth'])):
        pid = pose['id']
        frames = []
        for directory, entries, label in [(args.baseline, left, '元の輪郭線あり入力'), (args.candidate, right, '外周線を除去した入力')]:
            frame = entries[pid]
            data = 'data:image/png;base64,' + base64.b64encode((directory / frame['path']).read_bytes()).decode('ascii')
            frames.append(f'<figure><img tabindex="0" src="{data}" alt="{html.escape(pid)} {label}"><figcaption>{label}</figcaption></figure>')
        cards.append(f'<article data-elevation="{pose["elevation"]}"><h2>{html.escape(pid)}</h2><div class="pair">{"".join(frames)}</div></article>')
    output = '''<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'"><title>GS 球面40視点・入力の比較</title><style>body{font:14px/1.5 system-ui;margin:16px;background:#20252d;color:#eee}h1{font-size:22px}h2{font-size:14px;margin:0 0 6px}nav{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}button{padding:8px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr));gap:12px}article{background:#303946;padding:8px;border-radius:6px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:6px}figure{min-width:0;margin:0}img{width:100%;display:block;cursor:zoom-in}figcaption{font-size:12px}dialog{padding:8px;max-width:95vw;background:#20252d;color:#eee}dialog img{width:min(768px,85vw)}[hidden]{display:none!important}</style><h1>GS 球面40視点・入力の比較</h1><p>各視点の左：元の輪郭線あり入力、右：外周線を除去した入力。どちらも同じLGM・カメラ条件。後付けの輪郭線はありません。形状改善の採用は保留です。</p><p>方位0°は正面、仰角の正は上から、負は下から。画像を押すと拡大します。</p><nav>''' + ''.join(f'<button data-filter="{value}">{label}</button>' for value, label in [('all','全40視点'),('-60','−60°'),('-30','−30°'),('0','水平'),('30','＋30°'),('60','＋60°')]) + '</nav><main>' + ''.join(cards) + '''</main><dialog><button id="close">閉じる</button><img alt="拡大画像"></dialog><script>const dialog=document.querySelector('dialog');function openImage(img){dialog.querySelector('img').src=img.src;dialog.querySelector('img').alt=img.alt;dialog.showModal()}document.querySelectorAll('article img').forEach(img=>{img.onclick=()=>openImage(img);img.onkeydown=e=>{if(e.key==='Enter')openImage(img)}});document.querySelector('#close').onclick=()=>dialog.close();document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>document.querySelectorAll('article').forEach(a=>a.hidden=b.dataset.filter!=='all'&&a.dataset.elevation!==b.dataset.filter));</script></html>'''
    args.out_dir.mkdir(parents=True)
    page = args.out_dir / 'comparison.html'
    page.write_text(output)
    evidence = {'frames':80,'posePairs':40,'outputSha256':sha(page),'baselineReceiptSha256':sha(args.baseline/'capture-receipt.json'),'candidateReceiptSha256':sha(args.candidate/'capture-receipt.json'),'rawFrameChecks':'hash,384x384,verified camera,matching protocol','baselineLegacyUiCaveat':baseline['uiChecks'],'uiQa':'separate comparison viewer/UI evidence; no claim from legacy receipt'}
    (args.out_dir/'receipt.json').write_text(json.dumps(evidence,indent=2)+'\n')
    print(json.dumps({'pairs':40,'output':str(page),'sha256':sha(page)}))

if __name__ == '__main__':
    main()
