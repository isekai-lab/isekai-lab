"""Master-008 weak-mask-only bounded opacity/coverage fit."""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from scipy.ndimage import binary_erosion

import common
from metal_gauss import render

MANIFEST = common.ROOT / "hd-2d/character-lab/work/shared-art/master-008/references/manifest.json"
MANIFEST_SHA = "4e9d57d6abe2b243cd46fa9c00b1af678bcd0c304711b32bdb15c433b6796147"
AUDIT = common.ROOT / "hd-2d/character-lab/work/shared-art/master-008/references/audit.json"
AUDIT_SHA = "27bd54b5cb9b669693b8c38f5d5b0f4511d38373fe8c2c4f0c63c3df4d567f8d"
SOURCE = common.ROOT / "hd-2d/character-lab/work/shared-art/master-007/implementation/candidate-controlled-v2.ply"
SOURCE_SHA = "adfd6a44685c1b7976314cd39d93e7d6b6e3fd7607696ee597d2575d8d673a44"
GUIDE_RECEIPT = common.ROOT / "hd-2d/character-lab/work/shared-art/master-007/implementation/guide-atlas-v2/receipt.json"
GUIDE_RECEIPT_SHA = "be6ea1e046e04fbfb5056d6ef3c6ee614a679ca53ef74e19d6bbaace25562193"
SIZE = 512
EROSION_PIXELS = 8
OPACITY_MIN = 0.82
OPACITY_MAX = 0.99
STEPS = 60
CHECKPOINTS = (0, 20, 40, 60)
LEARNING_RATE = 0.05
PRESERVATION_WEIGHT = 0.5
ANCHOR_WEIGHT = 0.2
SMOOTHNESS_WEIGHT = 0.1
EPSILONS = (0.05, 0.1)
RELATIVE_TOLERANCE = 0.05
MINIMUM_SIGNAL = 1e-7


class ContractError(RuntimeError):
    pass


def repo_path(value: str) -> Path:
    path = (common.ROOT / value).resolve()
    if not path.is_relative_to(common.ROOT):
        raise ContractError("path escapes repository")
    return path


def validate_manifest():
    for path, expected in ((MANIFEST, MANIFEST_SHA), (AUDIT, AUDIT_SHA), (SOURCE, SOURCE_SHA), (GUIDE_RECEIPT, GUIDE_RECEIPT_SHA)):
        if common.sha256(path) != expected:
            raise ContractError(f"input drift: {path}")
    manifest, audit = json.loads(MANIFEST.read_text()), json.loads(AUDIT.read_text())
    if manifest.get("status") != "gate_B_weak_mask_only" or manifest.get("fitPermission", "").find("opacity/coverage") < 0:
        raise ContractError("manifest role mismatch")
    if not str(audit.get("decision", {}).get("gate", "")).startswith("B") or "do not learn atlas RGB" not in json.dumps(audit):
        raise ContractError("audit does not clear weak-mask-only use")
    refs = manifest.get("references", [])
    if len(refs) != 4 or {(x["hand"], x["view"]) for x in refs} != {("left", "top"), ("left", "bottom"), ("right", "top"), ("right", "bottom")}:
        raise ContractError("expected exact four top/bottom references")
    for ref in refs:
        image, guide = repo_path(ref["image"]), repo_path(ref["guideImage"])
        if common.sha256(image) != ref["sha256"] or common.sha256(guide) != ref["guideImageSha256"]:
            raise ContractError(f"reference drift: {ref['id']}")
        if ref.get("permittedRole") != "weak_positive_interior_coverage_mask_only" or ref.get("RGBLoss") is not False or float(ref.get("weight")) != 0.25:
            raise ContractError(f"reference permission mismatch: {ref['id']}")
    return manifest, audit


def foreground_from_white(image: Image.Image, threshold: float) -> np.ndarray:
    rgb = np.asarray(image.convert("RGB"), dtype=np.float32) / 255
    return np.max(np.abs(rgb - 1), axis=2) > threshold


