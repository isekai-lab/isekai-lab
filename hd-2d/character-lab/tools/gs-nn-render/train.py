#!/usr/bin/env python3
"""Bounded CPU CNN trainer for audited GS NN manifests."""
from __future__ import annotations
import argparse, hashlib, json, time
from pathlib import Path
import numpy as np
import torch
from PIL import Image
from model import RenderCNN

def sha(p):
 h=hashlib.sha256();
 with Path(p).open('rb') as f:
  for b in iter(lambda:f.read(8388608),b''):h.update(b)
 return h.hexdigest()
def path(base,v): return (base/v).resolve() if not Path(v).is_absolute() else Path(v)
def png(p,mode='RGB'):
 with Image.open(p) as x:a=np.asarray(x.convert(mode),dtype=np.float32).copy()/255
 if a.shape[:2]!=(256,256):raise ValueError(f'not 256: {p}')
 if a.ndim==2:a=a[...,None]
 return torch.from_numpy(a).permute(2,0,1)
def feature_array(p):
 x=np.load(p,allow_pickle=False)
 if x.shape!=(256,256,3) or x.dtype!=np.float32 or not np.isfinite(x).all() or (x<0).any() or (x>1).any():raise ValueError('invalid canonical feature array')
 return torch.from_numpy(x.copy()).permute(2,0,1)
