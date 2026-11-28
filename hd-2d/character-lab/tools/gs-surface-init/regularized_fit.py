#!/usr/bin/env python3
"""One frozen regularized RGB-only variant of the master-005 hand surface fit."""
from __future__ import annotations

import argparse
import importlib.util
import json
import math
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
SOURCE_RUN = ROOT / "hd-2d/character-lab/work/shared-art/master-005/surface-fit"
SOURCE_INITIAL = SOURCE_RUN / "initial-surface.ply"
SOURCE_INITIAL_SHA = "f61d5fcf074439312077e0a24398ff28ff1966832960bd6a58ca0411e88c363c"
BASELINE_SHA = "868044c237e521eae19fe430be7ebdd26c015e4bee98d1f94b3738894f609275"
DELTA_LIMIT = 0.10
DARK_THRESHOLD = 0.45
DARK_WEIGHT = 0.20
ANCHOR_WEIGHT = 0.20
SMOOTHNESS_WEIGHT = 0.10
WARM_ORDER_WEIGHT = 0.10
NEIGHBORS = 8
NORMAL_DOT_MINIMUM = 0.5
LEARNING_RATE = 0.05
STEPS = 60
CHECKPOINTS = (0, 20, 40, 60)
EPSILONS = (0.05, 0.1)
RELATIVE_TOLERANCE = 0.05
MINIMUM_SIGNAL = 1e-7
ABSOLUTE_FLOOR = 1e-9

_flag = sys.dont_write_bytecode
sys.dont_write_bytecode = True
try:
    spec = importlib.util.spec_from_file_location("surface_tool", HERE / "gs_surface_init.py")
    if not spec or not spec.loader:
        raise RuntimeError("cannot import surface tool")
    surface = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(surface)
finally:
    sys.dont_write_bytecode = _flag


class ContractError(RuntimeError):
    pass


def quaternion_normals(data: np.ndarray, indices: np.ndarray) -> np.ndarray:
    result = []
    for index in indices:
        q = np.array([data[index][name] for name in ("rot_0", "rot_1", "rot_2", "rot_3")], dtype=np.float64)
        q /= max(np.linalg.norm(q), 1e-12)
        w, x, y, z = q
        matrix = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
            [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
            [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
        ])
        result.append(matrix[:, 2])
    return np.asarray(result)


def replacement_indices(plan: dict) -> np.ndarray:
    return np.asarray(sorted(index for hand in plan["hands"] for index in hand["replacement_indices"]), dtype=np.int64)


def build_neighbor_graph(data: np.ndarray, source_plan: dict) -> tuple[np.ndarray, dict]:
    all_replacement = replacement_indices(source_plan)
    offset_by_row = {int(row): offset for offset, row in enumerate(all_replacement)}
    means = surface.arrays(data)["means"]
    edges: set[tuple[int, int]] = set()
    by_hand = {}
    for hand in source_plan["hands"]:
        rows = np.asarray(hand["replacement_indices"], dtype=np.int64)
        points = means[rows]
        normals = quaternion_normals(data, rows)
        distances = np.linalg.norm(points[:, None, :] - points[None, :, :], axis=2)
        np.fill_diagonal(distances, np.inf)
        accepted = 0
        for local_index in range(len(rows)):
            for neighbor in np.argsort(distances[local_index])[:NEIGHBORS]:
                if float(np.dot(normals[local_index], normals[neighbor])) < NORMAL_DOT_MINIMUM:
                    continue
                a, b = offset_by_row[int(rows[local_index])], offset_by_row[int(rows[neighbor])]
                edges.add(tuple(sorted((a, b))))
                accepted += 1
        by_hand[hand["name"]] = {"rows": len(rows), "directed_neighbors_accepted_before_dedup": accepted}
    graph = np.asarray(sorted(edges), dtype=np.int64)
    if len(graph) < len(all_replacement) * 2:
        raise ContractError(f"neighbor graph unexpectedly sparse: {len(graph)}")
    # Re-audit that every edge stays within one hand and has a similar normal.
    hand_by_offset = np.empty(len(all_replacement), dtype=np.int8)
    for hand_id, hand in enumerate(source_plan["hands"]):
        for row in hand["replacement_indices"]:
            hand_by_offset[offset_by_row[int(row)]] = hand_id
    crosses = int(np.count_nonzero(hand_by_offset[graph[:, 0]] != hand_by_offset[graph[:, 1]]))
    if crosses:
        raise ContractError(f"cross-hand edges: {crosses}")
    return graph, {"edges": len(graph), "neighbors_requested": NEIGHBORS, "normal_dot_minimum": NORMAL_DOT_MINIMUM, "cross_hand_edges": crosses, "by_hand": by_hand}


