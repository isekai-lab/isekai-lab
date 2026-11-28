#!/usr/bin/env python3
"""Native-Metal central finite differences for the exact optimized logits."""
import argparse, importlib.util, json, math, os, sys
from pathlib import Path
import torch

HERE=Path(__file__).resolve().parent; ROOT=HERE.parents[3]
LOCAL=ROOT/".local/character-master/gs-refine"; os.environ.setdefault("TORCH_EXTENSIONS_DIR",str(LOCAL/"torch_extensions"))
sys.path.insert(0,str(LOCAL/"metal-gauss")); from metal_gauss import render

torch.manual_seed(71); device="mps"; n=5; W=H=32
means=torch.tensor([[-.18,-.08,2.0],[.0,.0,2.1],[.16,.1,2.2],[-.08,.17,2.3],[.2,-.15,2.4]],device=device)
quats=torch.zeros(n,4,device=device); quats[:,0]=1; scales=torch.full((n,3),.11,device=device)
initial_rgb=torch.rand(n,3,device=device)*.6+.15
f=.5*H/math.tan(.5*math.radians(49.1)); K=torch.tensor([[f,0,W/2],[0,f,H/2],[0,0,1.]])

def objective(opacity_logits,RGB_logits):
    opacities=torch.sigmoid(opacity_logits); colors=torch.sigmoid(RGB_logits)
    rgb,alpha,_=render(means,quats,scales,opacities,None,K,torch.eye(4),W,H,colors=colors,background=(1,1,1),backend="metal")
    target=torch.full_like(rgb,.72)
    coarse_rgb=torch.nn.functional.avg_pool2d(rgb.permute(2,0,1)[None],3,1,1)[0].permute(1,2,0)
    coarse_target=torch.nn.functional.avg_pool2d(target.permute(2,0,1)[None],3,1,1)[0].permute(1,2,0)
    rgb_l1=(coarse_rgb-coarse_target).abs().mean(); mask_l1=(alpha-.3).abs().mean()
    rgb_anchor=(colors-initial_rgb).square().mean(); opacity_anchor=(opacities-.4).square().mean()
    return .6*rgb_l1+.3*mask_l1+.08*rgb_anchor+.04*opacity_anchor+.0002*opacities.mean()

opacity_logits=torch.logit(torch.full((n,),.4,device=device)).requires_grad_(True)
RGB_logits=torch.logit(initial_rgb).requires_grad_(True); loss=objective(opacity_logits,RGB_logits); loss.backward(); torch.mps.synchronize()
eps=.002; tests=[]
for name,index,analytic in (("opacity_logit[2]",(2,),float(opacity_logits.grad[2])),("RGB_logit[2,1]",(2,1),float(RGB_logits.grad[2,1]))):
    with torch.no_grad():
        op=opacity_logits.detach().clone(); rgb=RGB_logits.detach().clone()
        target=op if name.startswith("opacity") else rgb
        target[index]+=eps; plus=float(objective(op,rgb))
        op=opacity_logits.detach().clone(); rgb=RGB_logits.detach().clone(); target=op if name.startswith("opacity") else rgb
        target[index]-=eps; minus=float(objective(op,rgb))
    finite=(plus-minus)/(2*eps); absolute=abs(analytic-finite); relative=absolute/max(abs(analytic),abs(finite),1e-8)
    tests.append({"parameter":name,"epsilon":eps,"analytic_gradient":analytic,"finite_difference_gradient":finite,
                  "absolute_error":absolute,"relative_error":relative,"tolerance":.05,"passed":relative<.05})
result={"status":"pass" if all(t["passed"] for t in tests) else "fail","seed":71,"splats":n,"image_size":[W,H],
        "objective_version":"fit_loss_terms_v1",
        "objective":"0.6*coarse_RGB_L1 + 0.3*mask_L1 + 0.08*RGB_anchor + 0.04*opacity_anchor + 0.0002*mean_opacity through sigmoid logits",
        "loss":float(loss.detach()),"tests":tests,
        "renderer_revision":"e2405889cf600e8fdeb605c0e48ddbe3ca2fedca"}
parser=argparse.ArgumentParser(); parser.add_argument("--output",type=Path,required=True); args=parser.parse_args(); output=args.output.resolve()
if output.exists(): raise FileExistsError(output)
output.parent.mkdir(parents=True,exist_ok=True)
with output.open("x") as stream: json.dump(result,stream,indent=2); stream.write("\n")
print(json.dumps(result,indent=2))
if result["status"]!="pass": raise SystemExit(1)
