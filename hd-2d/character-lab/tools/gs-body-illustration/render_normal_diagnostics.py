"""Render confidence/source projections from an existing M012 field sidecar."""
from __future__ import annotations
import argparse, importlib.util, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[3]
SOURCE=ROOT/"hd-2d/character-lab/work/shared-art/master-010/implementation/densified-candidate.ply"
DTYPE=np.dtype([('normal','<f4',(3,)),('confidence','<f4'),('material','u1'),('normal_source','u1'),('protected','u1'),('padding','u1')])
def load_positions():
 p=ROOT/"hd-2d/character-lab/tools/gs-surface-init/gs_surface_init.py";s=importlib.util.spec_from_file_location('m012_diag_surface',p);m=importlib.util.module_from_spec(s);sys.modules[s.name]=m;s.loader.exec_module(m);d,_,_=m.read_ply(SOURCE);return np.c_[d['x'],d['y'],d['z']]
def colors(fields):
 c=np.empty((len(fields),3),np.uint8);q=fields['confidence'];c[:,0]=np.clip(240*(1-q)+28*q,0,255);c[:,1]=np.clip(76*(1-q)+178*q,0,255);c[:,2]=np.clip(55*(1-q)+161*q,0,255);c[fields['normal_source']==0]=(220,25,55);c[fields['normal_source']==2]=(228,158,50);c[fields['normal_source']==3]=(67,126,220);return c
def draw(p,c,path,view,select=None):
 cfg={'front':((0,1),2,1),'back':((0,1),2,-1),'left':((2,1),0,-1),'right':((2,1),0,1),'top':((0,2),1,1),'bottom':((0,2),1,-1)};axes,da,sgn=cfg[view];ids=np.where(np.ones(len(p),bool) if select is None else select)[0];x=p[ids];lo=x[:,axes].min(0);hi=x[:,axes].max(0);span=np.maximum(hi-lo,1e-8);size=620;margin=25;s=min((size-2*margin)/span);xy=(x[:,axes]-lo)*s;xy[:,1]=span[1]*s-xy[:,1];xy+=np.array([margin+(size-2*margin-span[0]*s)/2,margin+(size-2*margin-span[1]*s)/2]);order=np.argsort(x[:,da]*sgn);im=Image.new('RGB',(size,size),(229,223,211));d=ImageDraw.Draw(im,'RGBA');rad=2 if select is None else 3
 for j in order:
  row=ids[j];u,v=xy[j];d.ellipse((u-rad,v-rad,u+rad,v+rad),fill=(*map(int,c[row]),220))
 d.text((8,8),f'normal confidence {view}',fill=(25,22,25));im.save(path)
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--implementation',type=Path,required=True);a=ap.parse_args();root=a.implementation.resolve();p=load_positions();f=np.fromfile(root/'geometry-fields.bin',DTYPE);c=colors(f);out=root/'normal-diagnostics';out.mkdir()
 for v in ('front','back','left','right','top','bottom'):draw(p,c,out/f'whole-{v}.png',v)
 face=(abs(p[:,0])<=.105)&(p[:,1]>=.255)&(p[:,1]<=.425)&(p[:,2]>=.075);wrist=(abs(p[:,0])>=.335)&(abs(p[:,0])<=.407)&(p[:,1]>=.125)&(p[:,1]<=.215)&(abs(p[:,2])<=.13)
 draw(p,c,out/'close-face-front.png','front',face);draw(p,c,out/'close-face-side.png','left',face);draw(p,c,out/'close-left-wrist.png','front',wrist&(p[:,0]<0));draw(p,c,out/'close-right-wrist.png','front',wrist&(p[:,0]>0));print({'images':len(list(out.glob('*.png'))),'out':str(out)})
if __name__=='__main__':main()
