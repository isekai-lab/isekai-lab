#!/usr/bin/env python3
"""Bounded five-reference DC-RGB+opacity refinement on pinned Metal GS."""
from __future__ import annotations

import argparse, hashlib, importlib.util, json, math, os, sys, time
from pathlib import Path
from typing import Any
import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
OLD_TOOL=ROOT/"hd-2d/character-lab/tools/gs-refine/gs_refine.py"
LOCAL=ROOT/".local/character-master/gs-refine"
os.environ.setdefault("TORCH_EXTENSIONS_DIR",str(LOCAL/"torch_extensions"))

_old_flag=sys.dont_write_bytecode; sys.dont_write_bytecode=True
try:
    _spec=importlib.util.spec_from_file_location("validated_gs_refine_helpers",OLD_TOOL)
    if not _spec or not _spec.loader: raise RuntimeError("cannot load validated GS helpers")
    old=importlib.util.module_from_spec(_spec); _spec.loader.exec_module(old)
finally: sys.dont_write_bytecode=_old_flag
from metal_gauss import render

SIZE=256
C0=0.28209479177387814
BASELINE_SHA="26af02350c0185938940de2dc01511e6fbbcfd5a807fac39ecb2b261a069cff7"
SOURCE_SHEET_SHA="cf677773fbe08b428894e79e146a144341b604ba986daa0c2be8a4b433356c37"
EVAL_PROTOCOL_SHA="194e17da9ea4bb92f1dcddf81419ec8dc795465bc9de8c9c27fde1f567a4ee9b"
PLAN=ROOT/"hd-2d/character-lab/work/shared-art/master-003/multiview-fit/fit-plan.json"
PLAN_SHA="807bb225bf9ec28ec7ca47f5748c04a94627f5d240cfd63794bebf3e92062b8b"
FIXED_FIELDS=("x","y","z","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3")
AUTHORIZED_FIELDS=("f_dc_0","f_dc_1","f_dc_2","opacity")


class ManifestError(RuntimeError): pass
class FitStop(RuntimeError): pass


def sha256(path:Path)->str: return old.sha256(path)


def repo_path(value:str)->Path:
    path=(ROOT/value).resolve()
    if not path.is_relative_to(ROOT): raise ManifestError(f"path escapes repository: {value}")
    return path


def camera(record:dict)->dict[str,Any]:
    az=float(record["azimuth_degrees"]); el=float(record["elevation_degrees"]); radius=float(record["radius"])
    if not (-89<el<89) or radius<=0: raise ManifestError(f"invalid camera {record['id']}")
    ar,er=math.radians(az),math.radians(el)
    # Frozen Terra/Babylon convention: positive elevation is world +Y (above).
    center=torch.tensor([radius*math.cos(er)*math.sin(ar),radius*math.sin(er),radius*math.cos(er)*math.cos(ar)],dtype=torch.float32)
    forward=center/center.norm(); world_up=torch.tensor([0.,1.,0.])
    right=torch.linalg.cross(world_up,forward); right=right/right.norm(); up=torch.linalg.cross(forward,right)
    c2w=torch.eye(4); c2w[:3,:3]=torch.stack((right,up,forward),1); c2w[:3,3]=center
    gl_to_cv=torch.diag(torch.tensor([1.,-1.,-1.,1.])); view=gl_to_cv@torch.linalg.inv(c2w)
    fovy=float(record["fovy_degrees"]); focal=.5*SIZE/math.tan(.5*math.radians(fovy))
    K=torch.tensor([[focal,0,SIZE/2],[0,focal,SIZE/2],[0,0,1]],dtype=torch.float32)
    return {"K":K,"view":view,"position":center.tolist(),"c2w":c2w.tolist(),"world_to_cv":view.tolist(),
            "azimuth_radians":ar,"elevation_radians":er,"elevation_convention":"positive_above_world_+Y"}


def _check_rect(rect,where):
    if not isinstance(rect,list) or len(rect)!=4 or not all(isinstance(x,int) for x in rect): raise ManifestError(f"bad rectangle {where}")
    x0,y0,x1,y1=rect
    if not (0<=x0<x1<=SIZE and 0<=y0<y1<=SIZE): raise ManifestError(f"out-of-range rectangle {where}: {rect}")


