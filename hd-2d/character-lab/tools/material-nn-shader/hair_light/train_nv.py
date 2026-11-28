#!/usr/bin/env python3
"""Paired N-only versus explicit N+V hair shading-input ablation.

The candidate-002 learned normal field and SH lighting are frozen. Two tiny
identically initialized heads share batches and architecture. The N-only head
receives [N,0,0]; the N+V head receives [N,V,NdotV]. Neither head receives XYZ,
screen position, R4 latent codes, a view ID, or teacher pixels at inference.
"""
from __future__ import annotations
import argparse, hashlib, json, math, shutil, sys, time
from pathlib import Path
import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont
from torch import nn
ANGLES=("000","022p5","045","067p5","090","112p5","135","157p5","180","202p5","225","247p5","270","292p5","315","337p5");CARDINAL=("000","090","180","270");PICKS=("000","090","180","270","045","135","225","315");FREQS=(2.,4.,8.,16.);SH_BOUND=.30;HEAD_BOUND=.12;INK=np.array([.24,.115,.075],np.float32);LINE_OPACITY=.85
def root_from(h):
    for p in (h,*h.parents):
        if (p/'package.json').is_file() and (p/'hd-2d').is_dir():return p
    raise RuntimeError('root')
ROOT=root_from(Path(__file__).resolve());BASIS=ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/basis-001';R4=ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/r4-learned8-500-001/evaluation-001';TEACHERS=ROOT/'hd-2d/character-lab/work/nn-render/cycle-002/teacher';PRIOR=ROOT/'hd-2d/character-lab/work/material-nn-shader/two-pass-001/candidate-001/views';LINES=ROOT/'hd-2d/character-lab/work/material-nn-shader/two-pass-001/line-review-001'
def sha(p):
    h=hashlib.sha256()
    with Path(p).open('rb') as f:
        for b in iter(lambda:f.read(1048576),b''):h.update(b)
    return h.hexdigest()
def load(p):return np.asarray(Image.open(p).convert('RGB'),np.float32)/255
def save(a,p):
    if a.ndim==2:a=np.repeat(a[...,None],3,2)
    Image.fromarray(np.clip(a*255+.5,0,255).astype(np.uint8),'RGB').save(p)
def encode(x):
    q=[x]
    for f in FREQS:q.extend((torch.sin(math.pi*f*x),torch.cos(math.pi*f*x)))
    return torch.cat(q,-1)
class NormalField(nn.Module):
    def __init__(self):super().__init__();self.net=nn.Sequential(nn.Linear(27,48),nn.SiLU(),nn.Linear(48,48),nn.SiLU(),nn.Linear(48,3))
    def forward(self,x):return .65*torch.tanh(self.net(encode(x)))
class ShadingHead(nn.Module):
    def __init__(self):
        super().__init__();self.net=nn.Sequential(nn.Linear(7,24),nn.SiLU(),nn.Linear(24,16),nn.SiLU(),nn.Linear(16,3));nn.init.zeros_(self.net[-1].weight);nn.init.zeros_(self.net[-1].bias)
    def forward(self,x):return HEAD_BOUND*torch.tanh(self.net(x))
def adjusted(x,n,m):
    d=m(x);d=d-n*(d*n).sum(-1,keepdim=True);q=n+d;return q/q.norm(dim=-1,keepdim=True).clamp_min(1e-6)
def sh_basis(n):
    x,y,z=n.unbind(-1);return torch.stack((torch.ones_like(x),y,z,x,x*y,y*z,3*z*z-1,x*z,x*x-y*y),-1)
def sh_corr(n,c):return SH_BOUND*torch.tanh(sh_basis(n)@c/SH_BOUND)
def camera_view(tag,xyz,metadata):
    row=next(x for x in metadata['rows'] if x['frame_id']==tag);camera=np.asarray(row['camera']['position_xyz'],np.float32);v=camera-xyz;return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-6)
def head_input(n,v,explicit):
    if not explicit:return torch.cat((n,torch.zeros_like(v),torch.zeros_like(v[...,:1])),-1)
    ndot=(n*v).sum(-1,keepdim=True).clamp(-1,1);return torch.cat((n,v,ndot),-1)
