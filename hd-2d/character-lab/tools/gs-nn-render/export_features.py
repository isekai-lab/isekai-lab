#!/usr/bin/env python3
"""Export fixed native canonical XYZ feature maps for frozen M013-A1 splats."""
from __future__ import annotations
import argparse, hashlib, importlib.util, json, sys
from pathlib import Path
import numpy as np
import torch

HERE=Path(__file__).resolve().parent; ROOT=HERE.parents[3]
HELPER=ROOT/'hd-2d/character-lab/tools/gs-refine/gs_refine.py'
DATASET=ROOT/'hd-2d/character-lab/work/nn-render/cycle-001/dataset-002/metadata.json'
PLY_SHA='400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a'
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb') as f:
  for b in iter(lambda:f.read(8388608),b''):h.update(b)
 return h.hexdigest()
def helper():
 s=importlib.util.spec_from_file_location('gs_feature_helper',HELPER)
 if not s or not s.loader:raise RuntimeError('cannot load helper')
 m=importlib.util.module_from_spec(s);sys.modules[s.name]=m;s.loader.exec_module(m);return m
def main():
 p=argparse.ArgumentParser();p.add_argument('--dataset-metadata',type=Path,default=DATASET);p.add_argument('--output-dir',type=Path,required=True);a=p.parse_args();meta_path=a.dataset_metadata.resolve();meta=json.loads(meta_path.read_text());out=a.output_dir.resolve()
 if out.exists():raise FileExistsError(out)
 if meta.get('frozen_input',{}).get('sha256')!=PLY_SHA:raise ValueError('frozen asset hash mismatch')
 if not torch.backends.mps.is_available():raise RuntimeError('MPS required')
 h=helper(); ply=ROOT/meta['frozen_input']['path']
 if sha(ply)!=PLY_SHA:raise ValueError('actual PLY hash mismatch')
 helper_sha=meta.get('helper',{}).get('sha256') or meta.get('renderer',{}).get('helper_sha256')
 if not helper_sha or sha(HELPER)!=helper_sha:raise ValueError('renderer helper changed since RGB export')
 splats,raw=h.load_splats(ply,torch.device('mps'));opacity=torch.sigmoid(splats['initial_logits'])
 # Fixed native affine encoding: no learned/bbox normalization and no screen XY.
 encoded=((splats['means']+1.0)*.5).clamp(0,1)
 if not ((splats['means']>=-1)&(splats['means']<=1)).all():raise ValueError('native coordinates outside fixed encoding bounds; refuse clipping')
 out.mkdir(parents=True);rows=[]
 with torch.inference_mode():
  for row in meta['rows']:
   az=int(row['azimuth_degrees']);K,view,_=h.camera(float(az));feature,alpha,info=h.render(splats['means'],splats['quats'],splats['scales'],opacity,None,K,view,256,256,colors=encoded,background=(0.,0.,0.),backend='metal')
   coverage=alpha>.02;unpremult=torch.where(coverage[...,None],feature/alpha.clamp_min(1e-6)[...,None],torch.zeros_like(feature)).clamp(0,1)
   name=f'canonical-xyz-{az:03d}.npy';np.save(out/name,unpremult.detach().cpu().numpy().astype(np.float32),allow_pickle=False)
   coverage_name=f'coverage-{az:03d}.npy';np.save(out/coverage_name,coverage.detach().cpu().numpy().astype(np.uint8),allow_pickle=False)
   rows.append({'azimuth_degrees':az,'path':name,'sha256':sha(out/name),'shape_hwc':[256,256,3],'dtype':'float32','coverage_path':coverage_name,'coverage_sha256':sha(out/coverage_name),'coverage_shape_hw':[256,256],'coverage_dtype':'uint8_binary','coverage_alpha_threshold':.02,'covered_pixels':int(coverage.sum()),'render_validity':{'valid_splats':int(info['valid_mask'].sum()),'intersections':int(info['isect_total'])}})
 torch.mps.synchronize()
 receipt={'feature_id':'nn-render/cycle-001/feature-001','dataset_metadata_path':str(meta_path.relative_to(ROOT)),'dataset_metadata_sha256':sha(meta_path),'frozen_asset_sha256':PLY_SHA,'helper_path':str(HELPER.relative_to(ROOT)),'helper_sha256':sha(HELPER),'renderer':h.source_receipt(),'encoding':{'semantic':'native canonical XYZ','formula':'clamp((means_xyz + 1.0) * 0.5, 0, 1)','decode':'xyz = encoded * 2.0 - 1.0','normalization':'fixed affine only; no bbox normalization','occlusion':'same Metal Gaussian rasterization and opacity/sort as alpha','unpremultiply':'rendered weighted feature / renderer alpha where alpha > 0.02; zero outside coverage','feature_gradient_claim':'none'},'source_row_namespace':{'namespace':'asset:M013-A1:body:sourcePLYRow','range_inclusive':[0,len(raw)-1],'static_bind':True},'rows':rows}
 (out/'feature-manifest.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps({'output':str(out),'views':len(rows)}))
if __name__=='__main__':main()
