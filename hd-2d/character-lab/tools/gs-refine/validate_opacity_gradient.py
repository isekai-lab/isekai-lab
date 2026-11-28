#!/usr/bin/env python3
"""Small native-Metal opacity backward finite-difference validation."""
import json, math, os, sys
from pathlib import Path
import torch

HERE=Path(__file__).resolve().parent; ROOT=HERE.parents[3]
LOCAL=ROOT/".local/character-master/gs-refine"; os.environ.setdefault("TORCH_EXTENSIONS_DIR",str(LOCAL/"torch_extensions"))
sys.path.insert(0,str(LOCAL/"metal-gauss")); from metal_gauss import render

torch.manual_seed(41); device="mps"; n=5; W=H=32
means=torch.tensor([[-.18,-.08,2.0],[.0,.0,2.1],[.16,.1,2.2],[-.08,.17,2.3],[.2,-.15,2.4]],device=device)
quats=torch.zeros(n,4,device=device); quats[:,0]=1
scales=torch.full((n,3),.11,device=device); colors=torch.rand(n,3,device=device)*.7
f=.5*H/math.tan(.5*math.radians(49.1)); K=torch.tensor([[f,0,W/2],[0,f,H/2],[0,0,1.]])

def objective(opacity):
    rgb,alpha,_=render(means,quats,scales,opacity,None,K,torch.eye(4),W,H,colors=colors,background=(1,1,1),backend="metal")
    target=torch.full_like(rgb,.72)
    return (rgb-target).square().mean()+.2*(alpha-.3).square().mean()

opacity=torch.full((n,),.4,device=device,requires_grad=True); loss=objective(opacity); loss.backward(); torch.mps.synchronize()
index=2; analytic=float(opacity.grad[index]); eps=.002
with torch.no_grad():
    plus=opacity.detach().clone(); plus[index]+=eps
    minus=opacity.detach().clone(); minus[index]-=eps
    lp=float(objective(plus)); lm=float(objective(minus))
finite_difference=(lp-lm)/(2*eps); absolute_error=abs(analytic-finite_difference)
relative_error=absolute_error/max(abs(analytic),abs(finite_difference),1e-8)
result={"status":"pass" if relative_error<.05 else "fail","seed":41,"splats":n,"image_size":[W,H],
        "parameter":"activated_opacity[2]","epsilon":eps,"loss":float(loss.detach()),"analytic_gradient":analytic,
        "finite_difference_gradient":finite_difference,"absolute_error":absolute_error,"relative_error":relative_error,"tolerance":.05}
print(json.dumps(result,indent=2))
if result["status"]!="pass": raise SystemExit(1)
