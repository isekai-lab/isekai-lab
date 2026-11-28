#!/usr/bin/env python3
"""Material-aware spatial painter demo trainer (v2).

Aligned branch: reconstruct synthetically flattened training-art patches.
Unpaired branch: frozen early SqueezeNet statistics (no GS pixel target).
Holdout atlas and diagonal GS labels are never used for fitting.
"""
from __future__ import annotations
import argparse, base64, hashlib, io, json, random, shutil, time
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter, ImageOps
import torch
from torch import nn
from torch.nn import functional as F

HERE=Path(__file__).resolve()
ROOT=next((p for p in (HERE.parent,*HERE.parents) if (p/'package.json').exists() and (p/'hd-2d').is_dir()),HERE.parents[4])
CLASSES=["hair","skin","cloth","leather","metal","scales","membrane","horn"]
LABELS=["髪","肌","布","革","金属","鱗","翼膜","角"]
PALETTE=np.array([[91,57,41],[231,180,139],[74,99,150],[104,69,44],[180,178,155],[84,124,93],[167,93,98],[213,184,132]],np.uint8)
MEAN=torch.tensor([.485,.456,.406])[None,:,None,None]; STD=torch.tensor([.229,.224,.225])[None,:,None,None]
def rp(x): return ROOT/x
def read_rgb(p): return np.asarray(Image.open(p).convert('RGB'),np.float32)/255
def read_alpha(p,shape): return np.asarray(Image.open(p).convert('L'),np.float32)/255 if p else np.ones(shape,np.float32)
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def crop(a,b): x,y,w,h=map(int,b); return a[max(y,0):max(y,0)+h,max(x,0):max(x,0)+w]

def local_features(im,xyz=None):
    t=torch.from_numpy(im).permute(2,0,1)[None]; mu=F.avg_pool2d(t,7,1,3); sq=F.avg_pool2d(t*t,7,1,3)
    if xyz is None: xyz=np.zeros_like(im)
    return np.concatenate([im,mu[0].permute(1,2,0),torch.sqrt(torch.clamp(sq-mu*mu,1e-6))[0].permute(1,2,0),np.nan_to_num(xyz)],-1).astype(np.float32)

class Classifier(nn.Module):
    def __init__(self): super().__init__(); self.net=nn.Sequential(nn.Linear(12,64),nn.LayerNorm(64),nn.GELU(),nn.Linear(64,48),nn.GELU(),nn.Linear(48,8))
    def forward(self,x): return self.net(x)
class Fire(nn.Module):
    def __init__(self,ci,s,e1,e3):
        super().__init__(); self.squeeze=nn.Conv2d(ci,s,1); self.squeeze_activation=nn.ReLU(True); self.expand1x1=nn.Conv2d(s,e1,1); self.expand1x1_activation=nn.ReLU(True); self.expand3x3=nn.Conv2d(s,e3,3,padding=1); self.expand3x3_activation=nn.ReLU(True)
    def forward(self,x):
        x=self.squeeze_activation(self.squeeze(x)); return torch.cat([self.expand1x1_activation(self.expand1x1(x)),self.expand3x3_activation(self.expand3x3(x))],1)
class SqueezeEarly(nn.Module):
    def __init__(self): super().__init__(); self.features=nn.Sequential(nn.Conv2d(3,64,3,stride=2),nn.ReLU(True),nn.MaxPool2d(3,stride=2,ceil_mode=True),Fire(64,16,64,64),Fire(128,16,64,64))
    def forward(self,x):
        out=[]
        for i,m in enumerate(self.features):
            x=m(x)
            if i in (1,3,4): out.append(x)
        return out
class Block(nn.Module):
    def __init__(self,n): super().__init__(); self.a=nn.Conv2d(n,n,3,padding=1); self.b=nn.Conv2d(n,n,3,padding=1); self.norm=nn.GroupNorm(8,n)
    def forward(self,x): return x+.35*self.b(F.gelu(self.norm(self.a(x))))
class Painter(nn.Module):
    def __init__(self):
        super().__init__(); self.head=nn.Conv2d(15,48,5,padding=2); self.body=nn.Sequential(*[Block(48) for _ in range(4)]); self.tail=nn.Conv2d(48,3,3,padding=1); nn.init.zeros_(self.tail.weight); nn.init.zeros_(self.tail.bias)
    def forward(self,rgb,mask,xyz,mat,strength=1.):
        d=torch.tanh(self.tail(self.body(F.gelu(self.head(torch.cat([rgb,mask,xyz,mat],1))))))*.36*strength
        return torch.clamp(rgb+d*mask,0,1)
class Judge(nn.Module):
    def __init__(self): super().__init__(); self.net=nn.Sequential(nn.Linear(24,40),nn.GELU(),nn.Linear(40,20),nn.GELU(),nn.Linear(20,1))
    def forward(self,x): return self.net(x).squeeze(-1)

def load_records(spec):
    art=[]; gs=[]; atlas=[]
    for s in spec['sources']:
        im=read_rgb(rp(s['image']))
        for b in s['seed_boxes']: art.append({'id':s['id'],'split':b.get('split',s['split']),'m':CLASSES.index(b['material']),'patch':crop(im,b['box'])})
    for s in spec['gs_anchors']:
        im=read_rgb(rp(s['image'])); a=read_alpha(rp(s['alpha']),im.shape[:2]); xyz=np.load(rp(s['xyz'])).astype(np.float32); feat=local_features(im,xyz)
        for b in s['seed_boxes']:
            ap=crop(a,b['box']).reshape(-1); f=crop(feat,b['box']).reshape(-1,12)[ap>.12]
            gs.append({'id':s['id'],'split':b.get('split',s['split']),'m':CLASSES.index(b['material']),'feat':f,'patch':crop(im,b['box']),'xyz':crop(xyz,b['box'])})
    for s in spec['atlases']:
        im=read_rgb(rp(s['image']))
        for b in s['cell_boxes']: atlas.append({'id':s['id'],'split':b.get('split',s['split']),'m':CLASSES.index(b['material']),'patch':crop(im,b['box'])})
    return art,gs,atlas

