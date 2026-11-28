#!/usr/bin/env python3
"""Frozen postpass for candidate-001: edge-straddling, not exterior-gap, ink."""
from __future__ import annotations

import hashlib, json, shutil
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[5]
CANDIDATE = ROOT / "hd-2d/character-lab/work/material-nn-shader/two-pass-001/candidate-001"
BASIS = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/basis-001"
OUT = ROOT / "hd-2d/character-lab/work/material-nn-shader/two-pass-001/line-review-001"
ANGLES = ("000", "022p5", "045", "067p5", "090", "112p5", "135", "157p5", "180", "202p5", "225", "247p5", "270", "292p5", "315", "337p5")
INK = np.array([.24, .115, .075], np.float32)
OPACITY = .85

def sha(p: Path) -> str:
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''): h.update(b)
    return h.hexdigest()

def load(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert('RGB'), np.float32)/255

def save(a: np.ndarray, p: Path) -> None:
    Image.fromarray(np.clip(a*255+.5,0,255).astype(np.uint8),'RGB').save(p)

def dilate(m: np.ndarray) -> np.ndarray:
    q=np.pad(m,1); out=np.zeros_like(m)
    for dy in range(3):
        for dx in range(3): out |= q[dy:dy+m.shape[0], dx:dx+m.shape[1]]
    return out

def erode(m: np.ndarray) -> np.ndarray:
    q=np.pad(m,1); out=np.ones_like(m)
    for dy in range(3):
        for dx in range(3): out &= q[dy:dy+m.shape[0], dx:dx+m.shape[1]]
    return out

def blend(base: np.ndarray, band: np.ndarray) -> np.ndarray:
    out=base.copy(); out[band]=out[band]*(1-OPACITY)+INK*OPACITY
    return out

def contact(items: list[tuple[str,Path]], target: Path) -> None:
    font=ImageFont.load_default(); sheet=Image.new('RGB',(1024,548),'white'); d=ImageDraw.Draw(sheet)
    for i,(lab,p) in enumerate(items):
        im=Image.open(p).convert('RGB'); x=(i%4)*256; y=(i//4)*274
        sheet.paste(im,(x,y)); d.text((x+4,y+257),lab,fill=(20,20,20),font=font)
    sheet.save(target)

def main() -> None:
    if OUT.exists(): raise RuntimeError(f'refusing to overwrite {OUT}')
    (OUT/'views').mkdir(parents=True); (OUT/'source').mkdir()
    shutil.copy2(Path(__file__), OUT/'source'/'finish.py')
    checks={}; rows=[]
    for tag in ANGLES:
        alpha=load(BASIS/f'alpha-{tag}.png')[...,0]
        mask=alpha >= .5
        band=dilate(mask) & ~erode(mask) # one pixel each side, no white gap.
        paint=load(CANDIDATE/'views'/f'paint-{tag}.png')
        raw=load(CANDIDATE/'views'/f'raw-{tag}.png')
        line=np.ones_like(paint); line[band]=INK
        combined=blend(paint,band); rawline=blend(raw,band)
        v=OUT/'views'
        save(band.astype(np.float32)[...,None].repeat(3,2),v/f'line-mask-{tag}.png')
        save(line,v/f'line-{tag}.png'); save(combined,v/f'combined-{tag}.png'); save(rawline,v/f'raw-line-{tag}.png')
        # The candidate's XYZ proxy is retained independently, but not used in default composition.
        proxy=load(CANDIDATE/'views'/f'line-proxy-{tag}.png')[...,0]>.5
        save(proxy.astype(np.float32)[...,None].repeat(3,2),v/f'line-proxy-{tag}.png')
        save(blend(paint, band|proxy),v/f'combined-proxy-{tag}.png')
        re=blend(load(CANDIDATE/'views'/f'paint-{tag}.png'), load(v/f'line-mask-{tag}.png')[...,0]>.5)
        sv=load(v/f'combined-{tag}.png')
        err=float(np.abs(re-sv).max())
        checks[tag]={'recomposition_max_abs_after_png':err,'within_1lsb':err <= 1/255+1e-8,'alpha_threshold':.5,'band_pixels':int(band.sum()),'raw_hash_matches_candidate':sha(BASIS/f'rgb-{tag}.png')==sha(CANDIDATE/'views'/f'raw-{tag}.png')}
        rows.append({'angle':tag,'mask':f'views/line-mask-{tag}.png','line':f'views/line-{tag}.png','combined':f'views/combined-{tag}.png'})
    picks=('000','090','180','270','045','135','225','315')
    contact([(f'{t} combined',OUT/'views'/f'combined-{t}.png') for t in picks],OUT/'contact-combined-8.png')
    contact([(f'{t} line',OUT/'views'/f'line-{t}.png') for t in picks],OUT/'contact-line-8.png')
    report={'experiment':'material-two-pass-001 line-review-001','kind':'frozen postpass only; no NN/training/source-art changes','candidate':str(CANDIDATE.relative_to(ROOT)),'candidate_report_sha256':sha(CANDIDATE/'report.json'),'source_sha256':sha(OUT/'source'/'finish.py'),'line':{'formula':'dilate(alpha>=.5,1) AND NOT erode(alpha>=.5,1)','ink_rgb':INK.tolist(),'opacity':OPACITY,'proxy':'candidate projected-XYZ proxy retained separately and disabled by default'},'checks':checks,'all_16_recompose_within_1lsb':all(x['within_1lsb'] for x in checks.values()),'rows':rows}
    (OUT/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'output':str(OUT),'all_16':report['all_16_recompose_within_1lsb']}))
if __name__=='__main__': main()
