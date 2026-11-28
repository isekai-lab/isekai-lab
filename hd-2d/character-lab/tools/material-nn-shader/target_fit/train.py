#!/usr/bin/env python3
"""CPU-only target supervised recovery from the exact frozen R4 input cache."""
from __future__ import annotations
import argparse, hashlib, json, math, sys, time
from pathlib import Path
import numpy as np
from PIL import Image
import torch
from torch import nn
from torch.nn import functional as F

HERE=Path(__file__).resolve(); ROOT=next(p for p in HERE.parents if (p/'package.json').is_file() and (p/'hd-2d').is_dir())
V2=ROOT/'hd-2d/character-lab/tools/gs-nn-render/experiment_v2'; sys.path.insert(0,str(V2))
from model import RenderCNN
from train import load as load_teachers, sha

ANGLES=(0,45,90,135,180,225,270,315); CARDINAL={0,90,180,270}
R4_SHA='e54ceeed9841b2156c80a31d34e683681872352d59ae33bd2d882cfdcb8ac7ec'

def tag(a): return f'{a:03d}'
def image(path,mode='RGB'):
    x=np.asarray(Image.open(path).convert(mode),np.float32)/255
    if x.ndim==2:x=x[...,None]
    return torch.from_numpy(x.copy()).permute(2,0,1)
def save(path,x): Image.fromarray((x.detach().cpu().clamp(0,1).permute(1,2,0).numpy()*255+.5).astype(np.uint8)).save(path)
def tensor_sha(x): return hashlib.sha256(x.detach().cpu().contiguous().numpy().tobytes()).hexdigest()

class TargetCNN(nn.Module):
    """R4 CNN plus a zero-init learned support head for narrow exterior ink."""
    def __init__(self):
        super().__init__(); self.r4=RenderCNN(); self.support=nn.Sequential(nn.Conv2d(49,16,3,padding=1),nn.ReLU(),nn.Conv2d(16,3,3,padding=1)); nn.init.zeros_(self.support[-1].weight); nn.init.zeros_(self.support[-1].bias)
    def forward(self,x): return torch.clamp(self.r4(x)+torch.tanh(self.support(x)),0,1)

def input49(cache_path):
    with np.load(cache_path,allow_pickle=False) as z:
        x=torch.from_numpy(z['input15'].copy())
    if x.shape!=(15,256,256) or x.dtype!=torch.float32: raise ValueError(cache_path)
    return torch.cat((x,torch.zeros(34,256,256)),0)

def masked_l1(a,b,m): return ((a-b).abs()*m).sum()/(m.sum()*a.shape[1]).clamp_min(1)
def gradients(x): return x[:,:,:,1:]-x[:,:,:,:-1],x[:,:,1:]-x[:,:,:-1]
def metrics(pred,target,valid,alpha):
    fg=(alpha>.02).float(); sup=valid*fg; dx,dy=gradients(pred); tx,ty=gradients(target); mx=sup[:,:,:,1:]*sup[:,:,:,:-1]; my=sup[:,:,1:]*sup[:,:,:-1]
    return {'valid_foreground_l1':float(masked_l1(pred,target,sup)),'full_valid_l1':float(masked_l1(pred,target,valid)),'target_edge_l1':float(masked_l1(dx,tx,mx)+masked_l1(dy,ty,my))}

