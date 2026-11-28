#!/usr/bin/env python3
"""Fresh-process checkpoint inference with manifest/hash verification."""
from __future__ import annotations
import argparse, hashlib, json, time
from pathlib import Path
import numpy as np
import torch
from PIL import Image
from model import RenderCNN
from gallery import write_gallery

def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb') as f:
  for b in iter(lambda:f.read(8388608),b''):h.update(b)
 return h.hexdigest()
def rel(base,x):return (base/x).resolve() if not Path(x).is_absolute() else Path(x)
def img(p,mode='RGB'):
 with Image.open(p) as x:a=np.asarray(x.convert(mode),dtype=np.float32).copy()/255
 if a.shape[:2]!=(256,256):raise ValueError(f'not 256: {p}')
 if a.ndim==2:a=a[...,None]
 return torch.from_numpy(a).permute(2,0,1)
def feature(p):
 x=np.load(p,allow_pickle=False)
 if x.shape!=(256,256,3) or x.dtype!=np.float32 or not np.isfinite(x).all() or (x<0).any() or (x>1).any():raise ValueError('invalid canonical feature')
 return torch.from_numpy(x.copy()).permute(2,0,1)
def save(p,x):Image.fromarray((x.detach().cpu().clamp(0,1).permute(1,2,0).numpy()*255+.5).astype(np.uint8)).save(p)
def metric(a,b,mask,alpha):
 d=(a-b).abs();full=float(d.mean());valid=float((d*mask).sum()/(mask.sum()*3).clamp_min(1));fg=mask*(alpha>.02)
 return {'full_l1':full,'valid_l1':valid,'foreground_valid_l1':float((d*fg).sum()/(fg.sum()*3).clamp_min(1))}
