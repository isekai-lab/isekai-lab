#!/usr/bin/env python3
"""One bounded learned hair-normal proxy fit on top of structured SH lighting.

The tiny field maps fixed Fourier features of canonical XYZ to a bounded
tangent-plane delta on the preflight ellipsoid normal.  It does not emit RGB,
consume screen coordinates, use per-Gaussian codes, or use a view table.
The resulting normal is an appearance/bump proxy, not physical normal GT.
"""
from __future__ import annotations
import argparse, hashlib, json, math, shutil, sys, time
from pathlib import Path
import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont
from torch import nn

ANGLES=("000","022p5","045","067p5","090","112p5","135","157p5","180","202p5","225","247p5","270","292p5","315","337p5")
CARDINAL=("000","090","180","270");PICKS=("000","090","180","270","045","135","225","315")
INK=np.array([.24,.115,.075],np.float32);LINE_OPACITY=.85;SH_BOUND=.30;FREQS=(2.,4.,8.,16.)
def root_from(here):
    for p in (here,*here.parents):
        if (p/'package.json').is_file() and (p/'hd-2d').is_dir():return p
    raise RuntimeError('repository root not found')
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
def sh_basis(n):
    x,y,z=n.unbind(-1);return torch.stack((torch.ones_like(x),y,z,x,x*y,y*z,3*z*z-1,x*z,x*x-y*y),-1)
def sh_correction(n,c):return SH_BOUND*torch.tanh(sh_basis(n)@c/SH_BOUND)
def encode(x):
    values=[x]
    for f in FREQS:values.extend((torch.sin(math.pi*f*x),torch.cos(math.pi*f*x)))
    return torch.cat(values,-1)
class NormalField(nn.Module):
    def __init__(self):
        super().__init__();self.net=nn.Sequential(nn.Linear(27,48),nn.SiLU(),nn.Linear(48,48),nn.SiLU(),nn.Linear(48,3));nn.init.zeros_(self.net[-1].weight);nn.init.zeros_(self.net[-1].bias)
    def forward(self,x):return .65*torch.tanh(self.net(encode(x)))
def adjusted_normal(x,n,model):
    delta=model(x);delta=delta-n*(delta*n).sum(-1,keepdim=True);out=n+delta;return out/out.norm(dim=-1,keepdim=True).clamp_min(1e-6),delta
def blend_line(paint,mask):
    out=paint.copy();out[mask]=out[mask]*(1-LINE_OPACITY)+INK*LINE_OPACITY;return out
def fixed_data(preflight):
    rows=[];receipt={}
    for vi,tag in enumerate(CARDINAL):
        with np.load(preflight/f'proxy-{tag}.npz',allow_pickle=False) as z:gate=z['mask'].astype(bool);normal=z['normal'].astype(np.float32)
        alpha=load(BASIS/f'alpha-{tag}.png')[...,0];valid=load(TEACHERS/f'valid-{tag}.png')[...,0]>.5;mask=gate&valid&(alpha>=.96);prior=load(PRIOR/f'paint-{tag}.png');target=load(R4/f'nn-{tag}.png');xyz=np.load(BASIS/f'pre64-{tag}.npy',allow_pickle=False)[...,:3].astype(np.float32)*2-1
        signed=(target-prior)@np.array([.2126,.7152,.0722],np.float32);q1,q2=np.quantile(signed[mask],[1/3,2/3]);local=np.where(signed[mask]<=q1,0,np.where(signed[mask]>=q2,2,1)).astype(np.int64);group=vi*3+local
        rows.append({'xyz':xyz[mask],'normal':normal[mask],'alpha':alpha[mask],'prior':prior[mask],'target':target[mask],'group':group})
        receipt[tag]={'pixels':int(mask.sum()),'dark_max':float(q1),'bright_min':float(q2),'counts':[int((local==i).sum()) for i in range(3)]}
    return {k:torch.from_numpy(np.concatenate([r[k] for r in rows])) for k in rows[0]},receipt
def render_view(tag,preflight,model,coef):
    with np.load(preflight/f'proxy-{tag}.npz',allow_pickle=False) as z:gate=z['mask'].astype(bool);proxy=z['normal'].astype(np.float32)
    xyz=np.load(BASIS/f'pre64-{tag}.npy',allow_pickle=False)[...,:3].astype(np.float32)*2-1;prior=load(PRIOR/f'paint-{tag}.png');alpha=load(BASIS/f'alpha-{tag}.png')[...,0]
    with torch.no_grad():n,delta=adjusted_normal(torch.from_numpy(xyz.reshape(-1,3)),torch.from_numpy(proxy.reshape(-1,3)),model);corr=sh_correction(n,coef).reshape(256,256,3).numpy();n=n.reshape(256,256,3).numpy();delta=delta.reshape(256,256,3).numpy()
    paint=prior.copy();value=np.clip(prior+alpha[...,None]*corr,0,1);paint[gate]=value[gate];return paint,n,delta,gate,corr
