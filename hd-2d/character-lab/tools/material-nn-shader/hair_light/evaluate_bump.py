#!/usr/bin/env python3
"""Eval-only same-SH normal-field ablation and proxy-normal diagnostics."""
from __future__ import annotations
import argparse, hashlib, json, math, shutil, sys
from pathlib import Path
import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont
from torch import nn
ANGLES=("000","022p5","045","067p5","090","112p5","135","157p5","180","202p5","225","247p5","270","292p5","315","337p5");CARDINAL=("000","090","180","270");PICKS=("000","090","180","270","045","135","225","315");FREQS=(2.,4.,8.,16.);SH_BOUND=.30
def root_from(h):
    for p in (h,*h.parents):
        if (p/'package.json').is_file() and (p/'hd-2d').is_dir():return p
    raise RuntimeError('root')
ROOT=root_from(Path(__file__).resolve());BASIS=ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/basis-001';R4=ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/r4-learned8-500-001/evaluation-001';TEACHERS=ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/teacher';PRIOR=ROOT/'hd-2d/character-lab/work/material-nn-shader/two-pass-001/candidate-001/views'
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def load(p):return np.asarray(Image.open(p).convert('RGB'),np.float32)/255
def save(a,p):Image.fromarray(np.clip(a*255+.5,0,255).astype(np.uint8),'RGB').save(p)
def encode(x):
    q=[x]
    for f in FREQS:q.extend((torch.sin(math.pi*f*x),torch.cos(math.pi*f*x)))
    return torch.cat(q,-1)
class NormalField(nn.Module):
    def __init__(self):super().__init__();self.net=nn.Sequential(nn.Linear(27,48),nn.SiLU(),nn.Linear(48,48),nn.SiLU(),nn.Linear(48,3))
    def forward(self,x):return .65*torch.tanh(self.net(encode(x)))
def adjusted(x,n,m):
    d=m(x);d=d-n*(d*n).sum(-1,keepdim=True);q=n+d;return q/q.norm(dim=-1,keepdim=True).clamp_min(1e-6)
def basis(n):
    x,y,z=n.unbind(-1);return torch.stack((torch.ones_like(x),y,z,x,x*y,y*z,3*z*z-1,x*z,x*x-y*y),-1)
def corr(n,c):return SH_BOUND*torch.tanh(basis(n)@c/SH_BOUND)
def render(tag,preflight,model,coef,use_field):
    with np.load(preflight/f'proxy-{tag}.npz',allow_pickle=False) as z:g=z['mask'].astype(bool);pn=z['normal'].astype(np.float32)
    x=np.load(BASIS/f'pre64-{tag}.npy',allow_pickle=False)[...,:3].astype(np.float32)*2-1;pnt=torch.from_numpy(pn.reshape(-1,3));xt=torch.from_numpy(x.reshape(-1,3));n=adjusted(xt,pnt,model) if use_field else pnt
    with torch.no_grad():co=corr(n,coef).reshape(256,256,3).numpy()
    prior=load(PRIOR/f'paint-{tag}.png');a=load(BASIS/f'alpha-{tag}.png')[...,0];out=prior.copy();value=np.clip(prior+a[...,None]*co,0,1);out[g]=value[g];return out,n.detach().reshape(256,256,3).numpy(),pn,g
def metric(p,t,m):return float(np.abs(p[m]-t[m]).mean())
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--candidate',type=Path,required=True);ap.add_argument('--preflight',type=Path,required=True);ap.add_argument('--output',type=Path,required=True);a=ap.parse_args();c=a.candidate.resolve();pre=a.preflight.resolve();out=a.output.resolve()
    if out.exists():raise RuntimeError(f'refuse overwrite {out}')
    out.mkdir(parents=True);(out/'source').mkdir();(out/'views').mkdir();shutil.copy2(Path(__file__),out/'source'/'evaluate_bump.py');(out/'command.json').write_text(json.dumps({'argv':sys.argv,'cwd':str(Path.cwd().resolve().relative_to(ROOT)),'source_sha256':sha(out/'source'/'evaluate_bump.py')},indent=2)+'\n')
    state=torch.load(c/'parameters.pt',map_location='cpu',weights_only=True);model=NormalField();model.load_state_dict(state['model']);model.eval();coef=state['sh_coefficients'];rows={};metrics={}
    for tag in ANGLES:
        off,_,_,gate=render(tag,pre,model,coef,False);on,n,pn,_=render(tag,pre,model,coef,True);dot=np.clip((n*pn).sum(-1),-1,1);angle=np.degrees(np.arccos(dot[gate]));unit=np.linalg.norm(n[gate],axis=-1)
        save(off,out/'views'/f'normal-off-{tag}.png');rows[tag]={'pixels':int(gate.sum()),'unit_length_max_abs_from_1':float(np.abs(unit-1).max()),'angle_degrees_mean':float(angle.mean()),'angle_degrees_p95':float(np.quantile(angle,.95)),'angle_degrees_max':float(angle.max()),'on_off_mean_abs_rgb':float(np.abs(on[gate]-off[gate]).mean())}
        if tag in CARDINAL:
            valid=load(TEACHERS/f'valid-{tag}.png')[...,0]>.5;alpha=load(BASIS/f'alpha-{tag}.png')[...,0];fixed=gate&valid&(alpha>=.96);metrics[tag]={'r4_same_final_sh':{'normal_off_l1':metric(off,load(R4/f'nn-{tag}.png'),fixed),'normal_on_l1':metric(on,load(R4/f'nn-{tag}.png'),fixed)},'teacher_same_final_sh':{'normal_off_l1':metric(off,load(TEACHERS/f'teacher-{tag}.png'),fixed),'normal_on_l1':metric(on,load(TEACHERS/f'teacher-{tag}.png'),fixed)}}
    font=ImageFont.load_default();sheet=Image.new('RGB',(1024,274*4),'white');draw=ImageDraw.Draw(sheet)
    for row,tag in enumerate(CARDINAL):
        images=[Image.open(c/'views'/f'sh-control-{tag}.png').convert('RGB'),Image.open(out/'views'/f'normal-off-{tag}.png').convert('RGB'),Image.open(c/'views'/f'bump-{tag}.png').convert('RGB'),Image.open(c/'views'/f'r4-{tag}.png').convert('RGB')]
        for col,(label,im) in enumerate(zip(('warm SH','final SH / normal OFF','normal ON','R4'),images)):
            x=col*256;y=row*274;sheet.paste(im,(x,y));draw.text((x+3,y+258),f'{tag} {label}',fill=(20,20,20),font=font)
    sheet.save(out/'contact-normal-ablation-4.png')
    report={'experiment':'material-hair-light-001 candidate-002 eval-only normal ablation','kind':'same learned final SH coefficients, proxy normal OFF versus learned normal ON; no fit','source_sha256':sha(out/'source'/'evaluate_bump.py'),'candidate_parameters_sha256':sha(c/'parameters.pt'),'rows':rows,'metrics':metrics,'aggregate':{ref:{state:float(np.mean([metrics[t][ref][state] for t in CARDINAL])) for state in ('normal_off_l1','normal_on_l1')} for ref in ('r4_same_final_sh','teacher_same_final_sh')},'disclosure':'learned field is an appearance/bump proxy, not physical or measured normal GT'};(out/'report.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report['aggregate']))
if __name__=='__main__':main()