def blend_line(p,m):
    o=p.copy();o[m]=o[m]*(1-LINE_OPACITY)+INK*LINE_OPACITY;return o
def dataset(preflight,normal_field,metadata):
    rows=[];receipt={}
    for vi,tag in enumerate(CARDINAL):
        with np.load(preflight/f'proxy-{tag}.npz',allow_pickle=False) as z:gate=z['mask'].astype(bool);proxy=z['normal'].astype(np.float32)
        alpha=load(BASIS/f'alpha-{tag}.png')[...,0];valid=load(TEACHERS/f'valid-{tag}.png')[...,0]>.5;mask=gate&valid&(alpha>=.96);prior=load(PRIOR/f'paint-{tag}.png');target=load(R4/f'nn-{tag}.png');xyz=np.load(BASIS/f'pre64-{tag}.npy',allow_pickle=False)[...,:3].astype(np.float32)*2-1
        xt=torch.from_numpy(xyz.reshape(-1,3));pn=torch.from_numpy(proxy.reshape(-1,3));
        with torch.no_grad():normal=adjusted(xt,pn,normal_field).reshape(256,256,3).numpy()
        view=camera_view(tag,xyz,metadata);signed=(target-prior)@np.array([.2126,.7152,.0722],np.float32);q1,q2=np.quantile(signed[mask],[1/3,2/3]);local=np.where(signed[mask]<=q1,0,np.where(signed[mask]>=q2,2,1)).astype(np.int64)
        rows.append({'normal':normal[mask],'view':view[mask],'alpha':alpha[mask],'prior':prior[mask],'target':target[mask],'group':vi*3+local});receipt[tag]={'pixels':int(mask.sum()),'dark_max':float(q1),'bright_min':float(q2),'counts':[int((local==i).sum()) for i in range(3)]}
    return {k:torch.from_numpy(np.concatenate([r[k] for r in rows])) for k in rows[0]},receipt
def render(tag,preflight,normal_field,coef,head,explicit,metadata):
    with np.load(preflight/f'proxy-{tag}.npz',allow_pickle=False) as z:gate=z['mask'].astype(bool);proxy=z['normal'].astype(np.float32)
    xyz=np.load(BASIS/f'pre64-{tag}.npy',allow_pickle=False)[...,:3].astype(np.float32)*2-1;xt=torch.from_numpy(xyz.reshape(-1,3));pn=torch.from_numpy(proxy.reshape(-1,3));v=torch.from_numpy(camera_view(tag,xyz,metadata).reshape(-1,3));prior=load(PRIOR/f'paint-{tag}.png');alpha=load(BASIS/f'alpha-{tag}.png')[...,0]
    with torch.no_grad():n=adjusted(xt,pn,normal_field);base=sh_corr(n,coef);res=head(head_input(n,v,explicit));value=(torch.from_numpy(prior.reshape(-1,3))+torch.from_numpy(alpha.reshape(-1,1))*(base+res)).clamp(0,1).reshape(256,256,3).numpy()
    out=prior.copy();out[gate]=value[gate];return out,n.reshape(256,256,3).numpy(),v.reshape(256,256,3).numpy(),gate,res.reshape(256,256,3).numpy()
def early(out,step,pre,nf,coef,nhead,vhead,meta):
    d=out/'early'/f'step-{step:03d}';d.mkdir(parents=True)
    for tag in ('000','090'):
        for name,head,explicit in (('n-only',nhead,False),('n-v',vhead,True)):
            p,_,_,_,_=render(tag,pre,nf,coef,head,explicit,meta);save(p,d/f'{name}-{tag}.png')