def class_data(art,gs,atlas,split,n=900):
    xs=[]; ys=[]; groups=[]
    for name,rr in [('original',art),('gs',gs),('atlas',atlas)]:
        for r in rr:
            if r['split']!=split: continue
            f=r.get('feat'); f=local_features(r['patch']).reshape(-1,12) if f is None else f
            if not len(f): continue
            q=np.random.choice(len(f),min(n,len(f)),False); xs.append(f[q]); ys.append(np.full(len(q),r['m'])); groups += [name]*len(q)
    return np.concatenate(xs),np.concatenate(ys),np.asarray(groups)
def fit_classifier(art,gs,atlas,epochs,dev):
    x,y,_=class_data(art,gs,atlas,'train'); x=torch.tensor(x,device=dev); y=torch.tensor(y,device=dev); net=Classifier().to(dev); opt=torch.optim.AdamW(net.parameters(),3e-3,weight_decay=1e-4)
    count=torch.bincount(y,minlength=8).float(); weight=count.sum()/count.clamp_min(1); weight/=weight.mean()
    for _ in range(epochs):
        for q in torch.randperm(len(x),device=dev).split(2048): opt.zero_grad(); F.cross_entropy(net(x[q]),y[q],weight=weight,label_smoothing=.03).backward(); opt.step()
    return net
def class_metrics(net,art,gs,atlas,dev):
    x,y,g=class_data(art,gs,atlas,'holdout',5000); logits=net(torch.tensor(x,device=dev)).detach().cpu(); pred=logits.argmax(1).numpy(); out={}
    for name in ('atlas','gs'):
        k=g==name; cm=np.zeros((8,8),int)
        for a,b in zip(y[k],pred[k]): cm[a,b]+=1
        support=cm.sum(1); pc=np.divide(np.diag(cm),support,out=np.full(8,np.nan),where=support>0)
        out[name]={'accuracy':float((pred[k]==y[k]).mean()),'macro_recall':float(np.nanmean(pc)),'per_class_recall':{CLASSES[i]:(None if np.isnan(v) else float(v)) for i,v in enumerate(pc)},'confusion':cm.tolist(),'pixels':int(k.sum())}
    k=g=='gs'; constrained=logits[k,:5].argmax(1).numpy(); out['gs_inventory_constrained']={'accuracy':float((constrained==y[k]).mean()),'scope':'human GS inventory permits only hair/skin/cloth/leather/metal; raw 8-class result retained above'}
    return out

