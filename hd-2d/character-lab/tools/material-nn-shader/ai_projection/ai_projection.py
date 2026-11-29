#!/usr/bin/env python3
"""Bake one shape-aware, screen-aligned AI source into separate material atlases."""
from __future__ import annotations
import argparse, hashlib, json, shutil, sys
from pathlib import Path
import numpy as np
from PIL import Image

HERE=Path(__file__).resolve(); ROOT=HERE.parents[5]
ORBIT=ROOT/'hd-2d/character-lab/work/material-nn-shader/object-paint-001/field-orbit-001/report.json'
PREVIOUS=ROOT/'hd-2d/character-lab/work/material-nn-shader/projection-paint-001/run-001/report.json'
NAMES=(('hair',0),('cape',1))
ORBIT_SHA='7fabbb3c4c0ee4f1b6dd49b0906d1a1411c36d9330da2d162b338a0b058b3b67'
PREVIOUS_SHA='421d4f5f96714e9c627a6e1ec4ad5fa08008b5e6fc1e4a967f18b9f6176252c2'

def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb') as f:
  for b in iter(lambda:f.read(1<<20),b''):h.update(b)
 return h.hexdigest()
def rel(p): return str(Path(p).resolve().relative_to(ROOT))
def save(p,a): Image.fromarray(np.rint(np.clip(a,0,1)*255).astype(np.uint8),'RGB').save(p,optimize=True)
def load(p): return np.asarray(Image.open(p).convert('RGB'),np.float32)/255
def sample(im,u,v,periodic=False):
 h,w,_=im.shape; u=np.asarray(u);v=np.asarray(v)
 if periodic:u=np.mod(u,1)
 else:u=np.clip(u,0,1)
 v=np.clip(v,0,1); x=u*(w-1);y=v*(h-1);x0=np.floor(x).astype(int);y0=np.floor(y).astype(int)
 x1=(x0+1)%w if periodic else np.minimum(x0+1,w-1);y1=np.minimum(y0+1,h-1);fx=(x-x0)[...,None];fy=(y-y0)[...,None]
 return (im[y0,x0]*(1-fx)*(1-fy)+im[y0,x1]*fx*(1-fy)+im[y1,x0]*(1-fx)*fy+im[y1,x1]*fx*fy).astype(np.float32)
def unwrap(tri):
 q=tri.copy()
 if q[:,0].max()-q[:,0].min()>.5:q[q[:,0]<.5,0]+=1
 return q
def raster_triangle(atlas,weight,conflict,uv,src):
 a=uv.copy(); a[:,0]*=atlas.shape[1]-1;a[:,1]*=atlas.shape[0]-1; area=np.cross(a[1]-a[0],a[2]-a[0])
 if abs(area)<1e-5:return False
 xmin=max(0,int(np.floor(a[:,0].min())));xmax=min(atlas.shape[1]-1,int(np.ceil(a[:,0].max())));ymin=max(0,int(np.floor(a[:,1].min())));ymax=min(atlas.shape[0]-1,int(np.ceil(a[:,1].max())))
 if xmin>xmax or ymin>ymax:return False
 yy,xx=np.mgrid[ymin:ymax+1,xmin:xmax+1]; p=np.stack((xx,yy),-1).astype(np.float32)
 def edge(x,y,z):return (y[0]-x[0])*(p[...,1]-x[1])-(y[1]-x[1])*(p[...,0]-x[0])
 e0=edge(a[1],a[2],a[0])/area;e1=edge(a[2],a[0],a[1])/area;e2=1-e0-e1;inside=(e0>=-1e-5)&(e1>=-1e-5)&(e2>=-1e-5)
 if not inside.any():return False
 rgb=e0[...,None]*src[0]+e1[...,None]*src[1]+e2[...,None]*src[2]; old=weight[ymin:ymax+1,xmin:xmax+1];target=atlas[ymin:ymax+1,xmin:xmax+1]; disagreement=np.max(np.abs(target-rgb),axis=2)>.12
 conflict[ymin:ymax+1,xmin:xmax+1] |= inside&(old>0)&disagreement;take=inside&(old==0);target[take]=rgb[take];old[take]=1
 return True
