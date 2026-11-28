#!/usr/bin/env python3
"""Real Metal-rendered joint-gradient probe for per-Gaussian learned features.

This is deliberately separate from the frozen R0/R1/R2 implementation. It
proves that image loss can update an N x 8 descriptor table through the actual
Gaussian rasterizer, rather than through a saved projection or regularizer.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import sys
import time
import traceback
from pathlib import Path

import numpy as np
import torch
from PIL import Image

from model import build
from train import FROZEN, _cpu_tree, load, losses, sha

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
HELPER = ROOT / "hd-2d/character-lab/tools/gs-refine/gs_refine.py"
PLY = ROOT / "hd-2d/character-lab/work/shared-art/master-013/implementation/official-run-001/branch-a-infer/branch-a-flat-inferred.ply"
DEFAULT_CYCLE = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002"
DESCRIPTOR_WIDTH = 8
ASSET_ID = "M013-A1-learned8-probe-v1"


def load_helper():
    spec = importlib.util.spec_from_file_location("learned_probe_gs_helper", HELPER)
    if spec is None or spec.loader is None:
        raise RuntimeError("cannot load GS refinement helper")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def json_sha(value) -> str:
    payload = json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def save_image(path: Path, value: torch.Tensor) -> None:
    array = (value.detach().cpu().clamp(0, 1).permute(1, 2, 0).numpy() * 255 + 0.5).astype(np.uint8)
    Image.fromarray(array).save(path)


def cpu_tree(value):
    # Keep this probe self-contained even though train.py currently has the same utility.
    return _cpu_tree(value)


def camera_receipts(helper, angles: list[float]) -> list[dict]:
    result = []
    for angle in angles:
        intrinsics, view, position = helper.camera(angle)
        camera = {
            "azimuth_degrees": angle,
            "K": intrinsics.tolist(),
            "view": view.tolist(),
            "position_xyz": position,
        }
        camera["sha256"] = json_sha(camera)
        result.append(camera)
    return result


def project_descriptors(helper, splats: dict, opacity: torch.Tensor, descriptors: torch.Tensor,
                        angle: float, coverage: torch.Tensor) -> tuple[torch.Tensor, dict]:
    """Project N x 8 values in three real color passes and retain autograd."""
    intrinsics, view, _ = helper.camera(angle)
    chunks, alphas = [], []
    for start in range(0, DESCRIPTOR_WIDTH, 3):
        stop = min(start + 3, DESCRIPTOR_WIDTH)
        values = descriptors[:, start:stop]
        if values.shape[1] < 3:
            values = torch.cat((values, torch.zeros((len(values), 3 - values.shape[1]), device=values.device)), dim=1)
        # The renderer accepts RGB-like colors. This affine coding is exactly
        # inverted after alpha unpremultiplication and is not clamped.
        colors = ((values + 1.0) * 0.5).contiguous()
        rendered, alpha, _ = helper.render(
            splats["means"], splats["quats"], splats["scales"], opacity, None,
            intrinsics, view, helper.SIZE, helper.SIZE, colors=colors,
            background=(0.0, 0.0, 0.0), backend="metal",
        )
        alpha = alpha.detach()  # opacity/geometry are frozen and colors cannot affect alpha
        decoded = rendered / alpha.clamp_min(1e-6)[..., None] * 2.0 - 1.0
        chunks.append(decoded[..., :stop - start])
        alphas.append(alpha)
    projected = torch.cat(chunks, dim=-1).permute(2, 0, 1)
    projected = projected * coverage
    alpha_error = max(float((alpha - alphas[0]).abs().max()) for alpha in alphas[1:])
    if alpha_error > 1e-6:
        raise RuntimeError(f"descriptor color passes changed alpha at {angle}: {alpha_error}")
    return projected, {"passes": 3, "alpha_max_abs_error": alpha_error}


def joint_input(sample: dict, projected: torch.Tensor) -> torch.Tensor:
    zeros = torch.zeros((34, projected.shape[1], projected.shape[2]), device=projected.device)
    value = torch.cat((sample["raw"], sample["alpha"], sample["pre"][:3], projected, zeros), dim=0)
    if value.shape[0] != 49:
        raise RuntimeError(f"joint input width changed: {value.shape}")
    value = torch.cat((value[:4], value[4:] * sample["coverage"]), dim=0)
    if torch.count_nonzero(value[4:] * (1 - sample["coverage"])):
        raise RuntimeError("joint surface input leaked outside fixed coverage")
    return value


def render_batch(helper, splats: dict, opacity: torch.Tensor, descriptors: torch.Tensor,
                 samples: list[dict]) -> tuple[torch.Tensor, list[dict]]:
    inputs, receipts = [], []
    for sample in samples:
        projected, receipt = project_descriptors(
            helper, splats, opacity, descriptors, float(sample["azimuth"]), sample["coverage"])
        inputs.append(joint_input(sample, projected))
        receipts.append({"azimuth_degrees": sample["azimuth"], **receipt})
    return torch.stack(inputs), receipts


def gradient_receipt(gradient: torch.Tensor) -> dict:
    row_finite = torch.isfinite(gradient).all(dim=1)
    row_nonzero = gradient.detach().abs().sum(dim=1) > 0
    return {
        "finite": bool(torch.isfinite(gradient).all()),
        "absolute_sum": float(gradient.detach().abs().sum()),
        "absolute_max": float(gradient.detach().abs().max()),
        "finite_source_rows": int(row_finite.sum()),
        "nonzero_source_rows": int(row_nonzero.sum()),
        "source_rows": gradient.shape[0],
        "finite_values": int(torch.isfinite(gradient).sum()),
        "parameter_values": gradient.numel(),
    }


def checkpoint(net, descriptors, optimizer, config: dict, provenance: dict, first: dict, step: int) -> dict:
    return {
        "state_dict": cpu_tree(net.state_dict()),
        "descriptors": descriptors.detach().cpu(),
        "optimizer_state_dict": cpu_tree(optimizer.state_dict()),
        "config": config,
        "provenance": provenance,
        "first_gradient": first,
        "completed_steps": step,
        "descriptor_asset_id": ASSET_ID,
        "source_row_count": len(descriptors),
    }


def run(args) -> None:
    if not 1 <= args.steps <= 500:
        raise ValueError("--steps must be within the declared 1..500 probe/pilot bound")
    if args.arch not in ("cnn", "unet"):
        raise ValueError("unsupported architecture")
    if args.initial_std <= 0 or args.network_lr <= 0 or args.descriptor_lr <= 0:
        raise ValueError("initial std and learning rates must be positive")
    output = args.output_dir.resolve()
    if output.exists():
        raise FileExistsError(output)
    output.mkdir(parents=True)
    started = time.perf_counter()
    try:
        if not torch.backends.mps.is_available():
            raise RuntimeError("MPS is required for the real Metal learned-feature probe")
        torch.set_num_threads(4)
        torch.manual_seed(args.seed)
        if sha(PLY) != FROZEN:
            raise RuntimeError("frozen M013-A1 PLY hash mismatch")
        helper = load_helper()
        renderer_receipt = helper.source_receipt()
        manifest_path, basis_path = args.manifest.resolve(), args.features.resolve()
        manifest, _, samples = load(manifest_path, basis_path)
        device = torch.device("mps")
        splats, raw = helper.load_splats(PLY, device)
        if len(raw) != 33511:
            raise RuntimeError(f"source row count changed: {len(raw)}")
        opacity = torch.sigmoid(splats["initial_logits"]).detach()
        for key in ("means", "quats", "scales", "colors", "initial_logits"):
            splats[key] = splats[key].detach()
        for sample in samples:
            for key in ("raw", "alpha", "pre", "coverage", "teacher", "valid"):
                sample[key] = sample[key].to(device)

        seeded = torch.randn((len(raw), DESCRIPTOR_WIDTH), generator=torch.Generator().manual_seed(args.seed)) * args.initial_std
        descriptors = torch.nn.Parameter(seeded.to(device))
        initial_descriptors = descriptors.detach().clone()
        net = build(args.arch).to(device)
        optimizer = torch.optim.Adam([
            {"params": net.parameters(), "lr": args.network_lr, "name": "renderer_network"},
            {"params": [descriptors], "lr": args.descriptor_lr, "name": "per_gaussian_descriptors"},
        ])
        angles = [float(sample["azimuth"]) for sample in samples]
        cameras = camera_receipts(helper, angles)
        source_receipts = {
            "learned_probe.py": sha(Path(__file__)),
            "model.py": sha(Path(__file__).with_name("model.py")),
            "train.py": sha(Path(__file__).with_name("train.py")),
            "gs_refine.py": sha(HELPER),
        }
        provenance = {
            "asset": {"id": "M013-A1", "sha256": FROZEN, "source_rows": len(raw), "ply": str(PLY.relative_to(ROOT))},
            "training_manifest_sha256": sha(manifest_path),
            "basis_metadata_sha256": sha(basis_path),
            "teacher_artifacts": [{
                "id": sample["id"], "azimuth": sample["azimuth"],
                "teacher_sha256": source["teacher_sha256"], "audit_sha256": source["audit_sha256"],
                "validity_mask_sha256": source["validity_mask_sha256"],
            } for sample, source in zip(samples, manifest["samples"])],
            "cameras": cameras,
            "camera_set_sha256": json_sha(cameras),
            "renderer": renderer_receipt,
            "sources": source_receipts,
        }
        config = {
            "status": "real_joint_gradient_feasibility_probe_no_quality_claim",
            "architecture": args.arch, "steps": args.steps, "seed": args.seed,
            "descriptor_width": DESCRIPTOR_WIDTH, "initial_std": args.initial_std,
            "network_lr": args.network_lr, "descriptor_lr": args.descriptor_lr,
            "batch_size": 4, "train_angles": angles,
            "input_layout": "rawRGB3 + alpha1 + fixed projected encoded XYZ3 + learned projected descriptors8 + zero34",
            "projection": "three real Metal RGB-color passes; black background; detached-alpha unpremultiply; affine decode; fixed coverage mask",
            "loss": "same frozen validFG teacher + invalidFG Raw + all-background Raw identity + outputTV0.005",
            "timing_note": args.contention_note,
        }
        (output / "config.json").write_text(json.dumps(config, indent=2) + "\n")
        (output / "provenance.json").write_text(json.dumps(provenance, indent=2) + "\n")

        history, first = [], None
        for step in range(1, args.steps + 1):
            optimizer.zero_grad(set_to_none=True)
            # Accumulate the exact four-view mean before one optimizer step,
            # releasing each real Metal render graph promptly to bound memory.
            loss_value, projection_receipts = 0.0, []
            for sample in samples:
                projected, projection_receipt = project_descriptors(
                    helper, splats, opacity, descriptors, float(sample["azimuth"]), sample["coverage"])
                prediction = net(joint_input(sample, projected)[None])
                view_loss, _ = losses(prediction, sample, 0.005, 0.0)
                (view_loss / len(samples)).backward()
                loss_value += float(view_loss.detach()) / len(samples)
                projection_receipts.append({"azimuth_degrees": sample["azimuth"], **projection_receipt})
            if descriptors.grad is None:
                raise RuntimeError("Metal projection produced no descriptor gradient")
            descriptor_grad = gradient_receipt(descriptors.grad)
            if not descriptor_grad["finite"] or descriptor_grad["absolute_sum"] <= 0 or descriptor_grad["nonzero_source_rows"] <= 0:
                raise RuntimeError(f"invalid descriptor image-loss gradient: {descriptor_grad}")
            network_gradients = [parameter.grad for parameter in net.parameters()]
            if any(gradient is None for gradient in network_gradients):
                raise RuntimeError("missing network gradient")
            network_grad = torch.cat([gradient.flatten() for gradient in network_gradients])
            network_receipt = {
                "finite": bool(torch.isfinite(network_grad).all()),
                "absolute_sum": float(network_grad.detach().abs().sum()),
                "nonzero_values": int((network_grad.detach() != 0).sum()),
                "parameter_values": network_grad.numel(),
            }
            if not network_receipt["finite"] or network_receipt["absolute_sum"] <= 0:
                raise RuntimeError(f"invalid network gradient: {network_receipt}")
            if step == 1:
                first = {"step": 1, "descriptor_from_image_loss_only": descriptor_grad, "network": network_receipt}
            optimizer.step()
            torch.mps.synchronize()
            record = {
                "step": step, "loss": loss_value,
                "descriptor_gradient": descriptor_grad, "network_gradient": network_receipt,
                "descriptor_changed_rows": int(((descriptors.detach() - initial_descriptors).abs().sum(dim=1) > 0).sum()),
                "projection": projection_receipts,
                "elapsed_seconds": time.perf_counter() - started,
            }
            history.append(record)
            print(json.dumps({"step": step, "loss": record["loss"], "descriptor_nonzero_gradient_rows": descriptor_grad["nonzero_source_rows"], "elapsed_seconds": record["elapsed_seconds"]}), flush=True)

        torch.mps.synchronize()
        changed_rows = int(((descriptors.detach() - initial_descriptors).abs().sum(dim=1) > 0).sum())
        descriptor_delta = (descriptors.detach() - initial_descriptors).abs()
        if changed_rows <= 0:
            raise RuntimeError("optimizer did not change any descriptor source row")
        joint = checkpoint(net, descriptors, optimizer, config, provenance, first, args.steps)
        checkpoint_path = output / "joint-checkpoint.pt"
        torch.save(joint, checkpoint_path)

        row_ids = np.arange(len(raw), dtype=np.int64)
        descriptor_array = descriptors.detach().cpu().numpy().astype(np.float32)
        sidecar_path = output / "learned-descriptors.npz"
        np.savez(sidecar_path, asset_id=np.asarray(ASSET_ID), source_asset_sha256=np.asarray(FROZEN), row_ids=row_ids, descriptors=descriptor_array)
        with np.load(sidecar_path, allow_pickle=False) as sidecar:
            if not np.array_equal(sidecar["row_ids"], row_ids) or not np.array_equal(sidecar["descriptors"], descriptor_array):
                raise RuntimeError("descriptor sidecar reload mismatch")

        loaded = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
        reloaded_net = build(args.arch).to(device)
        reloaded_net.load_state_dict(loaded["state_dict"]); reloaded_net.eval(); net.eval()
        reloaded_descriptors = torch.nn.Parameter(loaded["descriptors"].to(device), requires_grad=True)
        reloaded_optimizer = torch.optim.Adam([
            {"params": reloaded_net.parameters(), "lr": args.network_lr, "name": "renderer_network"},
            {"params": [reloaded_descriptors], "lr": args.descriptor_lr, "name": "per_gaussian_descriptors"},
        ])
        reloaded_optimizer.load_state_dict(loaded["optimizer_state_dict"])
        descriptor_reload_diff = float((reloaded_descriptors.detach() - descriptors.detach()).abs().max())
        with torch.no_grad():
            final_inputs, final_projection = render_batch(helper, splats, opacity, descriptors, samples)
            reloaded_inputs, _ = render_batch(helper, splats, opacity, reloaded_descriptors, samples)
            final_prediction = net(final_inputs)
            reloaded_prediction = reloaded_net(reloaded_inputs)
        torch.mps.synchronize()
        prediction_reload_diff = float((reloaded_prediction - final_prediction).abs().max())
        if descriptor_reload_diff != 0.0 or prediction_reload_diff != 0.0:
            raise RuntimeError(f"joint checkpoint reload mismatch: descriptor={descriptor_reload_diff}, prediction={prediction_reload_diff}")
        for sample, prediction in zip(samples, final_prediction):
            save_image(output / f"train-nn-{int(sample['azimuth']):03d}.png", prediction)

        metrics = {
            "status": "passed_real_metal_joint_gradient_feasibility_no_quality_claim",
            "descriptor_asset": {
                "id": ASSET_ID, "source_asset_sha256": FROZEN, "source_row_count": len(raw),
                "width": DESCRIPTOR_WIDTH, "row_ids": "0..33510 in original PLY order",
                "sidecar": sidecar_path.name, "sidecar_sha256": sha(sidecar_path),
                "changed_source_rows": changed_rows,
                "delta_absolute_sum": float(descriptor_delta.sum()),
                "delta_absolute_max": float(descriptor_delta.max()),
            },
            "first_gradient": first,
            "history": history,
            "joint_checkpoint": {
                "path": checkpoint_path.name, "sha256": sha(checkpoint_path), "weights_only_reload": True,
                "descriptor_max_abs_difference": descriptor_reload_diff,
                "four_train_prediction_max_abs_difference": prediction_reload_diff,
                "optimizer_state_present": bool(loaded.get("optimizer_state_dict")),
                "optimizer_fresh_load_succeeded": len(reloaded_optimizer.state) > 0,
            },
            "final_projection": final_projection,
            "elapsed_seconds": time.perf_counter() - started,
            "timing_note": args.contention_note,
            "evaluation_outputs_generated": False,
            "ply_modified": False,
        }
        (output / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
        print(json.dumps({"output": str(output), "status": metrics["status"], "changed_source_rows": changed_rows, "checkpoint_sha256": metrics["joint_checkpoint"]["sha256"]}))
    except Exception as error:
        failure = {
            "status": "failed_real_probe_preserved_no_fallback_projection",
            "error_type": type(error).__name__, "error": str(error),
            "traceback": traceback.format_exc(), "elapsed_seconds": time.perf_counter() - started,
        }
        (output / "failure.json").write_text(json.dumps(failure, indent=2) + "\n")
        raise


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--manifest", type=Path, default=DEFAULT_CYCLE / "teacher/manifest-train.json")
    result.add_argument("--features", type=Path, default=DEFAULT_CYCLE / "basis-001/metadata.json")
    result.add_argument("--output-dir", type=Path, required=True)
    result.add_argument("--arch", choices=("cnn", "unet"), default="cnn")
    result.add_argument("--steps", type=int, default=10, help="1..500; do not start a quality pilot without parent review")
    result.add_argument("--seed", type=int, default=20261128)
    result.add_argument("--initial-std", type=float, default=0.01)
    result.add_argument("--network-lr", type=float, default=0.001)
    result.add_argument("--descriptor-lr", type=float, default=0.01)
    result.add_argument("--contention-note", default="MPS timing may be contended by concurrent official R0/R1/R2 sessions 81558, 18104, and 28719")
    return result


if __name__ == "__main__":
    run(parser().parse_args())