def validate_manifest(path:Path,allow_placeholder:bool=False)->tuple[dict,list[dict]]:
    manifest=json.loads(path.read_text());
    if manifest.get("version")!=1: raise ManifestError("manifest version must be 1")
    baseline=manifest.get("baseline_ply",{}); ply=repo_path(baseline.get("path",""))
    if baseline.get("sha256")!=BASELINE_SHA or not ply.is_file() or sha256(ply)!=BASELINE_SHA: raise ManifestError("bounded baseline PLY mismatch")
    refs=manifest.get("references");
    if not isinstance(refs,list): raise ManifestError("references must be an array")
    protocol_spec=manifest.get("eval_protocol",{}); protocol_path=repo_path(str(protocol_spec.get("path","")))
    if (protocol_spec.get("sha256")!=EVAL_PROTOCOL_SHA or not protocol_path.is_file()
            or sha256(protocol_path)!=EVAL_PROTOCOL_SHA):
        raise ManifestError("frozen eval protocol missing/hash mismatch")
    protocol=json.loads(protocol_path.read_text())
    if protocol.get("radius")!=2.6 or protocol.get("fovDegrees")!=49.1 or len(protocol.get("poses",[]))!=40: raise ManifestError("eval protocol contract mismatch")
    refs=list(refs)+[{"id":"eval-"+pose["id"],"role":"eval","azimuth_degrees":pose["azimuth"],
                      "elevation_degrees":pose["elevation"],"radius":2.6,"fovy_degrees":49.1,"background_rgb":[1,1,1]}
                     for pose in protocol["poses"]]
    ids=set(); trains=[]; evals=[]
    for index,raw in enumerate(refs):
        if not isinstance(raw,dict): raise ManifestError(f"reference {index} must be object")
        ref=dict(raw); rid=ref.get("id")
        if not rid or rid in ids: raise ManifestError(f"missing/duplicate id: {rid}")
        ids.add(rid); role=ref.get("role")
        if role not in ("train","eval"): raise ManifestError(f"bad role for {rid}")
        for key in ("azimuth_degrees","elevation_degrees","radius","fovy_degrees"):
            if not isinstance(ref.get(key),(int,float)): raise ManifestError(f"missing numeric {key} for {rid}")
        ref["camera"]=camera(ref); ref["background_rgb"]=[float(x) for x in ref.get("background_rgb",[1,1,1])]
        if len(ref["background_rgb"])!=3 or any(x<0 or x>1 for x in ref["background_rgb"]): raise ManifestError(f"bad background {rid}")
        if role=="eval":
            if "image" in ref or "weight" in ref: raise ManifestError(f"eval {rid} must not carry image/weight")
            evals.append(ref); continue
        if not isinstance(ref.get("weight"),(int,float)) or ref["weight"]<=0: raise ManifestError(f"bad train weight {rid}")
        audit=str(ref.get("audit_decision","")).strip().lower()
        cleared=(audit in {"gate_a","gate_b","cleared","approved"}
                 or audit.startswith(("gate_a:","gate_b:","cleared:","approved:")))
        if not allow_placeholder and not cleared:
            raise ManifestError(f"train reference audit not cleared: {rid}")
        image=ref.get("image")
        if not isinstance(image,dict): raise ManifestError(f"missing image for {rid}")
        ipath=repo_path(str(image.get("path","")))
        if not ipath.is_file(): raise ManifestError(f"missing image for {rid}: {ipath}")
        observed=sha256(ipath)
        if observed!=image.get("sha256"): raise ManifestError(f"image SHA mismatch for {rid}")
        with Image.open(ipath) as opened: actual=opened.size
        expected=(image.get("width"),image.get("height"))
        if actual!=expected: raise ManifestError(f"image dimensions {actual}!={expected} for {rid}")
        crop=image.get("crop_xyxy")
        if crop is not None:
            if len(crop)!=4 or not all(isinstance(x,int) for x in crop): raise ManifestError(f"bad crop for {rid}")
            x0,y0,x1,y1=crop
            if not (0<=x0<x1<=actual[0] and 0<=y0<y1<=actual[1]): raise ManifestError(f"crop outside image for {rid}")
            effective_size=(x1-x0,y1-y0)
        else:
            effective_size=actual
        if effective_size[0]!=effective_size[1]:
            raise ManifestError(f"reference must be square after crop for fixed square-pixel intrinsics: {rid}")
        for channel,items in ref.get("roi_deweights",{}).items():
            if channel not in ("rgb","mask") or not isinstance(items,list): raise ManifestError(f"bad ROI channel {rid}")
            for j,item in enumerate(items):
                _check_rect(item.get("xyxy"),f"{rid}/{channel}/{j}")
                if not isinstance(item.get("weight"),(int,float)) or not 0<=item["weight"]<=1: raise ManifestError(f"bad ROI weight {rid}")
        ref["image_path"]=ipath; ref["image_sha256"]=observed; trains.append(ref)
    if len(trains)!=5: raise ManifestError(f"bounded case requires exactly five train references, got {len(trains)}")
    if len(evals)!=40: raise ManifestError(f"frozen sphere requires 40 eval poses, got {len(evals)}")
    source=[r for r in trains if abs(r["radius"]-1.5)<1e-6 and abs(r["elevation_degrees"])<1e-6]
    if sorted(round(r["azimuth_degrees"])%360 for r in source)!=[0,90,180,270]: raise ManifestError("missing exact four source cameras")
    exact={
      0:{"crop":[0,0,627,627],"rgb":[([82,0,174,90],.25),([30,76,70,112],.1),([192,76,226,112],.1)],"mask":[([30,76,70,112],.1),([192,76,226,112],.1)]},
      90:{"crop":[627,0,1254,627],"rgb":[([82,0,174,90],.25),([108,80,150,115],.1)],"mask":[([108,80,150,115],.1)]},
      180:{"crop":[0,627,627,1254],"rgb":[([80,0,176,90],.25),([30,76,70,112],.1),([192,76,226,112],.1)],"mask":[([30,76,70,112],.1),([192,76,226,112],.1)]},
      270:{"crop":[627,627,1254,1254],"rgb":[([82,0,176,90],.25),([108,80,150,115],.1)],"mask":[([108,80,150,115],.1)]}}
    for r in source:
        if (abs(float(r["weight"])-1)>1e-9 or r["image_sha256"]!=SOURCE_SHEET_SHA
                or abs(float(r["fovy_degrees"])-49.1)>1e-6):
            raise ManifestError(f"source weight/image/FOV mismatch {r['id']}")
        az=round(r["azimuth_degrees"])%360; want=exact[az]
        if r["image"].get("crop_xyxy")!=want["crop"]: raise ManifestError(f"source crop mismatch {r['id']}")
        for channel in ("rgb","mask"):
            got=[(item["xyxy"],float(item["weight"])) for item in r.get("roi_deweights",{}).get(channel,[])]
            if got!=want[channel]: raise ManifestError(f"source Gate-B ROI mismatch {r['id']}/{channel}")
    added=[r for r in trains if r not in source]
    if len(added)!=1: raise ManifestError("require exactly one added train reference")
    ar=added[0]
    if not (abs(ar["azimuth_degrees"])<1e-6 and abs(ar["elevation_degrees"]+30)<1e-6 and abs(ar["radius"]-2.6)<1e-6 and abs(ar["fovy_degrees"]-49.1)<1e-6 and abs(ar["weight"]-.35)<1e-9):
        raise ManifestError("added reference camera/weight must be az0 el-30 R2.6 FOV49.1 weight0.35")
    if ar["image_sha256"]==SOURCE_SHEET_SHA or ar["image"].get("crop_xyxy") is not None:
        raise ManifestError("added reference must be a distinct uncropped audited square image")
    return {"manifest":manifest,"manifest_path":str(path.relative_to(ROOT)),"manifest_sha256":sha256(path),
            "baseline_path":ply,"baseline_sha256":BASELINE_SHA},trains+evals


