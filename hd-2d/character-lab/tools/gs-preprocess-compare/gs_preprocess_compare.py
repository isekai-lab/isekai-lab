#!/usr/bin/env python3
"""Run the bounded whole-body flat-input GS A/B experiment."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch
from PIL import Image

HERE = Path(__file__).resolve().parent
LAB = HERE.parents[1]
ROOT = LAB.parents[1]
LGM = LAB / "tools/lgm-mps/lgm_mps.py"
REFINE = LAB / "tools/gs-refine/gs_refine.py"
PROTOCOL = LAB / "work/shared-art/master-013/protocol.json"
BASELINE_SHA256 = "868044c237e521eae19fe430be7ebdd26c015e4bee98d1f94b3738894f609275"
SOURCE_SHA256 = "ef2d05ed37361f8a245cc317530aea23fb954848a2a9fd9f1904357cb792b336"
FLAT_SHA256 = "ad03fb18b01a6cbaadbdc14a5b9b39f5b916e0b91df7e5ee914bc9052acdfe6c"
COLOR_FIELDS = ("f_dc_0", "f_dc_1", "f_dc_2")
C0 = 0.28209479177387814


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(8 * 1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def relative(path: Path) -> str:
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:
        return str(path.resolve())


def write_new_json(path: Path, value: Any) -> None:
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")


def load_refine_module():
    spec = importlib.util.spec_from_file_location("m013_refine_helper", REFINE)
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load gs-refine helper")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def validate_inputs(a: argparse.Namespace) -> dict[str, Any]:
    expected = (
        ("inputWholebodyPly", a.input_wholebody_ply, BASELINE_SHA256),
        ("sourceSheet", a.source_sheet, SOURCE_SHA256),
        ("flatSheet", a.flat_sheet, FLAT_SHA256),
    )
    result: dict[str, Any] = {}
    for name, path, wanted in expected:
        if not path.is_file():
            raise FileNotFoundError(path)
        observed = sha256(path)
        if observed != wanted:
            raise ValueError(f"{name} SHA-256 mismatch: {observed}")
        result[name] = {"path": relative(path), "sha256": observed}
    for name, path in (("sourceSheet", a.source_sheet), ("flatSheet", a.flat_sheet)):
        with Image.open(path) as image:
            if image.size != (1254, 1254):
                raise ValueError(f"{name} must be 1254x1254, got {image.size}")
    if not a.flat_sheet_audit_cleared or not a.projection_reviewed:
        raise RuntimeError("both audit gates are required")
    return result


def render_with_colors(helper, splats, opacity, colors):
    rgbs, alphas, infos = [], [], []
    for azimuth in helper.AZIMUTHS:
        intrinsics, view, _ = helper.camera(azimuth)
        rgb, alpha, info = helper.render(
            splats["means"], splats["quats"], splats["scales"], opacity, None,
            intrinsics, view, helper.SIZE, helper.SIZE, colors=colors,
            background=(1.0, 1.0, 1.0), backend="metal",
        )
        rgbs.append(rgb); alphas.append(alpha)
        infos.append({"valid": int(info["valid_mask"].sum().item()), "intersections": info["isect_total"]})
    return rgbs, alphas, infos


def export_rgb(path: Path, raw: np.ndarray, colors: torch.Tensor) -> dict[str, Any]:
    data = raw.copy()
    rgb = colors.detach().float().cpu().numpy()
    for channel, field in enumerate(COLOR_FIELDS):
        data[field] = (rgb[:, channel] - 0.5) / C0
    immutable = [name for name in (raw.dtype.names or ())
                 if name not in COLOR_FIELDS and np.array_equal(raw[name], data[name])]
    if len(immutable) != len(raw.dtype.names or ()) - 3:
        raise RuntimeError("non-RGB PLY field changed")
    row_changed = np.logical_or.reduce([raw[field] != data[field] for field in COLOR_FIELDS])
    names = raw.dtype.names or ()
    header = ["ply", "format binary_little_endian 1.0", f"element vertex {len(data)}"]
    header += [f"property float {name}" for name in names]
    header += ["end_header", ""]
    with path.open("xb") as stream:
        stream.write("\n".join(header).encode("ascii")); stream.write(data.tobytes())
    return {
        "path": relative(path), "sha256": sha256(path), "bytes": path.stat().st_size,
        "verticesBefore": len(raw), "verticesAfter": len(data),
        "processedVertices": len(data), "totalVertices": len(data), "exclusions": 0,
        "rowsWithAnyRgbValueChanged": int(row_changed.sum()),
        "changedValueCount": {field: int(np.count_nonzero(raw[field] != data[field])) for field in COLOR_FIELDS},
        "pruned": 0, "reordered": False, "authorizedChangedFields": list(COLOR_FIELDS),
        "immutableFieldsBitwiseUnchanged": immutable,
    }


def fit_branch_b(a: argparse.Namespace, out: Path) -> dict[str, Any]:
    helper = load_refine_module()
    receipt, targets, masks, splats, _, raw, _ = helper.base_receipt(
        a.input_wholebody_ply.resolve(), a.flat_sheet.resolve())
    initial_colors = splats["colors"].detach()
    colors = initial_colors.clone().requires_grad_(True)
    opacity = torch.sigmoid(splats["initial_logits"]).detach()
    optimizer = torch.optim.Adam([colors], lr=0.01, betas=(0.9, 0.999))
    history, started = [], time.monotonic()
    with torch.no_grad():
        initial_rgb, initial_alpha, initial_info = render_with_colors(helper, splats, opacity, initial_colors)
    initial_metrics = helper.metrics(initial_rgb, initial_alpha, targets, masks)
    for name, rgb, alpha, target in zip(helper.VIEWS, initial_rgb, initial_alpha, targets):
        helper.save_image(out / f"initial-{name}.png", rgb)
        helper.save_image(out / f"initial-alpha-{name}.png", alpha[..., None].expand(-1, -1, 3))
        helper.save_image(out / f"target-{name}.png", target)

    first_gradient = None
    for step in range(1, 61):
        optimizer.zero_grad(set_to_none=True)
        rgbs, _, _ = render_with_colors(helper, splats, opacity, colors)
        view_losses = [(rgb - target).abs().mean() for rgb, target in zip(rgbs, targets)]
        rgb_l1 = torch.stack(view_losses).mean()
        anchor = (colors - initial_colors).square().mean()
        loss = rgb_l1 + 0.005 * anchor
        loss.backward()
        if colors.grad is None or not torch.isfinite(colors.grad).all():
            raise RuntimeError(f"missing/non-finite RGB gradient at step {step}")
        row_norm = colors.grad.detach().norm(dim=1)
        grad = {"absMean": float(colors.grad.abs().mean()), "absMax": float(colors.grad.abs().max()),
                "nonzeroGradientRows": int((row_norm > 0).sum()),
                "parameterRows": len(raw), "excludedRows": 0}
        if step == 1:
            first_gradient = {"step": 1, "finite": True, **grad}
            if grad["absMax"] <= 0 or grad["nonzeroGradientRows"] <= 0:
                raise RuntimeError("RGB gradient validation failed: no nonzero point gradients")
        optimizer.step()
        with torch.no_grad():
            colors.clamp_(0.0, 1.0)
        if step == 1 or step % 10 == 0:
            history.append({"step": step, "total": float(loss.detach()),
                            "rgbL1": float(rgb_l1.detach()), "rgbAnchor": float(anchor.detach()), **grad})

    torch.mps.synchronize()
    with torch.no_grad():
        final_rgb, final_alpha, final_info = render_with_colors(helper, splats, opacity, colors)
    final_metrics = helper.metrics(final_rgb, final_alpha, targets, masks)
    for name, rgb, alpha in zip(helper.VIEWS, final_rgb, final_alpha):
        helper.save_image(out / f"final-{name}.png", rgb)
        helper.save_image(out / f"final-alpha-{name}.png", alpha[..., None].expand(-1, -1, 3))
    heldout = {}
    with torch.no_grad():
        for azimuth in (45.0, 135.0, 225.0, 315.0):
            intrinsics, view, _ = helper.camera(azimuth)
            rgb, alpha, _ = helper.render(
                splats["means"], splats["quats"], splats["scales"], opacity, None,
                intrinsics, view, helper.SIZE, helper.SIZE, colors=colors,
                background=(1.0, 1.0, 1.0), backend="metal")
            helper.save_image(out / f"final-heldout-{int(azimuth):03d}.png", rgb)
            heldout[str(int(azimuth))] = {"meanAlpha": float(alpha.mean())}
    export = export_rgb(out / "branch-b-rgb-fit.ply", raw, colors)
    receipt.update({
        "status": "completed_technical_candidate_no_visual_quality_claim",
        "branch": "B_freeze_original_GS_fit_all_point_RGB",
        "inputGate": "conditionally approved; small flat-input contour drift remains",
        "optimized": list(COLOR_FIELDS),
        "selection": {"parameterRows": len(raw), "processedRows": len(raw), "excludedRows": 0,
                      "partitions": 0, "masks": 0, "confidenceSuppression": False},
        "optimizer": {"name": "Adam", "parameterization": "direct RGB clamped [0,1]",
                      "learningRate": 0.01, "steps": 60},
        "loss": {"globalFourViewFullResolution256FullFrameRgbL1": 1.0, "rgbAnchor": 0.005,
                 "roiOrMaskWeights": False, "silhouette": 0.0, "opacity": 0.0, "geometry": 0.0},
        "gradientDiagnostic": first_gradient, "history": history,
        "initialPerView": initial_metrics, "finalPerView": final_metrics,
        "initialRenderInfo": dict(zip(helper.VIEWS, initial_info)),
        "finalRenderInfo": dict(zip(helper.VIEWS, final_info)),
        "heldoutNoGroundTruthLoss": heldout, "export": export,
        "elapsedSeconds": time.monotonic() - started,
        "limitations": [
            "flat generated views are approximate references, not calibrated ground truth",
            "A geometry is confounded by small authored silhouette/internal-contour changes",
            "view-independent DC RGB cannot reproduce view-dependent ink or shading",
            "processed N/N is parameter coverage, not visual success",
        ],
    })
    write_new_json(out / "receipt.json", receipt)
    return receipt


def run(a: argparse.Namespace) -> None:
    a.input_wholebody_ply = a.input_wholebody_ply.resolve()
    a.source_sheet = a.source_sheet.resolve()
    a.flat_sheet = a.flat_sheet.resolve()
    a.out_dir = a.out_dir.resolve()
    inputs = validate_inputs(a)
    out = a.out_dir.resolve(); out.mkdir(parents=True, exist_ok=True)
    state_path = out / "run-state.json"
    state: dict[str, Any] = {"status": "started", "inputs": inputs,
        "frozenB": {"adamLearningRate": 0.01, "steps": 60, "rgbAnchor": 0.005},
        "branches": {"A": "pending", "B": "pending"}}
    state_path.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
    try:
        branch_a = out / "branch-a-infer"; branch_a.mkdir(exist_ok=True)
        a_ply, a_receipt = branch_a / "branch-a-flat-inferred.ply", branch_a / "receipt.json"
        if a_ply.exists() or a_receipt.exists():
            if not (a_ply.is_file() and a_receipt.is_file()):
                raise RuntimeError("partial existing A branch; refusing overwrite")
            ar = json.loads(a_receipt.read_text(encoding="utf-8"))
            if ar.get("input", {}).get("sha256") != FLAT_SHA256 or ar.get("output", {}).get("sha256") != sha256(a_ply):
                raise RuntimeError("existing A branch failed receipt validation")
            a_status = "reused_verified"
        else:
            subprocess.run([sys.executable, str(LGM), "infer", "--sheet", str(a.flat_sheet),
                            "--output", str(a_ply), "--receipt", str(a_receipt), "--device", "mps"],
                           cwd=ROOT, check=True)
            a_status = "generated"
        state["branches"]["A"] = {"status": a_status, "plySha256": sha256(a_ply)}
        state_path.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
        branch_b = out / "branch-b-rgb-fit"; branch_b.mkdir(exist_ok=True)
        b_ply, b_receipt_path = branch_b / "branch-b-rgb-fit.ply", branch_b / "receipt.json"
        if b_ply.exists() or b_receipt_path.exists():
            if not (b_ply.is_file() and b_receipt_path.is_file()):
                raise RuntimeError("partial existing B branch; refusing overwrite")
            b_receipt = json.loads(b_receipt_path.read_text(encoding="utf-8"))
            export = b_receipt.get("export", {})
            if (b_receipt.get("input_ply", {}).get("sha256") != BASELINE_SHA256
                    or b_receipt.get("target", {}).get("sha256") != FLAT_SHA256
                    or export.get("sha256") != sha256(b_ply)
                    or export.get("processedVertices") != 34366 or export.get("exclusions") != 0
                    or len(export.get("immutableFieldsBitwiseUnchanged", [])) != 11):
                raise RuntimeError("existing B branch failed receipt/invariant validation")
            b_status = "reused_verified"
        else:
            b_receipt = fit_branch_b(a, branch_b); b_status = "generated"
        state["branches"]["B"] = {"status": b_status, "plySha256": sha256(b_ply),
            "gradientDiagnostic": b_receipt["gradientDiagnostic"]}
        viewer = out / "viewer"
        if viewer.exists():
            raise RuntimeError("viewer output already exists; refusing overwrite")
        subprocess.run(["node", str(HERE / "build-viewer.mjs"), "--original", str(a.input_wholebody_ply),
                        "--a", str(a_ply), "--b", str(b_ply), "--b-receipt", str(b_receipt_path),
                        "--protocol", str(PROTOCOL), "--out-dir", str(viewer)], cwd=ROOT, check=True)
        state.update({"status": "complete", "viewer": relative(viewer / "viewer.html")})
    except BaseException as cause:
        state.update({"status": "failed_preserved", "error": f"{type(cause).__name__}: {cause}"})
        raise
    finally:
        state_path.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": "complete", "outDir": str(out), "viewer": state["viewer"]}))


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input-wholebody-ply", "--inputWholebodyPly", dest="input_wholebody_ply", type=Path, required=True)
    p.add_argument("--source-sheet", "--sourceSheet", dest="source_sheet", type=Path, required=True)
    p.add_argument("--flat-sheet", "--flatSheet", dest="flat_sheet", type=Path, required=True)
    p.add_argument("--out-dir", "--outDir", dest="out_dir", type=Path, required=True)
    p.add_argument("--flat-sheet-audit-cleared", action="store_true")
    p.add_argument("--projection-reviewed", action="store_true")
    return p


if __name__ == "__main__":
    run(parser().parse_args())