def early_render(out,step,preflight,model,coef):
    d=out/'early'/f'step-{step:03d}';d.mkdir(parents=True)
    for tag in ('000','090'):
        paint,n,delta,gate,corr=render_view(tag,preflight,model,coef);save(paint,d/f'paint-{tag}.png');save((n+1)*.5*gate[...,None],d/f'normal-{tag}.png');save(np.clip(np.linalg.norm(delta,axis=-1)/.65,0,1),d/f'tilt-{tag}.png')
def contact(out,kind):
    font=ImageFont.load_default();sheet=Image.new('RGB',(1024,548),'white');draw=ImageDraw.Draw(sheet)
    for i,tag in enumerate(PICKS):
        im=Image.open(out/'views'/f'{kind}-{tag}.png').convert('RGB');x=(i%4)*256;y=(i//4)*274;sheet.paste(im,(x,y));draw.text((x+3,y+258),f"{tag.replace('p5','.5')} {'train' if tag in CARDINAL else 'untrained'}",fill=(20,20,20),font=font)
    sheet.save(out/f'contact-{kind}-8.png')
def closeup(out):
    box=(72,12,184,116);scale=3;kinds=('raw','prior','r4','teacher','sh-control','bump','bump-normal','tilt')
    sheet=Image.new('RGB',((box[2]-box[0])*scale*4,(box[3]-box[1])*scale*2),'white')
    for i,k in enumerate(kinds):
        p=TEACHERS/'teacher-000.png' if k=='teacher' else out/'views'/f'{k}-000.png';im=Image.open(p).convert('RGB').crop(box).resize(((box[2]-box[0])*scale,(box[3]-box[1])*scale),Image.Resampling.NEAREST);sheet.paste(im,((i%4)*im.width,(i//4)*im.height))
    sheet.save(out/'closeup-front-hair.png')
def metric(pred,target,mask,rois):
    d={'hair_l1':float(np.abs(pred[mask]-target[mask]).mean())}
    for k,m in rois.items():d[k+'_l1']=float(np.abs(pred[m]-target[m]).mean());d[k+'_pixels']=int(m.sum())
    return d
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--preflight',type=Path,required=True);ap.add_argument('--warmstart',type=Path,required=True);ap.add_argument('--output',type=Path,required=True);a=ap.parse_args();preflight=a.preflight.resolve();warm=a.warmstart.resolve();out=a.output.resolve()
    if out.exists():raise RuntimeError(f'refuse to overwrite {out}')
    torch.set_num_threads(1);torch.manual_seed(2403);np.random.seed(2403);(out/'source').mkdir(parents=True);(out/'views').mkdir();(out/'checkpoints').mkdir();(out/'early').mkdir();shutil.copy2(Path(__file__),out/'source'/'train_bump.py');command={'argv':sys.argv,'cwd':str(Path.cwd().resolve().relative_to(ROOT)),'source_sha256':sha(out/'source'/'train_bump.py')};(out/'command.json').write_text(json.dumps(command,indent=2)+'\n')
    data,roi_receipt=fixed_data(preflight);warmdoc=json.loads((warm/'parameters.json').read_text());warmcoef=torch.tensor(warmdoc['sh_coefficients_rgb']);coef=warmcoef.clone().requires_grad_(True);model=NormalField();opt=torch.optim.Adam([{'params':model.parameters(),'lr':1.2e-3},{'params':[coef],'lr':2e-3}],weight_decay=1e-6);indices=[torch.where(data['group']==i)[0] for i in range(12)];trace=[];start=time.monotonic()
    for step in range(1,601):
        chosen=torch.cat([ix[torch.randint(len(ix),(85,))] for ix in indices]);x=data['xyz'][chosen];proxy=data['normal'][chosen];alpha=data['alpha'][chosen];prior=data['prior'][chosen];target=data['target'][chosen]
        normal,delta=adjusted_normal(x,proxy,model);pred=(prior+alpha[:,None]*sh_correction(normal,coef)).clamp(0,1);appearance=(pred-target).abs().mean();jitter=(torch.rand_like(x)-.5)*.004;near,_=adjusted_normal(x+jitter,proxy,model);tilt=delta.square().mean();smooth=(normal-near).square().mean();anchor=(coef-warmcoef).square().mean();loss=appearance+.025*tilt+.08*smooth+.012*anchor
        opt.zero_grad();loss.backward();torch.nn.utils.clip_grad_norm_(list(model.parameters())+[coef],2);opt.step()
        if step%50==0:
            row={'step':step,'loss':float(loss.detach()),'appearance_l1':float(appearance.detach()),'tilt_l2':float(tilt.detach()),'nearby_smooth_l2':float(smooth.detach()),'sh_anchor_l2':float(anchor.detach()),'elapsed':time.monotonic()-start};trace.append(row);print(json.dumps(row),flush=True)
        if step in (100,300,600):
            torch.save({'model':model.state_dict(),'sh_coefficients':coef.detach(),'step':step},out/'checkpoints'/f'step-{step:03d}.pt');early_render(out,step,preflight,model,coef.detach())
        if time.monotonic()-start>240:break
    completed=step;torch.save({'model':model.state_dict(),'sh_coefficients':coef.detach(),'step':completed,'architecture':'canonical XYZ Fourier 2,4,8,16 -> 48 -> 48 -> tangent normal delta3'},out/'parameters.pt')
    # Reload is mandatory before final rendering.
    state=torch.load(out/'parameters.pt',map_location='cpu',weights_only=True);reloaded=NormalField();reloaded.load_state_dict(state['model']);reloaded.eval();coef_reloaded=state['sh_coefficients'];reload_err=max((model.state_dict()[k]-reloaded.state_dict()[k]).abs().max().item() for k in model.state_dict());reload_err=max(reload_err,(coef.detach()-coef_reloaded).abs().max().item())
    metrics={};checks={'parameter_reload_max_abs':reload_err,'outside_hair_max_abs_8bit':{},'line_recomposition_max_abs':{}};hashes={};normal_stats={}
    for tag in ANGLES:
        paint,n,delta,gate,corr=render_view(tag,preflight,reloaded,coef_reloaded);prior=load(PRIOR/f'paint-{tag}.png');raw=load(BASIS/f'rgb-{tag}.png');r4=load(R4/f'nn-{tag}.png');alpha=load(BASIS/f'alpha-{tag}.png')[...,0];line=load(LINES/'views'/f'line-mask-{tag}.png')[...,0]>.5;combined=blend_line(paint,line);v=out/'views'
        shutil.copy2(BASIS/f'rgb-{tag}.png',v/f'raw-{tag}.png');shutil.copy2(PRIOR/f'paint-{tag}.png',v/f'prior-{tag}.png');shutil.copy2(R4/f'nn-{tag}.png',v/f'r4-{tag}.png');shutil.copy2(warm/'views'/f'sh-{tag}.png',v/f'sh-control-{tag}.png');shutil.copy2(preflight/f'mask-{tag}.png',v/f'mask-{tag}.png');shutil.copy2(LINES/'views'/f'line-mask-{tag}.png',v/f'line-mask-{tag}.png')
        save(paint,v/f'bump-{tag}.png');save(combined,v/f'combined-bump-{tag}.png');save((n+1)*.5*gate[...,None],v/f'bump-normal-{tag}.png');save(np.clip(np.linalg.norm(delta,axis=-1)/.65,0,1),v/f'tilt-{tag}.png');save(np.clip(.5+corr,0,1),v/f'sh-component-{tag}.png')
        saved=load(v/f'bump-{tag}.png');outside=~gate;checks['outside_hair_max_abs_8bit'][tag]=int(np.abs(np.rint(saved[outside]*255)-np.rint(prior[outside]*255)).max(initial=0));checks['line_recomposition_max_abs'][tag]=float(np.abs(blend_line(saved,line)-load(v/f'combined-bump-{tag}.png')).max());normal_stats[tag]={'mean_tilt':float(np.linalg.norm(delta[gate],axis=-1).mean()),'max_tilt':float(np.linalg.norm(delta[gate],axis=-1).max())};hashes[tag]={'raw':sha(BASIS/f'rgb-{tag}.png'),'pre64':sha(BASIS/f'pre64-{tag}.npy'),'prior':sha(PRIOR/f'paint-{tag}.png'),'line_mask':sha(LINES/'views'/f'line-mask-{tag}.png')}
        if tag in CARDINAL:
            valid=load(TEACHERS/f'valid-{tag}.png')[...,0]>.5;fixed=gate&valid&(alpha>=.96);signed=(r4-prior)@np.array([.2126,.7152,.0722],np.float32);q1,q2=np.quantile(signed[fixed],[1/3,2/3]);rois={'dark':fixed&(signed<=q1),'midtone':fixed&(signed>q1)&(signed<q2),'bright':fixed&(signed>=q2)};teacher=load(TEACHERS/f'teacher-{tag}.png');sh=load(v/f'sh-control-{tag}.png');metrics[tag]={'fixed_hair_pixels':int(fixed.sum()),'r4_model_image':{k:metric(im,r4,fixed,rois) for k,im in (('raw',raw),('prior',prior),('sh_control',sh),('bump',saved))},'teacher_style_check':{k:metric(im,teacher,fixed,rois) for k,im in (('raw',raw),('prior',prior),('sh_control',sh),('bump',saved))}}
    # Actual canonical-input sensitivity with proxy held fixed.
    with np.load(preflight/'proxy-000.npz',allow_pickle=False) as z:g=z['mask'].reshape(-1).astype(bool);pn=torch.from_numpy(z['normal'].astype(np.float32).reshape(-1,3))
    x=torch.from_numpy((np.load(BASIS/'pre64-000.npy',allow_pickle=False)[...,:3].astype(np.float32)*2-1).reshape(-1,3));with_jitter=x+torch.tensor([.002,-.001,.0015]);
    with torch.no_grad():n1,_=adjusted_normal(x,pn,reloaded);n2,_=adjusted_normal(with_jitter,pn,reloaded);checks['canonical_xyz_sensitivity_mean_abs_normal']=float((n1[g]-n2[g]).abs().mean())
    checks['outside_hair_all_exact']=all(v==0 for v in checks['outside_hair_max_abs_8bit'].values());checks['all_16_line_recompose_within_1lsb']=all(v<=1/255+1e-8 for v in checks['line_recomposition_max_abs'].values())
    contact(out,'bump');contact(out,'combined-bump');contact(out,'bump-normal');closeup(out)
    report={'experiment':'material-hair-light-001 candidate-002','status':'single_bounded_normal_proxy_variant_pending_art_review','source':{'snapshot':'source/train_bump.py','sha256':command['source_sha256'],'command':'command.json'},'architecture':{'normal_field':'canonical XYZ plus fixed Fourier frequencies 2,4,8,16 -> 48 -> 48 -> delta3; last layer zero initialized','constraint':'delta projected onto ellipsoid proxy-normal tangent plane, bounded 0.65, then normalized','lighting':'degree2 SH warm-started from candidate-001 and weakly adjusted; highlight band disabled','forbidden_absent':'no RGB-emitting MLP, no screen coordinates/CNN, no learned8/per-Gaussian codes, no view table','disclosure':'learned normal is a continuous appearance/bump proxy with ellipsoid prior, not measured or physical normal GT'},'training':{'steps_completed':completed,'steps_cap':600,'wall_seconds_cap':240,'threads':1,'batch':1020,'primary':'native unblurred four-cardinal R4 hair','teacher_role':'secondary metrics only','roi':'same fixed valid opaque hair masks and balanced actual signed R4-residual thirds; no variance floor','regularization':'normal tilt L2 + nearby canonical-world jitter smoothness + weak SH warmstart anchor','roi_receipt':roi_receipt,'trace':trace},'metrics':metrics,'checks':checks,'normal_stats':normal_stats,'input_hashes':hashes,'provenance':{'parameters_sha256':sha(out/'parameters.pt'),'basis_metadata_sha256':sha(BASIS/'metadata.json'),'teacher_manifest_sha256':sha(TEACHERS/'manifest-train.json'),'preflight_report_sha256':sha(preflight/'report.json'),'warmstart_report_sha256':sha(warm/'report.json'),'warmstart_parameters_sha256':sha(warm/'parameters.json'),'line_report_sha256':sha(LINES/'report.json')},'limits':['This is the only learned-normal variant in the experiment; no sweep was performed.','Four-view R4 distillation does not establish untrained-view quality.','Proxy normals and adjusted normals are appearance controls, not physical ground truth.','Teachers are generated style references, not calibrated geometry truth.']};(out/'report.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({'output':str(out.relative_to(ROOT)),'source_sha256':command['source_sha256'],'steps':completed,'checks':checks,'metrics':metrics},indent=2))
if __name__=='__main__':main()