def process_mask(ref: dict) -> tuple[np.ndarray, dict]:
    image = Image.open(repo_path(ref["image"])).convert("RGB")
    x0, y0, x1, y1 = ref["crop_xyxy"]
    panel = image.crop((x0, y0, x1, y1)).resize((SIZE, SIZE), Image.Resampling.BILINEAR)
    proposal = foreground_from_white(panel, 0.02)
    eroded = binary_erosion(proposal, iterations=EROSION_PIXELS)
    guide = Image.open(repo_path(ref["guideImage"])).convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR)
    guide_support = foreground_from_white(guide, 0.005)
    positive = eroded & guide_support
    if positive.sum() < 1000:
        raise ContractError(f"positive mask too small: {ref['id']}")
    return positive, {"proposal_foreground_pixels": int(proposal.sum()), "eroded_pixels": int(eroded.sum()), "guide_support_pixels": int(guide_support.sum()), "positive_intersection_pixels": int(positive.sum()), "ignored_pixels": int(SIZE * SIZE - positive.sum())}


def command_freeze(args):
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    manifest, _ = validate_manifest()
    out.mkdir(parents=True)
    targets = out / "targets"
    targets.mkdir()
    processed = []
    for ref in manifest["references"]:
        mask, metrics = process_mask(ref)
        path = targets / f"{ref['id']}-positive.png"
        Image.fromarray((mask.astype(np.uint8) * 255)).save(path)
        processed.append({"id": ref["id"], "hand": ref["hand"], "view": ref["view"], "weight": ref["weight"], "camera": ref["nominalCameraFromGuide"], "mask": {"path": str(path.relative_to(out)), "sha256": common.sha256(path), "width": SIZE, "height": SIZE}, "processing_metrics": metrics, "role": ref["permittedRole"]})
    plan = {"status": "frozen_before_fit", "cycle": "master-008", "method": "weak_positive_interior_opacity_coverage_fit", "inputs": {"source": str(SOURCE.relative_to(common.ROOT)), "source_sha256": SOURCE_SHA, "manifest": str(MANIFEST.relative_to(common.ROOT)), "manifest_sha256": MANIFEST_SHA, "audit": str(AUDIT.relative_to(common.ROOT)), "audit_sha256": AUDIT_SHA, "guide_receipt_sha256": GUIDE_RECEIPT_SHA}, "targets": processed, "processing": {"foreground_from_white_threshold": 0.02, "erosion_pixels_at_512": EROSION_PIXELS, "guide_support_threshold": 0.005, "intersection_only": True, "ignored": ["reference edges", "background", "digit gaps", "RGB", "camera/global pose"]}, "objective": {"positive_coverage_weight": 1.0, "source_front_back_alpha_preservation_weight": PRESERVATION_WEIGHT, "opacity_anchor_weight": ANCHOR_WEIGHT, "same_hand_neighbor_smoothness_weight": SMOOTHNESS_WEIGHT}, "optimization": {"parameter": "hand opacity logits only", "opacity_bounds": [OPACITY_MIN, OPACITY_MAX], "projection": "clamp logits after every optimizer step", "optimizer": "Adam", "learning_rate": LEARNING_RATE, "steps": STEPS, "trajectory_count": 1, "checkpoints": list(CHECKPOINTS)}, "fixed": ["all RGB exact C1 palette", "positions", "rotations", "scales", "all nonhand rows"], "gradient_validation": {"representatives": "highest magnitude opacity-logit gradient independently per hand", "epsilons": list(EPSILONS), "minimum_signal": MINIMUM_SIGNAL, "relative_and_scaled_absolute_tolerance": RELATIVE_TOLERANCE}, "nonclaim": "Nominal pseudo-supervision only; not calibrated/anatomical truth or RGB training.", "quality_adopted": False}
    common.write_json(out / "frozen-plan.json", plan)
    common.write_json(out / "freeze-receipt.json", {"status": plan["status"], "plan_sha256": common.sha256(out / "frozen-plan.json"), "target_masks": [{"id": item["id"], **item["mask"], **item["processing_metrics"]} for item in processed]})
    print(json.dumps({"status": plan["status"], "plan_sha256": common.sha256(out / "frozen-plan.json"), "positive_pixels": {x["id"]: x["processing_metrics"]["positive_intersection_pixels"] for x in processed}}))


def camera_tensors(camera: dict, device: torch.device):
    return torch.tensor(camera["K"], dtype=torch.float32, device=device), torch.tensor(camera["world_to_cv"], dtype=torch.float32, device=device)


def hand_rows(basis: dict):
    return {hand["name"]: np.asarray(hand["replacement_indices"], dtype=np.int64) for hand in basis["hands"]}


def normal_vectors(raw: np.ndarray, rows: np.ndarray):
    result = []
    for row in rows:
        q = np.asarray([raw[row][x] for x in ("rot_0", "rot_1", "rot_2", "rot_3")], dtype=np.float64)
        q /= np.linalg.norm(q)
        w, x, y, z = q
        result.append([2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)])
    return np.asarray(result)


