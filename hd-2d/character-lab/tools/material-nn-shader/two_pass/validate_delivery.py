#!/usr/bin/env python3
"""Make a 16-view montage and static offline delivery checks; no NN execution."""
from __future__ import annotations
import hashlib, json, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[5]
OUT=ROOT/'hd-2d/character-lab/work/material-nn-shader/two-pass-001'
C=OUT/'candidate-001'; L=OUT/'line-review-001'
ANGLES=('000','022p5','045','067p5','090','112p5','135','157p5','180','202p5','225','247p5','270','292p5','315','337p5')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb') as f:
  for b in iter(lambda:f.read(1048576),b''):h.update(b)
 return h.hexdigest()
def main():
 d=OUT/'delivery-source'
 if d.exists(): raise RuntimeError('delivery source already frozen')
 d.mkdir(); shutil.copy2(Path(__file__),d/'validate_delivery.py')
 font=ImageFont.load_default(); sheet=Image.new('RGB',(1024,1096),'white'); draw=ImageDraw.Draw(sheet)
 for i,a in enumerate(ANGLES):
  x=(i%4)*256;y=(i//4)*274;sheet.paste(Image.open(L/'views'/f'combined-{a}.png').convert('RGB'),(x,y));draw.text((x+4,y+257),a.replace('p5','.5')+' deg',fill=(18,18,18),font=font)
 sheet.save(OUT/'contact-combined-16.png')
 html=(OUT/'index.html').read_text(); required=['candidate-001/views/','line-review-001/views/','id="angle"','id="play"','id="proxy"','setInterval','内部XYZプロキシ']
 images=[]
 for a in ANGLES:
  for p in [C/'views'/f'raw-{a}.png',C/'views'/f'paint-{a}.png',L/'views'/f'line-{a}.png',L/'views'/f'combined-{a}.png',L/'views'/f'raw-line-{a}.png',L/'views'/f'line-mask-{a}.png']:
   images.append({'path':str(p.relative_to(ROOT)),'exists':p.is_file(),'bytes':p.stat().st_size if p.is_file() else None})
 checks={'html_required_tokens':{x:x in html for x in required},'all_required_images_present':all(x['exists'] for x in images),'network_url_absent':not any(x in html for x in ('http://','https://','fetch(')),'candidate_source_sha256':sha(C/'source'/'run.py'),'candidate_report_source_sha_matches_snapshot':json.loads((C/'report.json').read_text())['source']['tool_sha256']==sha(C/'source'/'run.py'),'line_source_sha256':sha(L/'source'/'finish.py'),'line_all16_recompose':json.loads((L/'report.json').read_text())['all_16_recompose_within_1lsb']}
 provenance={'experiment':'material-two-pass-001','selected_candidate':'candidate-001','candidate_source_sha256':checks['candidate_source_sha256'],'candidate_checkpoint_sha256':sha(C/'checkpoint.pt'),'candidate_report_sha256':sha(C/'report.json'),'line_review_source_sha256':checks['line_source_sha256'],'line_review_report_sha256':sha(L/'report.json'),'preflight':'attempt-preflight-001 retained but not selected','note':'No self-hash for delivery-validation/provenance; no model files or candidate PNGs altered.'}
 (OUT/'provenance.json').write_text(json.dumps(provenance,indent=2)+'\n')
 (OUT/'delivery-validation.json').write_text(json.dumps({'checks':checks,'images':images,'contact16':'contact-combined-16.png'},indent=2)+'\n')
 print(json.dumps(checks,indent=2))
if __name__=='__main__':main()
