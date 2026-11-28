#!/usr/bin/env python3
"""Fit a bounded structured hair-lighting comparison.

The paint control outside the frozen semantic hair gate is byte-preserved.
Inside it, a degree-2 real-SH correction on proxy ellipsoid normals is fitted
once to four native R4 cardinal references.  A single positive anisotropic
highlight band is then fitted on fixed SH output.  Teachers are metrics only.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont


ANGLES = ("000", "022p5", "045", "067p5", "090", "112p5", "135", "157p5",
          "180", "202p5", "225", "247p5", "270", "292p5", "315", "337p5")
CARDINAL = ("000", "090", "180", "270")
PICKS = ("000", "090", "180", "270", "045", "135", "225", "315")
INK = np.array([.24, .115, .075], np.float32)
LINE_OPACITY = .85
SH_BOUND = .30


def root_from(here: Path) -> Path:
    for parent in (here, *here.parents):
        if (parent / "package.json").is_file() and (parent / "hd-2d").is_dir():
            return parent
    raise RuntimeError(f"repository root not found from {here}")


ROOT = root_from(Path(__file__).resolve())
BASIS = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/basis-001"
R4 = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/r4-learned8-500-001/evaluation-001"
TEACHERS = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/teacher"
PRIOR = ROOT / "hd-2d/character-lab/work/material-nn-shader/two-pass-001/candidate-001/views"
LINES = ROOT / "hd-2d/character-lab/work/material-nn-shader/two-pass-001/line-review-001"


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def load(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"), np.float32) / 255.0


def save(array: np.ndarray, path: Path) -> None:
    if array.ndim == 2:
        array = np.repeat(array[..., None], 3, axis=2)
    Image.fromarray(np.clip(array * 255 + .5, 0, 255).astype(np.uint8), "RGB").save(path)


def sh_basis(normal: torch.Tensor) -> torch.Tensor:
    x, y, z = normal.unbind(-1)
    return torch.stack((torch.ones_like(x), y, z, x, x*y, y*z,
                        3*z*z-1, x*z, x*x-y*y), -1)


def sh_correction(normal: torch.Tensor, coefficients: torch.Tensor) -> torch.Tensor:
    return SH_BOUND * torch.tanh(sh_basis(normal) @ coefficients / SH_BOUND)


def camera_view(tag: str, points: np.ndarray, metadata: dict) -> np.ndarray:
    row = next(x for x in metadata["rows"] if x["frame_id"] == tag)
    camera = np.asarray(row["camera"]["position_xyz"], np.float32)
    view = camera - points
    return view / np.maximum(np.linalg.norm(view, axis=-1, keepdims=True), 1e-6)


def band_value(tangent: torch.Tensor, view: torch.Tensor, light_raw: torch.Tensor,
               rough_raw: torch.Tensor, center_raw: torch.Tensor) -> torch.Tensor:
    light = light_raw / light_raw.norm().clamp_min(1e-6)
    half = light + view
    half = half / half.norm(dim=-1, keepdim=True).clamp_min(1e-6)
    dot = (tangent * half).sum(-1)
    rough = .04 + .46 * torch.sigmoid(rough_raw)
    center = .85 * torch.tanh(center_raw)
    return torch.exp(-.5 * ((dot - center) / rough).square())


def grouped_l1(pred: torch.Tensor, target: torch.Tensor, group: torch.Tensor) -> torch.Tensor:
    # group encodes four views x three real target-residual quantile regions.
    values = []
    for key in torch.unique(group):
        m = group == key
        values.append((pred[m] - target[m]).abs().mean())
    return torch.stack(values).mean()


def make_groups(target: np.ndarray, prior: np.ndarray, tags: np.ndarray) -> tuple[np.ndarray, dict]:
    lum = np.array([.2126, .7152, .0722], np.float32)
    signed = (target - prior) @ lum
    groups = np.empty(len(target), np.int64); receipt = {}
    for view_index, tag in enumerate(CARDINAL):
        m = tags == view_index; q1, q2 = np.quantile(signed[m], [1/3, 2/3])
        local = np.where(signed[m] <= q1, 0, np.where(signed[m] >= q2, 2, 1))
        groups[m] = view_index * 3 + local
        receipt[tag] = {"dark_max_signed_luminance_residual": float(q1),
                        "bright_min_signed_luminance_residual": float(q2),
                        "counts_dark_mid_bright": [int((local == i).sum()) for i in range(3)]}
    return groups, receipt


def blend_line(paint: np.ndarray, mask: np.ndarray) -> np.ndarray:
    out = paint.copy(); out[mask] = out[mask] * (1-LINE_OPACITY) + INK * LINE_OPACITY
    return out


def metric(pred: np.ndarray, target: np.ndarray, mask: np.ndarray,
           roi: dict[str, np.ndarray]) -> dict:
    result = {"hair_l1": float(np.abs(pred[mask] - target[mask]).mean())}
    for name, region in roi.items():
        result[f"{name}_l1"] = float(np.abs(pred[region] - target[region]).mean())
        result[f"{name}_pixels"] = int(region.sum())
    return result


def contact(out: Path, kind: str) -> None:
    font = ImageFont.load_default(); sheet = Image.new("RGB", (1024, 548), "white")
    draw = ImageDraw.Draw(sheet)
    for i, tag in enumerate(PICKS):
        image = Image.open(out / "views" / f"{kind}-{tag}.png").convert("RGB")
        x, y = (i % 4) * 256, (i // 4) * 274; sheet.paste(image, (x, y))
        state = "train" if tag in CARDINAL else "untrained"
        draw.text((x+3, y+258), f"{tag.replace('p5','.5')} {state}", fill=(20,20,20), font=font)
    sheet.save(out / f"contact-{kind}-8.png")


def crop_contact(out: Path, tag: str = "000") -> None:
    box = (72, 12, 184, 116); scale = 3
    kinds = ("raw", "prior", "r4", "teacher", "sh", "band", "diffuse-component", "highlight-component")
    sheet = Image.new("RGB", ((box[2]-box[0])*scale*4, (box[3]-box[1])*scale*2), "white")
    for i, kind in enumerate(kinds):
        source = (out / "views" / f"{kind}-{tag}.png") if kind != "teacher" else (TEACHERS / f"teacher-{tag}.png")
        image = Image.open(source).convert("RGB").crop(box).resize(((box[2]-box[0])*scale, (box[3]-box[1])*scale), Image.Resampling.NEAREST)
        sheet.paste(image, ((i % 4)*image.width, (i // 4)*image.height))
    sheet.save(out / "closeup-front-hair.png")


def fit_sh(normal: torch.Tensor, alpha: torch.Tensor, prior: torch.Tensor,
           target: torch.Tensor, group: torch.Tensor, out: Path) -> tuple[torch.Tensor, list]:
    coefficients = torch.zeros((9, 3), requires_grad=True)
    opt = torch.optim.Adam([coefficients], lr=.025); trace=[]; start=time.monotonic()
    for step in range(1, 801):
        correction = sh_correction(normal, coefficients)
        pred = (prior + alpha[:, None] * correction).clamp(0, 1)
        loss = grouped_l1(pred, target, group) + .003 * coefficients.square().mean()
        opt.zero_grad(); loss.backward(); opt.step()
        if step % 100 == 0:
            row={"step":step,"loss":float(loss.detach()),"elapsed":time.monotonic()-start}; trace.append(row)
            (out/"checkpoints"/f"sh-{step:04d}.json").write_text(json.dumps({"trace":row,"coefficients":coefficients.detach().tolist()},indent=2)+"\n")
            print(json.dumps({"stage":"sh",**row}),flush=True)
        if time.monotonic()-start > 60: break
    return coefficients.detach(), trace


def fit_band(normal: torch.Tensor, tangent: torch.Tensor, view: torch.Tensor,
             alpha: torch.Tensor, prior: torch.Tensor, target: torch.Tensor,
             group: torch.Tensor, coefficients: torch.Tensor, out: Path) -> tuple[dict, list]:
    # Exactly one bounded band optimization. SH is frozen.
    light=torch.tensor([-.4,.7,.6],requires_grad=True); rough=torch.tensor(-.4,requires_grad=True)
    center=torch.tensor(0.,requires_grad=True); strength_raw=torch.full((3,),-2.,requires_grad=True)
    opt=torch.optim.Adam([light,rough,center,strength_raw],lr=.02); trace=[]; start=time.monotonic()
    diffuse=sh_correction(normal,coefficients)
    for step in range(1, 601):
        band=band_value(tangent,view,light,rough,center)
        strength=.22*torch.sigmoid(strength_raw)
        pred=(prior+alpha[:,None]*(diffuse+band[:,None]*strength)).clamp(0,1)
        loss=grouped_l1(pred,target,group)+.01*strength.square().mean()
        opt.zero_grad();loss.backward();opt.step()
        if step%100==0:
            row={"step":step,"loss":float(loss.detach()),"elapsed":time.monotonic()-start};trace.append(row)
            state={"trace":row,"light_raw":light.detach().tolist(),"rough_raw":float(rough.detach()),"center_raw":float(center.detach()),"strength_raw":strength_raw.detach().tolist()}
            (out/"checkpoints"/f"band-{step:04d}.json").write_text(json.dumps(state,indent=2)+"\n")
            print(json.dumps({"stage":"band",**row}),flush=True)
        if time.monotonic()-start>60:break
    with torch.no_grad():
        direction=(light/light.norm()).tolist(); width=float(.04+.46*torch.sigmoid(rough)); position=float(.85*torch.tanh(center)); strength=(.22*torch.sigmoid(strength_raw)).tolist()
    return {"light_direction_proxy":direction,"roughness_band_width":width,"band_center_tangent_dot_half":position,"strength_rgb":strength,
            "raw": {"light":light.detach().tolist(),"rough":float(rough.detach()),"center":float(center.detach()),"strength":strength_raw.detach().tolist()}},trace


def main() -> None:
    parser=argparse.ArgumentParser();parser.add_argument("--preflight",type=Path,required=True);parser.add_argument("--output",type=Path,required=True);args=parser.parse_args()
    torch.set_num_threads(1);torch.manual_seed(2402);np.random.seed(2402)
    preflight=args.preflight.resolve();out=args.output.resolve()
    if out.exists():raise RuntimeError(f"refuse to overwrite {out}")
    (out/"source").mkdir(parents=True);(out/"views").mkdir();(out/"checkpoints").mkdir()
    shutil.copy2(Path(__file__),out/"source"/"train.py")
    command={"argv":sys.argv,"cwd":str(Path.cwd().resolve().relative_to(ROOT)),"source_sha256":sha(out/"source"/"train.py")}
    (out/"command.json").write_text(json.dumps(command,indent=2)+"\n")
    metadata=json.loads((BASIS/"metadata.json").read_text()); normals=[];tangents=[];views=[];alphas=[];priors=[];targets=[];tags=[];fixed_masks={};roi_masks={}
    for vi,tag in enumerate(CARDINAL):
        with np.load(preflight/f"proxy-{tag}.npz",allow_pickle=False) as z: gate=z["mask"].astype(bool);normal=z["normal"].astype(np.float32);tangent=z["tangent"].astype(np.float32)
        a=load(BASIS/f"alpha-{tag}.png")[...,0];valid=load(TEACHERS/f"valid-{tag}.png")[...,0]>.5;fixed=gate&valid&(a>=.96)
        prior=load(PRIOR/f"paint-{tag}.png");target=load(R4/f"nn-{tag}.png")
        points=np.load(BASIS/f"pre64-{tag}.npy",allow_pickle=False)[...,:3].astype(np.float32)*2-1
        view=camera_view(tag,points,metadata)
        signed=(target-prior)@np.array([.2126,.7152,.0722],np.float32);q1,q2=np.quantile(signed[fixed],[1/3,2/3])
        roi={"dark":fixed&(signed<=q1),"midtone":fixed&(signed>q1)&(signed<q2),"bright":fixed&(signed>=q2)};roi_masks[tag]=roi;fixed_masks[tag]=fixed
        normals.append(normal[fixed]);tangents.append(tangent[fixed]);views.append(view[fixed]);alphas.append(a[fixed]);priors.append(prior[fixed]);targets.append(target[fixed]);tags.append(np.full(fixed.sum(),vi,np.int64))
    normal_np=np.concatenate(normals);tangent_np=np.concatenate(tangents);view_np=np.concatenate(views);alpha_np=np.concatenate(alphas);prior_np=np.concatenate(priors);target_np=np.concatenate(targets);tags_np=np.concatenate(tags)
    groups_np,roi_receipt=make_groups(target_np,prior_np,tags_np)
    normal=torch.from_numpy(normal_np);tangent=torch.from_numpy(tangent_np);view=torch.from_numpy(view_np);a=torch.from_numpy(alpha_np);prior=torch.from_numpy(prior_np);target=torch.from_numpy(target_np);groups=torch.from_numpy(groups_np)
    coefficients,sh_trace=fit_sh(normal,a,prior,target,groups,out)
    band,band_trace=fit_band(normal,tangent,view,a,prior,target,groups,coefficients,out)
    parameters={"model":"degree2 real SH correction plus one positive anisotropic tangent/half-vector Gaussian band","sh_bound":SH_BOUND,"sh_coefficients_rgb":coefficients.tolist(),"band":band}
    (out/"parameters.json").write_text(json.dumps(parameters,indent=2)+"\n")
    # Reload parameters from disk before producing every final view.
    reloaded=json.loads((out/"parameters.json").read_text());coef=torch.tensor(reloaded["sh_coefficients_rgb"]);raw=reloaded["band"]["raw"]
    light=torch.tensor(raw["light"]);rough=torch.tensor(raw["rough"]);center=torch.tensor(raw["center"]);strength_raw=torch.tensor(raw["strength"])
    metrics={};checks={"outside_hair_max_abs_8bit":{},"line_recomposition_max_abs":{}};input_hashes={}
    for tag in ANGLES:
        with np.load(preflight/f"proxy-{tag}.npz",allow_pickle=False) as z:gate=z["mask"].astype(bool);normal_np=z["normal"].astype(np.float32);tangent_np=z["tangent"].astype(np.float32)
        prior_image=load(PRIOR/f"paint-{tag}.png");raw_image=load(BASIS/f"rgb-{tag}.png");a_image=load(BASIS/f"alpha-{tag}.png")[...,0];points=np.load(BASIS/f"pre64-{tag}.npy",allow_pickle=False)[...,:3].astype(np.float32)*2-1
        n=torch.from_numpy(normal_np.reshape(-1,3));t=torch.from_numpy(tangent_np.reshape(-1,3));v=torch.from_numpy(camera_view(tag,points,metadata).reshape(-1,3))
        with torch.no_grad():
            diffuse=sh_correction(n,coef).reshape(256,256,3).numpy();bv=band_value(t,v,light,rough,center).reshape(256,256).numpy();strength=(.22*torch.sigmoid(strength_raw)).numpy();highlight=bv[...,None]*strength
        sh_image=prior_image.copy();band_image=prior_image.copy();sh_value=np.clip(prior_image+a_image[...,None]*diffuse,0,1);band_value_image=np.clip(prior_image+a_image[...,None]*(diffuse+highlight),0,1);sh_image[gate]=sh_value[gate];band_image[gate]=band_value_image[gate]
        line_mask=load(LINES/"views"/f"line-mask-{tag}.png")[...,0]>.5;combined_sh=blend_line(sh_image,line_mask);combined_band=blend_line(band_image,line_mask)
        vdir=out/"views";shutil.copy2(BASIS/f"rgb-{tag}.png",vdir/f"raw-{tag}.png");shutil.copy2(PRIOR/f"paint-{tag}.png",vdir/f"prior-{tag}.png");shutil.copy2(R4/f"nn-{tag}.png",vdir/f"r4-{tag}.png");shutil.copy2(preflight/f"mask-{tag}.png",vdir/f"mask-{tag}.png");shutil.copy2(preflight/f"normal-{tag}.png",vdir/f"normal-{tag}.png");shutil.copy2(LINES/"views"/f"line-mask-{tag}.png",vdir/f"line-mask-{tag}.png")
        save(sh_image,vdir/f"sh-{tag}.png");save(band_image,vdir/f"band-{tag}.png");save(combined_sh,vdir/f"combined-sh-{tag}.png");save(combined_band,vdir/f"combined-band-{tag}.png");save(np.clip(.5+diffuse,0,1),vdir/f"diffuse-component-{tag}.png");save(np.clip(highlight/.22,0,1),vdir/f"highlight-component-{tag}.png")
        saved_sh=load(vdir/f"sh-{tag}.png");saved_band=load(vdir/f"band-{tag}.png");outside=~gate;checks["outside_hair_max_abs_8bit"][tag]=int(np.abs(np.rint(saved_band[outside]*255)-np.rint(prior_image[outside]*255)).max(initial=0))
        recomposed=blend_line(saved_band,line_mask);saved_combined=load(vdir/f"combined-band-{tag}.png");checks["line_recomposition_max_abs"][tag]=float(np.abs(recomposed-saved_combined).max())
        input_hashes[tag]={"raw":sha(BASIS/f"rgb-{tag}.png"),"alpha":sha(BASIS/f"alpha-{tag}.png"),"pre64":sha(BASIS/f"pre64-{tag}.npy"),"prior":sha(PRIOR/f"paint-{tag}.png"),"line_mask":sha(LINES/"views"/f"line-mask-{tag}.png")}
        if tag in CARDINAL:
            fixed=fixed_masks[tag];roi=roi_masks[tag];r4=load(R4/f"nn-{tag}.png");teacher=load(TEACHERS/f"teacher-{tag}.png")
            metrics[tag]={"fixed_hair_pixels":int(fixed.sum()),"r4_model_image":{name:metric(image,r4,fixed,roi) for name,image in (("raw",raw_image),("prior",prior_image),("sh",saved_sh),("band",saved_band))},"teacher_style_check":{name:metric(image,teacher,fixed,roi) for name,image in (("raw",raw_image),("prior",prior_image),("sh",saved_sh),("band",saved_band))}}
    # Sensitivity checks are evaluated from reloaded parameters.
    with np.load(preflight/"proxy-000.npz",allow_pickle=False) as z:n0=torch.from_numpy(z["normal"].astype(np.float32).reshape(-1,3));t0=torch.from_numpy(z["tangent"].astype(np.float32).reshape(-1,3));g0=z["mask"].reshape(-1).astype(bool)
    points=np.load(BASIS/"pre64-000.npy",allow_pickle=False)[...,:3].astype(np.float32)*2-1;v0=torch.from_numpy(camera_view("000",points,metadata).reshape(-1,3));rot=n0.clone();rot[:,[0,2]]=torch.stack((-n0[:,2],n0[:,0]),1)
    with torch.no_grad():checks["normal_input_sensitivity_mean_abs"]=float((sh_correction(n0,coef)[g0]-sh_correction(rot,coef)[g0]).abs().mean());checks["view_input_band_sensitivity_mean_abs"]=float((band_value(t0,v0,light,rough,center)[g0]-band_value(t0,-v0,light,rough,center)[g0]).abs().mean())
    checks["parameter_reload_exact"]=json.loads((out/"parameters.json").read_text())==reloaded;checks["outside_hair_all_exact"]=all(x==0 for x in checks["outside_hair_max_abs_8bit"].values());checks["all_16_line_recompose_within_1lsb"]=all(x<=1/255+1e-8 for x in checks["line_recomposition_max_abs"].values())
    contact(out,"sh");contact(out,"band");contact(out,"combined-band");crop_contact(out)
    report={"experiment":"material-hair-light-001","status":"bounded_structured_comparison_pending_art_review","source":{"snapshot":"source/train.py","sha256":command["source_sha256"],"command":"command.json"},"architecture":{"inputs":"proxy ellipsoid normal for degree2 SH; approximate tangent + view direction + one shared light for positive band","no_inputs":"no learned8, no R4 feature, no screen coordinate, no teacher pixel at inference","parameters":"27 SH RGB coefficients + one shared band light/width/center/RGB strength","geometry_disclosure":"normal and tangent are ellipsoid proxies, not physical ground truth"},"training":{"threads":1,"cardinal_only":list(CARDINAL),"untrained":[x for x in ANGLES if x not in CARDINAL],"primary":"native unblurred R4 hair","teacher_role":"secondary metric only, never optimized","roi":"same fixed hair/valid/opaque mask; equal weight per cardinal and actual signed R4 residual dark/midtone/bright quantile; no variance floor","roi_receipt":roi_receipt,"sh_trace":sh_trace,"band_trace":band_trace},"parameters":parameters,"metrics":metrics,"checks":checks,"input_hashes":input_hashes,"provenance":{"basis_metadata_sha256":sha(BASIS/"metadata.json"),"r4_reference_role":"four cardinal distillation target; novel R4 images comparison only","teacher_manifest_sha256":sha(TEACHERS/"manifest-train.json"),"preflight_report_sha256":sha(preflight/"report.json"),"prior_report_sha256":sha(ROOT/"hd-2d/character-lab/work/material-nn-shader/two-pass-001/candidate-001/report.json"),"line_report_sha256":sha(LINES/"report.json")},"limits":["Four-view fitted appearance does not establish untrained-view quality.","R4 is a model-image target and remains visibly below teacher detail in places.","Teacher images are generated style supervision, not calibrated geometry truth.","Inferred shared light and ellipsoid normals/tangents are controls, not physical ground truth."]}
    (out/"report.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps({"output":str(out.relative_to(ROOT)),"source_sha256":command["source_sha256"],"checks":checks,"metrics":metrics},indent=2))


if __name__=="__main__":main()