def neighbor_graph(raw: np.ndarray, basis: dict, replacement: np.ndarray):
    mapping = {int(row): index for index, row in enumerate(replacement)}
    means = common.surface.arrays(raw)["means"]
    edges = set()
    for hand in basis["hands"]:
        rows = np.asarray(hand["replacement_indices"], dtype=np.int64)
        points, normals = means[rows], normal_vectors(raw, rows)
        dist = np.linalg.norm(points[:, None] - points[None, :], axis=2)
        np.fill_diagonal(dist, np.inf)
        for i in range(len(rows)):
            for j in np.argsort(dist[i])[:8]:
                if np.dot(normals[i], normals[j]) >= 0.5:
                    edges.add(tuple(sorted((mapping[int(rows[i])], mapping[int(rows[j])]))))
    return np.asarray(sorted(edges), dtype=np.int64)


def subset(splats: dict, rows: torch.Tensor):
    return {key: splats[key][rows] for key in ("means", "quats", "scales", "colors", "initial_logits")}


def render_alpha(hand_splats: dict, opacity: torch.Tensor, camera: dict):
    k, view = camera_tensors(camera, opacity.device)
    _, alpha, _ = render(hand_splats["means"], hand_splats["quats"], hand_splats["scales"], opacity, None, k, view, SIZE, SIZE, colors=hand_splats["colors"], background=(1, 1, 1), backend="metal")
    return alpha


def loss_value(opacity_logits, initial_logits, graph, hand_data, target_data, preservation_data):
    opacity = torch.sigmoid(opacity_logits)
    coverage = torch.zeros((), device=opacity.device)
    per = {}
    for item in target_data:
        offsets = item["offsets"]
        alpha = render_alpha(item["splats"], opacity[offsets], item["camera"])
        mask = item["mask"]
        value = ((1 - alpha) * mask).sum() / mask.sum()
        coverage += float(item["weight"]) * value
        per[item["id"]] = value
    preservation = torch.zeros((), device=opacity.device)
    for item in preservation_data:
        offsets = item["offsets"]
        alpha = render_alpha(item["splats"], opacity[offsets], item["camera"])
        preservation += (alpha - item["initial_alpha"]).abs().mean() / len(preservation_data)
    anchor = (opacity - torch.sigmoid(initial_logits)).square().mean()
    smoothness = (opacity[graph[:, 0]] - opacity[graph[:, 1]]).square().mean()
    total = coverage + PRESERVATION_WEIGHT * preservation + ANCHOR_WEIGHT * anchor + SMOOTHNESS_WEIGHT * smoothness
    return total, {"objective": total, "positive_coverage": coverage, "front_back_alpha_preservation": preservation, "opacity_anchor": anchor, "neighbor_smoothness": smoothness, "per_target_positive_coverage": per, "opacity_min": opacity.min(), "opacity_max": opacity.max(), "opacity_mean": opacity.mean()}


def gradient_check(initial_logits, graph, hand_data, target_data, preservation_data, hand_offsets):
    logits = initial_logits.detach().clone().requires_grad_(True)
    loss, _ = loss_value(logits, initial_logits, graph, hand_data, target_data, preservation_data)
    loss.backward()
    torch.mps.synchronize()
    gradient = logits.grad.detach()
    selected = [(name, int(offsets[torch.argmax(gradient[offsets].abs())].item())) for name, offsets in hand_offsets.items()]
    tests = []
    for hand, index in selected:
        analytic = float(gradient[index].cpu())
        values = []
        for epsilon in EPSILONS:
            with torch.no_grad():
                plus, minus = logits.detach().clone(), logits.detach().clone()
                plus[index] += epsilon
                minus[index] -= epsilon
                plus_loss = loss_value(plus, initial_logits, graph, hand_data, target_data, preservation_data)[0]
                minus_loss = loss_value(minus, initial_logits, graph, hand_data, target_data, preservation_data)[0]
                numeric = float(((plus_loss - minus_loss) / (2 * epsilon)).cpu())
            magnitude = max(abs(analytic), abs(numeric), 1e-12)
            absolute = abs(analytic - numeric)
            relative = absolute / magnitude
            limit = RELATIVE_TOLERANCE * magnitude
            passed = abs(analytic) >= MINIMUM_SIGNAL and relative < RELATIVE_TOLERANCE and absolute < limit
            values.append({"epsilon": epsilon, "numeric": numeric, "absolute_error": absolute, "relative_error": relative, "scaled_absolute_limit": limit, "passed": passed})
        tests.append({"hand": hand, "replacement_offset": index, "analytic": analytic, "nonzero_signal": abs(analytic) >= MINIMUM_SIGNAL, "epsilon_results": values, "passed": all(x["passed"] for x in values)})
    return {"status": "pass" if all(x["passed"] for x in tests) else "fail", "initial_objective": float(loss.detach().cpu()), "tests": tests, "renderer_revision": common.surface.old.SOURCE_REV, "precision_limits": ["FP32 Metal/PyTorch", "absolute-value preservation loss is non-smooth at zero; fixed epsilons retained"]}


