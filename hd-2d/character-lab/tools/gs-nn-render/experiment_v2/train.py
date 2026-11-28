#!/usr/bin/env python3
"""Bounded cycle-002 trainer for four audited cardinal-view teachers."""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

from model import build, encode_input

FROZEN = "400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a"
CARDINALS = {0.0, 90.0, 180.0, 270.0}
EXPECTED_ANGLES = {i * 22.5 for i in range(16)}


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def resolve(base: Path, value: str) -> Path:
    path = Path(value)
    return path.resolve() if path.is_absolute() else (base / path).resolve()


def image(path: Path, mode: str = "RGB") -> torch.Tensor:
    with Image.open(path) as im:
        value = np.asarray(im.convert(mode), dtype=np.float32).copy() / 255.0
    if value.shape[:2] != (256, 256):
        raise ValueError(f"requires 256x256: {path}")
    if value.ndim == 2:
        value = value[..., None]
    if not np.isfinite(value).all() or value.min() < 0 or value.max() > 1:
        raise ValueError(f"invalid image values: {path}")
    return torch.from_numpy(value).permute(2, 0, 1)


def _hashed(base: Path, row: dict, key: str, hash_key: str) -> Path:
    path = resolve(base, row[key])
    if sha(path) != row["file_sha256"][hash_key]:
        raise ValueError(f"basis hash mismatch: {path}")
    return path


def validate_basis(metadata_path: Path) -> tuple[dict, dict[float, dict]]:
    """Validate every exported artifact, not merely the rows selected later."""
    metadata_path = metadata_path.resolve()
    metadata = json.loads(metadata_path.read_text())
    if metadata.get("schema_version") != 1:
        raise ValueError("requires basis schema_version 1")
    frozen = metadata.get("frozen_input", {})
    if frozen.get("sha256") != FROZEN or frozen.get("vertices") != 33511:
        raise ValueError("unexpected frozen GS asset")
    rows = metadata.get("rows")
    if not isinstance(rows, list) or len(rows) != 16:
        raise ValueError("basis must contain exactly 16 views")
    if len({r.get("frame_id") for r in rows}) != len(rows):
        raise ValueError("duplicate basis frame_id")
    angles = [float(r["azimuth_degrees"]) for r in rows]
    if len(set(angles)) != len(angles) or set(angles) != EXPECTED_ANGLES:
        raise ValueError("basis angles must be the unique 22.5-degree grid")

    base = metadata_path.parent
    checked: dict[float, dict] = {}
    for row, angle in zip(rows, angles):
        if row.get("shape_hwc") != [256, 256, 45] or row.get("dtype") != "float32":
            raise ValueError("basis row shape/dtype receipt mismatch")
        raw_path = _hashed(base, row, "rgb_png", "rgb")
        alpha_path = _hashed(base, row, "alpha_png", "alpha")
        pre_path = _hashed(base, row, "pre64_npy", "pre64")
        coverage_path = _hashed(base, row, "coverage_npy", "coverage")
        raw, alpha = image(raw_path), image(alpha_path, "L")
        pre_np = np.load(pre_path, allow_pickle=False)
        coverage_np = np.load(coverage_path, allow_pickle=False)
        if pre_np.shape != (256, 256, 45) or pre_np.dtype != np.float32 or not np.isfinite(pre_np).all():
            raise ValueError(f"invalid pre64 array: {pre_path}")
        if pre_np.min() < -1.000001 or pre_np.max() > 1.000001 or pre_np[..., :3].min() < 0 or pre_np[..., :3].max() > 1:
            raise ValueError(f"pre64 outside declared encoding ranges: {pre_path}")
        if coverage_np.shape != (256, 256) or coverage_np.dtype != np.uint8 or not np.isin(coverage_np, (0, 1)).all():
            raise ValueError(f"invalid coverage array: {coverage_path}")
        threshold = float(row["coverage_alpha_threshold"])
        expected_coverage = (alpha[0].numpy() > threshold).astype(np.uint8)
        mismatch = coverage_np != expected_coverage
        # The coverage was thresholded before PNG quantization. Only the single
        # ambiguous 8-bit bin containing the threshold may differ.
        alpha_bytes = np.rint(alpha[0].numpy() * 255).astype(np.uint8)
        if mismatch.any() and not np.all(alpha_bytes[mismatch] == round(threshold * 255)):
            raise ValueError(f"coverage/alpha disagreement outside threshold quantization bin: {coverage_path}")
        if int(coverage_np.sum()) != int(row["covered_pixels"]):
            raise ValueError("covered pixel receipt mismatch")
        if np.count_nonzero(pre_np[coverage_np == 0]):
            raise ValueError(f"pre64 must be exactly zero outside coverage: {pre_path}")
        checked[angle] = {
            "raw": raw,
            "alpha": alpha,
            "pre": torch.from_numpy(pre_np.copy()).permute(2, 0, 1),
            "coverage": torch.from_numpy(coverage_np.copy())[None].float(),
            "basis_row": row,
        }
    return metadata, checked