def main():
 a=argparse.ArgumentParser();a.add_argument('manifest',type=Path);a.add_argument('--output-dir',type=Path,required=True);a.add_argument('--steps',type=int);a.add_argument('--device',choices=('cpu','mps'),default='cpu');a.add_argument('--features',type=Path);q=a.parse_args();mp=q.manifest.resolve();m=json.loads(mp.read_text());base=mp.parent
 if m.get('version')!=1 or m.get('stage') not in ('S0','S1'):raise ValueError('requires v1 S0/S1 manifest')
 meta_path=path(base,m['dataset_metadata']);meta=json.loads(meta_path.read_text());rows={int(r['azimuth_degrees']):r for r in meta['rows']}; samples=[]
 if meta.get('frozen_input',{}).get('sha256')!='400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a':raise ValueError('unexpected frozen asset hash')
 feature_manifest=None; feature_rows={}
 if q.features:
  fp=q.features.resolve();feature_manifest=json.loads(fp.read_text())
  if feature_manifest.get('dataset_metadata_sha256')!=sha(meta_path) or feature_manifest.get('frozen_asset_sha256')!=meta['frozen_input']['sha256']:raise ValueError('feature manifest provenance mismatch')
  feature_rows={int(x['azimuth_degrees']):x for x in feature_manifest['rows']}
  if len(feature_rows)!=len(feature_manifest['rows']):raise ValueError('duplicate feature azimuth')
 for s in m['samples']:
  if not s.get('admitted') or s['split'] not in ('train','heldout'):raise ValueError('unadmitted/invalid split')
  r=rows[int(s['azimuth'])]; raw,alpha=meta_path.parent/r['rgb_png'],meta_path.parent/r['alpha_png']
  if sha(raw)!=r['file_sha256']['rgb'] or sha(alpha)!=r['file_sha256']['alpha']:raise ValueError('dataset hash')
  t,au=path(base,s['teacher']),path(base,s['audit'])
  if sha(t)!=s['teacher_sha256'] or sha(au)!=s['audit_sha256']:raise ValueError('teacher/audit hash')
  if not json.loads(au.read_text()).get('decision','').startswith('admitted'):raise ValueError('audit not admitted')
  mask=path(base,s['validity_mask']) if s.get('validity_mask') else None
  if mask and sha(mask)!=s['validity_mask_sha256']:raise ValueError('mask hash')
  if mask:
   mv=png(mask,'L')
   if not ((mv==0)|(mv==1)).all() or not mv.any():raise ValueError('mask must be nonempty binary')
  else: mv=torch.ones(1,256,256)
  item=dict(id=s['id'],split=s['split'],azimuth=s['azimuth'],raw=png(raw),alpha=png(alpha,'L'),teacher=png(t),mask=mv,hashes=dict(raw=sha(raw),alpha=sha(alpha),teacher=sha(t),audit=sha(au),validity_mask=sha(mask) if mask else None))
  if q.features:
   fr=feature_rows.get(int(s['azimuth'])); fpath=fp.parent/fr['path'] if fr else None
   if not fr or sha(fpath)!=fr['sha256']:raise ValueError('feature hash/azimuth mismatch')
   coverage_path=fp.parent/fr['coverage_path']
   if sha(coverage_path)!=fr['coverage_sha256']:raise ValueError('coverage hash mismatch')
   coverage=np.load(coverage_path,allow_pickle=False)
   if coverage.shape!=(256,256) or coverage.dtype!=np.uint8 or not ((coverage==0)|(coverage==1)).all():raise ValueError('invalid coverage')
   item['xyz']=feature_array(fpath)
   if not torch.all(item['xyz'][:,torch.from_numpy(coverage)==0]==0):raise ValueError('XYZ must be zero outside coverage')
   item['hashes']['canonical_xyz']=sha(fpath);item['hashes']['feature_coverage']=sha(coverage_path)
  samples.append(item)
 train=[x for x in samples if x['split']=='train'];held=[x for x in samples if x['split']=='heldout'];limit=(2000 if m['stage']=='S0' else 1500) if q.features else (600 if m['stage']=='S0' else 1000);steps=q.steps if q.steps is not None else limit
 if len({x['id'] for x in samples})!=len(samples) or len({x['azimuth'] for x in samples})!=len(samples):raise ValueError('duplicate id or azimuth')
 if m['stage']=='S1' and ({x['azimuth'] for x in train}!={0,90,180,270} or {x['azimuth'] for x in held}!={45,135,225,315}):raise ValueError('S1 requires cardinal train and diagonal heldout')
 if m['stage']=='S0' and (len(train),len(held))!=(1,0):raise ValueError('S0 requires exactly one training pair and no heldout')
 if not train or not 1<=steps<=limit or (m['stage']=='S1' and (len(train),len(held))!=(4,4)):raise ValueError('invalid split/step bound')
 out=q.output_dir.resolve()
 if out.exists():raise FileExistsError(out)
 device=torch.device(q.device)
 if q.device=='mps' and not torch.backends.mps.is_available():raise RuntimeError('MPS unavailable')
 out.mkdir(parents=True);torch.set_num_threads(4);torch.manual_seed(0);net=RenderCNN(features=bool(q.features)).to(device);opt=torch.optim.Adam(net.parameters(),lr=1e-3);hist=[];started=time.perf_counter()
 def payload(step):
  return dict(stage=m['stage'],state_dict={name:value.detach().cpu() for name,value in net.state_dict().items()},manifest_sha256=sha(mp),dataset_metadata_sha256=sha(meta_path),asset_sha256=meta['frozen_input']['sha256'],feature_manifest_sha256=sha(fp) if q.features else None,architecture_version='canonical-fourier-v1' if q.features else 'baseline-rgbalpha-v1',step=step,input_channels=7 if q.features else 4,parameter_count=sum(x.numel() for x in net.parameters()))
 first_gradient=None
 def score(pred,s):
  d=(pred-s['teacher'][None]).abs();full=d.mean();valid=(d*s['mask'][None]).sum()/(s['mask'].sum()*3).clamp_min(1);identity=(pred-s['raw'][None]).abs();invalid=1-s['mask'];raw_identity=(identity*invalid[None]).sum()/(invalid.sum()*3).clamp_min(1);fg=s['alpha']>.02;fgv=(d*fg[None]*s['mask'][None]).sum()/((fg*s['mask']).sum()*3).clamp_min(1);grad=(pred[:,:,:,1:]-pred[:,:,:,:-1]).abs().mean()+(pred[:,:,1:,:]-pred[:,:,:-1,:]).abs().mean();return .1*raw_identity+.9*valid+.005*grad,dict(full_teacher_l1=float(full.detach()),valid_l1=float(valid.detach()),invalid_raw_identity_l1=float(raw_identity.detach()),foreground_valid_l1=float(fgv.detach()),gradient_l1=float(grad.detach()))
 for i in range(1,steps+1):
  s=train[(i-1)%len(train)];z=torch.cat((s['raw'],s['alpha'],s['xyz']))[None].to(device) if q.features else torch.cat((s['raw'],s['alpha']))[None].to(device);target={**s,'raw':s['raw'].to(device),'teacher':s['teacher'].to(device),'mask':s['mask'].to(device),'alpha':s['alpha'].to(device)};loss,met=score(net(z),target);opt.zero_grad();loss.backward()
  if any(x.grad is None for x in net.parameters()):raise RuntimeError('missing gradient')
  gradients=torch.cat([x.grad.flatten() for x in net.parameters()])
  if not torch.isfinite(gradients).all():raise RuntimeError('nonfinite gradient')
  if i==1:
   first_gradient=dict(finite=True,absolute_sum=float(gradients.abs().sum()),nonzero_values=int((gradients!=0).sum()))
   if first_gradient['absolute_sum']<=0:raise RuntimeError('zero initial gradient')
  opt.step()
  if i==1 or i%100==0 or i==steps:
   record=dict(step=i,loss=float(loss.detach()),elapsed_seconds=time.perf_counter()-started,**met);hist.append(record);print(json.dumps(record),flush=True)
   with (out/'progress.jsonl').open('a') as f:f.write(json.dumps(record)+'\n')
   torch.save(payload(i),out/'checkpoint-latest.pt')
 ck=out/'model.pt';torch.save(payload(steps),ck);restore=RenderCNN(features=bool(q.features)).to(device);restore.load_state_dict(torch.load(ck,map_location=device,weights_only=True)['state_dict']);net.eval();restore.eval();per=[]
 with torch.inference_mode():
  for s in samples:
   z=torch.cat((s['raw'],s['alpha'],s['xyz']))[None].to(device) if q.features else torch.cat((s['raw'],s['alpha']))[None].to(device);target={**s,'raw':s['raw'].to(device),'teacher':s['teacher'].to(device),'mask':s['mask'].to(device),'alpha':s['alpha'].to(device)}
   if device.type=='mps': torch.mps.synchronize()
   _=restore(z)  # warm-up; MPS dispatch is asynchronous.
   if device.type=='mps': torch.mps.synchronize()
   t=time.perf_counter();pred=restore(z)
   if device.type=='mps': torch.mps.synchronize()
   dt=time.perf_counter()-t;_,met=score(pred,target);per.append(dict(id=s['id'],split=s['split'],azimuth=s['azimuth'],inference_seconds=dt,save_reload_max_abs_diff=float((pred-net(z)).abs().max()),**met))
 receipt=dict(status='technical_candidate_no_quality_claim',stage=m['stage'],steps=steps,first_gradient=first_gradient,parameter_count=sum(x.numel() for x in net.parameters()),source_sha256=dict(train=sha(Path(__file__)),model=sha(Path(__file__).with_name('model.py'))),device=q.device,network='shared residual CNN canonical Fourier XYZ; no screen XY' if q.features else 'shared residual CNN 4->16->32->3; no XY',architecture_version='canonical-fourier-v1' if q.features else 'baseline-rgbalpha-v1',input_channels=7 if q.features else 4,feature_manifest_sha256=sha(fp) if q.features else None,manifest_sha256=sha(mp),split_cardinality=dict(train=len(train),heldout=len(held)),samples=[dict(id=x['id'],split=x['split'],hashes=x['hashes']) for x in samples],history=hist,per_view=per,elapsed_seconds=time.perf_counter()-started,limits=['validity masks limit supervision; no teacher warp/repair','heldout excluded from optimizer/checkpoint','no trainable GS/material/part/motion; fixed XYZ only'] if q.features else ['validity masks limit supervision; no teacher warp/repair','heldout excluded from optimizer/checkpoint','no material/part/motion/canonical position features'])
 (out/'metrics.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(dict(output=str(out),steps=steps,views=len(samples))))
if __name__=='__main__':main()