def export(path: Path, initial_raw: np.ndarray, replacement: np.ndarray, logits: torch.Tensor, source_raw: np.ndarray):
    data = initial_raw.copy()
    data["opacity"][replacement] = logits.detach().float().cpu().numpy()
    for field in data.dtype.names or ():
        if field != "opacity" and not np.array_equal(data[field], initial_raw[field]):
            raise ContractError(f"unauthorized field changed: {field}")
    common.write_ply(path, data)
    return {"path": path.name, "sha256": common.sha256(path), "bytes": path.stat().st_size, "rows": len(data), "opacity_range": [float(torch.sigmoid(logits).min().cpu()), float(torch.sigmoid(logits).max().cpu())], "nonhand": common.preservation_receipt(source_raw, data, replacement), "fixed_fields": [x for x in data.dtype.names or () if x != "opacity"]}


def setup_fit(run: Path, device: torch.device):
    plan = json.loads((run / "frozen-plan.json").read_text())
    source_splats, source_raw = common.surface.old.load_splats(SOURCE, device)
    _, basis = common.load_basis()
    replacement = common.replacement_indices(basis)
    hand_source_rows = hand_rows(basis)
    replacement_tensor = torch.tensor(replacement, dtype=torch.long, device=device)
    offset_map = {int(row): i for i, row in enumerate(replacement)}
    hand_offsets = {name: torch.tensor([offset_map[int(row)] for row in rows], dtype=torch.long, device=device) for name, rows in hand_source_rows.items()}
    hand_splats = {name: subset(source_splats, torch.tensor(rows, dtype=torch.long, device=device)) for name, rows in hand_source_rows.items()}
    initial_logits = source_splats["initial_logits"][replacement_tensor].detach()
    graph = torch.tensor(neighbor_graph(source_raw, basis, replacement), dtype=torch.long, device=device)
    target_data = []
    for item in plan["targets"]:
        mask_path = run / item["mask"]["path"]
        if common.sha256(mask_path) != item["mask"]["sha256"]:
            raise ContractError("target mask drift")
        mask = torch.tensor(np.asarray(Image.open(mask_path), dtype=np.float32) / 255, device=device)
        target_data.append({"id": item["id"], "hand": item["hand"], "weight": item["weight"], "camera": item["camera"], "mask": mask, "splats": hand_splats[item["hand"]], "offsets": hand_offsets[item["hand"]]})
    guide = json.loads(GUIDE_RECEIPT.read_text())
    preservation = []
    for hand in ("left", "right"):
        for view_name in ("front", "back"):
            camera = guide["views"][hand][view_name]["camera"]
            offsets = hand_offsets[hand]
            with torch.no_grad():
                alpha = render_alpha(hand_splats[hand], torch.sigmoid(initial_logits[offsets]), camera).detach()
            preservation.append({"id": f"{hand}-{view_name}", "camera": camera, "splats": hand_splats[hand], "offsets": offsets, "initial_alpha": alpha})
    return plan, source_splats, source_raw, replacement, initial_logits, graph, hand_splats, target_data, preservation, hand_offsets


def scalarize(parts):
    result = {}
    for key, value in parts.items():
        if isinstance(value, dict):
            result[key] = {k: float(v.detach().cpu()) for k, v in value.items()}
        else:
            result[key] = float(value.detach().cpu())
    return result