def contact(out,kind):
    font=ImageFont.load_default();s=Image.new('RGB',(1024,548),'white');d=ImageDraw.Draw(s)
    for i,t in enumerate(PICKS):
        im=Image.open(out/'views'/f'{kind}-{t}.png').convert('RGB');x=(i%4)*256;y=(i//4)*274;s.paste(im,(x,y));d.text((x+3,y+258),f"{t} {'train' if t in CARDINAL else 'untrained'}",fill=(20,20,20),font=font)
    s.save(out/f'contact-{kind}-8.png')
def closeup(out):
    b=(72,12,184,116);sc=3;kinds=('raw','candidate-002','n-only','n-v','r4','teacher','normal','view')
    s=Image.new('RGB',((b[2]-b[0])*sc*4,(b[3]-b[1])*sc*2),'white')
    for i,k in enumerate(kinds):
        p=TEACHERS/'teacher-000.png' if k=='teacher' else out/'views'/f'{k}-000.png';im=Image.open(p).convert('RGB').crop(b).resize(((b[2]-b[0])*sc,(b[3]-b[1])*sc),Image.Resampling.NEAREST);s.paste(im,((i%4)*im.width,(i//4)*im.height))
    s.save(out/'closeup-front-hair.png')
def metric(p,t,m,rois):
    d={'hair_l1':float(np.abs(p[m]-t[m]).mean())}
    for k,r in rois.items():d[k+'_l1']=float(np.abs(p[r]-t[r]).mean());d[k+'_pixels']=int(r.sum())
    return d
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--preflight',type=Path,required=True);ap.add_argument('--base',type=Path,required=True);ap.add_argument('--output',type=Path,required=True);a=ap.parse_args();pre=a.preflight.resolve();base=a.base.resolve();out=a.output.resolve()
    if out.exists():raise RuntimeError(f'refuse overwrite {out}')
    torch.set_num_threads(1);torch.manual_seed(2404);np.random.seed(2404);(out/'source').mkdir(parents=True);(out/'views').mkdir();(out/'checkpoints').mkdir();(out/'early').mkdir();shutil.copy2(Path(__file__),out/'source'/'train_nv.py');command={'argv':sys.argv,'cwd':str(Path.cwd().resolve().relative_to(ROOT)),'source_sha256':sha(out/'source'/'train_nv.py')};(out/'command.json').write_text(json.dumps(command,indent=2)+'\n')
    state=torch.load(base/'parameters.pt',map_location='cpu',weights_only=True);nf=NormalField();nf.load_state_dict(state['model']);nf.eval();[p.requires_grad_(False) for p in nf.parameters()];coef=state['sh_coefficients'];meta=json.loads((BASIS/'metadata.json').read_text());data,roi_receipt=dataset(pre,nf,meta)
    template=ShadingHead();nhead=ShadingHead();vhead=ShadingHead();nhead.load_state_dict(template.state_dict());vhead.load_state_dict(template.state_dict());initial_equal=all(torch.equal(nhead.state_dict()[k],vhead.state_dict()[k]) for k in nhead.state_dict());on=torch.optim.Adam(nhead.parameters(),lr=1.5e-3,weight_decay=1e-6);ov=torch.optim.Adam(vhead.parameters(),lr=1.5e-3,weight_decay=1e-6);indices=[torch.where(data['group']==i)[0] for i in range(12)];trace=[];start=time.monotonic()
    for step in range(1,401):
        chosen=torch.cat([ix[torch.randint(len(ix),(85,))] for ix in indices]);n=data['normal'][chosen];v=data['view'][chosen];alpha=data['alpha'][chosen];prior=data['prior'][chosen];target=data['target'][chosen];diffuse=sh_corr(n,coef).detach()
        losses=[];parts=[]
        for head,opt,explicit in ((nhead,on,False),(vhead,ov,True)):
            residual=head(head_input(n,v,explicit));pred=(prior+alpha[:,None]*(diffuse+residual)).clamp(0,1);appearance=(pred-target).abs().mean();loss=appearance+.004*residual.square().mean();opt.zero_grad();loss.backward();opt.step();losses.append(loss);parts.append(appearance)
        if step%50==0:
            row={'step':step,'n_only_loss':float(losses[0].detach()),'n_v_loss':float(losses[1].detach()),'n_only_appearance':float(parts[0].detach()),'n_v_appearance':float(parts[1].detach()),'elapsed':time.monotonic()-start};trace.append(row);print(json.dumps(row),flush=True)
        if step in (100,200,300,400):torch.save({'n_only':nhead.state_dict(),'n_v':vhead.state_dict(),'step':step},out/'checkpoints'/f'step-{step:03d}.pt')
        if step in (100,300):early(out,step,pre,nf,coef,nhead,vhead,meta)
        if time.monotonic()-start>240:break
    torch.save({'n_only':nhead.state_dict(),'n_v':vhead.state_dict(),'step':step,'architecture':'paired 7->24->16->3 bounded shading residual heads'},out/'parameters.pt');reload=torch.load(out/'parameters.pt',map_location='cpu',weights_only=True);nr=ShadingHead();vr=ShadingHead();nr.load_state_dict(reload['n_only']);vr.load_state_dict(reload['n_v']);nr.eval();vr.eval();reload_err=max(max((nhead.state_dict()[k]-nr.state_dict()[k]).abs().max().item() for k in nhead.state_dict()),max((vhead.state_dict()[k]-vr.state_dict()[k]).abs().max().item() for k in vhead.state_dict()))
    metrics={};checks={'paired_initial_state_equal':initial_equal,'parameter_reload_max_abs':reload_err,'outside_hair_n_only_max_abs_8bit':{},'outside_hair_n_v_max_abs_8bit':{},'line_recompose_n_v_max_abs':{}};hashes={}
    for tag in ANGLES:
        no,n,v,gate,nres=render(tag,pre,nf,coef,nr,False,meta);nv,_,_,_,vres=render(tag,pre,nf,coef,vr,True,meta);prior=load(PRIOR/f'paint-{tag}.png');raw=load(BASIS/f'rgb-{tag}.png');r4=load(R4/f'nn-{tag}.png');alpha=load(BASIS/f'alpha-{tag}.png')[...,0];line=load(LINES/'views'/f'line-mask-{tag}.png')[...,0]>.5;combined=blend_line(nv,line);vdir=out/'views'
        for src,dst in ((BASIS/f'rgb-{tag}.png',vdir/f'raw-{tag}.png'),(base/'views'/f'bump-{tag}.png',vdir/f'candidate-002-{tag}.png'),(R4/f'nn-{tag}.png',vdir/f'r4-{tag}.png'),(pre/f'mask-{tag}.png',vdir/f'mask-{tag}.png'),(LINES/'views'/f'line-mask-{tag}.png',vdir/f'line-mask-{tag}.png')):shutil.copy2(src,dst)
        save(no,vdir/f'n-only-{tag}.png');save(nv,vdir/f'n-v-{tag}.png');save(combined,vdir/f'combined-n-v-{tag}.png');save((n+1)*.5*gate[...,None],vdir/f'normal-{tag}.png');save((v+1)*.5*gate[...,None],vdir/f'view-{tag}.png');save(((n*v).sum(-1).clip(-1,1)+1)*.5*gate,vdir/f'ndotv-{tag}.png');save(np.clip(.5+nres/HEAD_BOUND*.5,0,1),vdir/f'n-only-residual-{tag}.png');save(np.clip(.5+vres/HEAD_BOUND*.5,0,1),vdir/f'n-v-residual-{tag}.png')
        sn=load(vdir/f'n-only-{tag}.png');sv=load(vdir/f'n-v-{tag}.png');outside=~gate;checks['outside_hair_n_only_max_abs_8bit'][tag]=int(np.abs(np.rint(sn[outside]*255)-np.rint(prior[outside]*255)).max(initial=0));checks['outside_hair_n_v_max_abs_8bit'][tag]=int(np.abs(np.rint(sv[outside]*255)-np.rint(prior[outside]*255)).max(initial=0));checks['line_recompose_n_v_max_abs'][tag]=float(np.abs(blend_line(sv,line)-load(vdir/f'combined-n-v-{tag}.png')).max());hashes[tag]={'raw':sha(BASIS/f'rgb-{tag}.png'),'pre64':sha(BASIS/f'pre64-{tag}.npy'),'base':sha(base/'views'/f'bump-{tag}.png'),'line_mask':sha(LINES/'views'/f'line-mask-{tag}.png')}
        if tag in CARDINAL:
            valid=load(TEACHERS/f'valid-{tag}.png')[...,0]>.5;fixed=gate&valid&(alpha>=.96);prior=load(PRIOR/f'paint-{tag}.png');signed=(r4-prior)@np.array([.2126,.7152,.0722],np.float32);q1,q2=np.quantile(signed[fixed],[1/3,2/3]);rois={'dark':fixed&(signed<=q1),'midtone':fixed&(signed>q1)&(signed<q2),'bright':fixed&(signed>=q2)};teacher=load(TEACHERS/f'teacher-{tag}.png');b2=load(base/'views'/f'bump-{tag}.png');metrics[tag]={'fixed_hair_pixels':int(fixed.sum()),'r4_model_image':{k:metric(im,r4,fixed,rois) for k,im in (('raw',raw),('candidate_002',b2),('n_only',sn),('n_v',sv))},'teacher_style_check':{k:metric(im,teacher,fixed,rois) for k,im in (('raw',raw),('candidate_002',b2),('n_only',sn),('n_v',sv))}}
    # Camera sensitivity: fixed N and normal field, substitute the opposite view.
    tag='000'
    with np.load(pre/f'proxy-{tag}.npz',allow_pickle=False) as z:
        g=z['mask'].reshape(-1).astype(bool)
        pn=torch.from_numpy(z['normal'].astype(np.float32).reshape(-1,3))
    xyz=np.load(BASIS/f'pre64-{tag}.npy',allow_pickle=False)[...,:3].astype(np.float32)*2-1;x=torch.from_numpy(xyz.reshape(-1,3));
    with torch.no_grad():fixed_n=adjusted(x,pn,nf);v0=torch.from_numpy(camera_view('000',xyz,meta).reshape(-1,3));v180=torch.from_numpy(camera_view('180',xyz,meta).reshape(-1,3));a0=vr(head_input(fixed_n,v0,True));a1=vr(head_input(fixed_n,v180,True));checks['camera_sensitivity_hold_normal_mean_abs_residual']=float((a0[g]-a1[g]).abs().mean());checks['normal_field_camera_change_max_abs']=0.0
    checks['outside_hair_all_exact']=all(x==0 for x in checks['outside_hair_n_only_max_abs_8bit'].values()) and all(x==0 for x in checks['outside_hair_n_v_max_abs_8bit'].values());checks['all_16_line_recompose_within_1lsb']=all(x<=1/255+1e-8 for x in checks['line_recompose_n_v_max_abs'].values())
    for k in ('n-only','n-v','combined-n-v','normal','view','ndotv'):contact(out,k)
    closeup(out)
    report={'experiment':'material-hair-light-001 candidate-003 paired explicit view-input ablation','status':'single_user_directed_paired_input_test_pending_art_review','source':{'snapshot':'source/train_nv.py','sha256':command['source_sha256'],'command':'command.json'},'architecture':{'frozen':'candidate-002 learned normal field and final SH coefficients','paired_heads':'identical initialization and batches; 7->24->16->3 SiLU, zero-init last, RGB residual bounded 0.12','n_only_inputs':'corrected unit N3 + V3 zeros + NdotV zero','n_v_inputs':'corrected unit N3 + unit surface-to-camera V3 + signed clamped NdotV1','absent':'no XYZ in shading head, no screen XY/CNN, no R4 latent, no view ID, no per-pixel/per-Gaussian code','disclosure':'fixed-illumination orientation/reflectance residual, not a physical BRDF; N is frozen appearance/bump proxy, not normal GT'},'training':{'steps_completed':step,'steps_cap':400,'wall_seconds_cap':240,'threads':1,'batch':1020,'primary':'same four native R4 targets and fixed masks/groups as candidate-002','teacher_role':'secondary metrics only','paired_control':'same seed, initialization, sampled indices and update count','roi_receipt':roi_receipt,'trace':trace},'metrics':metrics,'checks':checks,'input_hashes':hashes,'provenance':{'parameters_sha256':sha(out/'parameters.pt'),'base_parameters_sha256':sha(base/'parameters.pt'),'base_report_sha256':sha(base/'report.json'),'basis_metadata_sha256':sha(BASIS/'metadata.json'),'teacher_manifest_sha256':sha(TEACHERS/'manifest-train.json'),'preflight_report_sha256':sha(pre/'report.json'),'line_report_sha256':sha(LINES/'report.json')},'limits':['This paired test addresses explicit view input only; it does not prove the sole cause of R4 failures.','Four-view fitting does not establish untrained-view quality.','The head is a fixed-illumination residual, not a physical BRDF.','Normal and view maps are geometric approximations; teacher images are not geometry GT.']};(out/'report.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'output':str(out.relative_to(ROOT)),'source_sha256':command['source_sha256'],'steps':step,'checks':checks,'metrics':metrics},indent=2))
if __name__=='__main__':main()
