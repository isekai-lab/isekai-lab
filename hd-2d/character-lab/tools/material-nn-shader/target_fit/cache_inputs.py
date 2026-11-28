#!/usr/bin/env python3
"""Cache exact frozen R4 learned-feature inputs for target-fit-001.

This is the only stage that invokes the Metal Gaussian renderer. The resulting
15-channel cache is sufficient to reconstruct the R4 49-channel input exactly:
raw RGB3, alpha1, fixed XYZ3, learned projected descriptors8, then zero34.
"""
from __future__ import annotations
import argparse, hashlib, importlib.util, json, sys, time
from pathlib import Path
import numpy as np
from PIL import Image
import torch

HERE=Path(__file__).resolve(); ROOT=next(p for p in HERE.parents if (p/'package.json').is_file() and (p/'hd-2d').is_dir())
V2=ROOT/'hd-2d/character-lab/tools/gs-nn-render/experiment_v2'; sys.path.insert(0,str(V2))
from learned_infer import validate_checkpoint, geometry_receipt
from learned_probe import PLY, joint_input, load_helper, project_descriptors
from model import build
from train import FROZEN, sha, validate_basis

R4_SHA='e54ceeed9841b2156c80a31d34e683681872352d59ae33bd2d882cfdcb8ac7ec'
R4_FRONT_SHA='b368e8551b9fa2a494ca35ce49e3c0dd6dc7df9bb29fb510644023cc4fdc2606'
ANGLES=(0,45,90,135,180,225,270,315)

def tag(a): return f'{int(a):03d}'
def tensor_sha(x): return hashlib.sha256(x.detach().cpu().contiguous().numpy().tobytes()).hexdigest()
def save_png(path,x): Image.fromarray((x.detach().cpu().clamp(0,1).permute(1,2,0).numpy()*255+.5).astype(np.uint8)).save(path)

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--output',type=Path,required=True); ap.add_argument('--checkpoint',type=Path,required=True); ap.add_argument('--sidecar',type=Path,required=True); ap.add_argument('--basis',type=Path,required=True); args=ap.parse_args()
    if args.output.exists(): raise FileExistsError(args.output)
    if not torch.backends.mps.is_available(): raise RuntimeError('MPS required for one-time real descriptor projection')
    for path,expected in ((args.checkpoint,R4_SHA),(ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/r4-learned8-500-001/train-inference-001/nn-000.png',R4_FRONT_SHA)):
        if sha(path)!=expected: raise RuntimeError(f'frozen R4 hash mismatch: {path}')
    saved,desc_np,binding=validate_checkpoint(args.checkpoint,args.sidecar,args.basis); _,rows=validate_basis(args.basis)
    if sha(PLY)!=FROZEN: raise RuntimeError('frozen PLY changed')
    helper=load_helper(); device=torch.device('mps'); torch.set_num_threads(2); splats,raw=helper.load_splats(PLY,device); opacity=torch.sigmoid(splats['initial_logits']).detach()
    for key in ('means','quats','scales','colors','initial_logits'): splats[key]=splats[key].detach()
    before=geometry_receipt(splats,opacity); descriptors=torch.from_numpy(desc_np).to(device); net=build(saved['config']['architecture']).to(device); net.load_state_dict(saved['state_dict']); net.eval(); args.output.mkdir(parents=True)
    receipt=[]
    with torch.inference_mode():
        for angle in ANGLES:
            row=rows[float(angle)]
            sample={k:row[k].to(device) for k in ('raw','alpha','pre','coverage')}; torch.mps.synchronize(); started=time.perf_counter(); projected,pr=project_descriptors(helper,splats,opacity,descriptors,float(angle),sample['coverage']); torch.mps.synchronize(); seconds=time.perf_counter()-started
            full=joint_input(sample,projected)[None]; base=torch.cat((sample['raw'],sample['alpha'],sample['pre'][:3],projected),0)
            reconstructed=torch.cat((base,torch.zeros((34,256,256),device=device)),0)
            if not torch.equal(full[0],reconstructed): raise RuntimeError('15-channel cache cannot reconstruct exact R4 input')
            pred=net(full)[0]; cache=args.output/f'input-{tag(angle)}.npz'; np.savez_compressed(cache,input15=base.cpu().numpy().astype(np.float32),coverage=sample['coverage'].cpu().numpy().astype(np.uint8))
            png=args.output/f'step0-{tag(angle)}.png'; save_png(png,pred)
            row_receipt={'angle':angle,'cache':cache.name,'cache_sha256':sha(cache),'input49_sha256':tensor_sha(full),'step0':png.name,'step0_sha256':sha(png),'projection_seconds':seconds,'projection':pr}
            if angle==0:
                ref=np.asarray(Image.open(ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/r4-learned8-500-001/train-inference-001/nn-000.png').convert('RGB'),np.int16); got=np.asarray(Image.open(png).convert('RGB'),np.int16); row_receipt['saved_r4_max_abs_8bit']=int(np.abs(ref-got).max()); row_receipt['saved_r4_mean_abs_8bit']=float(np.abs(ref-got).mean())
                if row_receipt['saved_r4_max_abs_8bit']>1: raise RuntimeError(f'R4 reproduction exceeded 1 LSB: {row_receipt}')
            receipt.append(row_receipt); print(json.dumps(row_receipt),flush=True)
    after=geometry_receipt(splats,opacity)
    if before!=after or sha(PLY)!=FROZEN: raise RuntimeError('frozen geometry changed')
    manifest={'status':'complete_exact_r4_input_cache','layout':'rawRGB3+alpha1+fixedXYZ3+learned8; append zero34 to reconstruct R4 input49','angles':list(ANGLES),'checkpoint_binding':binding,'r4_checkpoint_sha256':R4_SHA,'r4_saved_front_sha256':R4_FRONT_SHA,'basis_sha256':sha(args.basis),'geometry_before':before,'geometry_after':after,'rows':receipt,'source_sha256':sha(Path(__file__))}
    (args.output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n'); print(json.dumps({'output':str(args.output),'front_max_abs_8bit':receipt[0].get('saved_r4_max_abs_8bit')}))
if __name__=='__main__': main()