def bake_one(uv,goal,weight,atlas_size):
 h,w=weight.shape; atlas=np.ones((atlas_size,atlas_size,3),np.float32); covered=np.zeros((atlas_size,atlas_size),np.float32);conflict=np.zeros((atlas_size,atlas_size),bool);stats={'candidate_triangles':0,'accepted_triangles':0,'rejected_weight_or_occlusion':0,'rejected_uv_stretch_or_fold':0,'rejected_degenerate_or_outside_atlas':0,'seam_unwrapped':0}
 for y in range(h-1):
  for x in range(w-1):
   for ind in ((0,1,2),(3,2,1)):
    pts=np.array(((x,y),(x+1,y),(x,y+1),(x+1,y+1)),int)[list(ind)]; stats['candidate_triangles']+=1;ws=weight[pts[:,1],pts[:,0]]
    # Source target bbox uses W>.5; retain a small positive footprint so
    # anti-aliased material edges do not fragment the inverse mapping.
    if np.any(ws<=.05):stats['rejected_weight_or_occlusion']+=1;continue
    q=unwrap(uv[pts[:,1],pts[:,0]])
    if np.ptp(q[:,0])>.35 or np.ptp(q[:,1])>.35 or abs(np.cross(q[1]-q[0],q[2]-q[0]))<1e-7:stats['rejected_uv_stretch_or_fold']+=1;continue
    if q[:,0].max()>1 or q[:,0].min()<0:stats['seam_unwrapped']+=1
    if raster_triangle(atlas,covered,conflict,q,goal[pts[:,1],pts[:,0]]):stats['accepted_triangles']+=1
    else:stats['rejected_degenerate_or_outside_atlas']+=1
    if q[:,0].max()>1:
     q2=q.copy();q2[:,0]-=1;raster_triangle(atlas,covered,conflict,q2,goal[pts[:,1],pts[:,0]])
 return atlas,covered,conflict,stats
def gutter(atlas,cov):
 out=atlas.copy(); c=cov.copy(); h,w=c.shape
 for y in range(1,h-1):
  for x in range(1,w-1):
   if c[y,x]==0:
    n=c[y-1:y+2,x-1:x+2]>0
    if n.sum()>=5:out[y,x]=out[y-1:y+2,x-1:x+2][n].mean(0);c[y,x]=.5
 return out,c
def compose(raw,base,weights,values):return np.clip(raw-base.sum(axis=0)+sum(weights[...,i,None]*values[i] for i in range(2)),0,1)
def checked_features(row):
 fp=Path(row['features']['path']);rp=ROOT/row['pngs']['raw']['path']
 if sha(fp)!=row['features']['sha256'] or sha(rp)!=row['pngs']['raw']['sha256']:raise RuntimeError('source feature/raw receipt mismatch')
 f=np.load(fp)
 if f['material_weight'].shape[-1]<2 or f['uv'].shape[0]!=2 or f['uv'].shape[-1]!=2 or not all(np.isfinite(f[k]).all() for k in ('material_weight','base_contribution','uv')):raise RuntimeError('feature schema/finite')
 if np.any((f['material_weight']<0)|(f['material_weight']>1)):raise RuntimeError('weight range')
 return f