def main():
 p=argparse.ArgumentParser();p.add_argument('manifest',type=Path);p.add_argument('checkpoint',type=Path);p.add_argument('--output-dir',type=Path,required=True);p.add_argument('--device',choices=('cpu','mps'),default='cpu');p.add_argument('--features',type=Path);a=p.parse_args();base=a.manifest.resolve().parent;m=json.loads(a.manifest.read_text())
 out=a.output_dir.resolve()
 if out.exists():raise FileExistsError(out)
 dev=torch.device(a.device)
 if a.device=='mps' and not torch.backends.mps.is_available():raise RuntimeError('MPS unavailable')
 if m.get('version')!=1 or m.get('stage') not in ('S0','S1'):raise ValueError('invalid manifest schema')
 if len({x.get('id') for x in m.get('samples',[])})!=len(m.get('samples',[])) or len({x.get('azimuth') for x in m.get('samples',[])})!=len(m.get('samples',[])):raise ValueError('duplicate manifest id/azimuth')
 train_angles={int(x['azimuth']) for x in m['samples'] if x.get('split')=='train'};held_angles={int(x['azimuth']) for x in m['samples'] if x.get('split')=='heldout'}
 if m['stage']=='S0' and (train_angles,held_angles)!=({0},set()):raise ValueError('invalid S0 split')
 if m['stage']=='S1' and (train_angles,held_angles)!=({0,90,180,270},{45,135,225,315}):raise ValueError('invalid S1 split')
 metadata_path=rel(base,m['dataset_metadata']);meta=json.loads(metadata_path.read_text())
 if meta.get('frozen_input',{}).get('sha256')!='400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a':raise ValueError('unexpected frozen asset')
 ck=torch.load(a.checkpoint,map_location=dev,weights_only=True)
 if ck.get('stage')!=m['stage'] or ck.get('manifest_sha256')!=sha(a.manifest) or ck.get('dataset_metadata_sha256')!=sha(metadata_path):raise ValueError('checkpoint provenance mismatch')
 if bool(a.features)!=(ck.get('input_channels')==7):raise ValueError('checkpoint/features mode mismatch')
 fm=None; frows={}
 if a.features:
  fp=a.features.resolve();fm=json.loads(fp.read_text())
  if ck.get('feature_manifest_sha256')!=sha(fp) or fm.get('dataset_metadata_sha256')!=sha(metadata_path) or fm.get('frozen_asset_sha256')!=meta['frozen_input']['sha256']:raise ValueError('feature provenance mismatch')
  frows={int(x['azimuth_degrees']):x for x in fm['rows']}
  if len(frows)!=len(fm['rows']):raise ValueError('duplicate feature azimuth')
 rows={int(x['azimuth_degrees']):x for x in meta['rows']};net=RenderCNN(features=bool(a.features)).to(dev);net.load_state_dict(ck['state_dict']);net.eval();out.mkdir(parents=True);gallery=[];report=[]
 with torch.inference_mode():
  for s in m['samples']:
   if not s.get('admitted') or s.get('split') not in ('train','heldout'):raise ValueError('unadmitted/invalid sample')
   r=rows[int(s['azimuth'])];raw,alpha=metadata_path.parent/r['rgb_png'],metadata_path.parent/r['alpha_png'];teacher,audit=rel(base,s['teacher']),rel(base,s['audit'])
   if sha(raw)!=r['file_sha256']['rgb'] or sha(alpha)!=r['file_sha256']['alpha'] or sha(teacher)!=s['teacher_sha256'] or sha(audit)!=s['audit_sha256']:raise ValueError(f'hash mismatch {s["id"]}')
   if not json.loads(audit.read_text()).get('decision','').startswith('admitted'):raise ValueError('audit not admitted')
   maskp=rel(base,s['validity_mask']) if s.get('validity_mask') else None
   if maskp and sha(maskp)!=s['validity_mask_sha256']:raise ValueError(f'mask mismatch {s["id"]}')
   rawt,at,tt=img(raw),img(alpha,'L'),img(teacher);mask=img(maskp,'L') if maskp else torch.ones(1,256,256)
   if not ((mask==0)|(mask==1)).all() or not mask.any():raise ValueError('invalid validity mask')
   if a.features:
    fr=frows.get(int(s['azimuth']));fpath=fp.parent/fr['path'] if fr else None
    if not fr or sha(fpath)!=fr['sha256']:raise ValueError('feature hash/azimuth mismatch')
    coverage_path=fp.parent/fr['coverage_path']
    coverage=np.load(coverage_path,allow_pickle=False)
    if sha(coverage_path)!=fr['coverage_sha256'] or coverage.shape!=(256,256) or coverage.dtype!=np.uint8 or not ((coverage==0)|(coverage==1)).all():raise ValueError('invalid feature coverage')
    xyz=feature(fpath)
    if not torch.all(xyz[:,torch.from_numpy(coverage)==0]==0):raise ValueError('XYZ nonzero outside coverage')
    z=torch.cat((rawt,at,xyz))[None].to(dev)
   else:z=torch.cat((rawt,at))[None].to(dev)
   if dev.type=='mps':torch.mps.synchronize()
   _=net(z)
   if dev.type=='mps':torch.mps.synchronize()
   started=time.perf_counter();pred=net(z)[0]
   if dev.type=='mps':torch.mps.synchronize()
   elapsed=time.perf_counter()-started;prediction=out/f'nn-{int(s["azimuth"]):03d}.png';save(prediction,pred)
   comparison=out/f'comparison-{int(s["azimuth"]):03d}.png';canvas=Image.new('RGB',(768,256));canvas.paste(Image.open(raw).convert('RGB'),(0,0));canvas.paste(Image.open(teacher).convert('RGB'),(256,0));canvas.paste(Image.open(prediction).convert('RGB'),(512,0));canvas.save(comparison)
   gallery.append(dict(id=s['id'],azimuth=s['azimuth'],split=s['split'],raw=raw,teacher=teacher,prediction=prediction,comparison=comparison,mask=maskp));report.append(dict(id=s['id'],split=s['split'],azimuth=s['azimuth'],raw_baseline=metric(rawt,tt,mask,at),nn_teacher=metric(pred.cpu(),tt,mask,at),inference_seconds=elapsed,prediction_sha256=sha(prediction)))
 write_gallery(out/'gallery.html',gallery);(out/'inference.json').write_text(json.dumps(dict(status='fresh_checkpoint_inference',device=a.device,checkpoint_sha256=sha(a.checkpoint),manifest_sha256=sha(a.manifest),feature_manifest_sha256=sha(fp) if a.features else None,input_channels=7 if a.features else 4,per_view=report),indent=2)+'\n');print(json.dumps(dict(output=str(out),views=len(report))))
if __name__=='__main__':main()
