"""Build an offline paired gallery only when two targeted-inspection receipts match one protocol."""
import argparse, base64, hashlib, json
from pathlib import Path
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def data(path): return 'data:image/png;base64,'+base64.b64encode(path.read_bytes()).decode()
def main():
 p=argparse.ArgumentParser();p.add_argument('--baseline-dir',type=Path,required=True);p.add_argument('--candidate-dir',type=Path,required=True);p.add_argument('--protocol',type=Path,required=True);p.add_argument('--out-dir',type=Path,required=True);a=p.parse_args();out=a.out_dir.resolve()
 if out.exists():raise RuntimeError(f'Refusing existing output path: {out}')
 protocol=json.loads(a.protocol.read_text()); ids=[x['id'] for x in protocol['poses']]
 records=[]
 for label,directory in [('baseline',a.baseline_dir),('candidate',a.candidate_dir)]:
  receipt=json.loads((directory/'capture-receipt.json').read_text()); by={x['id']:x for x in receipt['captures']}
  if set(by)!=set(ids):raise RuntimeError(f'{label} capture IDs do not exactly match protocol')
  for ident in ids:
   frame=directory/by[ident]['path'];
   if sha(frame)!=by[ident]['sha256']:raise RuntimeError(f'{label} frame hash mismatch: {ident}')
  records.append((label,receipt,by))
 base,candidate=records[0],records[1]; pose={x['id']:x for x in protocol['poses']}
 groups=[('hand','Hand-gap probes'),('face','Face seam probes'),('body','Full-body controls')]
 sections=[]
 for prefix,title in groups:
  cards=[]
  for ident in ids:
   if not ident.startswith(prefix):continue
   b=base[0] and a.baseline_dir/base[2][ident]['path'];c=a.candidate_dir/candidate[2][ident]['path'];purpose=pose[ident]['purpose']
   cards.append(f'<article><h3>{ident}</h3><p>{purpose}</p><div class="pair"><figure class="baseline"><img src="{data(b)}" alt="baseline {ident}"><figcaption>baseline</figcaption></figure><figure class="candidate"><img src="{data(c)}" alt="candidate {ident}"><figcaption>candidate</figcaption></figure></div><button data-toggle>same-frame toggle</button></article>')
  sections.append(f'<section><h2>{title}</h2><div class="grid">{"".join(cards)}</div></section>')
 html=f'''<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'"><title>GS targeted inspection paired gallery</title><style>body{{margin:16px;background:#20252d;color:#eee;font:14px/1.45 system-ui}}h1{{margin:0}}section{{margin:28px 0}}h2{{border-bottom:1px solid #718095;padding-bottom:5px}}.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:12px}}article{{background:#303946;padding:9px;border-radius:7px}}h3,p{{margin:0 0 5px}}.pair{{display:grid;grid-template-columns:1fr 1fr;gap:7px}}figure{{margin:0}}img{{width:100%;display:block;cursor:zoom-in;background:#d6d1c5}}figcaption{{font-size:12px}}button{{margin-top:7px}}article.single .candidate,article.single .baseline{{display:none}}article.single.show-baseline .baseline,article.single.show-candidate .candidate{{display:block}}dialog{{max-width:95vw;background:#20252d;color:#eee}}dialog img{{width:min(768px,88vw)}}@media(max-width:500px){{.grid{{grid-template-columns:1fr}}}}</style><h1>GS targeted inspection — same-frame pairs</h1><p>Hands first, then face closeups, then body controls. This is defect inspection only: no quality/adoption conclusion. Click an image to enlarge.</p>{''.join(sections)}<dialog><button id="close">close</button><img></dialog><script>const dialog=document.querySelector('dialog');document.querySelectorAll('article img').forEach(i=>i.onclick=()=>{{dialog.querySelector('img').src=i.src;dialog.showModal()}});document.querySelector('#close').onclick=()=>dialog.close();document.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{{const a=b.closest('article');a.classList.toggle('single');a.classList.toggle('show-baseline');a.classList.remove('show-candidate')}})</script>'''
 out.mkdir();(out/'comparison.html').write_text(html);(out/'receipt.json').write_text(json.dumps({'protocolSha256':sha(a.protocol),'baselineReceiptSha256':sha(a.baseline_dir/'capture-receipt.json'),'candidateReceiptSha256':sha(a.candidate_dir/'capture-receipt.json'),'frames':len(ids),'groups':[x[0] for x in groups],'comparisonSha256':hashlib.sha256(html.encode()).hexdigest()},indent=2)+'\n');print(json.dumps({'frames':len(ids),'out':str(out)}))
main()