def tensor_image(a,size,dev): return F.interpolate(torch.from_numpy(a).permute(2,0,1)[None].to(dev),(size,size),mode='bilinear',align_corners=False)
def degrade(t,seed):
    h,w=t.shape[-2:]; z=F.interpolate(t,(max(10,h//3),max(10,w//3)),mode='bilinear',align_corners=False); z=F.interpolate(z,(h,w),mode='bilinear',align_corners=False); levels=6+seed%3; z=torch.round(z*levels)/levels; gray=z.mean(1,keepdim=True)
    return torch.clamp(gray+(z-gray)*(.7+(seed%5)*.035),0,1)
def squeeze_model(path,dev):
    net=SqueezeEarly(); state=torch.load(path,map_location='cpu',weights_only=True); net.load_state_dict({k:v for k,v in state.items() if k in net.state_dict()},strict=True); return net.to(dev).eval().requires_grad_(False)
def percept(net,x): return net((x-MEAN.to(x.device))/STD.to(x.device))
def stats_loss(a,b):
    return sum(F.l1_loss(x.mean((2,3)),y.mean((2,3)))+F.l1_loss(x.std((2,3)),y.std((2,3))) for x,y in zip(a,b))
def fit_painter(net,perceptual,art,gs,atlas,steps,dev,size=64):
    train=[r for r in art+atlas if r['split']=='train' and min(r['patch'].shape[:2])>=10]
    train_gs=[r for r in gs if r['split']=='train' and min(r['patch'].shape[:2])>=4]
    by_material={m:[r for r in train if r['m']==m] for m in range(8)}
    opt=torch.optim.AdamW(net.parameters(),1.5e-3,weight_decay=2e-5); trace=[]
    for step in range(steps):
        if step%4:
            # True aligned self-supervision: only a synthetic degradation of this
            # exact art crop is paired with the original crop.
            r=train[step%len(train)]; target=tensor_image(r['patch'],size,dev); inp=degrade(target,step+31); mat=torch.zeros(1,8,size,size,device=dev); mat[:,r['m']]=1; one=torch.ones(1,1,size,size,device=dev); xyz=torch.zeros(1,3,size,size,device=dev); out=net(inp,one,xyz,mat)
            recon=F.smooth_l1_loss(out,target)+.8*F.l1_loss(F.avg_pool2d(out,9,1,4),F.avg_pool2d(target,9,1,4)); style=stats_loss(percept(perceptual,out),percept(perceptual,target)); branch='aligned-restoration'
            loss=2*recon+.28*style
        else:
            # Unpaired GS branch: same-material art contributes feature statistics,
            # never coordinates or a pixel target. GS retains its own low frequencies.
            r=train_gs[(step//4)%len(train_gs)]; ref=by_material[r['m']][(step//4)%len(by_material[r['m']])]
            inp=tensor_image(r['patch'],size,dev); target=tensor_image(ref['patch'],size,dev); xyz=tensor_image(r['xyz'],size,dev); mat=torch.zeros(1,8,size,size,device=dev); mat[:,r['m']]=1; one=torch.ones(1,1,size,size,device=dev); out=net(inp,one,xyz,mat)
            low=F.l1_loss(F.avg_pool2d(out,13,1,6),F.avg_pool2d(inp,13,1,6)); style=stats_loss(percept(perceptual,out),percept(perceptual,target)); recon=low; branch='unpaired-gs-style'
            loss=1.25*low+.22*style
        dx=out[:,:,:,1:]-out[:,:,:,:-1]; dy=out[:,:,1:]-out[:,:,:-1]; tv=dx.abs().mean()+dy.abs().mean(); loss=loss+.012*tv
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(),2); opt.step()
        if step%25==0 or step==steps-1:
            row={'step':step,'branch':branch,'loss':float(loss.detach().cpu()),'low_frequency_or_reconstruction':float(recon.detach().cpu()),'feature_style':float(style.detach().cpu())}; trace.append(row); print('painter',json.dumps(row),flush=True)
    return trace

def inventory_probs(p):
    """Known human GS inventory prior; atlas/restoration still uses all 8 classes."""
    p=p.clone(); p[:,5:]=0; return p/p.sum(1,keepdim=True).clamp_min(1e-6)

def fit_painter_full(net,classifier,perceptual,spec,art,atlas,steps,dev,progress_path,size=128):
    """Full-view unpaired NNFM/style fitting with weak colour-role constraints."""
    refs={m:[] for m in range(8)}
    for r in art+atlas:
        if r['split']!='train': continue
        t=tensor_image(r['patch'],80,dev)
        with torch.no_grad(): z=percept(perceptual,t)[-1][0].permute(1,2,0).reshape(-1,128); z=F.normalize(z,dim=1)
        refs[r['m']].append(z[torch.linspace(0,len(z)-1,min(128,len(z)),device=dev).long()])
    banks={m:torch.cat(z)[:768] for m,z in refs.items() if z}
    value_targets={}
    for m in range(8):
        vals=[]
        for r in art+atlas:
            if r['split']=='train' and r['m']==m:
                t=tensor_image(r['patch'],80,dev); lum=(t*torch.tensor([.2126,.7152,.0722],device=dev)[None,:,None,None]).sum(1,keepdim=True)
                vals.append(F.avg_pool2d(lum,11,1,5).std())
        # A floor prevents uniform tiny seed boxes from defining "painted" as flat.
        value_targets[m]=torch.stack(vals).median().clamp(.055,.16).detach()
    full=[]
    for v in spec['gs_anchors']:
        if v['split']!='train': continue
        im=read_rgb(rp(v['image'])); a=read_alpha(rp(v['alpha']),im.shape[:2]); xyz=np.load(rp(v['xyz'])).astype(np.float32); p=inventory_probs(predict_probs(classifier,im,xyz,dev))
        full.append((v['id'],tensor_image(im,size,dev),F.interpolate(torch.tensor(a,device=dev)[None,None],(size,size),mode='bilinear',align_corners=False),tensor_image(xyz,size,dev),F.interpolate(p,(size,size),mode='bilinear',align_corners=False)))
    restore=[r for r in art+atlas if r['split']=='train' and min(r['patch'].shape[:2])>=10]
    opt=torch.optim.AdamW(net.parameters(),7e-4,weight_decay=1e-5); trace=[]
    for step in range(steps):
        if step%5==4:
            r=restore[step%len(restore)]; target=tensor_image(r['patch'],64,dev); inp=degrade(target,step+701); mat=torch.zeros(1,8,64,64,device=dev); mat[:,r['m']]=1; out=net(inp,torch.ones(1,1,64,64,device=dev),torch.zeros(1,3,64,64,device=dev),mat); style=stats_loss(percept(perceptual,out),percept(perceptual,target)); role=F.l1_loss(F.avg_pool2d(out,11,1,5),F.avg_pool2d(target,11,1,5)); nnfm=torch.tensor(0.,device=dev); loss=.85*role+.20*style; branch='restoration'
        else:
            vid,inp,mask,xyz,mat=full[step%len(full)]; out=net(inp,mask,xyz,mat); fo=percept(perceptual,out); z=fo[-1][0].permute(1,2,0).reshape(-1,128); mh,mw=fo[-1].shape[-2:]; md=F.interpolate(mat,(mh,mw),mode='bilinear',align_corners=False)[0].permute(1,2,0).reshape(-1,8); nnfm=torch.tensor(0.,device=dev); used=0
            for m in range(5):
                ids=torch.where(md[:,m]>.35)[0]
                if not len(ids): continue
                ids=ids[torch.linspace(0,len(ids)-1,min(72,len(ids)),device=dev).long()]; q=F.normalize(z[ids],dim=1); nnfm=nnfm+(1-q@banks[m].T).min(1).values.mean(); used+=1
            nnfm=nnfm/max(used,1)
            # Preserve semantic colour family, not pixels/folds/value microstructure.
            denom=mat.sum((2,3)).clamp_min(1); om=(out[:,None]*mat[:,:,None]).sum((3,4))/denom[:,:,None]; im=(inp[:,None]*mat[:,:,None]).sum((3,4))/denom[:,:,None]; oc=om/om.sum(2,keepdim=True).clamp_min(.05); ic=im/im.sum(2,keepdim=True).clamp_min(.05); role=F.l1_loss(oc[:,:5],ic[:,:5]); ol=om@torch.tensor([.2126,.7152,.0722],device=dev); il=im@torch.tensor([.2126,.7152,.0722],device=dev); luma=F.relu((ol-il).abs()-.09).mean()
            # Unpaired material value-group target. It matches only the broad
            # low-pass variance measured in art, leaving positions to shared XYZ CNN.
            lum=(out*torch.tensor([.2126,.7152,.0722],device=dev)[None,:,None,None]).sum(1,keepdim=True); broad=F.avg_pool2d(lum,17,1,8); value=torch.tensor(0.,device=dev); vu=0
            for m in range(5):
                w=-F.max_pool2d(-(mat[:,m:m+1]*mask),17,1,8)
                if float(w.sum())<8: continue
                mu=(broad*w).sum()/w.sum(); sd=torch.sqrt((((broad-mu)**2)*w).sum()/w.sum()+1e-6); value=value+(sd-value_targets[m]).abs(); vu+=1
            value=value/max(vu,1); style=stats_loss(fo[:2],percept(perceptual,inp)[:2]); loss=.35*nnfm+.12*style+.30*role+.20*luma+1.8*value; branch='full-'+vid
        dx=out[:,:,:,1:]-out[:,:,:,:-1]; dy=out[:,:,1:]-out[:,:,:-1]; loss=loss+.007*(dx.abs().mean()+dy.abs().mean()); opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(),2); opt.step()
        if step%20==0 or step==steps-1:
            row={'step':step,'branch':branch,'loss':float(loss.detach()),'nnfm':float(nnfm.detach()),'color_role':float(role.detach()),'feature_style':float(style.detach()),'value_group':float(value.detach()) if branch.startswith('full') else None}; trace.append(row); print('fullview',json.dumps(row),flush=True)
        if step in (49,99,149): torch.save({'painter':net.state_dict(),'step':step+1},progress_path)
    return trace

def predict_probs(net,im,xyz,dev):
    h,w=im.shape[:2]; f=local_features(im,xyz).reshape(-1,12)
    with torch.no_grad(): p=torch.softmax(net(torch.tensor(f,device=dev)),1).reshape(h,w,8).permute(2,0,1)[None]
    return F.avg_pool2d(p,9,1,4)
def render(net,painter,v,dev):
    im=read_rgb(rp(v['image'])); a=read_alpha(rp(v['alpha']),im.shape[:2]); xyz=np.load(rp(v['xyz'])).astype(np.float32); p=inventory_probs(predict_probs(net,im,xyz,dev)); it=torch.tensor(im,device=dev).permute(2,0,1)[None]; at=torch.tensor(a,device=dev)[None,None]; xt=torch.tensor(xyz,device=dev).permute(2,0,1)[None]
    # The trained residual's full range is intentionally exposed by the HTML
    # interpolation, while the adopted 100% frame uses a reviewed safe gain.
    with torch.no_grad(): out=painter(it,at,xt,p,strength=.38)[0].permute(1,2,0).cpu().numpy()
    out[a<.04]=0; mmap=PALETTE[p.argmax(1)[0].cpu().numpy()].astype(np.float32)/255; mmap[a<.04]=0
    return im,out,mmap,a,p[0].cpu().numpy()

def quality_features(im):
    t=torch.from_numpy(im).permute(2,0,1)[None]; q=[]
    for k in (1,3,7): z=F.avg_pool2d(t,k,1,k//2); q += [z.mean((2,3))[0],z.std((2,3))[0]]
    dx=t[:,:,:,1:]-t[:,:,:,:-1]; dy=t[:,:,1:]-t[:,:,:-1]; return torch.cat(q+[dx.abs().mean((2,3))[0],dy.abs().mean((2,3))[0]]).numpy()
def corrupt(im,mode):
    p=Image.fromarray(np.uint8(im*255))
    if mode=='blur': return np.asarray(p.filter(ImageFilter.GaussianBlur(max(1,min(p.size)/20))),np.float32)/255
    if mode=='noise': return np.clip(im+np.random.default_rng(19).normal(0,.12,im.shape),0,1)
    return np.clip((im-im.mean((0,1),keepdims=True))*.38+im.mean((0,1),keepdims=True)*.85+.08,0,1)
def fit_judge(art,atlas,epochs,dev,initial=None):
    def data(split):
        x=[]; y=[]; kinds=[]
        for r in art+atlas:
            if r['split']!=split or min(r['patch'].shape[:2])<8: continue
            p=np.asarray(Image.fromarray(np.uint8(r['patch']*255)).resize((64,64),Image.Resampling.LANCZOS),np.float32)/255; x.append(quality_features(p)); y.append(1); kinds.append('positive')
            for mode in ('blur','noise','washout'):
                q=corrupt(p,mode)
                if mode=='blur' and np.mean(np.abs(q-p))<.003: continue
                x.append(quality_features(q)); y.append(0); kinds.append(mode)
        return torch.tensor(np.asarray(x),dtype=torch.float32,device=dev),torch.tensor(y,dtype=torch.float32,device=dev),np.asarray(kinds)
    x,y,_=data('train'); net=initial if initial is not None else Judge().to(dev); opt=torch.optim.AdamW(net.parameters(),3e-3,weight_decay=1e-3); pw=torch.tensor(float((y==0).sum()/max((y==1).sum(),1)),device=dev)
    for _ in range(epochs): opt.zero_grad(); F.binary_cross_entropy_with_logits(net(x),y,pos_weight=pw).backward(); opt.step()
    hx,hy,kinds=data('holdout'); score=torch.sigmoid(net(hx)).detach().cpu().numpy(); yy=hy.cpu().numpy().astype(int); pred=score>=.5; recall=float(pred[yy==1].mean()); spec=float((~pred[yy==0]).mean()); po=score[yy==1]; ne=score[yy==0]; auc=float((po[:,None]>ne).mean()+.5*(po[:,None]==ne).mean())
    return net,{'positive_recall':recall,'specificity':spec,'balanced_accuracy':(recall+spec)/2,'auc':auc,'constant_negative_balanced_accuracy':.5,'threshold':.5,'samples':len(yy),'examples':[{'kind':str(kinds[i]),'label':int(yy[i]),'score':float(score[i])} for i in range(min(16,len(yy)))]}

def png64(a,al=None):
    d=np.uint8(np.clip(a,0,1)*255); d=np.dstack([d,np.uint8(al*255)]) if al is not None else d; b=io.BytesIO(); Image.fromarray(d).save(b,'PNG',optimize=True); return base64.b64encode(b.getvalue()).decode()
def unmatte_white(im,a):
    """Convert the dataset's white-composited RGB to straight foreground RGB."""
    aa=a[...,None]; return np.clip((im-(1-aa))/np.maximum(aa,1/255),0,1)

def restoration_examples(painter,atlas,judge,dev,outdir):
    items=[]; metrics={}
    for m in range(8):
        r=next(x for x in atlas if x['split']=='holdout' and x['m']==m); target=tensor_image(r['patch'],64,dev); flat=degrade(target,900+m); mat=torch.zeros(1,8,64,64,device=dev); mat[:,m]=1
        with torch.no_grad(): painted=painter(flat,torch.ones(1,1,64,64,device=dev),torch.zeros(1,3,64,64,device=dev),mat,strength=.38)
        a=flat[0].permute(1,2,0).cpu().numpy(); b=painted[0].permute(1,2,0).cpu().numpy(); c=target[0].permute(1,2,0).cpu().numpy(); before=float(np.abs(a-c).mean()); after=float(np.abs(b-c).mean()); metrics[CLASSES[m]]={'flat_l1':before,'nn_l1':after,'improved':after<before}
        items.append({'material':CLASSES[m],'flat':png64(a),'painted':png64(b),'reference':png64(c),'flat_l1':before,'nn_l1':after})
    # Actual held-out positive and its three changed corruptions with learned scores.
    r=next(x for x in atlas if x['split']=='holdout'); p=np.asarray(Image.fromarray(np.uint8(r['patch']*255)).resize((96,96),Image.Resampling.LANCZOS),np.float32)/255; judged=[]
    for kind,im in [('positive',p)]+[(k,corrupt(p,k)) for k in ('blur','noise','washout')]:
        q=torch.tensor(quality_features(im)[None],dtype=torch.float32,device=dev)
        with torch.no_grad(): score=float(torch.sigmoid(judge(q)).cpu())
        judged.append({'kind':kind,'score':score,'image':png64(im)})
    return items,metrics,judged
HTML='''<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>材質NNペインター demo-001</title><style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#10151b;color:#f1eee7;font:16px/1.6 system-ui,"Hiragino Sans",sans-serif}main{max-width:1240px;margin:auto;padding:26px}h1{font-size:28px;margin:0}h2{margin:.1em 0}.sub{color:#9fb6c8}.panel{background:#19232d;border:1px solid #3b4d5c;border-radius:14px;padding:18px;margin-top:18px}.controls{display:flex;gap:22px;flex-wrap:wrap}label,select,input{font-size:16px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:14px}.card{font-size:14px;color:#b9d0df;background:#0d1217;padding:10px;border-radius:9px}.card img,.card canvas{display:block;width:100%;margin-top:5px}.refs,.restores,.judged{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.refs img{width:100%;max-height:210px;object-fit:contain}.trip{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}.trip img,.judged img{width:100%}.legend{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.swatch{padding:3px 8px;border-radius:12px;background:#263948}.swatch i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px}.metric{display:inline-block;padding:5px 10px;background:#263948;border-radius:999px;margin:3px;font-size:14px}.warn{color:#ffd78e}pre{white-space:pre-wrap;font-size:14px;overflow-wrap:anywhere}@media(max-width:760px){.grid,.refs,.restores,.judged{grid-template-columns:1fr}}
</style></head><body><main><h1>材質を読んで描き直す、空間ニューラルシェーダー</h1><div class="sub">demo-001 · 完全オフライン · 実モデルの事前計算出力（ブラウザ再推論ではありません）</div>
<section class="panel"><div class="controls"><label>視点 <select id="view"></select></label><label>NN出力の表示割合（100%=採用済みゲイン0.38のフレーム） <input id="strength" type="range" min="0" max="100" value="100"></label><label>材質フォーカス <select id="focus"><option value="-1">すべて</option>{{OPTIONS}}</select></label></div><div class="legend" id="legend"></div><div class="grid"><div class="card">3DGS入力<img id="raw" alt="3DGSの入力描画"></div><div class="card">材質条件付きNNペイント<canvas id="styled"></canvas></div><div class="card">推定材質マップ<img id="map" alt="NNが推定した素材分類"></div></div></section>
<section class="panel"><h2>未学習アトラスの復元</h2><p>検証専用アトラスを合成的に平坦化した入力 → NN出力 → 元の参照。これはGSの正解画像ではなく、材質別復元の汎化確認です。</p><div class="restores" id="restores"></div></section>
<section class="panel"><h2>学習に使った絵画方向</h2><p>元絵3点と学習用材質アトラスを画調・材質参照に使用。別照明・別配色アトラスは未学習の検証専用です。</p><div class="refs" id="refs"></div></section>
<section class="panel"><h2>劣化判定器の実例</h2><div id="metrics"></div><div class="judged" id="judged"></div><p>絵画パッチと <b>blur / noise / washout</b> の合成劣化を区別する限定検出器です。美的評価や採用判断ではありません。</p><p class="warn">未見角度では材質境界を誤ることがあります。canonical XYZは位置手掛かりで物理法線ではありません。輪郭・アルファ・低周波の色役割を維持しますが、元絵の筆致を完全再現しません。</p><details><summary>分割・指標・モデル記録</summary><pre id="report"></pre></details></section></main>
<script>const D={{DATA}},P={{PALETTE}},N=['髪','肌','布','革','金属','鱗','翼膜','角'],V=document.querySelector('#view'),S=document.querySelector('#strength'),F=document.querySelector('#focus'),C=document.querySelector('#styled'),X=C.getContext('2d'),L=document.querySelector('#legend'),R=document.querySelector('#refs'),T=document.querySelector('#restores'),J=document.querySelector('#judged'),M=document.querySelector('#metrics'),O=document.querySelector('#report'),RAW=document.querySelector('#raw'),MAP=document.querySelector('#map');let requestToken=0;D.views.forEach(v=>V.add(new Option(v.id+(v.split==='holdout'?'（未学習角度）':''),v.id)));N.forEach((n,i)=>L.insertAdjacentHTML('beforeend',`<span class=swatch><i style="background:rgb(${P[i]})"></i>${n} / ${Object.keys(D.report.classifier.holdout.atlas.per_class_recall)[i]}</span>`));D.refs.forEach(r=>{let d=document.createElement('div');d.className='card';d.textContent=r.label;let i=new Image;i.alt=r.label;i.src='data:image/png;base64,'+r.image;d.append(i);R.append(d)});D.restorations.forEach((r,i)=>{let d=document.createElement('div');d.className='card';d.innerHTML=`${N[i]} / L1 ${r.flat_l1.toFixed(3)} → ${r.nn_l1.toFixed(3)}<div class=trip><img title="平坦化入力" alt="平坦化入力" src="data:image/png;base64,${r.flat}"><img title="NN出力" alt="NN出力" src="data:image/png;base64,${r.painted}"><img title="参照" alt="参照" src="data:image/png;base64,${r.reference}"></div>`;T.append(d)});D.judged.forEach(r=>{let d=document.createElement('div');d.className='card';d.innerHTML=`${r.kind} · score ${r.score.toFixed(3)}<img src="data:image/png;base64,${r.image}">`;J.append(d)});
function composePixels(raw,styled,material,amount,focus,palette){
 const out=new Uint8ClampedArray(styled),q=Math.max(0,Math.min(1,amount)),p=focus>=0?palette[focus]:null;
 for(let i=0;i<out.length;i+=4){
  const dim=p&&(material[i]!==p[0]||material[i+1]!==p[1]||material[i+2]!==p[2])?.24:1;
  for(let c=0;c<3;c++)out[i+c]=(raw[i+c]*(1-q)+styled[i+c]*q)*dim;
  out[i+3]=raw[i+3];
 }
 return out;
}
function pixels(img){let c=document.createElement('canvas');c.width=img.width;c.height=img.height;let x=c.getContext('2d');x.drawImage(img,0,0);return x.getImageData(0,0,c.width,c.height)}async function show(){let token=++requestToken,v=D.views.find(x=>x.id===V.value)||D.views[0],a=new Image,b=new Image,m=new Image;a.src='data:image/png;base64,'+v.raw;b.src='data:image/png;base64,'+v.styled;m.src='data:image/png;base64,'+v.map;await Promise.all([a.decode(),b.decode(),m.decode()]);if(token!==requestToken)return;RAW.src=a.src;MAP.src=m.src;C.width=b.width;C.height=b.height;let ra=pixels(a),st=pixels(b),mm=pixels(m);st.data.set(composePixels(ra.data,st.data,mm.data,+S.value/100,+F.value,P));X.putImageData(st,0,0)}V.onchange=F.onchange=show;S.oninput=show;let j=D.report.quality_judge;M.innerHTML=`<span class=metric>positive recall ${(100*j.positive_recall).toFixed(1)}%</span><span class=metric>specificity ${(100*j.specificity).toFixed(1)}%</span><span class=metric>balanced accuracy ${(100*j.balanced_accuracy).toFixed(1)}%</span><span class=metric>AUC ${j.auc.toFixed(3)}</span>`;O.textContent=JSON.stringify(D.report,null,2);show();</script></body></html>'''
def build_html(path,views,refs,restorations,judged,report):
    opts=''.join(f'<option value="{i}">{c}</option>' for i,c in enumerate(LABELS)); data=json.dumps({'views':views,'refs':refs,'restorations':restorations,'judged':judged,'report':report},ensure_ascii=False); path.write_text(HTML.replace('{{DATA}}',data).replace('{{PALETTE}}',json.dumps(PALETTE.tolist())).replace('{{OPTIONS}}',opts),encoding='utf8')
def contact(out,views):
    sheet=Image.new('RGBA',(768,256*len(views)),(17,22,28,255))
    for row,v in enumerate(views):
        for col,name in enumerate(('raw','styled','material')):
            im=Image.open(out/f'{name}-{v["id"]}.png').convert('RGBA'); im.thumbnail((250,245)); sheet.alpha_composite(im,(col*256+(256-im.width)//2,row*256+(256-im.height)//2))
    sheet.save(out/'contact-8views.png')

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--seeds',default='hd-2d/character-lab/work/material-nn-shader/demo-001/inputs/material-seeds.json'); ap.add_argument('--out',default='hd-2d/character-lab/work/material-nn-shader/demo-001'); ap.add_argument('--steps',type=int,default=425); ap.add_argument('--full-view-steps',type=int,default=0); ap.add_argument('--warmstart'); ap.add_argument('--render-only',action='store_true'); ap.add_argument('--classifier-epochs',type=int,default=55); ap.add_argument('--judge-epochs',type=int,default=350); ap.add_argument('--device',choices=('auto','cpu','mps'),default='auto'); args=ap.parse_args()
    started=time.monotonic(); seed=17; random.seed(seed); np.random.seed(seed); torch.manual_seed(seed); torch.set_num_threads(2); dev=torch.device('mps' if args.device=='mps' or (args.device=='auto' and torch.backends.mps.is_available()) else 'cpu')
    seed_path=rp(args.seeds); spec=json.loads(seed_path.read_text()); art,gs,atlas=load_records(spec); out=rp(args.out); out.mkdir(parents=True,exist_ok=True)
    warm=torch.load(rp(args.warmstart),map_location=dev,weights_only=True) if args.warmstart else None
    net=Classifier().to(dev)
    if warm: net.load_state_dict(warm['classifier'])
    else: net=fit_classifier(art,gs,atlas,args.classifier_epochs,dev)
    cm=class_metrics(net,art,gs,atlas,dev); pre=ROOT/'.local/artifacts/material-nn-shader-demo-001/pretrained/squeezenet1_1-b8a52dc0.pth'; perceptual=squeeze_model(pre,dev); painter=Painter().to(dev)
    if warm: painter.load_state_dict(warm['painter'])
    previous=json.loads((out/'report.json').read_text()) if args.render_only and (out/'report.json').exists() else None
    trace=previous['training']['loss_trace'] if previous else (fit_painter_full(painter,net,perceptual,spec,art,atlas,args.full_view_steps,dev,out/'checkpoint-progress.pt') if args.full_view_steps else fit_painter(painter,perceptual,art,gs,atlas,args.steps,dev))
    if not args.render_only: torch.save({'classes':CLASSES,'classifier':net.state_dict(),'painter':painter.state_dict(),'steps':args.steps,'full_view_steps':args.full_view_steps},out/'checkpoint-stage2.pt'); print('saved checkpoint-stage2.pt',flush=True)
    if warm: judge=Judge().to(dev); judge.load_state_dict(warm['judge']); judge,jm=fit_judge(art,atlas,0,dev,judge)
    else: judge,jm=fit_judge(art,atlas,args.judge_epochs,dev)
    command=f"python train.py --device {args.device} --steps {args.steps} --full-view-steps {args.full_view_steps} --warmstart {args.warmstart or 'none'} {'--render-only' if args.render_only else ''} --classifier-epochs {args.classifier_epochs} --judge-epochs {args.judge_epochs}"
    report={'status':'functional initial demo accepted for delivery; not final art adoption or calibrated production art','device':str(dev),'seed':seed,'last_operation':command,'training_chain':[{'stage':'attempt-002 aligned restoration + sparse unpaired GS','command':'python train.py --device cpu --steps 150 --classifier-epochs 45 --judge-epochs 300','steps':150},{'stage':'attempt-003 full-view NNFM','command':'python train.py --device cpu --steps 0 --full-view-steps 120 --warmstart hd-2d/character-lab/work/material-nn-shader/demo-001/attempt-002/checkpoint.pt','steps':120},{'stage':'final broad material value groups','command':'python train.py --device cpu --steps 0 --full-view-steps 160 --warmstart hd-2d/character-lab/work/material-nn-shader/demo-001/attempt-003/checkpoint.pt','steps':160},{'stage':'adopted output export','command':command,'steps':0}],'model_config':{'trained_residual_range':.36,'adopted_render_gain':.38,'effective_rgb_delta_bound':.1368},'hashes':{'material_seeds_sha256':sha(seed_path),'squeezenet_sha256':sha(pre),'trainer_source_sha256':sha(__file__)},'training':(previous['training'] if previous else {'painter_steps':args.steps,'full_view_steps':args.full_view_steps,'crop_resolution':[64,64],'full_view_resolution':[128,128],'inference_resolution':'native 256x256','aligned_branch':'synthetically flattened training original/atlas crop -> same crop restoration','unpaired_branch':'full cardinal GS, dense constrained material probabilities, class-aware nearest-neighbor frozen SqueezeNet features; no pixel-aligned GS target','loss_trace':trace}),'classifier':{'features':'RGB + 7x7 mean/std + canonical XYZ; no signed normal or screen XY','holdout':cm,'alpha_exclusion':True,'inference_inventory_prior':'human GS restricts to hair/skin/cloth/leather/metal; raw 8-class metrics retained'},'quality_judge':jm,'limits':['sparse boxes are material-strategy labels, not dense truth','holdout atlas and diagonal GS excluded from fitting','precomputed browser frames, not browser inference','synthetic-corruption judge is not an aesthetic score','full-gain output was rejected for black/bright extremes; adopted precomputed frame uses 0.38 model gain','accepted as functional initial demo; skin/cloth are too glossy, hair remains flat, and this is not original-painting fidelity']}
    report['training'].update({'total_staged_painter_steps':430,'aligned_base_steps':150,'fullview_nnfm_steps':120,'fullview_value_group_steps':160,'last_operation_steps':0})
    views=[]
    for v in sorted(spec['demo_views'],key=lambda x:int(x['id'])):
        raw,styled,mmap,a,probs=render(net,painter,v,dev)
        raw_fg=unmatte_white(raw,a); styled_fg=unmatte_white(styled,a)
        recomposed=raw_fg*a[...,None]+(1-a[...,None]); report.setdefault('display_validation',{})[v['id']+'_raw_white_recompose_max_8bit']=float(np.abs(recomposed-raw).max()*255)
        for name,im in [('raw',raw_fg),('styled',styled_fg),('material',mmap)]: Image.fromarray(np.dstack([np.uint8(np.clip(im,0,1)*255),np.uint8(a*255)])).save(out/f'{name}-{v["id"]}.png',optimize=True)
        np.savez_compressed(out/f'probabilities-{v["id"]}.npz',probabilities=probs.astype(np.float16),classes=np.asarray(CLASSES)); views.append({'id':v['id'],'split':v['split'],'raw':png64(raw_fg,a),'styled':png64(styled_fg,a),'map':png64(mmap,a)})
    # Fixed-input material-conditioning ablation: demonstrates that the second
    # pass is not merely a global contrast operator. This is not an art metric.
    v=next(x for x in spec['demo_views'] if x['id']=='000'); ai=read_rgb(rp(v['image'])); ax=np.load(rp(v['xyz'])).astype(np.float32); aa=read_alpha(rp(v['alpha']),ai.shape[:2]); ar=tensor_image(ai,64,dev); axyz=tensor_image(ax,64,dev); am=F.interpolate(torch.tensor(aa,device=dev)[None,None],(64,64),mode='bilinear',align_corners=False); ap=F.interpolate(inventory_probs(predict_probs(net,ai,ax,dev)),(64,64),mode='bilinear',align_corners=False)
    with torch.no_grad():
        abase=painter(ar,am,axyz,ap,.38); profiles={}
        for k,name in enumerate(CLASSES):
            one=torch.zeros_like(ap); one[:,k]=1; az=painter(ar,am,axyz,one,.38); profiles[name]={'mean_abs_rgb_difference_vs_predicted':float((az-abase).abs().mean()),'max_abs_rgb_difference_vs_predicted':float((az-abase).abs().max())}
    report['material_conditioning_ablation']={'view':'000','resolution':[64,64],'gain':.38,'profiles':profiles,'claim':'nonzero fixed-input output differences demonstrate conditioning; not an art-quality metric'}
    refs=[]
    for s in spec['sources']+spec['atlases']:
        im=read_rgb(rp(s['image'])); im=np.asarray(ImageOps.contain(Image.fromarray(np.uint8(im*255)),(360,260)),np.float32)/255; refs.append({'label':s['id']+('（検証専用）' if s.get('split')=='holdout' else ''),'image':png64(im)})
    ck={'classes':CLASSES,'classifier':net.state_dict(),'painter':painter.state_dict(),'judge':judge.state_dict(),'architecture':{'classifier':'12-64-48-8 balanced MLP','painter':'15-channel 4-block spatial residual CNN, zero-init bounded residual','judge':'24-40-20-1 MLP'}}; torch.save(ck,out/'checkpoint.pt')
    restorations,restoration_metrics,judged=restoration_examples(painter,atlas,judge,dev,out); report['holdout_atlas_restoration']=restoration_metrics
    loaded=torch.load(out/'checkpoint.pt',map_location=dev,weights_only=True); n2=Classifier().to(dev); p2=Painter().to(dev); j2=Judge().to(dev); n2.load_state_dict(loaded['classifier']); p2.load_state_dict(loaded['painter']); j2.load_state_dict(loaded['judge']); q=torch.rand(7,12,device=dev); qi=torch.rand(1,3,24,24,device=dev); qa=torch.ones(1,1,24,24,device=dev); qx=torch.rand(1,3,24,24,device=dev); qm=torch.softmax(torch.rand(1,8,24,24,device=dev),1); qj=torch.rand(5,24,device=dev)
    with torch.no_grad(): assert torch.equal(net(q),n2(q)); assert torch.equal(painter(qi,qa,qx,qm),p2(qi,qa,qx,qm)); assert torch.equal(judge(qj),j2(qj))
    report['reload_parity']={'classifier':True,'painter':True,'judge':True}; report['elapsed_seconds']=time.monotonic()-started; report['hashes']['checkpoint_sha256']=sha(out/'checkpoint.pt'); (out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8'); (out/'model-config.json').write_text(json.dumps({'classes':CLASSES,'architecture':ck['architecture'],'model_config':report['model_config'],'hashes':report['hashes'],'checkpoint':'checkpoint.pt'},ensure_ascii=False,indent=2),encoding='utf8'); build_html(out/'index.html',views,refs,restorations,judged,report); contact(out,views)
    shutil.copy2(__file__,out/'train-source.py'); print(json.dumps({'device':str(dev),'classifier':cm,'judge':jm,'last_loss':trace[-1],'outputs':len(views)},ensure_ascii=False,indent=2))
if __name__=='__main__': main()