def load_target(ref:dict,device:torch.device)->tuple[torch.Tensor,torch.Tensor]:
    with Image.open(ref["image_path"]) as raw:
        rgba=raw.convert("RGBA"); bg=tuple(int(round(x*255)) for x in ref["background_rgb"])+(255,)
        image=Image.alpha_composite(Image.new("RGBA",rgba.size,bg),rgba).convert("RGB")
        crop=ref["image"].get("crop_xyxy")
        if crop is not None: image=image.crop(tuple(crop))
        image=image.resize((SIZE,SIZE),Image.Resampling.BILINEAR)
    target=torch.from_numpy(np.asarray(image,dtype=np.float32).copy()/255).to(device)
    background=torch.tensor(ref["background_rgb"],device=device)
    mask=((target-background).abs().amax(-1)>.02).float()
    return target,mask


def render_ref(splats,opacities,colors,ref):
    c=ref["camera"]
    return render(splats["means"],splats["quats"],splats["scales"],opacities,None,c["K"],c["view"],SIZE,SIZE,
                  colors=colors,background=tuple(ref["background_rgb"]),backend="metal")


def weight_maps(ref:dict,device)->tuple[torch.Tensor,torch.Tensor]:
    rgb=torch.ones((SIZE,SIZE),device=device); mask=torch.ones_like(rgb)
    for channel,tensor in (("rgb",rgb),("mask",mask)):
        for item in ref.get("roi_deweights",{}).get(channel,[]):
            x0,y0,x1,y1=item["xyxy"]; tensor[y0:y1,x0:x1]=float(item["weight"])
    return rgb,mask


