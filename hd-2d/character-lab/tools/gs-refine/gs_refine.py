#!/usr/bin/env python3
"""Fixed-camera opacity-only refinement of a compatible 3DGS PLY on Metal."""
from __future__ import annotations

import argparse, hashlib, json, math, os, subprocess, sys, time
from pathlib import Path
from typing import Any
import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
LOCAL=ROOT/".local/character-master/gs-refine"
SOURCE=LOCAL/"metal-gauss"
os.environ.setdefault("TORCH_EXTENSIONS_DIR",str(LOCAL/"torch_extensions"))
sys.path.insert(0,str(SOURCE))
from metal_gauss import render

SOURCE_REV="e2405889cf600e8fdeb605c0e48ddbe3ca2fedca"
VIEWS=("front","camera_+X","back","camera_-X")
AZIMUTHS=(0.0,90.0,180.0,270.0)
C0=0.28209479177387814
SIZE=256
FOVY=49.1
RADIUS=1.5
FACE_ROI=(96,31,160,86)
HEAD_RECTS=((82,0,174,90),(82,0,174,90),(80,0,176,90),(82,0,176,90))
HAND_RECTS=(((30,76,70,112),(192,76,226,112)),((108,80,150,115),),
            ((30,76,70,112),(192,76,226,112)),((108,80,150,115),))


def sha256(path:Path)->str:
    h=hashlib.sha256()
    with path.open("rb") as f:
        while chunk:=f.read(8*1024*1024): h.update(chunk)
    return h.hexdigest()


def source_receipt()->dict[str,Any]:
    head=subprocess.run(["git","rev-parse","HEAD"],cwd=SOURCE,text=True,check=True,capture_output=True).stdout.strip()
    dirty=subprocess.run(["git","status","--porcelain"],cwd=SOURCE,text=True,check=True,capture_output=True).stdout.strip()
    if head!=SOURCE_REV or dirty: raise RuntimeError(f"renderer source mismatch/dirty: head={head}, dirty={dirty!r}")
    files=("LICENSE","pyproject.toml","metal_gauss/api.py","metal_gauss/metal_backend.py",
           "metal_gauss/torch_ref.py","metal_gauss/csrc/rasterize.mm","metal_gauss/csrc/rasterize.metal")
    return {"url":"https://github.com/nandometzger/metal-gauss","revision":head,"license":"MIT",
            "file_sha256":{name:sha256(SOURCE/name) for name in files}}


def load_splats(path:Path,device:torch.device)->tuple[dict[str,torch.Tensor],np.ndarray]:
    required=("x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3")
    with path.open("rb") as f:
        lines=[]
        while True:
            line=f.readline()
            if not line: raise ValueError("truncated PLY header")
            text=line.decode("ascii").strip(); lines.append(text)
            if text=="end_header": break
        if "format binary_little_endian 1.0" not in lines: raise ValueError("only binary little-endian PLY is supported")
        vertex_line=next((line for line in lines if line.startswith("element vertex ")),None)
        if vertex_line is None: raise ValueError("missing vertex count")
        count=int(vertex_line.split()[-1]); properties=tuple(line.split()[-1] for line in lines if line.startswith("property float "))
        if properties!=required: raise ValueError(f"unsupported PLY schema: {properties}")
        dtype=np.dtype([(name,"<f4") for name in required]); payload=f.read()
    if len(payload)!=count*dtype.itemsize: raise ValueError("PLY payload size mismatch")
    data=np.frombuffer(payload,dtype=dtype,count=count).copy()
    def stack(names): return torch.from_numpy(np.stack([data[n] for n in names],1).copy()).float().to(device)
    means=stack(("x","y","z")); fdc=stack(("f_dc_0","f_dc_1","f_dc_2"))
    log_scales=stack(("scale_0","scale_1","scale_2")); quats=stack(("rot_0","rot_1","rot_2","rot_3"))
    logits=torch.from_numpy(np.asarray(data["opacity"]).copy()).float().to(device)
    tensors={"means":means,"colors":(fdc*C0+.5).clamp(0,1),"scales":torch.exp(log_scales),
             "quats":quats,"initial_logits":logits}
    if not all(torch.isfinite(v).all() for v in tensors.values()): raise ValueError("non-finite PLY values")
    return tensors,data


def load_targets(sheet:Path,device:torch.device)->tuple[list[torch.Tensor],list[torch.Tensor],dict]:
    with Image.open(sheet) as raw:
        image=raw.convert("RGB"); w,h=image.size
        if (w,h)!=(1254,1254): raise ValueError(f"expected 1254-square sheet, got {w}x{h}")
        m=627; boxes=((0,0,m,m),(m,0,w,m),(0,m,m,h),(m,m,w,h))
        crops=[image.crop(box).resize((SIZE,SIZE),Image.Resampling.BILINEAR) for box in boxes]
    targets=[]; masks=[]
    for crop in crops:
        target=torch.from_numpy(np.asarray(crop,dtype=np.float32).copy()/255).to(device)
        targets.append(target); masks.append(((target-1).abs().amax(-1)>.02).float())
    return targets,masks,{"path":str(sheet.relative_to(ROOT)),"sha256":sha256(sheet),"boxes_xyxy":boxes}


