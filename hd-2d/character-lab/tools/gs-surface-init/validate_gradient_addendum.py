#!/usr/bin/env python3
"""Additive strong finite-difference audit of the frozen master-005 initial loss."""
from __future__ import annotations

import argparse
import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
TOOL_PATH = HERE / "gs_surface_init.py"
RUN = ROOT / "hd-2d/character-lab/work/shared-art/master-005/surface-fit"
EPSILONS = (0.05, 0.1)
RELATIVE_TOLERANCE = 0.05
MINIMUM_SIGNAL = 1e-7
ABSOLUTE_FLOOR = 1e-9

_flag = sys.dont_write_bytecode
sys.dont_write_bytecode = True
try:
    spec = importlib.util.spec_from_file_location("frozen_surface_tool", TOOL_PATH)
    if not spec or not spec.loader:
        raise RuntimeError("cannot import frozen surface tool")
    surface = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(surface)
finally:
    sys.dont_write_bytecode = _flag


def exact_targets(source_splats: dict, plan: dict, source_raw: np.ndarray, device: torch.device):
    centers = surface.hand_centers(plan, source_raw)
    cameras, targets = {}, {}
    source_colors = source_splats["colors"]
    source_opacity = torch.sigmoid(source_splats["initial_logits"])
    for hand in ("left", "right"):
        for role, direction in (("front", np.array([0.0, 0.0, 1.0])), ("back", np.array([0.0, 0.0, -1.0]))):
            name = f"{hand}_{role}"
            k, view, _ = surface.look_at_camera(centers[hand], direction, device)
            cameras[name] = {"K": k, "view": view}
            with torch.no_grad():
                rgb, alpha, _ = surface.render_scene(source_splats, source_colors, source_opacity, cameras[name])
            mask = F.max_pool2d((alpha > 0.02).float()[None, None], 9, 1, 4)[0, 0]
            targets[name] = (rgb.detach(), mask.detach())
    return cameras, targets


def objective(candidate_splats: dict, replacement: torch.Tensor, logits: torch.Tensor, initial_colors: torch.Tensor, cameras: dict, targets: dict):
    all_colors = candidate_splats["colors"].detach().clone()
    colors = torch.sigmoid(logits)
    all_colors[replacement] = colors
    opacity = torch.sigmoid(candidate_splats["initial_logits"])
    rendered = {name: surface.render_scene(candidate_splats, all_colors, opacity, camera) for name, camera in cameras.items()}
    return surface.masked_loss(rendered, targets, colors, initial_colors)[0]