def write_edges(path: Path, graph: np.ndarray) -> None:
    surface.write_json(path, {"version": 1, "index_space": "offset in sorted replacement row array", "edges": graph.tolist()})


def load_edges(path: Path) -> np.ndarray:
    data = json.loads(path.read_text())
    if data.get("version") != 1:
        raise ContractError("neighbor graph version mismatch")
    graph = np.asarray(data["edges"], dtype=np.int64)
    if graph.ndim != 2 or graph.shape[1] != 2:
        raise ContractError("bad neighbor graph")
    return graph


def command_freeze(args) -> None:
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    source_plan_path = SOURCE_RUN / "frozen-plan.json"
    source_plan = json.loads(source_plan_path.read_text())
    if surface.sha256(surface.BASELINE) != BASELINE_SHA or surface.sha256(SOURCE_INITIAL) != SOURCE_INITIAL_SHA:
        raise ContractError("source drift")
    initial_raw, _, _ = surface.read_ply(SOURCE_INITIAL)
    graph, graph_metrics = build_neighbor_graph(initial_raw, source_plan)
    out.mkdir(parents=True)
    initial_copy = out / "initial-surface.ply"
    with SOURCE_INITIAL.open("rb") as source, initial_copy.open("xb") as target:
        shutil.copyfileobj(source, target)
    if surface.sha256(initial_copy) != SOURCE_INITIAL_SHA:
        raise ContractError("initial copy mismatch")
    edges_path = out / "neighbor-edges.json"
    write_edges(edges_path, graph)
    plan = {
        "status": "frozen_before_regularized_fit",
        "version": 1,
        "source": {"baseline_sha256": BASELINE_SHA, "surface_initial_path": str(SOURCE_INITIAL.relative_to(ROOT)), "surface_initial_sha256": SOURCE_INITIAL_SHA, "source_frozen_plan_path": str(source_plan_path.relative_to(ROOT)), "source_frozen_plan_sha256": surface.sha256(source_plan_path)},
        "initial_copy": {"path": initial_copy.name, "sha256": surface.sha256(initial_copy), "byte_identical_to_source": True},
        "authorized_parameters": "RGB deltas for the 1293 frozen replacement rows only",
        "color_parameterization": "clamp(initial_RGB + 0.10 * tanh(delta), 0, 1)",
        "objective": {"photometric_weight": 1.0, "dark_ink_rule": {"target_mean_rgb_below": DARK_THRESHOLD, "weight": DARK_WEIGHT, "interpretation": "view-dependent exterior ink deweighted, not treated as surface albedo"}, "initial_rgb_anchor_weight": ANCHOR_WEIGHT, "neighbor_smoothness_weight": SMOOTHNESS_WEIGHT, "warm_skin_order_weight": WARM_ORDER_WEIGHT, "warm_order": "penalize relu(G-R)^2 + relu(B-G)^2"},
        "neighbor_graph": {**graph_metrics, "path": edges_path.name, "sha256": surface.sha256(edges_path), "selection": "same hand, 8 nearest Euclidean samples, normal dot >= 0.5, undirected deduplicated"},
        "optimization": {"optimizer": "Adam", "learning_rate": LEARNING_RATE, "steps": STEPS, "trajectory_count": 1, "checkpoints": list(CHECKPOINTS)},
        "gradient_validation": {"selection": "highest absolute delta gradient independently per RGB channel among sites whose initial value in that channel is within [0.02, 0.98]", "clamp_boundary_exclusion": "finite differences exclude sites near the color clamp kink", "epsilons": list(EPSILONS), "minimum_signal": MINIMUM_SIGNAL, "relative_tolerance": RELATIVE_TOLERANCE, "scaled_absolute_tolerance": "0.05 * max(abs(analytic), abs(numeric)), floor 1e-9", "must_pass_before_step_1": True},
        "reporting": {"common_raw_metric": "unweighted masked composite RGB L1, separate from objective", "objectives_directly_rankable": False},
        "fixed": ["positions", "rotations", "scales", "opacity", "all nonhand rows"],
        "quality_adopted": False,
    }
    surface.write_json(out / "frozen-plan.json", plan)
    surface.write_json(out / "freeze-receipt.json", {"status": plan["status"], "plan_sha256": surface.sha256(out / "frozen-plan.json"), "initial_sha256": SOURCE_INITIAL_SHA, "neighbor_graph_sha256": surface.sha256(edges_path), "neighbor_graph_metrics": graph_metrics})
    print(json.dumps({"status": plan["status"], "output": str(out), "plan_sha256": surface.sha256(out / "frozen-plan.json"), "edges": len(graph)}))


