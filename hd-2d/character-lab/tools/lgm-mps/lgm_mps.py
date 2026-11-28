#!/usr/bin/env python3
"""Run official LGM Gaussian prediction without its CUDA rasterizer."""
from __future__ import annotations

import argparse, hashlib, json, math, platform, sys, time
from pathlib import Path
from typing import Any
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from safetensors.torch import load_file

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
MODEL_ROOT = ROOT / ".local/character-master/lgm"
UPSTREAM = MODEL_ROOT / "upstream"
CHECKPOINT = MODEL_ROOT / "model_fp16_fixrot.safetensors"
SOURCE_REV = "fe8d12cff8c827df7bb77a3c8e8b37408cb6fe4c"
MODEL_REV = "bc0097d24ffc5efc2e6a216edd579128f85f53ab"
CHECKPOINT_SIZE = 830126160
CHECKPOINT_SHA = "744d6324656342c64f871308e73db97f0eb51858d94329b30090e986a6d050ab"
SOURCE_FILES = {
    "core/unet.py":"48d634e0b0eb779058b8370ba3bfe0682e88f6dc5fa9e50ff4293b65d33a4572",
    "core/attention.py":"85c74974593614e9bd1004e26b9523ce190cf7a2ab511e046b661fca79ad11af",
    "infer.py":"1746d19ca8ef017a82633fc3e64f2c1733172434bc920e80384e1551dd787391",
    "core/models.py":"9511a2c35787ab86bb03e19baa252ecfeb677bf876380585e4bc3ec70b53f56c",
    "core/gs.py":"0f6c8b1a7bf2ba45f766c21bbd9b9aa5aad5612a1d58d1889a3099d682912567",
    "LICENSE":"90c9fc4a2bd50c569d2036c15c0b8e42ea4452019f3d19a590b2e176856132b7",
}
NAMES = ("front", "right", "back", "left")
AZIMUTHS = (0.0, 90.0, 180.0, 270.0)
MEAN, STD = (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)