def verify_admitted_sample(base: Path, sample: dict) -> tuple[torch.Tensor, torch.Tensor, dict]:
    if not sample.get("admitted"):
        raise ValueError("teacher sample is not admitted")
    required = ("teacher", "teacher_sha256", "audit", "audit_sha256", "validity_mask", "validity_mask_sha256")
    if any(not sample.get(k) for k in required):
        raise ValueError("teacher sample is missing audited artifacts")
    teacher_path = resolve(base, sample["teacher"])
    audit_path = resolve(base, sample["audit"])
    mask_path = resolve(base, sample["validity_mask"])
    for path, expected in ((teacher_path, sample["teacher_sha256"]), (audit_path, sample["audit_sha256"]), (mask_path, sample["validity_mask_sha256"])):
        if sha(path) != expected:
            raise ValueError(f"teacher artifact hash mismatch: {path}")
    audit = json.loads(audit_path.read_text())
    if not str(audit.get("decision", "")).startswith("admitted"):
        raise ValueError("teacher audit decision is not admitted")
    teacher, valid = image(teacher_path), image(mask_path, "L")
    if not torch.all((valid == 0) | (valid == 1)) or not bool(valid.any()):
        raise ValueError("validity mask must be nonempty and binary")
    return teacher, valid, audit


def load(manifest_path: Path, basis_path: Path) -> tuple[dict, dict, list[dict]]:
    """Load exactly four train samples; evaluation samples are never accepted here."""
    manifest_path, basis_path = manifest_path.resolve(), basis_path.resolve()
    manifest = json.loads(manifest_path.read_text())
    base = manifest_path.parent
    if manifest.get("version") != 1 or not isinstance(manifest.get("samples"), list):
        raise ValueError("requires v1 teacher manifest samples")
    declared_basis = resolve(base, manifest.get("basis_metadata", ""))
    if not declared_basis.is_file() or sha(declared_basis) != sha(basis_path):
        raise ValueError("basis_metadata does not hash-match --features")
    if manifest.get("basis_metadata_sha256") not in (None, sha(basis_path)):
        raise ValueError("declared basis_metadata_sha256 mismatch")
    metadata, basis_rows = validate_basis(basis_path)
    source_rows = manifest["samples"]
    if len(source_rows) != 4 or any(s.get("split") != "train" for s in source_rows):
        raise ValueError("training manifest must contain exactly four train-only samples")
    ids = [s.get("id") for s in source_rows]
    angles = [float(s["azimuth"]) for s in source_rows]
    if len(set(ids)) != 4 or len(set(angles)) != 4 or set(angles) != CARDINALS:
        raise ValueError("training samples must have unique IDs and cardinal angles")

    samples = []
    for sample, angle in zip(source_rows, angles):
        teacher, valid, audit = verify_admitted_sample(base, sample)
        basis = basis_rows[angle]
        samples.append({
            "id": sample["id"], "azimuth": angle, "split": "train",
            "raw": basis["raw"], "alpha": basis["alpha"], "pre": basis["pre"],
            "coverage": basis["coverage"], "teacher": teacher, "valid": valid, "audit": audit,
        })
    return manifest, metadata, samples


def make_input(sample: dict, feature_mode: str, max_frequency: int) -> torch.Tensor:
    coverage = sample["coverage"][None]
    if feature_mode == "pre64":
        value = torch.cat((sample["raw"], sample["alpha"], sample["pre"]))[None]
        return torch.cat((value[:, :4], value[:, 4:] * coverage), dim=1)
    if feature_mode == "post64":
        # pre[:3] is the alpha-projected encoded XYZ. Apply Fourier after projection.
        value = torch.cat((sample["raw"], sample["alpha"], sample["pre"][:3]))[None]
        return encode_input(value, max_frequency, coverage)
    raise ValueError(f"unknown feature mode: {feature_mode}")