def per_ref_terms(rgb,alpha,target,mask,ref)->dict[str,torch.Tensor]:
    coarse_rgb=F.avg_pool2d(rgb.permute(2,0,1)[None],3,1,1)[0].permute(1,2,0)
    coarse_target=F.avg_pool2d(target.permute(2,0,1)[None],3,1,1)[0].permute(1,2,0)
    rw,mw=weight_maps(ref,rgb.device)
    rgb_l1=((coarse_rgb-coarse_target).abs().mean(-1)*rw).sum()/rw.sum()
    mask_l1=((alpha-mask).abs()*mw).sum()/mw.sum()
    return {"coarse_rgb_l1":rgb_l1,"mask_l1":mask_l1,"guard_composite":.6*rgb_l1+.3*mask_l1}


def fresh_dir(path:Path)->Path:
    path=path.resolve()
    if path.exists(): raise FileExistsError(f"refusing existing output directory: {path}")
    path.mkdir(parents=True); return path


def preflight_data(manifest_path:Path)->tuple[dict,list[dict],dict,np.ndarray]:
    source=old.source_receipt(); info,refs=validate_manifest(manifest_path.resolve())
    splats,raw=old.load_splats(info["baseline_path"],torch.device("cpu"))
    if len(raw)!=34854: raise ManifestError(f"expected 34854 baseline rows, got {len(raw)}")
    if not PLAN.is_file() or sha256(PLAN)!=PLAN_SHA: raise RuntimeError("frozen fit plan missing/hash mismatch")
    result={"status":"ok","source":source,"manifest_path":info["manifest_path"],"manifest_sha256":info["manifest_sha256"],
            "fit_plan_path":str(PLAN.relative_to(ROOT)),"fit_plan_sha256":sha256(PLAN),"baseline_sha256":info["baseline_sha256"],
            "baseline_path":str(info["baseline_path"].relative_to(ROOT)),
            "rows":len(raw),"train_ids":[r["id"] for r in refs if r["role"]=="train"],"eval_ids":[r["id"] for r in refs if r["role"]=="eval"],
            "cameras":{r["id"]:{k:r["camera"][k] for k in ("position","azimuth_radians","elevation_radians","elevation_convention","c2w","world_to_cv")} for r in refs}}
    return result,refs,splats,raw


def command_preflight(args)->None:
    result,_,_,_=preflight_data(args.manifest)
    print(json.dumps(result,indent=2))