def run(args):
 out=args.output.resolve(); assert not out.exists(),'refuse overwrite'; out.mkdir(parents=True);(out/'source').mkdir();shutil.copy2(HERE,out/'source'/HERE.name)
 if sha(ORBIT)!=ORBIT_SHA:raise RuntimeError('pinned orbit report hash')
 if sha(PREVIOUS)!=PREVIOUS_SHA:raise RuntimeError('previous generic-projection report hash')
 report=json.loads(ORBIT.read_text()); previous=json.loads(PREVIOUS.read_text()); rows=report['rows']; anchor=next(v for v in rows.values() if v['angle']==45.0)
 target_path_input=args.target_image.resolve(); target=load(target_path_input)
 source_features=Path(anchor['features']['path']); f=checked_features(anchor);raw45=load(ROOT/anchor['pngs']['raw']['path']); W=f['material_weight'][...,:2]; B=f['base_contribution']; U=f['uv']; h,w=W.shape[:2]; goals=[];transforms={}
 if target.shape[:2] != (h,w):raise RuntimeError(f'target dimensions {target.shape[:2]} must equal raw dimensions {(h,w)}; use the supplied native whole-frame resize')
 for n,i in NAMES:
  if not np.any(W[...,i]>.5):raise RuntimeError(f'anchor {n} has no material interior')
  goals.append(target);transforms[n]={'type':'identity_full_frame_resize','source_image_pixels':[int(target.shape[1]),int(target.shape[0])],'screen_to_goal':'generated_rgb[y,x] at the same 256x256 cached screen coordinates; no bbox affine, local registration, silhouette warp, or nonmaterial application'}
 target45=compose(raw45,B,W,goals);atlases=[];covs=[];bake_stats={}
 for n,i in NAMES:
  a,c,k,s=bake_one(U[i],goals[i],W[...,i],args.atlas);a,c=gutter(a,c);atlases.append(a);covs.append(c);bake_stats[n]=s|{'coverage_fraction':float((c>0).mean()),'conflict_fraction':float(k.mean())};save(out/f'atlas-{n}.png',a);save(out/f'atlas-{n}-coverage.png',np.repeat(c[...,None],3,2));save(out/f'atlas-{n}-conflict.png',np.repeat(k[...,None],3,2))
 # Render only the quantized, saved receipts—not the in-memory float bake.
 atlases=[load(out/f'atlas-{n}.png') for n,_ in NAMES]
 covs=[load(out/f'atlas-{n}-coverage.png')[...,0] for n,_ in NAMES]
 result_rows={}
 for tag,row in rows.items():
  if args.only_anchor and row['angle']!=45.0: continue
  feat=checked_features(row);raw=load(ROOT/row['pngs']['raw']['path']);ww=feat['material_weight'][...,:2];bb=feat['base_contribution'];uu=feat['uv'];white=compose(raw,bb,ww,[np.ones_like(raw),np.ones_like(raw)]);sv=[sample(atlases[i],uu[i,...,0],uu[i,...,1],True) for i in range(2)];cv=[sample(np.repeat(covs[i][...,None],3,2),uu[i,...,0],uu[i,...,1],True)[...,0] for i in range(2)];baked=compose(raw,bb,ww,sv);coverage=np.maximum(cv[0]*ww[...,0],cv[1]*ww[...,1]);old=ROOT/previous['rows'][tag]['pngs']['baked']['path'];paths={'raw':ROOT/row['pngs']['raw']['path'],'white':out/f'white-{tag}.png','naive':old,'baked':out/f'baked-{tag}.png','coverage':out/f'coverage-{tag}.png'}
  for k in ('white','baked'):save(paths[k],locals()[k])
  naive=load(old)
  save(paths['coverage'],np.repeat(coverage[...,None],3,2));interior=ww.sum(2)>.5;metrics={'material_interior_pixels':int(interior.sum()),'coverage_mean_on_material':float(coverage[interior].mean()) if interior.any() else 0.0}
  if row['angle']==45.0:
   covered=interior&(coverage>.5)
   metrics|={'mae_naive_to_anchor_goal':float(np.abs(naive[interior]-target45[interior]).mean()),'mae_baked_to_anchor_goal':float(np.abs(baked[interior]-target45[interior]).mean()),'mae_naive_covered_interior':float(np.abs(naive[covered]-target45[covered]).mean()) if covered.any() else None,'mae_baked_covered_interior':float(np.abs(baked[covered]-target45[covered]).mean()) if covered.any() else None,'covered_interior_pixels':int(covered.sum()),'baked_closer_than_naive':bool(np.abs(baked[interior]-target45[interior]).mean()<np.abs(naive[interior]-target45[interior]).mean()),'baked_closer_on_same_covered_mask':bool(np.abs(baked[covered]-target45[covered]).mean()<np.abs(naive[covered]-target45[covered]).mean()) if covered.any() else False}
  result_rows[tag]={'angle':row['angle'],'pngs':{k:{'path':rel(v),'sha256':sha(v)} for k,v in paths.items()},'control':{'label':'previous_generic_pattern_projection','report_path':rel(PREVIOUS),'report_sha256':sha(PREVIOUS),'image_alias':'pngs.naive=baked output from the prior generic rectangular-pattern projection'},'metrics':metrics}
 target_path=out/'anchor-goal-045.png';save(target_path,target45);command={'argv':sys.argv,'source_snapshot':'source/'+HERE.name,'source_sha256':sha(out/'source'/HERE.name)};(out/'command.json').write_text(json.dumps(command,indent=2)+'\n')
 anchor_ok=result_rows['045']['metrics'].get('baked_closer_on_same_covered_mask',False)
 final={'experiment':'material-ai-projection-001','status':'complete_anchor_shape_aware_ai_projection_proof_pending_parent_art_review' if anchor_ok else 'rejected_anchor_reproduction_coordinate_coverage','scope':'One source-camera (45 degrees) inverse-UV projection placement for hair and cape. The shape-aware AI RGB source is sampled at its same whole-frame screen coordinates only; no training, Metal, lighting, local registration, silhouette warp, or multi-view texture completion.','limits':'One-view proof only. Cached canonical positions/UV are visibility-weighted projected fields, not exact ray/surface hits. Atlas coverage comes only from source-45 material footprints. Uncovered/guard-rejected regions remain white/unknown, not hallucinated. The generated full frame is applied only through original hair/cape material weights; face, body, alpha, and nonmaterial geometry remain raw. There is no novel-view RGB ground truth.','formula':{'white':'clip(Raw - sum(base_contribution_c) + sum(W_c * white),0,1)','goal':'clip(Raw - sum(base_contribution_c) + sum(W_c * generated_full_frame_RGB_same_screen_xy),0,1)','previous_generic_control':'pngs.naive aliases the previous generic rectangular-pattern projection baked image at the same cached angle','baked':'same compositor sampling reloaded saved material atlas; unknown texels are white and coverage is not applied a second time'},'source':command,'inputs':{'orbit_report':{'path':rel(ORBIT),'sha256':sha(ORBIT)},'previous_generic_projection_report':{'path':rel(PREVIOUS),'sha256':sha(PREVIOUS)},'geometry_source_sha256':'400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a','source_camera_angle':45.0,'features_045':{'path':rel(source_features),'sha256':sha(source_features)},'patterns':{n:{'path':rel(target_path_input),'sha256':sha(target_path_input),'binding':'same_shape_aware_generated_full_frame_rgb'} for n,_ in NAMES},'target_image':{'path':rel(target_path_input),'sha256':sha(target_path_input),'pixel_dimensions':[int(target.shape[1]),int(target.shape[0])]}},'affine_transforms':transforms,'atlas':{'size':args.atlas,'files':{n:{'atlas':{'path':rel(out/f'atlas-{n}.png'),'sha256':sha(out/f'atlas-{n}.png')},'coverage':{'path':rel(out/f'atlas-{n}-coverage.png'),'sha256':sha(out/f'atlas-{n}-coverage.png')},'conflict':{'path':rel(out/f'atlas-{n}-conflict.png'),'sha256':sha(out/f'atlas-{n}-conflict.png')}} for n,_ in NAMES},'runtime_reloaded_atlas_sha256':{n:sha(out/f'atlas-{n}.png') for n,_ in NAMES},'diagnostics':bake_stats},'source_binding_hashes':{'target_image_sha256':sha(target_path_input),'atlas_runtime_reloaded_sha256':{n:sha(out/f'atlas-{n}.png') for n,_ in NAMES}},'anchor_goal':{'path':rel(target_path),'sha256':sha(target_path)},'rows':result_rows};(out/'report.json').write_text(json.dumps(final,indent=2)+'\n');print(json.dumps({'output':rel(out),'anchor_metrics':result_rows['045']['metrics'],'coverage':bake_stats},indent=2))