def camera(azimuth:float)->tuple[torch.Tensor,torch.Tensor,list[float]]:
    a=math.radians(azimuth); center=torch.tensor([RADIUS*math.sin(a),0.,RADIUS*math.cos(a)])
    forward=center/center.norm(); up0=torch.tensor([0.,1.,0.])
    right=torch.linalg.cross(up0,forward); right/=right.norm(); up=torch.linalg.cross(forward,right)
    c2w=torch.eye(4); c2w[:3,:3]=torch.stack((right,up,forward),1); c2w[:3,3]=center
    gl_to_cv=torch.diag(torch.tensor([1.,-1.,-1.,1.]))
    view=gl_to_cv@torch.linalg.inv(c2w)
    focal=.5*SIZE/math.tan(.5*math.radians(FOVY))
    K=torch.tensor([[focal,0,SIZE/2],[0,focal,SIZE/2],[0,0,1]],dtype=torch.float32)
    return K,view,[round(float(v),8) for v in center]


def render_views(splats:dict[str,torch.Tensor],opacities:torch.Tensor)->tuple[list[torch.Tensor],list[torch.Tensor],list[dict]]:
    rgbs=[]; alphas=[]; infos=[]
    for azimuth in AZIMUTHS:
        K,view,_=camera(azimuth)
        rgb,alpha,info=render(splats["means"],splats["quats"],splats["scales"],opacities,None,
            K,view,SIZE,SIZE,colors=splats["colors"],background=(1.,1.,1.),backend="metal")
        rgbs.append(rgb); alphas.append(alpha); infos.append({"valid":int(info["valid_mask"].sum().item()),"intersections":info["isect_total"]})
    return rgbs,alphas,infos


def bbox(mask:torch.Tensor)->list[int]|None:
    ys,xs=torch.where(mask)
    if not len(xs): return None
    return [int(xs.min()),int(ys.min()),int(xs.max())+1,int(ys.max())+1]