def prepare_on_mps(manifest:Path):
    if not torch.backends.mps.is_available(): raise RuntimeError("MPS unavailable")
    pre,refs,_,raw=preflight_data(manifest); device=torch.device("mps")
    splats,_=old.load_splats(repo_path(pre["baseline_path"]),device)
    train=[r for r in refs if r["role"]=="train"]; evals=[r for r in refs if r["role"]=="eval"]
    for ref in train: ref["target"],ref["target_mask"]=load_target(ref,device)
    return pre,train,evals,splats,raw,device


def render_all(splats,opacities,colors,refs):
    result={}
    for ref in refs:
        rgb,alpha,render_info=render_ref(splats,opacities,colors,ref)
        result[ref["id"]]=(rgb,alpha,render_info)
    return result


def metric_values(rendered:dict,train:list[dict])->dict[str,dict[str,float]]:
    values={}
    for ref in train:
        rgb,alpha,_=rendered[ref["id"]]; terms=per_ref_terms(rgb,alpha,ref["target"],ref["target_mask"],ref)
        values[ref["id"]]={key:float(value.detach()) for key,value in terms.items()}
    return values


def loss_value(rendered,train,colors,initial_colors,opacities,initial_opacities):
    total_weight=sum(float(r["weight"]) for r in train); rgb=0.; mask=0.; per={}
    for ref in train:
        image,alpha,_=rendered[ref["id"]]; terms=per_ref_terms(image,alpha,ref["target"],ref["target_mask"],ref)
        w=float(ref["weight"]); rgb=rgb+w*terms["coarse_rgb_l1"]; mask=mask+w*terms["mask_l1"]
        per[ref["id"]]=terms
    rgb=rgb/total_weight; mask=mask/total_weight
    color_anchor=(colors-initial_colors).square().mean(); opacity_anchor=(opacities-initial_opacities).square().mean(); sparse=opacities.mean()
    total=.6*rgb+.3*mask+.08*color_anchor+.04*opacity_anchor+.0002*sparse
    parts={"total":total,"coarse_rgb_l1":rgb,"mask_l1":mask,"RGB_anchor":color_anchor,"opacity_anchor":opacity_anchor,"mean_opacity":sparse}
    return total,parts,per


def export_candidate(path:Path,raw:np.ndarray,opacity_logits:torch.Tensor,colors:torch.Tensor)->dict:
    data=raw.copy(); logits=opacity_logits.detach().float().cpu().numpy(); rgb=colors.detach().float().cpu().numpy()
    data["opacity"]=logits
    for index,name in enumerate(("f_dc_0","f_dc_1","f_dc_2")): data[name]=(rgb[:,index]-.5)/C0
    unchanged=[name for name in FIXED_FIELDS if np.array_equal(data[name],raw[name])]
    if len(data)!=len(raw) or unchanged!=list(FIXED_FIELDS): raise RuntimeError("fixed PLY fields/order changed")
    names=raw.dtype.names or (); header=["ply","format binary_little_endian 1.0",f"element vertex {len(data)}"]
    header += [f"property float {name}" for name in names]; header += ["end_header",""]
    with path.open("xb") as stream: stream.write("\n".join(header).encode("ascii")); stream.write(data.tobytes())
    _,roundtrip=old.load_splats(path,torch.device("cpu"))
    if len(roundtrip)!=len(raw) or any(not np.array_equal(roundtrip[name],raw[name]) for name in FIXED_FIELDS): raise RuntimeError("written PLY fixed-field audit failed")
    changed={name:int(np.count_nonzero(roundtrip[name]!=raw[name])) for name in AUTHORIZED_FIELDS}
    return {"path":path.name,"sha256":sha256(path),"bytes":path.stat().st_size,"rows":len(data),"fixed_fields_bitwise":unchanged,
            "authorized_changed_counts":changed,"pruned":0,"reordered":False}