def exact_targets(source_splats: dict, source_plan: dict, source_raw: np.ndarray, device: torch.device, directory: Path):
    return surface.make_targets(source_splats, source_plan, source_raw, device, directory)


def colors_from_delta(initial_colors: torch.Tensor, delta: torch.Tensor) -> torch.Tensor:
    return torch.clamp(initial_colors + DELTA_LIMIT * torch.tanh(delta), 0.0, 1.0)


def loss_and_metrics(rendered: dict, targets: dict, colors: torch.Tensor, initial_colors: torch.Tensor, graph: torch.Tensor):
    weighted_total = torch.zeros((), device=colors.device)
    raw_total = torch.zeros((), device=colors.device)
    per_view = {}
    for name, (rgb, _alpha, _info) in rendered.items():
        target, mask = targets[name]
        raw = ((rgb - target).abs().mean(-1) * mask).sum() / mask.sum()
        ink = target.mean(-1) < DARK_THRESHOLD
        weights = mask * torch.where(ink, torch.tensor(DARK_WEIGHT, device=mask.device), torch.tensor(1.0, device=mask.device))
        weighted = ((rgb - target).abs().mean(-1) * weights).sum() / weights.sum()
        raw_total += raw
        weighted_total += weighted
        per_view[name] = {"common_raw_rgb_l1": raw, "dark_ink_deweighted_rgb_l1": weighted, "dark_ink_pixels_in_mask": (ink & (mask > 0)).sum()}
    photometric = weighted_total / len(rendered)
    common_raw = raw_total / len(rendered)
    anchor = (colors - initial_colors).square().mean()
    smoothness = (colors[graph[:, 0]] - colors[graph[:, 1]]).square().mean()
    warm = (F.relu(colors[:, 1] - colors[:, 0]).square() + F.relu(colors[:, 2] - colors[:, 1]).square()).mean()
    total = photometric + ANCHOR_WEIGHT * anchor + SMOOTHNESS_WEIGHT * smoothness + WARM_ORDER_WEIGHT * warm
    parts = {"objective": total, "dark_ink_deweighted_photometric": photometric, "common_raw_rgb_l1_not_objective": common_raw, "initial_rgb_anchor": anchor, "neighbor_smoothness": smoothness, "warm_order_penalty": warm}
    return total, parts, per_view


def render_with_colors(candidate_splats: dict, replacement: torch.Tensor, colors: torch.Tensor, cameras: dict):
    all_colors = candidate_splats["colors"].detach().clone()
    all_colors[replacement] = colors
    opacity = torch.sigmoid(candidate_splats["initial_logits"])
    return {name: surface.render_scene(candidate_splats, all_colors, opacity, camera) for name, camera in cameras.items()}


def objective(candidate_splats, replacement, delta, initial_colors, cameras, targets, graph):
    colors = colors_from_delta(initial_colors, delta)
    rendered = render_with_colors(candidate_splats, replacement, colors, cameras)
    return loss_and_metrics(rendered, targets, colors, initial_colors, graph)