def file_hash(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(8 * 1024 * 1024): h.update(chunk)
    return h.hexdigest()


def normalize(x: torch.Tensor) -> torch.Tensor:
    return x / torch.sqrt(torch.clamp((x*x).sum(-1, keepdim=True), min=1e-20))


def orbit(azimuth: float) -> torch.Tensor:
    a, radius = math.radians(azimuth), 1.5
    pos = torch.tensor([radius*math.sin(a), 0.0, radius*math.cos(a)])
    forward = normalize(pos)
    up0 = torch.tensor([0.0, 1.0, 0.0])
    right = normalize(torch.linalg.cross(up0, forward))
    up = normalize(torch.linalg.cross(forward, right))
    pose = torch.eye(4)
    pose[:3, :3], pose[:3, 3] = torch.stack((right, up, forward), 1), pos
    return pose


def rays() -> torch.Tensor:
    h = w = 256
    x, y = torch.meshgrid(torch.arange(w), torch.arange(h), indexing="xy")
    x, y = x.flatten().float(), y.flatten().float()
    focal = h * .5 / math.tan(.5 * math.radians(49.1))
    camera = torch.stack(((x-w*.5+.5)/focal, -(y-h*.5+.5)/focal, -torch.ones_like(x)), -1)
    result = []
    for azi in AZIMUTHS:
        pose = orbit(azi)
        rd = normalize(camera @ pose[:3, :3].T).reshape(h, w, 3)
        ro = pose[:3, 3].reshape(1, 1, 3).expand(h, w, 3)
        result.append(torch.cat((torch.linalg.cross(ro, rd), rd), -1))
    return torch.stack(result).permute(0, 3, 1, 2).contiguous()


def sdpa(self: nn.Module, x: torch.Tensor, attn_bias: Any = None) -> torch.Tensor:
    if attn_bias is not None: raise AssertionError("attention bias is not used by LGM")
    b, n, c = x.shape
    q, k, v = self.qkv(x).reshape(b, n, 3, self.num_heads, c//self.num_heads).unbind(2)
    q, k, v = q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2)
    x = F.scaled_dot_product_attention(q, k, v, dropout_p=0.0, scale=self.scale)
    return self.proj_drop(self.proj(x.transpose(1, 2).reshape(b, n, c)))


def official_unet(upstream: Path):
    if not (upstream / "core/unet.py").is_file(): raise FileNotFoundError(upstream / "core/unet.py")
    sys.path.insert(0, str(upstream))
    old_bytecode = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        from core.attention import MemEffAttention
        from core.unet import UNet
    finally:
        sys.dont_write_bytecode = old_bytecode
        sys.path.pop(0)
    MemEffAttention.forward = sdpa
    return UNet


class LGMCore(nn.Module):
    """Official big-config network and exact forward_gaussians activations."""
    def __init__(self, UNet):
        super().__init__()
        self.unet = UNet(9, 14,
            down_channels=(64,128,256,512,1024,1024),
            down_attention=(False,False,False,True,True,True), mid_attention=True,
            up_channels=(1024,1024,512,256,128),
            up_attention=(True,True,True,False,False))
        self.conv = nn.Conv2d(14, 14, 1)

    def forward(self, images: torch.Tensor) -> torch.Tensor:
        b, v, c, h, w = images.shape
        if (v,c,h,w) != (4,9,256,256): raise ValueError(tuple(images.shape))
        x = self.conv(self.unet(images.reshape(b*v,c,h,w)))
        x = x.reshape(b,4,14,128,128).permute(0,1,3,4,2).reshape(b,-1,14)
        return torch.cat((x[...,:3].clamp(-1,1), torch.sigmoid(x[...,3:4]),
            .1*F.softplus(x[...,4:7]), F.normalize(x[...,7:11],dim=-1),
            .5*torch.tanh(x[...,11:])+.5), -1)


def artifacts(checkpoint: Path, upstream: Path, hash_check=True) -> dict:
    size = checkpoint.stat().st_size
    head = (upstream / ".git/HEAD").read_text().strip()
    if head.startswith("ref: "):
        head = (upstream / ".git" / head[5:]).read_text().strip()
    if head != SOURCE_REV: raise RuntimeError(f"source revision {head} != {SOURCE_REV}")
    if size != CHECKPOINT_SIZE: raise RuntimeError(f"checkpoint bytes {size} != {CHECKPOINT_SIZE}")
    observed_sources={name:file_hash(upstream/name) for name in SOURCE_FILES}
    if observed_sources != SOURCE_FILES: raise RuntimeError("pinned upstream source-file hash mismatch")
    result = {"source_revision": head, "checkpoint_bytes": size,
              "source_file_sha256":observed_sources,"checkpoint_expected_sha256": CHECKPOINT_SHA}
    if hash_check:
        observed = file_hash(checkpoint)
        if observed != CHECKPOINT_SHA: raise RuntimeError(f"checkpoint SHA {observed} != {CHECKPOINT_SHA}")
        result["checkpoint_observed_sha256"] = observed
    return result


def choose_device(name: str) -> torch.device:
    if name == "auto":
        name = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    if name == "cuda" and not torch.cuda.is_available(): raise RuntimeError("CUDA unavailable")
    if name == "mps" and not torch.backends.mps.is_available(): raise RuntimeError("MPS unavailable")
    return torch.device(name)


def load_model(upstream: Path, checkpoint: Path, device: torch.device):
    UNet = official_unet(upstream)
    old = torch.get_default_dtype()
    torch.set_default_dtype(torch.float16)
    try: model = LGMCore(UNet)
    finally: torch.set_default_dtype(old)
    state = load_file(str(checkpoint), device="cpu")
    incompatible = model.load_state_dict(state, strict=True)
    del state
    model.eval().to(device=device, dtype=torch.float16)
    return model, {"strict": True, "missing_keys": list(incompatible.missing_keys),
                   "unexpected_keys": list(incompatible.unexpected_keys),
                   "parameters": sum(p.numel() for p in model.parameters())}


def white_rgb(image: Image.Image) -> Image.Image:
    """Match official RGBA-to-RGB compositing on a white background."""
    rgba=image.convert("RGBA")
    return Image.alpha_composite(Image.new("RGBA",rgba.size,(255,255,255,255)),rgba).convert("RGB")


def load_images(a) -> tuple[list[Image.Image], dict]:
    if a.sheet:
        path = a.sheet.resolve()
        with Image.open(path) as raw:
            image = white_rgb(raw)
            w,h = image.size
            if w != h or w % 2: raise ValueError(f"sheet must be even square, got {w}x{h}")
            m=w//2; boxes=((0,0,m,m),(m,0,w,m),(0,m,m,h),(m,m,w,h))
            views=[image.crop(box) for box in boxes]
        return views, {"mode":"sheet_quadrants", "path":str(path.relative_to(ROOT)),
            "sha256":file_hash(path), "source_size":[w,h],
            "crops_xyxy":dict(zip(NAMES, map(list,boxes)))}
    paths=(a.front,a.right,a.back,a.left)
    if any(p is None for p in paths): raise ValueError("use --sheet or all four named views")
    views=[]; receipt={}
    for name,path in zip(NAMES,paths):
        path=path.resolve()
        with Image.open(path) as raw: views.append(white_rgb(raw))
        receipt[name]={"path":str(path),"sha256":file_hash(path)}
    return views,{"mode":"separate_files","views":receipt}


def preprocess(views: list[Image.Image]) -> torch.Tensor:
    tensors=[]
    for image in views:
        a=np.asarray(image,dtype=np.float32)/255.0
        tensors.append(torch.from_numpy(a.copy()).permute(2,0,1))
    images=F.interpolate(torch.stack(tensors),size=(256,256),mode="bilinear",align_corners=False)
    images=(images-torch.tensor(MEAN).reshape(1,3,1,1))/torch.tensor(STD).reshape(1,3,1,1)
    return torch.cat((images,rays()),1).unsqueeze(0)


def save_ply(g: torch.Tensor, path: Path) -> dict:
    x=g[0].detach().float().cpu(); before=len(x); x=x[x[:,3]>=.005]
    packed=torch.cat((x[:,:3],(x[:,11:]-.5)/0.28209479177387814,
        torch.logit(x[:,3:4].clamp(1e-7,1-1e-7)),torch.log(x[:,4:7]+1e-8),x[:,7:11]),1).numpy()
    names=("x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity",
           "scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3")
    vertices=np.empty(len(x),dtype=np.dtype([(n,"<f4") for n in names]))
    for i,n in enumerate(names): vertices[n]=packed[:,i]
    lines=["ply","format binary_little_endian 1.0",f"element vertex {len(x)}"]
    lines += [f"property float {n}" for n in names]; lines += ["end_header",""]
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open("xb") as f: f.write("\n".join(lines).encode()); f.write(vertices.tobytes())
    return {"format":"binary_little_endian_1.0","schema":list(names),
            "compatible_activations":True,"opacity_threshold":.005,
            "gaussians_before_prune":before,"gaussians_after_prune":len(x),
            "bytes":path.stat().st_size,"sha256":file_hash(path)}


def fresh_output_paths(output: Path, receipt: Path | None) -> tuple[Path, Path]:
    output=output.resolve(); receipt=receipt.resolve() if receipt else output.with_suffix(".receipt.json")
    if output == receipt: raise ValueError("PLY and receipt paths must be different")
    existing=[str(path) for path in (output,receipt) if path.exists()]
    if existing: raise FileExistsError("refusing to overwrite existing output: " + ", ".join(existing))
    return output,receipt


def write_receipt(path: Path, receipt: dict) -> None:
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open("x",encoding="utf-8") as stream:
        json.dump(receipt,stream,indent=2)
        stream.write("\n")


def preflight(a):
    result=artifacts(a.checkpoint.resolve(),a.upstream.resolve(),not a.skip_hash_check)
    if a.load_state:
        device=choose_device(a.device)
        model,state=load_model(a.upstream.resolve(),a.checkpoint.resolve(),device)
        result.update({"state_dict":state,"loaded_device":str(device)}); del model
    print(json.dumps({"status":"ok","artifacts":result,"devices":{
        "cuda_available":torch.cuda.is_available(),"mps_built":torch.backends.mps.is_built(),
        "mps_available":torch.backends.mps.is_available()}},indent=2))


def infer(a):
    started=time.monotonic()
    # Reject owned destinations before hashing weights, loading images, or model work.
    output,rp=fresh_output_paths(a.output,a.receipt)
    checkpoint=a.checkpoint.resolve(); upstream=a.upstream.resolve()
    art=artifacts(checkpoint,upstream,not a.skip_hash_check)
    views,input_info=load_images(a); inputs=preprocess(views); device=choose_device(a.device)
    model,state=load_model(upstream,checkpoint,device)
    inputs=inputs.to(device=device,dtype=torch.float16)
    with torch.inference_mode(): g=model(inputs)
    if device.type=="mps": torch.mps.synchronize()
    if device.type=="cuda": torch.cuda.synchronize()
    ply=save_ply(g,output)
    memory={}
    if device.type=="mps": memory={"allocated":torch.mps.current_allocated_memory(),
        "driver_allocated":torch.mps.driver_allocated_memory(),"recommended_max":torch.mps.recommended_max_memory()}
    elif device.type=="cuda": memory={"allocated":torch.cuda.memory_allocated(),"max_allocated":torch.cuda.max_memory_allocated()}
    receipt={"status":"success","method":"official_lgm_big_forward_gaussians_without_cuda_rasterizer",
      "input":input_info,"view_order":[{"index":i,"name":n,"azimuth_degrees":z,"elevation_degrees":0,
        "camera_position_xyz":[round(float(x),8) for x in orbit(z)[:3,3].tolist()]}
        for i,(n,z) in enumerate(zip(NAMES,AZIMUTHS))],
      "preprocessing":{"rgb_range":[0,1],"resize":{"size":[256,256],"mode":"bilinear","align_corners":False},
        "normalization_mean":MEAN,"normalization_std":STD,"camera":{"fovy_degrees":49.1,"radius":1.5,"rays":"Plucker"}},
      "model":{"source_url":"https://github.com/3DTopia/LGM","source_revision":SOURCE_REV,
        "model_url":"https://huggingface.co/ashawkey/LGM","model_revision":MODEL_REV,"license":"MIT",
        **art,"state_dict":state,"attention":"torch.scaled_dot_product_attention"},
      "runtime":{"device":str(device),"dtype":"float16","torch":torch.__version__,"python":platform.python_version(),
        "elapsed_seconds":time.monotonic()-started,"memory":memory},
      "output":{"path":str(output.relative_to(ROOT)) if output.is_relative_to(ROOT) else str(output),**ply},
      "limitations":["No visual quality claim until rendered and reviewed.",
        "Input views use approximate generated cameras, not calibrated captures.",
        "The CUDA Gaussian rasterizer was not imported or used."]}
    write_receipt(rp,receipt)
    print(json.dumps({"ply":str(output),"receipt":str(rp),"vertices":ply["gaussians_after_prune"]}))


def common(p):
    p.add_argument("--checkpoint",type=Path,default=CHECKPOINT); p.add_argument("--upstream",type=Path,default=UPSTREAM)
    p.add_argument("--skip-hash-check",action="store_true"); p.add_argument("--device",choices=("auto","mps","cuda","cpu"),default="auto")


def main():
    p=argparse.ArgumentParser(description=__doc__); subs=p.add_subparsers(dest="command",required=True)
    pre=subs.add_parser("preflight"); common(pre); pre.add_argument("--load-state",action="store_true"); pre.set_defaults(func=preflight)
    run=subs.add_parser("infer"); common(run)
    source=run.add_mutually_exclusive_group(required=True); source.add_argument("--sheet",type=Path); source.add_argument("--front",type=Path)
    run.add_argument("--right",type=Path); run.add_argument("--back",type=Path); run.add_argument("--left",type=Path)
    run.add_argument("--output",type=Path,required=True); run.add_argument("--receipt",type=Path); run.set_defaults(func=infer)
    a=p.parse_args(); a.func(a)


if __name__=="__main__": main()