def command_fit(args):
    run = args.run_dir.resolve()
    if (run / "run-receipt.json").exists():
        raise FileExistsError("fit already completed")
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS unavailable")
    device = torch.device("mps")
    plan, _, source_raw, replacement, initial_logits, graph, hand_splats, target_data, preservation, hand_offsets = setup_fit(run, device)
    gradient = gradient_check(initial_logits, graph, hand_splats, target_data, preservation, hand_offsets)
    common.write_json(run / "gradient-validation.json", gradient)
    if gradient["status"] != "pass":
        raise ContractError("gradient validation failed; no thresholds relaxed")
    checkpoints = run / "checkpoints"
    checkpoints.mkdir()
    receipts = [export(checkpoints / "step-000.ply", source_raw, replacement, initial_logits, source_raw)]
    logits = initial_logits.clone().requires_grad_(True)
    optimizer = torch.optim.Adam([logits], lr=LEARNING_RATE)
    low, high = math.log(OPACITY_MIN / (1 - OPACITY_MIN)), math.log(OPACITY_MAX / (1 - OPACITY_MAX))
    curve = []
    with torch.no_grad():
        _, initial_parts = loss_value(logits, initial_logits, graph, hand_splats, target_data, preservation)
    curve.append({"step": 0, "post_update": True, **scalarize(initial_parts)})
    started = time.monotonic()
    for step in range(1, STEPS + 1):
        optimizer.zero_grad(set_to_none=True)
        loss, _ = loss_value(logits, initial_logits, graph, hand_splats, target_data, preservation)
        loss.backward()
        if logits.grad is None or not torch.isfinite(logits.grad).all():
            raise ContractError(f"invalid gradient step {step}")
        optimizer.step()
        with torch.no_grad():
            logits.clamp_(low, high)
        if step % 10 == 0:
            with torch.no_grad():
                post, parts = loss_value(logits, initial_logits, graph, hand_splats, target_data, preservation)
            torch.mps.synchronize()
            curve.append({"step": step, "post_update": True, **scalarize(parts), "gradient_abs_mean_before_update": float(logits.grad.detach().abs().mean().cpu())})
        if step in CHECKPOINTS:
            item = export(checkpoints / f"step-{step:03d}.ply", source_raw, replacement, logits, source_raw)
            item["step"] = step
            receipts.append(item)
    final = export(run / "candidate.ply", source_raw, replacement, logits, source_raw)
    receipt = {"status": "completed_60_steps_pending_stable_capture", "plan_sha256": common.sha256(run / "frozen-plan.json"), "gradient_validation": {"path": "gradient-validation.json", "sha256": common.sha256(run / "gradient-validation.json"), "status": gradient["status"]}, "steps_completed": STEPS, "trajectory_count": 1, "curve": curve, "checkpoints": receipts, "candidate": final, "fixed": plan["fixed"], "nominal_pseudo_supervision_not_truth": True, "quality_adopted": False, "elapsed_seconds": time.monotonic() - started}
    common.write_json(run / "run-receipt.json", receipt)
    print(json.dumps({"status": receipt["status"], "candidate_sha256": final["sha256"], "objective": [curve[0]["objective"], curve[-1]["objective"]], "opacity_range": final["opacity_range"]}))


def command_validate(args):
    run = args.run_dir.resolve()
    receipt = json.loads((run / "run-receipt.json").read_text())
    candidate = run / receipt["candidate"]["path"]
    if common.sha256(candidate) != receipt["candidate"]["sha256"] or not receipt["candidate"]["nonhand"]["preserved_nonhand_bytes_bitwise"]:
        raise ContractError("candidate drift/preservation failed")
    lo, hi = receipt["candidate"]["opacity_range"]
    if lo < OPACITY_MIN - 1e-6 or hi > OPACITY_MAX + 1e-6:
        raise ContractError("opacity bounds failed")
    if set(receipt["candidate"]["fixed_fields"]) != set(common.surface.FIELDS) - {"opacity"}:
        raise ContractError("fixed fields failed")
    print(json.dumps({"status": "pass", "candidate_sha256": receipt["candidate"]["sha256"], "opacity_range": receipt["candidate"]["opacity_range"], "gradient": receipt["gradient_validation"]}))


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    sub = result.add_subparsers(dest="command", required=True)
    freeze = sub.add_parser("freeze")
    freeze.add_argument("--output-dir", type=Path, required=True)
    freeze.set_defaults(func=command_freeze)
    fit = sub.add_parser("fit")
    fit.add_argument("--run-dir", type=Path, required=True)
    fit.set_defaults(func=command_fit)
    validate = sub.add_parser("validate")
    validate.add_argument("--run-dir", type=Path, required=True)
    validate.set_defaults(func=command_validate)
    return result


if __name__ == "__main__":
    arguments = parser().parse_args()
    arguments.func(arguments)