def bbox_iou(a:list[int]|None,b:list[int]|None)->float:
    if a is None or b is None:return 0.
    ix=max(0,min(a[2],b[2])-max(a[0],b[0])); iy=max(0,min(a[3],b[3])-max(a[1],b[1]))
    inter=ix*iy; area=(a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-inter
    return inter/area if area else 0.


def metrics(rgbs,alphas,targets,masks)->list[dict]:
    result=[]
    for i,(rgb,alpha,target,mask) in enumerate(zip(rgbs,alphas,targets,masks)):
        pb=bbox(alpha>.02); tb=bbox(mask.bool())
        item={"view":VIEWS[i],"rgb_l1":float((rgb-target).abs().mean()),
              "mask_l1":float((alpha-mask).abs().mean()),"target_bbox_xyxy":tb,
              "render_bbox_xyxy":pb,"bbox_iou":bbox_iou(pb,tb)}
        if mask.any(): item["foreground_rgb_l1"]=float((rgb-target).abs()[mask.bool()].mean())
        if i==0:
            x0,y0,x1,y1=FACE_ROI; item["front_face_roi_rgb_l1"]=float((rgb[y0:y1,x0:x1]-target[y0:y1,x0:x1]).abs().mean())
        result.append(item)
    return result


def save_image(path:Path,tensor:torch.Tensor)->None:
    array=(tensor.detach().clamp(0,1).cpu().numpy()*255+.5).astype(np.uint8)
    Image.fromarray(array).save(path)


def fresh_dir(path:Path)->Path:
    path=path.resolve()
    if path.exists(): raise FileExistsError(f"refusing existing output directory: {path}")
    path.mkdir(parents=True)
    return path


def base_receipt(ply:Path,sheet:Path)->tuple[dict,list,list,list,dict,np.ndarray,torch.device]:
    if not torch.backends.mps.is_available(): raise RuntimeError("MPS is required")
    device=torch.device("mps"); renderer=source_receipt(); splats,raw=load_splats(ply,device)
    targets,masks,target_info=load_targets(sheet,device)
    receipt={"renderer":renderer,"input_ply":{"path":str(ply.relative_to(ROOT)),"sha256":sha256(ply),"vertices":len(raw)},
             "target":target_info,"camera":[{"view":n,"azimuth_degrees":a,"position_xyz":camera(a)[2]}
                 for n,a in zip(VIEWS,AZIMUTHS)],"fovy_degrees":FOVY,"render_size":[SIZE,SIZE]}
    return receipt,targets,masks,splats,renderer,raw,device


def diagnose(a)->None:
    out=fresh_dir(a.output_dir); ply=a.ply.resolve(); sheet=a.sheet.resolve()
    receipt,targets,masks,splats,_,raw,_=base_receipt(ply,sheet)
    with torch.inference_mode(): rgbs,alphas,infos=render_views(splats,torch.sigmoid(splats["initial_logits"]))
    torch.mps.synchronize()
    for name,rgb,alpha,target in zip(VIEWS,rgbs,alphas,targets):
        save_image(out/f"initial-{name}.png",rgb); save_image(out/f"alpha-{name}.png",alpha[...,None].expand(-1,-1,3)); save_image(out/f"target-{name}.png",target)
    receipt.update({"status":"baseline_only_no_optimization","alignment_review":"required_before_refinement",
                    "per_view":metrics(rgbs,alphas,targets,masks),"render_info":dict(zip(VIEWS,infos)),
                    "representation_limit":"PLY has only view-independent DC RGB; opacity fitting cannot reproduce view-dependent outlines/details."})
    with (out/"diagnosis.json").open("x") as f: json.dump(receipt,f,indent=2); f.write("\n")
    print(json.dumps({"output":str(out),"status":receipt["status"],"per_view":receipt["per_view"]}))


def export_ply(path:Path,raw:np.ndarray,logits:torch.Tensor)->dict:
    activated=torch.sigmoid(logits.detach()).cpu().numpy()
    data=raw.copy(); data["opacity"]=logits.detach().cpu().numpy()
    unchanged=[name for name in (raw.dtype.names or ()) if name!="opacity" and np.array_equal(data[name],raw[name])]
    if len(unchanged)!=len(raw.dtype.names or ())-1: raise RuntimeError("non-opacity PLY field changed")
    path.parent.mkdir(parents=True,exist_ok=True)
    names=raw.dtype.names or (); header=["ply","format binary_little_endian 1.0",f"element vertex {len(data)}"]
    header += [f"property float {name}" for name in names]; header += ["end_header",""]
    with path.open("xb") as f: f.write("\n".join(header).encode("ascii")); f.write(data.tobytes())
    return {"vertices_before":len(raw),"vertices_after":len(data),"pruned":0,"reordered":False,
            "non_opacity_fields_bitwise_unchanged":unchanged,"activated_opacity_below_0_005":int((activated<.005).sum()),
            "activated_opacity_min":float(activated.min()),"sha256":sha256(path),"bytes":path.stat().st_size}


def loss_terms(rgbs,alphas,targets,masks,opac,initial_opac)->tuple[torch.Tensor,dict]:
    rgb_losses=[]; mask_losses=[]
    for index,(image,target,alpha,mask) in enumerate(zip(rgbs,targets,alphas,masks)):
        coarse_image=F.avg_pool2d(image.permute(2,0,1)[None],3,stride=1,padding=1)[0].permute(1,2,0)
        coarse_target=F.avg_pool2d(target.permute(2,0,1)[None],3,stride=1,padding=1)[0].permute(1,2,0)
        rgb_weight=torch.ones((SIZE,SIZE),device=image.device); mask_weight=torch.ones_like(rgb_weight)
        x0,y0,x1,y1=HEAD_RECTS[index]; rgb_weight[y0:y1,x0:x1]=.25
        for x0,y0,x1,y1 in HAND_RECTS[index]:
            rgb_weight[y0:y1,x0:x1]=.1; mask_weight[y0:y1,x0:x1]=.1
        rgb_losses.append(((coarse_image-coarse_target).abs().mean(-1)*rgb_weight).sum()/rgb_weight.sum())
        mask_losses.append(((alpha-mask).abs()*mask_weight).sum()/mask_weight.sum())
    rgb=torch.stack(rgb_losses).mean(); mask=torch.stack(mask_losses).mean()
    anchor=(opac-initial_opac).square().mean(); sparse=opac.mean()
    total=.65*rgb+.35*mask+.02*anchor+.0005*sparse
    return total,{"total":float(total.detach()),"rgb_l1":float(rgb.detach()),"mask_l1":float(mask.detach()),
                  "opacity_anchor":float(anchor.detach()),"mean_opacity":float(sparse.detach())}


def refine(a)->None:
    if not a.input_audit_cleared or not a.alignment_reviewed:
        raise RuntimeError("refinement requires both --input-audit-cleared and --alignment-reviewed")
    if a.steps not in (20,60,120): raise ValueError("bounded steps must be 20, 60, or 120")
    out=fresh_dir(a.output_dir); ply=a.ply.resolve(); sheet=a.sheet.resolve(); started=time.monotonic()
    receipt,targets,masks,splats,_,raw,_=base_receipt(ply,sheet)
    initial_opac=torch.sigmoid(splats["initial_logits"]).detach(); logits=splats["initial_logits"].clone().requires_grad_(True)
    optimizer=torch.optim.Adam([logits],lr=.05,betas=(.9,.999)); history=[]
    with torch.no_grad(): initial_rgb,initial_alpha,_=render_views(splats,initial_opac)
    initial_metrics=metrics(initial_rgb,initial_alpha,targets,masks)
    for step in range(1,a.steps+1):
        optimizer.zero_grad(set_to_none=True); opac=torch.sigmoid(logits)
        rgbs,alphas,_=render_views(splats,opac); loss,parts=loss_terms(rgbs,alphas,targets,masks,opac,initial_opac)
        loss.backward()
        if logits.grad is None or not torch.isfinite(logits.grad).all(): raise RuntimeError(f"non-finite/missing opacity gradient at step {step}")
        grad={"grad_abs_mean":float(logits.grad.abs().mean()),"grad_nonzero":int((logits.grad!=0).sum().item())}
        optimizer.step()
        if step==1 or step%10==0 or step==a.steps: history.append({"step":step,**parts,**grad})
    torch.mps.synchronize()
    with torch.no_grad(): final_rgb,final_alpha,final_info=render_views(splats,torch.sigmoid(logits))
    final_metrics=metrics(final_rgb,final_alpha,targets,masks)
    for name,ir,ia,fr,fa,target in zip(VIEWS,initial_rgb,initial_alpha,final_rgb,final_alpha,targets):
        save_image(out/f"initial-{name}.png",ir); save_image(out/f"initial-alpha-{name}.png",ia[...,None].expand(-1,-1,3))
        save_image(out/f"final-{name}.png",fr); save_image(out/f"final-alpha-{name}.png",fa[...,None].expand(-1,-1,3)); save_image(out/f"target-{name}.png",target)
    heldout={}
    with torch.no_grad():
        for az in (45.,135.,225.,315.):
            K,view,_=camera(az); rgb,alpha,_=render(splats["means"],splats["quats"],splats["scales"],torch.sigmoid(logits),None,
                K,view,SIZE,SIZE,colors=splats["colors"],background=(1.,1.,1.),backend="metal")
            save_image(out/f"final-heldout-{int(az):03d}.png",rgb); heldout[str(int(az))]={"mean_alpha":float(alpha.mean())}
    export=export_ply(out/"refined-opacity.ply",raw,logits)
    receipt.update({"status":"completed_technical_candidate_no_quality_claim","input_audit_cleared_by_operator":True,
        "alignment_reviewed_by_operator":True,"optimized":"opacity_logits_only","immutable":["position","scale","quaternion","rgb"],
        "optimizer":{"name":"Adam","lr":.05,"steps":a.steps},"loss_weights":{"coarse_rgb_l1":.65,"silhouette_mask_l1":.35,"opacity_anchor":.02,"opacity_sparsity":.0005},
        "region_deweighting":{"head_rects_xyxy":HEAD_RECTS,"head_rgb_weight":.25,"hand_rects_xyxy":HAND_RECTS,"hand_rgb_and_mask_weight":.1,"derived_from_target_segmentation":False},
        "history":history,"initial_per_view":initial_metrics,"final_per_view":final_metrics,"final_render_info":dict(zip(VIEWS,final_info)),
        "heldout_no_ground_truth_loss":heldout,"export":export,"elapsed_seconds":time.monotonic()-started,
        "limitations":["uncalibrated generated targets","view-independent RGB","native Metal and Babylon renders may differ","no visual quality claim"]})
    with (out/"receipt.json").open("x") as f: json.dump(receipt,f,indent=2); f.write("\n")
    print(json.dumps({"output":str(out),"export":export,"initial":initial_metrics,"final":final_metrics}))


def parser()->argparse.ArgumentParser:
    p=argparse.ArgumentParser(description=__doc__); sub=p.add_subparsers(dest="command",required=True)
    defaults={"ply":ROOT/"hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-gs-v2.ply",
              "sheet":ROOT/"hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-tpose-views-v2.png"}
    for name,func in (("diagnose",diagnose),("refine",refine)):
        q=sub.add_parser(name); q.add_argument("--ply",type=Path,default=defaults["ply"]); q.add_argument("--sheet",type=Path,default=defaults["sheet"])
        q.add_argument("--output-dir",type=Path,required=True); q.set_defaults(func=func)
        if name=="refine":
            q.add_argument("--steps",type=int,default=20); q.add_argument("--input-audit-cleared",action="store_true"); q.add_argument("--alignment-reviewed",action="store_true")
    return p


if __name__=="__main__":
    args=parser().parse_args(); args.func(args)