def save_render_set(directory:Path,rendered:dict,refs:list[dict],initial_eval:dict|None=None)->dict:
    directory.mkdir(parents=True,exist_ok=False); receipt={}
    for ref in refs:
        rgb,alpha,info=rendered[ref["id"]]
        old.save_image(directory/f"{ref['id']}.png",rgb)
        item={"mean_alpha":float(alpha.mean()),"valid":int(info["valid_mask"].sum().item()),"intersections":info["isect_total"]}
        if initial_eval is not None and ref["id"] in initial_eval:
            brgb,balpha,_=initial_eval[ref["id"]]; item.update({"rgb_l1_from_initial":float((rgb-brgb).abs().mean()),"alpha_l1_from_initial":float((alpha-balpha).abs().mean())})
        receipt[ref["id"]]=item
    return receipt


def save_checkpoint(run_dir:Path,label:str,step:int,splats,raw,opacity_logits,color_logits,train,evals,pre,curve,initial_eval)->dict:
    directory=run_dir/label
    if directory.exists(): raise FileExistsError(directory)
    directory.mkdir(); colors=torch.sigmoid(color_logits); opacities=torch.sigmoid(opacity_logits)
    with torch.no_grad(): train_rendered=render_all(splats,opacities,colors,train); eval_rendered=render_all(splats,opacities,colors,evals)
    candidate=export_candidate(directory/"candidate.ply",raw,opacity_logits,colors)
    train_render_receipt=save_render_set(directory/"train-renders",train_rendered,train)
    eval_render_receipt=save_render_set(directory/"eval-renders",eval_rendered,evals,initial_eval)
    metrics=metric_values(train_rendered,train)
    receipt={"status":"checkpoint","step":step,"label":label,"manifest_sha256":pre["manifest_sha256"],"fit_plan_sha256":pre["fit_plan_sha256"],
             "candidate":candidate,"train_metrics":metrics,"train_renders":train_render_receipt,"eval_render_only_no_loss":eval_render_receipt,
             "curve_through_step":[item for item in curve if item["step"]<=step],"quality_adopted":False}
    with (directory/"receipt.json").open("x") as stream: json.dump(receipt,stream,indent=2); stream.write("\n")
    return receipt


def command_diagnose(args)->None:
    out=fresh_dir(args.output_dir); started=time.monotonic()
    try:
        pre,train,evals,splats,raw,_=prepare_on_mps(args.manifest.resolve())
        opacities=torch.sigmoid(splats["initial_logits"]); colors=splats["colors"]
        with torch.inference_mode(): train_rendered=render_all(splats,opacities,colors,train); eval_rendered=render_all(splats,opacities,colors,evals)
        torch.mps.synchronize()
        train_receipt=save_render_set(out/"train-renders",train_rendered,train)
        eval_receipt=save_render_set(out/"eval-renders",eval_rendered,evals)
        target_dir=out/"targets"; target_dir.mkdir()
        for ref in train: old.save_image(target_dir/f"{ref['id']}.png",ref["target"])
        receipt={**pre,"status":"diagnosis_complete_no_fit","rows":len(raw),"train_metrics":metric_values(train_rendered,train),
                 "train_renders":train_receipt,"eval_render_only_no_loss":eval_receipt,"elapsed_seconds":time.monotonic()-started}
        with (out/"diagnosis.json").open("x") as stream: json.dump(receipt,stream,indent=2); stream.write("\n")
        print(json.dumps({"status":receipt["status"],"output":str(out),"train_metrics":receipt["train_metrics"]}))
    except Exception as error:
        with (out/"failure.json").open("x") as stream: json.dump({"status":"failed","error":repr(error)},stream,indent=2); stream.write("\n")
        raise


def checked_gradient_receipt(path:Path)->dict:
    path=path.resolve()
    if not path.is_file(): raise RuntimeError("gradient validation receipt missing")
    data=json.loads(path.read_text())
    if data.get("status")!="pass": raise RuntimeError("gradient validation did not pass")
    names={test.get("parameter") for test in data.get("tests",[])}
    if names!={"opacity_logit[2]","RGB_logit[2,1]"}: raise RuntimeError(f"gradient validation parameters mismatch: {names}")
    if data.get("objective_version")!="fit_loss_terms_v1": raise RuntimeError("gradient validation did not use fit loss terms")
    if data.get("renderer_revision")!=old.SOURCE_REV: raise RuntimeError("gradient validation renderer revision mismatch")
    if any(test.get("tolerance")!=.05 or not test.get("passed") for test in data["tests"]):
        raise RuntimeError("gradient validation tolerance/result mismatch")
    return {"path":str(path.relative_to(ROOT)),"sha256":sha256(path),"result":data}


