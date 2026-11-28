#!/usr/bin/env python3
"""Bounded CPU two-pass material paint experiment.

The first pass is deliberately a point-sampled, view-independent surface MLP.
The second pass is a separately rendered silhouette/proxy-line overlay; it is
not an albedo target and is not fed to the paint network.
"""
from __future__ import annotations

import argparse
import hashlib, json, random, shutil, sys, time
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont
from torch import nn
from torch.nn import functional as F

ROOT = Path(__file__).resolve().parents[5]
BASIS = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/basis-001"
TEACHERS = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/teacher"
R4 = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/r4-learned8-500-001/evaluation-001"
DEFAULT_OUT = ROOT / "hd-2d/character-lab/work/material-nn-shader/two-pass-001/candidate-001"
TOOL = Path(__file__).resolve()
ANGLES = ("000", "022p5", "045", "067p5", "090", "112p5", "135", "157p5", "180", "202p5", "225", "247p5", "270", "292p5", "315", "337p5")
CARDINAL = {"000", "090", "180", "270"}
SEED = 2401
OPAQUE_ALPHA = .96
WALL_SECONDS = 180


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def img(path: Path) -> torch.Tensor:
    return torch.from_numpy(np.asarray(Image.open(path).convert("RGB"), dtype=np.float32) / 255.0)


def png(x: torch.Tensor | np.ndarray, path: Path) -> None:
    if isinstance(x, torch.Tensor): x = x.detach().cpu().numpy()
    if x.ndim == 2: x = np.repeat(x[..., None], 3, axis=2)
    Image.fromarray(np.clip(x * 255 + .5, 0, 255).astype(np.uint8), "RGB").save(path)


def dilate(mask: torch.Tensor, radius: int) -> torch.Tensor:
    return F.max_pool2d(mask[None, None].float(), radius * 2 + 1, 1, radius)[0, 0] > 0


def erode(mask: torch.Tensor, radius: int) -> torch.Tensor:
    return ~dilate(~mask, radius)