def tests():
 a=np.ones((16,16,3),np.float32);c=np.zeros((16,16),np.float32);k=np.zeros((16,16),bool);tri=np.array([[.98,.2],[1.02,.2],[1,.3]],np.float32);assert raster_triangle(a,c,k,tri,np.array([[1,0,0]]*3,np.float32));assert c.sum()>0 # periodic seam inverse map
 a=np.ones((16,16,3),np.float32);c=np.zeros((16,16),np.float32);k=np.zeros((16,16),bool);tri=np.array([[.2,.2],[.6,.2],[.4,.6]],np.float32);colors=np.array([[1,0,0],[0,1,0],[0,0,1]],np.float32);raster_triangle(a,c,k,tri,colors);assert c[5,6]==1 and c[0,0]==0 and np.allclose(a[3,3],[1,0,0],atol=.12) and np.allclose(a[3,9],[0,1,0],atol=.12) and np.allclose(a[9,6],[0,0,1],atol=.12) # coloured vertices, interior, and outside background
 raster_triangle(a,c,k,tri,np.ones((3,3),np.float32));assert k.any() # competing UV ownership is observable
 raw=np.array([[[.2,.3,.4]]],np.float32);base=np.zeros((2,1,1,3),np.float32);w=np.zeros((1,1,2),np.float32);assert np.array_equal(compose(raw,base,w,[np.ones_like(raw),np.ones_like(raw)]),raw);print('projection_paint unit tests ok')
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--target-image',type=Path);p.add_argument('--output',type=Path);p.add_argument('--atlas',type=int,default=2048);p.add_argument('--only-anchor',action='store_true');p.add_argument('--self-test',action='store_true');a=p.parse_args();tests() if a.self_test else (run(a) if a.target_image and a.output else p.error('--target-image and --output are required unless --self-test'))