def command_fit(args)->None:
    out=fresh_dir(args.output_dir); started=time.monotonic(); top={"status":"started","quality_adopted":False}; last_step=0
    try:
        if not args.input_audits_cleared or not args.baseline_reviewed: raise RuntimeError("fit requires --input-audits-cleared and --baseline-reviewed")
        gradient=checked_gradient_receipt(args.gradient_validation)
        pre,train,evals,splats,raw,_=prepare_on_mps(args.manifest.resolve()); top.update(pre); top["gradient_validation"]=gradient
        baseline_colors=splats["colors"].detach()
        initial_colors=baseline_colors.clamp(1e-4,1-1e-4)
        initial_opacities=torch.sigmoid(splats["initial_logits"]).detach()
        with torch.inference_mode():
            initial_train=render_all(splats,initial_opacities,baseline_colors,train)
            initial_eval=render_all(splats,initial_opacities,baseline_colors,evals)
        initial_metrics=metric_values(initial_train,train); top["initial_train_metrics"]=initial_metrics
        initial_dir=out/"initial"; initial_dir.mkdir()
        top["initial_train_renders"]=save_render_set(initial_dir/"train-renders",initial_train,train)
        top["initial_eval_render_only_no_loss"]=save_render_set(initial_dir/"eval-renders",initial_eval,evals)
        target_dir=initial_dir/"targets"; target_dir.mkdir()
        for ref in train: old.save_image(target_dir/f"{ref['id']}.png",ref["target"])
        color_logits=torch.logit(initial_colors).clone().requires_grad_(True)
        opacity_logits=splats["initial_logits"].clone().requires_grad_(True)
        optimizer=torch.optim.Adam([{"params":[opacity_logits],"lr":.01},{"params":[color_logits],"lr":.005}],betas=(.9,.999))
        curve=[]; checkpoints=[]; source_ids={r["id"] for r in train if abs(r["radius"]-1.5)<1e-6}
        safe_opacity_logits=opacity_logits.detach().clone(); safe_color_logits=color_logits.detach().clone(); last_good_step=0

        def guarded_stop(reason:str,failing_step:int,state_step:int,opacity_state:torch.Tensor,color_state:torch.Tensor)->None:
            label=f"checkpoint-stopped-at-{failing_step:03d}-state-{state_step:03d}"
            checkpoint=save_checkpoint(out,label,state_step,splats,raw,opacity_state,color_state,train,evals,pre,curve,initial_eval)
            checkpoints.append(checkpoint)
            top["guard_checkpoint"]={"failing_step":failing_step,"state_step":state_step,"label":label,"candidate":checkpoint["candidate"]}
            top["last_finite_state_step"]=state_step
            raise FitStop(reason)

        for step in range(1,61):
            last_step=step; optimizer.zero_grad(set_to_none=True)
            colors=torch.sigmoid(color_logits); opacities=torch.sigmoid(opacity_logits)
            rendered=render_all(splats,opacities,colors,train)
            loss,_,_=loss_value(rendered,train,colors,initial_colors,opacities,initial_opacities)
            if not torch.isfinite(loss):
                guarded_stop(f"non-finite loss at step {step}",step,last_good_step,safe_opacity_logits,safe_color_logits)
            # The parameters entering this step have now produced a finite full loss.
            safe_opacity_logits=opacity_logits.detach().clone(); safe_color_logits=color_logits.detach().clone(); last_good_step=step-1
            loss.backward()
            for name,param in (("opacity_logits",opacity_logits),("RGB_logits",color_logits)):
                if param.grad is None or not torch.isfinite(param.grad).all():
                    guarded_stop(f"non-finite/missing {name} gradient at step {step}",step,last_good_step,safe_opacity_logits,safe_color_logits)
            optimizer.step()
            if not torch.isfinite(opacity_logits).all() or not torch.isfinite(color_logits).all():
                guarded_stop(f"non-finite optimizer state at step {step}",step,last_good_step,safe_opacity_logits,safe_color_logits)
            if step==1 or step%10==0:
                with torch.no_grad():
                    colors_now=torch.sigmoid(color_logits); opac_now=torch.sigmoid(opacity_logits)
                    current_rendered=render_all(splats,opac_now,colors_now,train)
                    current_loss,parts,_=loss_value(current_rendered,train,colors_now,initial_colors,opac_now,initial_opacities)
                    current_metrics=metric_values(current_rendered,train)
                if not torch.isfinite(current_loss):
                    guarded_stop(f"non-finite post-update loss at step {step}",step,last_good_step,safe_opacity_logits,safe_color_logits)
                safe_opacity_logits=opacity_logits.detach().clone(); safe_color_logits=color_logits.detach().clone(); last_good_step=step
                item={"step":step,**{key:float(value) for key,value in parts.items()},"per_reference":current_metrics,
                      "opacity_grad_abs_mean":float(opacity_logits.grad.abs().mean()),"RGB_grad_abs_mean":float(color_logits.grad.abs().mean())}
                curve.append(item)
                regressed=[rid for rid in source_ids if current_metrics[rid]["guard_composite"]>initial_metrics[rid]["guard_composite"]*1.05]
                if regressed:
                    guarded_stop(f"original-reference >5% regression at step {step}: {regressed}",step,step,opacity_logits,color_logits)
            if step in (20,40,60):
                checkpoints.append(save_checkpoint(out,f"checkpoint-{step:03d}",step,splats,raw,opacity_logits,color_logits,train,evals,pre,curve,initial_eval))
        top.update({"status":"completed_60_steps_pending_independent_review","steps_completed":60,"curve":curve,
                    "checkpoints":[{"step":x["step"],"label":x["label"],"candidate":x["candidate"]} for x in checkpoints]})
    except Exception as error:
        finite_step=top.get("last_finite_state_step",last_good_step if "last_good_step" in locals() else 0)
        top.update({"status":"stopped_or_failed","steps_attempted":last_step,"steps_completed":finite_step,"error":repr(error)})
        if "curve" in locals(): top["curve"]=curve
        if "checkpoints" in locals():
            top["checkpoints"]=[{"step":x["step"],"label":x["label"],"candidate":x["candidate"]} for x in checkpoints]
        if isinstance(error,FitStop):
            top["stop_was_guarded"]=True
        else:
            top["stop_was_guarded"]=False
    finally:
        top["elapsed_seconds"]=time.monotonic()-started
        with (out/"run-receipt.json").open("x") as stream: json.dump(top,stream,indent=2); stream.write("\n")
    if top["status"]=="stopped_or_failed": raise RuntimeError(top["error"])
    print(json.dumps({"status":top["status"],"output":str(out),"steps":top["steps_completed"],"checkpoints":top["checkpoints"]}))


def parser()->argparse.ArgumentParser:
    p=argparse.ArgumentParser(description=__doc__); sub=p.add_subparsers(dest="command",required=True)
    pre=sub.add_parser("preflight"); pre.add_argument("--manifest",type=Path,required=True); pre.set_defaults(func=command_preflight)
    diagnose=sub.add_parser("diagnose"); diagnose.add_argument("--manifest",type=Path,required=True); diagnose.add_argument("--output-dir",type=Path,required=True); diagnose.set_defaults(func=command_diagnose)
    fit=sub.add_parser("fit"); fit.add_argument("--manifest",type=Path,required=True); fit.add_argument("--output-dir",type=Path,required=True)
    fit.add_argument("--gradient-validation",type=Path,required=True); fit.add_argument("--input-audits-cleared",action="store_true"); fit.add_argument("--baseline-reviewed",action="store_true"); fit.set_defaults(func=command_fit)
    return p


if __name__=="__main__":
    arguments=parser().parse_args(); arguments.func(arguments)