def gradient_validation(candidate_splats, replacement, initial_colors, cameras, targets, graph):
    delta = torch.zeros_like(initial_colors, requires_grad=True)
    loss, _, _ = objective(candidate_splats, replacement, delta, initial_colors, cameras, targets, graph)
    loss.backward()
    torch.mps.synchronize()
    gradient = delta.grad.detach()
    selected = []
    excluded_by_channel = []
    for channel in range(3):
        eligible = (initial_colors[:, channel] >= 0.02) & (initial_colors[:, channel] <= 0.98)
        excluded_by_channel.append(int((~eligible).sum().item()))
        if not bool(eligible.any()):
            raise ContractError(f"no clamp-safe gradient site in channel {channel}")
        scores = torch.where(eligible, gradient[:, channel].abs(), torch.tensor(-1.0, device=gradient.device))
        selected.append((int(torch.argmax(scores).item()), channel))
    tests = []
    for row, channel in selected:
        analytic = float(gradient[row, channel].cpu())
        eps_results = []
        for epsilon in EPSILONS:
            with torch.no_grad():
                plus, minus = delta.detach().clone(), delta.detach().clone()
                plus[row, channel] += epsilon
                minus[row, channel] -= epsilon
                plus_loss = objective(candidate_splats, replacement, plus, initial_colors, cameras, targets, graph)[0]
                minus_loss = objective(candidate_splats, replacement, minus, initial_colors, cameras, targets, graph)[0]
                numeric = float(((plus_loss - minus_loss) / (2 * epsilon)).cpu())
            magnitude = max(abs(analytic), abs(numeric))
            absolute_error = abs(analytic - numeric)
            relative_error = absolute_error / max(magnitude, ABSOLUTE_FLOOR)
            absolute_limit = max(ABSOLUTE_FLOOR, RELATIVE_TOLERANCE * magnitude)
            passed = abs(analytic) >= MINIMUM_SIGNAL and relative_error < RELATIVE_TOLERANCE and absolute_error < absolute_limit
            eps_results.append({"epsilon": epsilon, "numeric": numeric, "absolute_error": absolute_error, "relative_error": relative_error, "scaled_absolute_limit": absolute_limit, "passed": passed})
        tests.append({"replacement_offset": row, "channel": "rgb"[channel], "channel_index": channel, "analytic": analytic, "nonzero_signal": abs(analytic) >= MINIMUM_SIGNAL, "epsilon_results": eps_results, "passed": all(item["passed"] for item in eps_results)})
    return {"status": "pass" if all(test["passed"] for test in tests) else "fail", "initial_objective": float(loss.detach().cpu()), "maximum_absolute_gradient_all_sites": float(gradient.abs().max().cpu()), "selection": "maximum absolute gradient per channel among initial channel values in [0.02,0.98]", "excluded_clamp_boundary_sites_by_channel": excluded_by_channel, "tests": tests, "precision_limits": ["Metal/PyTorch evaluation is FP32.", "L1 is non-smooth at zero residual; both predeclared epsilons are retained without tuning.", "Color clamp is non-smooth at 0/1; sites with initial channel value outside [0.02,0.98] are excluded from finite-difference representatives and counted."], "candidate_changed": False}


def scalar_parts(parts: dict, per_view: dict) -> dict:
    return {**{key: float(value.detach().cpu()) for key, value in parts.items()}, "per_view": {name: {key: int(value.item()) if key.endswith("pixels_in_mask") else float(value.detach().cpu()) for key, value in values.items()} for name, values in per_view.items()}}