def differences(value: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
    return value[:, :, :, 1:] - value[:, :, :, :-1], value[:, :, 1:, :] - value[:, :, :-1, :]


def _masked_rgb_l1(delta: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    return (delta.abs() * mask).sum() / (mask.sum() * delta.shape[1]).clamp_min(1)


def losses(pred: torch.Tensor, sample: dict, tv_weight: float, edge_weight: float) -> tuple[torch.Tensor, dict]:
    target = sample["teacher"][None]
    valid = sample["valid"][None]
    foreground = sample["alpha"][None] > 0.02
    supervised = valid * foreground
    invalid = 1 - valid
    raw = sample["raw"][None]
    supervised_l1 = _masked_rgb_l1(pred - target, supervised)
    invalid_foreground = _masked_rgb_l1(pred - raw, invalid * foreground)
    # Background identity is independent of the teacher-validity mask. A full
    # validity mask must not accidentally leave the white Raw background free.
    background = _masked_rgb_l1(pred - raw, ~foreground)
    dx, dy = differences(pred)
    target_dx, target_dy = differences(target)
    mask_x = supervised[:, :, :, 1:] * supervised[:, :, :, :-1]
    mask_y = supervised[:, :, 1:, :] * supervised[:, :, :-1, :]
    edge = _masked_rgb_l1(dx - target_dx, mask_x) + _masked_rgb_l1(dy - target_dy, mask_y)
    tv = dx.abs().mean() + dy.abs().mean()
    total = supervised_l1 + invalid_foreground + background + tv_weight * tv + edge_weight * edge
    metrics = {
        "supervised_l1": float(supervised_l1.detach()),
        "invalid_foreground_raw_l1": float(invalid_foreground.detach()),
        "background_raw_l1": float(background.detach()),
        "target_edge_l1": float(edge.detach()),
        "output_tv": float(tv.detach()),
    }
    return total, metrics


def _cpu_tree(value):
    if torch.is_tensor(value): return value.detach().cpu()
    if isinstance(value, dict): return {k: _cpu_tree(v) for k, v in value.items()}
    if isinstance(value, list): return [_cpu_tree(v) for v in value]
    if isinstance(value, tuple): return tuple(_cpu_tree(v) for v in value)
    return value


def checkpoint(net, optimizer, config: dict, provenance: dict, first_gradient: dict, step: int) -> dict:
    return {
        "state_dict": _cpu_tree(net.state_dict()), "optimizer_state_dict": _cpu_tree(optimizer.state_dict()),
        "config": config, "provenance": provenance, "first_gradient": first_gradient,
        "completed_steps": step, "parameter_count": sum(p.numel() for p in net.parameters()),
    }


def synchronize(device: torch.device) -> None:
    if device.type == "mps": torch.mps.synchronize()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--features", type=Path, required=True, help="cycle-002 basis metadata.json")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--arch", choices=("cnn", "unet"), default="cnn")
    parser.add_argument("--feature-mode", choices=("post64", "pre64"), default="post64")
    parser.add_argument("--max-frequency", type=int, choices=(0, 4, 64), default=64)
    parser.add_argument("--steps", type=int, default=2000)
    parser.add_argument("--benchmark-steps", type=int, default=0)
    parser.add_argument("--batch-size", type=int, choices=(1, 2, 4), default=4)
    parser.add_argument("--device", choices=("cpu", "mps"), default="cpu")
    parser.add_argument("--edge-weight", type=float, default=0.0)
    parser.add_argument("--tv-weight", type=float, default=0.005)
    args = parser.parse_args()
    if not 1 <= args.steps <= 4000 or args.edge_weight < 0 or args.tv_weight < 0: raise ValueError("invalid bounded training options")
    if args.benchmark_steps < 0 or args.benchmark_steps > args.steps: raise ValueError("benchmark steps must be within training steps")
    if args.feature_mode == "pre64" and args.max_frequency != 64: raise ValueError("pre64 is complete; max-frequency must be 64")
    output = args.output_dir.resolve()
    if output.exists(): raise FileExistsError(output)
    if args.device == "mps" and not torch.backends.mps.is_available(): raise RuntimeError("MPS unavailable")

    torch.set_num_threads(4)
    torch.manual_seed(0)
    manifest_path, basis_path = args.manifest.resolve(), args.features.resolve()
    _, _, samples = load(manifest_path, basis_path)
    device = torch.device(args.device)
    for sample in samples:
        for key in ("raw", "alpha", "pre", "coverage", "teacher", "valid"):
            sample[key] = sample[key].to(device)
        sample["input"] = make_input(sample, args.feature_mode, args.max_frequency)[0]

    net = build(args.arch).to(device)
    optimizer = torch.optim.Adam(net.parameters(), lr=1e-3)
    output.mkdir(parents=True)
    source_receipts = {"train.py": sha(Path(__file__)), "model.py": sha(Path(__file__).with_name("model.py"))}
    provenance = {"training_manifest_sha256": sha(manifest_path), "basis_metadata_sha256": sha(basis_path), "asset_sha256": FROZEN, "sources": source_receipts}
    config = {
        "architecture": args.arch, "feature_mode": args.feature_mode, "max_frequency": args.max_frequency,
        "steps": args.steps, "batch_size": args.batch_size, "exposures_per_view": args.steps * args.batch_size // 4,
        "edge_weight": args.edge_weight, "tv_weight": args.tv_weight, **provenance,
    }
    (output / "config.json").write_text(json.dumps(config, indent=2) + "\n")
    (output / "source.json").write_text(json.dumps(source_receipts, indent=2) + "\n")

    warm = torch.stack([samples[i]["input"] for i in range(4)])
    with torch.no_grad(): net(warm)
    synchronize(device)
    started = time.perf_counter(); first_gradient = None; benchmark = None
    for step in range(1, args.steps + 1):
        chosen = [samples[((step - 1) * args.batch_size + i) % 4] for i in range(args.batch_size)]
        pred = net(torch.stack([sample["input"] for sample in chosen]))
        total = torch.stack([losses(pred[i:i + 1], sample, args.tv_weight, args.edge_weight)[0] for i, sample in enumerate(chosen)]).mean()
        optimizer.zero_grad(set_to_none=True); total.backward()
        if any(parameter.grad is None for parameter in net.parameters()): raise RuntimeError("missing parameter gradient")
        grads = torch.cat([parameter.grad.flatten() for parameter in net.parameters()])
        if not torch.isfinite(grads).all() or float(grads.abs().sum()) == 0: raise RuntimeError("nonfinite or zero parameter gradient")
        if first_gradient is None: first_gradient = {"finite": True, "absolute_sum": float(grads.abs().sum()), "nonzero_values": int((grads != 0).sum())}
        optimizer.step()
        if step in (375, 1000, 2000):
            torch.save(checkpoint(net, optimizer, config, provenance, first_gradient, step), output / f"model-step-{step}.pt")
        if args.benchmark_steps and step == args.benchmark_steps:
            synchronize(device); elapsed = time.perf_counter() - started
            benchmark = {"steps": step, "batch_size": args.batch_size, "seconds": elapsed, "seconds_per_update": elapsed / step, "timing_scope": "warmed training updates only", "quality_selection": "none"}
            (output / "benchmark.json").write_text(json.dumps(benchmark, indent=2) + "\n")
        if step == 1 or step % 100 == 0 or step == args.steps:
            synchronize(device); record = {"step": step, "loss": float(total.detach()), "elapsed_seconds": time.perf_counter() - started}
            print(json.dumps(record), flush=True)
            with (output / "progress.jsonl").open("a") as stream: stream.write(json.dumps(record) + "\n")

    synchronize(device)
    final_checkpoint = checkpoint(net, optimizer, config, provenance, first_gradient, args.steps)
    torch.save(final_checkpoint, output / "model.pt")
    saved = torch.load(output / "model.pt", map_location="cpu", weights_only=True)
    reloaded = build(args.arch).to(device); reloaded.load_state_dict(saved["state_dict"]); reloaded.eval(); net.eval()
    with torch.inference_mode(): before, after = net(warm), reloaded(warm)
    synchronize(device); max_diff = float((before - after).abs().max())
    if max_diff != 0.0: raise RuntimeError(f"checkpoint reload changed train predictions: {max_diff}")
    metrics = {
        "status": "technical_candidate_no_quality_claim", "first_gradient": first_gradient,
        "parameter_count": final_checkpoint["parameter_count"], "elapsed_seconds": time.perf_counter() - started,
        "split_cardinality": {"train": 4, "regression_test": 0},
        "reload_proof": {"weights_only": True, "views": 4, "max_abs_difference": max_diff}, "benchmark": benchmark,
    }
    (output / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")


if __name__ == "__main__":
    main()