def objective(pred,target,valid,alpha,r4):
    fg=(alpha>.02).float(); k=max(3,int(round(pred.shape[-1]/256*13))|1); support=F.max_pool2d(fg,k,1,k//2); supervised=valid*support; far=1-support; invalid=(1-valid)*support
    pixel=masked_l1(pred,target,supervised); full=.15*masked_l1(pred,target,valid); bg=masked_l1(pred,torch.ones_like(pred),far)
    dx,dy=gradients(pred); tx,ty=gradients(target); mx=supervised[:,:,:,1:]*supervised[:,:,:,:-1]; my=supervised[:,:,1:]*supervised[:,:,:-1]; edge=masked_l1(dx,tx,mx)+masked_l1(dy,ty,my)
    multi=torch.tensor(0.,device=pred.device)
    for k,w in ((2,.35),(4,.20)):
        pa=F.avg_pool2d(pred,k,k); ta=F.avg_pool2d(target,k,k); ma=F.avg_pool2d(supervised,k,k); multi=multi+w*masked_l1(pa,ta,ma)
    keep=masked_l1(pred,r4,invalid) if float(invalid.sum()) else torch.tensor(0.,device=pred.device)
    total=pixel+full+.55*edge+multi+.8*bg+.08*keep
    return total,{'pixel':float(pixel.detach()),'full_valid':float((full/.15).detach()),'edge':float(edge.detach()),'multiscale':float(multi.detach()),'far_background':float(bg.detach()),'invalid_r4':float(keep.detach())}

def sheet(path,rows,labels,crop=None,scale=1):
    imgs=[]
    for row in rows:
        rr=[]
        for p in row:
            im=Image.open(p).convert('RGB'); im=im.crop(crop) if crop else im; im=im.resize((im.width*scale,im.height*scale),Image.Resampling.NEAREST) if scale!=1 else im; rr.append(im)
        imgs.append(rr)
    w=sum(x.width for x in imgs[0]); h=sum(r[0].height for r in imgs); out=Image.new('RGB',(w,h),'white'); y=0
    for row in imgs:
        x=0
        for im in row: out.paste(im,(x,y)); x+=im.width
        y+=row[0].height
    out.save(path)

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--cache',type=Path,required=True); ap.add_argument('--checkpoint',type=Path,required=True); ap.add_argument('--manifest',type=Path,required=True); ap.add_argument('--basis',type=Path,required=True); ap.add_argument('--output',type=Path,required=True); ap.add_argument('--steps',type=int,default=300); ap.add_argument('--train-size',type=int,choices=(128,256),default=256); ap.add_argument('--tile-center',type=int,default=0,help='native aligned center size; uses exact 7px CNN receptive-field halo'); args=ap.parse_args()
    if args.output.exists(): raise FileExistsError(args.output)
    if sha(args.checkpoint)!=R4_SHA: raise RuntimeError('R4 checkpoint hash changed')
    cache_manifest=json.loads((args.cache/'manifest.json').read_text()); expected={r['angle']:r for r in cache_manifest['rows']}; xs=[]
    for a in ANGLES:
        p=args.cache/f'input-{tag(a)}.npz'
        if sha(p)!=expected[a]['cache_sha256']: raise RuntimeError(f'cache hash mismatch {a}')
        x=input49(p)
        if tensor_sha(x[None])!=expected[a]['input49_sha256']: raise RuntimeError(f'input hash mismatch {a}')
        xs.append(x)
    saved=torch.load(args.checkpoint,map_location='cpu',weights_only=True); net=TargetCNN(); net.r4.load_state_dict(saved['state_dict']); net.eval(); args.output.mkdir(parents=True); started=time.monotonic(); torch.set_num_threads(2); torch.manual_seed(20261128)
    # CPU initial forward must preserve the exact cached R4 appearance within 1 LSB.
    with torch.no_grad(): initial=torch.stack([net(x[None])[0] for x in xs])
    step0={}
    for i,a in enumerate(ANGLES):
        save(args.output/f'step0-{tag(a)}.png',initial[i]); ref=np.asarray(Image.open(args.cache/f'step0-{tag(a)}.png').convert('RGB'),np.int16); got=np.asarray(Image.open(args.output/f'step0-{tag(a)}.png').convert('RGB'),np.int16); step0[str(a)]={'max_abs_8bit':int(np.abs(ref-got).max()),'mean_abs_8bit':float(np.abs(ref-got).mean())}
        if step0[str(a)]['max_abs_8bit']>1: raise RuntimeError(f'CPU step0 reproduction failed {a}')
    _,_,teachers=load_teachers(args.manifest,args.basis); by_angle={int(s['azimuth']):s for s in teachers}; train_idx=[ANGLES.index(a) for a in sorted(CARDINAL)]; full_targets=torch.stack([by_angle[a]['teacher'] for a in sorted(CARDINAL)]); full_valid=torch.stack([by_angle[a]['valid'] for a in sorted(CARDINAL)]); full_alpha=torch.stack([by_angle[a]['alpha'] for a in sorted(CARDINAL)]); baseline={str(a):metrics(initial[i:i+1],full_targets[j:j+1],full_valid[j:j+1],full_alpha[j:j+1]) for j,(a,i) in enumerate(zip(sorted(CARDINAL),train_idx))}
    inputs=F.interpolate(torch.stack([xs[i] for i in train_idx]),(args.train_size,args.train_size),mode='bilinear',align_corners=False); targets=F.interpolate(full_targets,(args.train_size,args.train_size),mode='bilinear',align_corners=False); valid=F.interpolate(full_valid,(args.train_size,args.train_size),mode='nearest'); alpha=F.interpolate(full_alpha,(args.train_size,args.train_size),mode='bilinear',align_corners=False)
    with torch.no_grad(): r4=net(inputs).detach()
    halo=7; origins=[(32,24),(88,8),(144,24),(32,80),(88,64),(144,80),(48,128),(88,112),(128,128),(64,168),(112,168)]; tile_proof=None
    if args.tile_center:
        if args.train_size!=256 or args.tile_center!=80: raise ValueError('validated tile mode is native256 center80 only')
        x,y=origins[1]
        with torch.no_grad(): tile=net(inputs[0:1,:,y-halo:y+args.tile_center+halo,x-halo:x+args.tile_center+halo])[:,:,halo:-halo,halo:-halo]
        ref=r4[0:1,:,y:y+args.tile_center,x:x+args.tile_center]; tile_proof={'center':args.tile_center,'halo':halo,'origin':[x,y],'max_abs':float((tile-ref).abs().max()),'mean_abs':float((tile-ref).abs().mean())}
        if tile_proof['max_abs']>1e-6: raise RuntimeError(f'tile/full R4 mismatch: {tile_proof}')
    net.train(); opt=torch.optim.AdamW([{'params':net.r4.parameters(),'lr':1.5e-4},{'params':net.support.parameters(),'lr':8e-4}],weight_decay=1e-5); trace=[]; first_grad=None
    for step in range(args.steps):
        # Native-resolution microbatch: front receives 50% of steps, the three
        # other admitted cardinals share the remainder deterministically.
        j=0 if step%2==0 else 1+(step//2)%3
        if args.tile_center:
            x,y=origins[(step//2)%len(origins)]; source=inputs[j:j+1,:,y-halo:y+args.tile_center+halo,x-halo:x+args.tile_center+halo]; pred=net(source)[:,:,halo:-halo,halo:-halo]; sl=(slice(j,j+1),slice(None),slice(y,y+args.tile_center),slice(x,x+args.tile_center)); tt,vv,aa,rr=targets[sl],valid[sl],alpha[sl],r4[sl]
        else: pred=net(inputs[j:j+1]); tt,vv,aa,rr=targets[j:j+1],valid[j:j+1],alpha[j:j+1],r4[j:j+1]
        loss,parts=objective(pred,tt,vv,aa,rr); opt.zero_grad(); loss.backward()
        if first_grad is None: first_grad={'absolute_sum':float(sum(p.grad.abs().sum() for p in net.parameters() if p.grad is not None)),'support_final_sum':float(net.support[-1].weight.grad.abs().sum())}
        torch.nn.utils.clip_grad_norm_(net.parameters(),2); opt.step()
        if step%25==0 or step==args.steps-1:
            row={'step':step,'angle':sorted(CARDINAL)[j],'loss':float(loss.detach()),**parts}; trace.append(row); print(json.dumps(row),flush=True)
        if step+1 in (100,200): torch.save({'state_dict':net.state_dict(),'step':step+1},args.output/f'checkpoint-{step+1:03d}.pt')
    net.eval();
    with torch.no_grad(): final=torch.stack([net(x[None])[0] for x in xs])
    final_metrics={}; perturb={}
    for i,a in enumerate(ANGLES):
        save(args.output/f'new-{tag(a)}.png',final[i]); save(args.output/f'raw-{tag(a)}.png',xs[i][:3]); save(args.output/f'r4-{tag(a)}.png',initial[i])
        if a in CARDINAL:
            j=sorted(CARDINAL).index(a); save(args.output/f'teacher-{tag(a)}.png',full_targets[j]); final_metrics[str(a)]=metrics(final[i:i+1],full_targets[j:j+1],full_valid[j:j+1],full_alpha[j:j+1])
    # Input-dependence proof on learned projected descriptor channel 0.
    probe=xs[0][None].clone(); mask=probe[:,3:4]>.02; probe[:,7:8]=probe[:,7:8]+.02*mask
    with torch.no_grad(): changed=net(probe)
    perturb={'channel':'learned_descriptor_0/input_channel_7','delta':.02,'mean_abs_output':float((changed-final[0:1]).abs().mean()),'max_abs_output':float((changed-final[0:1]).abs().max())}
    if perturb['max_abs_output']<=0: raise RuntimeError('model ignored learned feature perturbation')
    ck={'state_dict':net.state_dict(),'architecture':'R4 RenderCNN + zero-init 49->16->3 support head','r4_checkpoint_sha256':R4_SHA,'cache_manifest_sha256':sha(args.cache/'manifest.json'),'completed_steps':args.steps,'train_size':args.train_size,'tile_center':args.tile_center,'source_sha256':sha(Path(__file__))}; torch.save(ck,args.output/'checkpoint.pt')
    # Bit-exact reload proof.
    re=TargetCNN(); re.load_state_dict(torch.load(args.output/'checkpoint.pt',map_location='cpu',weights_only=True)['state_dict']); re.eval()
    with torch.no_grad(): reload_out=re(xs[0][None])
    if not torch.equal(reload_out,final[0:1]): raise RuntimeError('checkpoint reload mismatch')
    rows=[]
    for a in ANGLES:
        teacher=args.output/f'teacher-{tag(a)}.png' if a in CARDINAL else args.output/f'r4-{tag(a)}.png'; rows.append([args.output/f'raw-{tag(a)}.png',args.output/f'r4-{tag(a)}.png',args.output/f'new-{tag(a)}.png',teacher])
    sheet(args.output/'contact-8views.png',rows,['Raw','R4','New','Teacher/R4'])
    front=[args.output/f'{x}-000.png' for x in ('raw','r4','new','teacher')]; sheet(args.output/'zoom-face-hair.png',[front],[],(82,20,174,104),3); sheet(args.output/'zoom-waist.png',[front],[],(76,92,180,184),3)
    report={'status':'complete_target_supervised_candidate_pending_art_review','steps':args.steps,'train_resolution':[args.train_size,args.train_size],'tile_training':tile_proof,'final_inference_resolution':[256,256],'elapsed_seconds':time.monotonic()-started,'step0_r4_reproduction':step0,'baseline_r4_metrics':baseline,'new_metrics':final_metrics,'trace':trace,'first_gradient':first_grad,'input_perturbation':perturb,'reload_equal':True,'hashes':{'r4_checkpoint':R4_SHA,'cache_manifest':sha(args.cache/'manifest.json'),'teacher_manifest':sha(args.manifest),'basis':sha(args.basis),'source':sha(Path(__file__)),'checkpoint':sha(args.output/'checkpoint.pt')},'limits':['Four admitted cardinal generated teachers are bounded style supervision, not calibrated 3D truth.','Diagonal views have no teacher metrics or ground-truth quality claim.','RGB appearance may extend ink outside Raw alpha; geometry and Gaussian data are unchanged.']}
    (args.output/'report.json').write_text(json.dumps(report,indent=2)+'\n'); print(json.dumps({'output':str(args.output),'baseline_front':baseline['0'],'new_front':final_metrics['0'],'perturbation':perturb}))
if __name__=='__main__': main()