def command_validate(output: Path) -> None:
    output = output.resolve()
    if output.exists():
        raise FileExistsError(output)
    if output.parent != RUN.resolve():
        raise RuntimeError("output must be the master-005 surface-fit directory")
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS unavailable")
    plan_path = RUN / "frozen-plan.json"
    initial_path = RUN / "initial-surface.ply"
    original_check_path = RUN / "gradient-check.json"
    run_receipt_path = RUN / "run-receipt.json"
    final_path = RUN / "final-surface.ply"
    plan = json.loads(plan_path.read_text())
    original_check = json.loads(original_check_path.read_text())
    run_receipt = json.loads(run_receipt_path.read_text())
    if surface.sha256(surface.BASELINE) != surface.BASELINE_SHA:
        raise RuntimeError("baseline drift")
    if surface.sha256(initial_path) != plan["initial_ply"]["sha256"]:
        raise RuntimeError("initial checkpoint drift")
    if original_check.get("status") != "pass":
        raise RuntimeError("original gradient check missing")
    if surface.sha256(final_path) != run_receipt.get("final", {}).get("sha256"):
        raise RuntimeError("final candidate drift")
    device = torch.device("mps")
    source_splats, source_raw = surface.old.load_splats(surface.BASELINE, device)
    candidate_splats, _ = surface.old.load_splats(initial_path, device)
    replacement_np = np.asarray(sorted(index for hand in plan["hands"] for index in hand["replacement_indices"]), dtype=np.int64)
    replacement = torch.tensor(replacement_np, dtype=torch.long, device=device)
    cameras, targets = exact_targets(source_splats, plan, source_raw, device)
    initial_colors = candidate_splats["colors"][replacement].detach().clamp(1e-4, 1 - 1e-4)
    base = torch.logit(initial_colors).clone().requires_grad_(True)
    loss = objective(candidate_splats, replacement, base, initial_colors, cameras, targets)
    loss.backward()
    torch.mps.synchronize()
    gradient = base.grad.detach()
    final_splats, _ = surface.old.load_splats(final_path, device)
    final_colors = final_splats["colors"][replacement].detach().clamp(1e-4, 1 - 1e-4)
    with torch.no_grad():
        final_objective = objective(candidate_splats, replacement, torch.logit(final_colors), initial_colors, cameras, targets)
    torch.mps.synchronize()
    # Selection policy is frozen before numerical observations: one strongest signal per RGB channel.
    selected = [(int(torch.argmax(gradient[:, channel].abs()).item()), channel) for channel in range(3)]
    tests = []
    for row, channel in selected:
        analytic = float(gradient[row, channel].cpu())
        epsilon_results = []
        for epsilon in EPSILONS:
            with torch.no_grad():
                plus = base.detach().clone()
                minus = base.detach().clone()
                plus[row, channel] += epsilon
                minus[row, channel] -= epsilon
                plus_loss = objective(candidate_splats, replacement, plus, initial_colors, cameras, targets)
                minus_loss = objective(candidate_splats, replacement, minus, initial_colors, cameras, targets)
                numeric = float(((plus_loss - minus_loss) / (2 * epsilon)).cpu())
            magnitude = max(abs(analytic), abs(numeric))
            absolute_error = abs(analytic - numeric)
            relative_error = absolute_error / max(magnitude, ABSOLUTE_FLOOR)
            scaled_absolute_limit = max(ABSOLUTE_FLOOR, RELATIVE_TOLERANCE * magnitude)
            passed = abs(analytic) >= MINIMUM_SIGNAL and relative_error < RELATIVE_TOLERANCE and absolute_error < scaled_absolute_limit
            epsilon_results.append({"epsilon": epsilon, "plus_loss": float(plus_loss.cpu()), "minus_loss": float(minus_loss.cpu()), "numeric": numeric, "absolute_error": absolute_error, "relative_error": relative_error, "scaled_absolute_limit": scaled_absolute_limit, "passed": passed})
        tests.append({"replacement_row_offset": row, "source_ply_row": int(replacement_np[row]), "channel": "rgb"[channel], "channel_index": channel, "analytic": analytic, "nonzero_signal": abs(analytic) >= MINIMUM_SIGNAL, "epsilon_results": epsilon_results, "passed": all(item["passed"] for item in epsilon_results)})
    passed = all(test["passed"] for test in tests)
    result = {
        "status": "pass" if passed else "fail",
        "purpose": "Additive stronger numerical audit of the existing single fit; no refit or candidate change.",
        "objective": "exact frozen initial-checkpoint masked composite RGB L1 plus 0.05 initial RGB anchor",
        "selection_policy": "highest absolute analytic RGB-logit gradient independently in each of the three channels across 1293 replacement rows",
        "predeclared": {"epsilons": list(EPSILONS), "minimum_absolute_analytic_signal": MINIMUM_SIGNAL, "relative_error_strictly_less_than": RELATIVE_TOLERANCE, "absolute_error_strictly_less_than": "max(1e-9, 0.05 * max(abs(analytic), abs(numeric)))"},
        "initial_loss": float(loss.detach().cpu()),
        "maximum_absolute_gradient": float(gradient.abs().max().cpu()),
        "existing_fit_post_step_60_objective": {"value": float(final_objective.cpu()), "candidate_sha256": surface.sha256(final_path), "note": "Computed additively from the unchanged final candidate. The existing curve's step-60 value is explicitly loss_before_update and was not overwritten."},
        "tests": tests,
        "inputs": {"baseline_sha256": surface.sha256(surface.BASELINE), "initial_checkpoint_sha256": surface.sha256(initial_path), "final_candidate_sha256": surface.sha256(final_path), "frozen_plan_sha256": surface.sha256(plan_path), "original_gradient_check_sha256": surface.sha256(original_check_path), "run_receipt_sha256": surface.sha256(run_receipt_path), "renderer_revision": surface.old.SOURCE_REV},
        "precision_limits": ["Metal renderer and PyTorch tensors use FP32; finite-difference subtraction loses precision as epsilon shrinks.", "L1 is non-smooth at exact residual zero; larger predeclared epsilon values can cross a kink, so both 0.05 and 0.1 are reported rather than tuned.", "This validates the RGB parameter chain at the frozen initial loss only; geometry, scale, rotation, and opacity were fixed and are not gradient-validated."],
        "candidate_changed": False,
        "optimization_restarted": False,
    }
    surface.write_json(output, result)
    print(json.dumps({"status": result["status"], "output": str(output), "initial_loss": result["initial_loss"], "maximum_absolute_gradient": result["maximum_absolute_gradient"], "tests": [{"channel": t["channel"], "analytic": t["analytic"], "passed": t["passed"]} for t in tests]}))
    if not passed:
        raise RuntimeError("strong gradient validation failed; thresholds were not relaxed")


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--output", type=Path, required=True)
    return result


if __name__ == "__main__":
    args = parser().parse_args()
    command_validate(args.output)