def blur_foreground(rgb: torch.Tensor, mask: torch.Tensor, k: int = 5) -> torch.Tensor:
    # Mask-normalized box filter prevents exterior white/ink from leaking into paint.
    w = torch.ones((1, 1, k, k), dtype=torch.float32) / (k * k)
    m = mask.float()[None, None]
    denom = F.conv2d(m, w, padding=k // 2).clamp_min(1e-4)
    out = []
    for c in range(3):
        out.append((F.conv2d((rgb[..., c] * mask)[None, None], w, padding=k // 2) / denom)[0, 0])
    return torch.stack(out, -1).clamp(0, 1)


class PaintSurfaceMLP(nn.Module):
    """2,003 parameter RGB/XYZ residual model; output is bounded to +/- .35."""
    def __init__(self) -> None:
        super().__init__()
        self.a = nn.Linear(6, 48)
        self.b = nn.Linear(48, 32)
        self.c = nn.Linear(32, 3)
        nn.init.zeros_(self.c.weight); nn.init.zeros_(self.c.bias)
    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return torch.tanh(self.c(F.silu(self.b(F.silu(self.a(x)))))) * .35


def geometry_proxy(xyz: torch.Tensor, coverage: torch.Tensor, angle: str) -> torch.Tensor:
    """Expected-depth-like proxy only: dot(composited canonical XYZ, camera dir).
    It is intentionally saved separately and disabled from the default composite.
    """
    meta = json.loads((BASIS / "metadata.json").read_text())
    row = next(r for r in meta["rows"] if r["frame_id"] == angle)
    p = torch.tensor(row["camera"]["position_xyz"], dtype=torch.float32)
    p = p / p.norm()
    decoded = xyz * 2 - 1
    depth_proxy = (decoded * p).sum(-1)
    gx = torch.zeros_like(depth_proxy); gy = torch.zeros_like(depth_proxy)
    gx[:, 1:] = (depth_proxy[:, 1:] - depth_proxy[:, :-1]).abs()
    gy[1:, :] = (depth_proxy[1:, :] - depth_proxy[:-1, :]).abs()
    jump = (gx + gy) > .075
    return dilate(jump & erode(coverage, 2), 1) & coverage


def line_masks(xyz: torch.Tensor, coverage: torch.Tensor, angle: str) -> tuple[torch.Tensor, torch.Tensor]:
    # Exterior-only ring: no alteration of alpha, can paint outside it later in composition.
    ring = dilate(coverage, 2) & ~coverage
    return ring, geometry_proxy(xyz, coverage, angle)


INK = torch.tensor([0.24, 0.115, 0.075])

def composite(paint: torch.Tensor, coverage: torch.Tensor, ring: torch.Tensor, proxy: torch.Tensor | None = None) -> torch.Tensor:
    base = torch.ones_like(paint)
    base[coverage] = paint[coverage]
    line = ring if proxy is None else ring | proxy
    base[line] = base[line] * .25 + INK * .75
    return base


def contact(paths: list[tuple[str, Path]], destination: Path) -> None:
    font = ImageFont.load_default()
    cell = 256; title = 18
    sheet = Image.new("RGB", (cell * 4, (cell + title) * ((len(paths) + 3) // 4)), "white")
    d = ImageDraw.Draw(sheet)
    for i, (label, p) in enumerate(paths):
        im = Image.open(p).convert("RGB").resize((cell, cell))
        x, y = (i % 4) * cell, (i // 4) * (cell + title)
        sheet.paste(im, (x, y)); d.text((x + 3, y + cell + 2), label, fill=(20, 20, 20), font=font)
    sheet.save(destination)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    out = args.output.resolve()
    global OUT
    OUT = out
    if OUT.exists() and any(OUT.iterdir()):
        raise RuntimeError(f"refuse to overwrite nonempty experiment directory: {OUT}")
    torch.set_num_threads(2); random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED)
    (OUT / "views").mkdir(parents=True); (OUT / "checkpoints").mkdir(); (OUT / "source").mkdir()
    # The executed source is preserved before any model state is written.
    shutil.copy2(TOOL, OUT / "source" / "run.py")
    meta = json.loads((BASIS / "metadata.json").read_text())
    source = {"basis_metadata": str((BASIS / "metadata.json").relative_to(ROOT)), "basis_metadata_sha256": sha(BASIS / "metadata.json"), "tool_sha256": sha(TOOL)}
    train = []
    targets, elig = {}, {}
    for tag in ANGLES:
        raw = img(BASIS / f"rgb-{tag}.png")
        alpha = img(BASIS / f"alpha-{tag}.png")[..., 0]
        # Basis RGB is already composited against white by export_basis.py.
        raw_white = raw
        cov = torch.from_numpy(np.load(BASIS / f"coverage-{tag}.npy", allow_pickle=False).astype(bool))
        xyz = torch.from_numpy(np.load(BASIS / f"pre64-{tag}.npy", allow_pickle=False)[..., :3].astype(np.float32))
        if tag in CARDINAL:
            teacher = img(TEACHERS / f"teacher-{tag}.png")
            valid = img(TEACHERS / f"valid-{tag}.png")[..., 0] > .5
            # valid is immutable; erosion only narrows our fitting eligibility.
            eligible = valid & erode(cov & (alpha >= OPAQUE_ALPHA), 3)
            target = blur_foreground(teacher, eligible)
            targets[tag], elig[tag] = target, eligible
            png(target, OUT / f"paint-target-{tag}.png"); png(eligible.float(), OUT / f"eligibility-{tag}.png")
            pix = eligible.nonzero()
            train.append((torch.cat((raw_white[pix[:,0], pix[:,1]], xyz[pix[:,0], pix[:,1]]), 1), target[pix[:,0], pix[:,1]], alpha[pix[:,0], pix[:,1]]))
    x = torch.cat([p[0] for p in train]); y = torch.cat([p[1] for p in train]); a = torch.cat([p[2] for p in train])
    model = PaintSurfaceMLP(); opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-5)
    trace = []; start = time.time()
    last_step = 0
    for step in range(1, 501):
        ix = torch.randint(len(x), (1024,))
        pred = (x[ix, :3] + a[ix, None] * model(x[ix])).clamp(0, 1)
        loss = F.smooth_l1_loss(pred, y[ix], beta=.04)
        opt.zero_grad(); loss.backward(); opt.step()
        if step % 25 == 0:
            trace.append({"step": step, "smooth_l1": float(loss.detach())})
        if step % 100 == 0:
            torch.save({"model": model.state_dict(), "step": step, "architecture": "PaintSurfaceMLP 6-48-32-3 residual"}, OUT / "checkpoints" / f"step-{step:03d}.pt")
            print(json.dumps({"progress": step, "loss": float(loss.detach()), "elapsed_seconds": round(time.time()-start, 1)}), flush=True)
        last_step = step
        if time.time() - start >= WALL_SECONDS:
            print(json.dumps({"progress": "wall_cap", "step": step, "wall_seconds": WALL_SECONDS}), flush=True)
            break
    torch.save({"model": model.state_dict(), "step": last_step, "architecture": "PaintSurfaceMLP 6-48-32-3 residual", "parameter_count": sum(p.numel() for p in model.parameters())}, OUT / "checkpoint.pt")
    # Reload is an actual equivalence check, not a metadata-only check.
    reloaded = PaintSurfaceMLP(); reloaded.load_state_dict(torch.load(OUT / "checkpoint.pt", map_location="cpu", weights_only=True)["model"]); reloaded.eval(); model.eval()
    checks, metrics = {}, {}
    with torch.inference_mode():
        for tag in ANGLES:
            raw = img(BASIS / f"rgb-{tag}.png")
            alpha = img(BASIS / f"alpha-{tag}.png")[..., 0]
            # Preserve the frozen Raw PNG bytes in the artifact, rather than re-encoding it.
            raw_white = raw
            cov = torch.from_numpy(np.load(BASIS / f"coverage-{tag}.npy", allow_pickle=False).astype(bool))
            xyz = torch.from_numpy(np.load(BASIS / f"pre64-{tag}.npy", allow_pickle=False)[..., :3].astype(np.float32))
            features = torch.cat((raw_white, xyz), -1).reshape(-1, 6)
            paint = (features[:, :3] + alpha.reshape(-1, 1) * reloaded(features)).reshape(256, 256, 3).clamp(0, 1)
            ring, proxy = line_masks(xyz, cov, tag)
            combo = composite(paint, cov, ring)
            rawline = composite(raw, cov, ring)
            proxy_combo = composite(paint, cov, ring, proxy)
            v = OUT / "views"
            line_view = torch.ones_like(paint); line_view[ring] = INK
            shutil.copy2(BASIS / f"rgb-{tag}.png", v / f"raw-{tag}.png")
            png(paint, v / f"paint-{tag}.png"); png(line_view, v / f"line-{tag}.png"); png(ring.float(), v / f"line-mask-{tag}.png")
            png(proxy.float(), v / f"line-proxy-{tag}.png"); png(combo, v / f"combined-{tag}.png"); png(rawline, v / f"raw-line-{tag}.png"); png(proxy_combo, v / f"combined-proxy-{tag}.png")
            # Actual input-dependence probe: changed raw colour must change output.
            if tag == "000":
                altered = features.clone(); altered[:, :3] = (altered[:, :3] * .7 + .12).clamp(0, 1)
                delta = (reloaded(altered) - reloaded(features)).abs().mean().item()
                checks["input_perturbation_mean_abs_residual_change"] = delta
                checks["checkpoint_reload_max_abs"] = float((model(features) - reloaded(features)).abs().max())
            if tag in CARDINAL:
                e = elig[tag]
                metrics[tag] = {"raw_lowpass_teacher_l1": float((raw_white[e] - targets[tag][e]).abs().mean()), "paint_lowpass_teacher_l1": float((paint[e] - targets[tag][e]).abs().mean()), "eligible_pixels": int(e.sum()), "teacher": f"teacher-{tag}.png"}
            # Retain historical R4 only as independent reference; no copying into inference.
            r4 = R4 / f"nn-{tag}.png"
            if r4.exists(): shutil.copy2(r4, v / f"r4-{tag}.png")
    recomposed = composite(img(OUT / "views/paint-000.png"), torch.from_numpy(np.load(BASIS / "coverage-000.npy", allow_pickle=False).astype(bool)), img(OUT / "views/line-mask-000.png")[...,0] > .5)
    saved_combo = img(OUT / "views/combined-000.png")
    checks["separate_recomposition_max_abs_after_png"] = float((recomposed - saved_combo).abs().max())
    checks["separate_recomposition_within_1lsb"] = checks["separate_recomposition_max_abs_after_png"] <= (1 / 255 + 1e-8)
    checks["raw_png_hash_exact_all_16"] = all(sha(BASIS / f"rgb-{tag}.png") == sha(OUT / "views" / f"raw-{tag}.png") for tag in ANGLES)
    checks["training_seconds"] = time.time() - start
    cards = ["000", "090", "180", "270", "045", "135", "225", "315"]
    contact([(f"{t} raw", OUT / "views" / f"raw-{t}.png") for t in cards], OUT / "contact-raw-8.png")
    contact([(f"{t} combined", OUT / "views" / f"combined-{t}.png") for t in cards], OUT / "contact-combined-8.png")
    contact([(f"{t} paint", OUT / "views" / f"paint-{t}.png") for t in cards], OUT / "contact-paint-8.png")
    # Enlarged evidence for art review.
    front = Image.open(OUT / "views/combined-000.png").convert("RGB")
    crops = [("face/hair", (78, 28, 178, 116)), ("waist", (72, 105, 184, 190))]
    for label, box in crops:
        front.crop(box).resize(((box[2]-box[0])*3, (box[3]-box[1])*3), Image.Resampling.NEAREST).save(OUT / f"zoom-{label.replace('/','-')}.png")
    original = Image.open(TEACHERS / "teacher-000.png").convert("RGB")
    low = Image.open(OUT / "paint-target-000.png").convert("RGB")
    face_box = (78, 28, 178, 116)
    face_pair = Image.new("RGB", ((face_box[2]-face_box[0])*6, (face_box[3]-face_box[1])*3), "white")
    face_pair.paste(original.crop(face_box).resize((300, 264), Image.Resampling.NEAREST), (0, 0))
    face_pair.paste(low.crop(face_box).resize((300, 264), Image.Resampling.NEAREST), (300, 0))
    face_pair.save(OUT / "teacher-vs-lowpass-face-000.png")
    report = {"experiment": "material-two-pass-001", "status": "bounded initial hypothesis; art quality requires parent review", "source": source,
      "architecture": {"paint": "point-sampled view-independent PaintSurfaceMLP, raw RGB + encoded canonical XYZ only", "parameters": sum(p.numel() for p in model.parameters()), "residual_bound": .35, "line": "separate exterior silhouette ring; optional expected-depth proxy is disabled in default combined"},
      "training": {"seed": SEED, "steps_completed": last_step, "steps_cap": 500, "wall_seconds_cap": WALL_SECONDS, "batch": 1024, "cpu_threads": 2, "angles": sorted(CARDINAL), "teacher_manifest": str((TEACHERS / "manifest-train.json").relative_to(ROOT)), "teacher_manifest_sha256": sha(TEACHERS / "manifest-train.json"), "target": "mask-normalized 5x5 lowpass; approximate paint decomposition, not artist layer ground truth", "eligibility": f"immutable valid mask AND coverage alpha >= {OPAQUE_ALPHA} AND erosion radius 3", "prediction": "RawWhite RGB + alpha-gated bounded MLP residual; RGB is RawWhite input, alpha is not a network feature"},
      "line_limitations": "XYZ-dot map is a projected expected-depth proxy from composited positions, not nearest depth, normal, or guaranteed occlusion; proxy is emitted but disabled by default.", "metrics_cardinal_only": metrics,
      "checks": checks, "trace": trace, "views": list(ANGLES), "untrained_views": [a for a in ANGLES if a not in CARDINAL], "r4_reference": {"path": str(R4.relative_to(ROOT)), "role": "historical independent reference; never used as target"}}
    (OUT / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"output": str(OUT), "final_loss": trace[-1], "metrics": metrics, "checks": checks}, indent=2))


if __name__ == "__main__": main()