def command_fit(args) -> None:
    run = args.run_dir.resolve()
    receipt_path = run / "run-receipt.json"
    if receipt_path.exists() or (run / "targets").exists():
        raise FileExistsError("fit outputs already exist")
    plan_path = run / "frozen-plan.json"
    plan = json.loads(plan_path.read_text())
    if plan.get("status") != "frozen_before_regularized_fit" or surface.sha256(run / "initial-surface.ply") != SOURCE_INITIAL_SHA:
        raise ContractError("frozen regularized plan mismatch")
    edges_path = run / plan["neighbor_graph"]["path"]
    if surface.sha256(edges_path) != plan["neighbor_graph"]["sha256"]:
        raise ContractError("neighbor graph drift")
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS unavailable")
    device = torch.device("mps")
    source_plan = json.loads((SOURCE_RUN / "frozen-plan.json").read_text())
    source_splats, source_raw = surface.old.load_splats(surface.BASELINE, device)
    candidate_splats, initial_raw = surface.old.load_splats(run / "initial-surface.ply", device)
    replacement_np = replacement_indices(source_plan)
    replacement = torch.tensor(replacement_np, dtype=torch.long, device=device)
    graph_np = load_edges(edges_path)
    graph = torch.tensor(graph_np, dtype=torch.long, device=device)
    cameras, targets, target_receipt = exact_targets(source_splats, source_plan, source_raw, device, run / "targets")
    initial_colors = candidate_splats["colors"][replacement].detach().clamp(1e-4, 1 - 1e-4)
    gradient = gradient_validation(candidate_splats, replacement, initial_colors, cameras, targets, graph)
    surface.write_json(run / "gradient-validation.json", gradient)
    if gradient["status"] != "pass":
        raise ContractError("regularized parameter chain gradient validation failed; thresholds not relaxed")
    checkpoints = run / "checkpoints"
    checkpoints.mkdir()
    checkpoint_receipts = []
    checkpoint_receipts.append(surface.export_checkpoint(checkpoints / "step-000.ply", initial_raw, replacement_np, initial_colors, source_raw))
    delta = torch.zeros_like(initial_colors, requires_grad=True)
    optimizer = torch.optim.Adam([delta], lr=LEARNING_RATE, betas=(0.9, 0.999))
    curve = []
    with torch.no_grad():
        _, parts0, per0 = objective(candidate_splats, replacement, delta, initial_colors, cameras, targets, graph)
    curve.append({"step": 0, "post_update": True, **scalar_parts(parts0, per0)})
    started = time.monotonic()
    for step in range(1, STEPS + 1):
        optimizer.zero_grad(set_to_none=True)
        loss, _, _ = objective(candidate_splats, replacement, delta, initial_colors, cameras, targets, graph)
        if not torch.isfinite(loss):
            raise ContractError(f"non-finite loss at step {step}")
        loss.backward()
        if delta.grad is None or not torch.isfinite(delta.grad).all():
            raise ContractError(f"invalid gradient at step {step}")
        optimizer.step()
        if step % 10 == 0:
            with torch.no_grad():
                post_loss, post_parts, post_per = objective(candidate_splats, replacement, delta, initial_colors, cameras, targets, graph)
            if not torch.isfinite(post_loss):
                raise ContractError(f"non-finite post-update loss at step {step}")
            torch.mps.synchronize()
            curve.append({"step": step, "post_update": True, **scalar_parts(post_parts, post_per), "delta_abs_max": float(delta.detach().abs().max().cpu()), "rgb_change_abs_max": float((colors_from_delta(initial_colors, delta).detach() - initial_colors).abs().max().cpu()), "gradient_abs_mean_before_update": float(delta.grad.detach().abs().mean().cpu())})
        if step in CHECKPOINTS:
            item = surface.export_checkpoint(checkpoints / f"step-{step:03d}.ply", initial_raw, replacement_np, colors_from_delta(initial_colors, delta), source_raw)
            item["step"] = step
            checkpoint_receipts.append(item)
    torch.mps.synchronize()
    final_path = run / "final-regularized-surface.ply"
    final_receipt = surface.export_checkpoint(final_path, initial_raw, replacement_np, colors_from_delta(initial_colors, delta), source_raw)
    receipt = {"status": "completed_60_steps_pending_independent_visual_review", "plan_sha256": surface.sha256(plan_path), "renderer_revision": surface.old.SOURCE_REV, "steps_completed": STEPS, "trajectory_count": 1, "gradient_validation": {"path": "gradient-validation.json", "sha256": surface.sha256(run / "gradient-validation.json"), "status": gradient["status"]}, "targets": target_receipt, "curve": curve, "common_raw_metric": {"name": "unweighted masked composite RGB L1", "initial": curve[0]["common_raw_rgb_l1_not_objective"], "final": curve[-1]["common_raw_rgb_l1_not_objective"], "warning": "Reported separately; regularized and naive training objectives are not directly comparable."}, "checkpoints": checkpoint_receipts, "final": final_receipt, "fixed": plan["fixed"], "color_parameterization": plan["color_parameterization"], "quality_adopted": False, "elapsed_seconds": time.monotonic() - started}
    surface.write_json(receipt_path, receipt)
    print(json.dumps({"status": receipt["status"], "output": str(run), "initial_objective": curve[0]["objective"], "final_objective": curve[-1]["objective"], "initial_common_raw": receipt["common_raw_metric"]["initial"], "final_common_raw": receipt["common_raw_metric"]["final"], "final_sha256": final_receipt["sha256"]}))


def command_validate(args) -> None:
    run = args.run_dir.resolve()
    plan = json.loads((run / "frozen-plan.json").read_text())
    receipt = json.loads((run / "run-receipt.json").read_text())
    if receipt.get("status") != "completed_60_steps_pending_independent_visual_review" or receipt.get("steps_completed") != STEPS or receipt.get("trajectory_count") != 1:
        raise ContractError("run completion mismatch")
    if surface.sha256(run / "initial-surface.ply") != SOURCE_INITIAL_SHA:
        raise ContractError("initial drift")
    if surface.sha256(run / plan["neighbor_graph"]["path"]) != plan["neighbor_graph"]["sha256"]:
        raise ContractError("graph drift")
    for item in receipt["checkpoints"]:
        if surface.sha256(run / "checkpoints" / item["path"]) != item["sha256"]:
            raise ContractError(f"checkpoint drift {item['path']}")
    if surface.sha256(run / receipt["final"]["path"]) != receipt["final"]["sha256"]:
        raise ContractError("final drift")
    if not receipt["final"]["nonhand"]["preserved_nonhand_bytes_bitwise"]:
        raise ContractError("nonhand invariant missing")
    print(json.dumps({"status": "pass", "final_sha256": receipt["final"]["sha256"], "common_raw": receipt["common_raw_metric"], "gradient": receipt["gradient_validation"]}))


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
    args = parser().parse_args()
    args.func(args)
