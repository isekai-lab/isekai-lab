#!/usr/bin/env python3
"""Inference for the real learned per-Gaussian descriptor experiment.

The safe default renders only the four audited training views. Evaluation of
all 16 views requires an explicit ``--eval`` flag and a verified evaluation
manifest linked to the checkpoint's original training manifest.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
import torch

from infer import evaluation, save, tag
from learned_probe import ASSET_ID, DESCRIPTOR_WIDTH, HELPER, PLY, joint_input, load_helper, project_descriptors
from model import build
from train import FROZEN, load, losses, sha

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
DEFAULT_CYCLE = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002"


def synchronize() -> None:
    torch.mps.synchronize()


def repository_path(path: Path) -> str:
    return str(path.resolve().relative_to(ROOT))


def tensor_sha(value: torch.Tensor) -> str:
    array = value.detach().cpu().contiguous().numpy()
    return hashlib.sha256(array.tobytes()).hexdigest()


def geometry_receipt(splats: dict, opacity: torch.Tensor) -> dict:
    return {
        "means_sha256": tensor_sha(splats["means"]),
        "quaternions_sha256": tensor_sha(splats["quats"]),
        "scales_sha256": tensor_sha(splats["scales"]),
        "opacity_sha256": tensor_sha(opacity),
        "all_detached": all(not value.requires_grad for value in (splats["means"], splats["quats"], splats["scales"], opacity)),
    }


def validate_checkpoint(checkpoint_path: Path, sidecar_path: Path, basis_path: Path) -> tuple[dict, np.ndarray, dict]:
    """Bind checkpoint, sidecar row order, frozen sources, and basis hashes."""
    checkpoint_path, sidecar_path, basis_path = checkpoint_path.resolve(), sidecar_path.resolve(), basis_path.resolve()
    saved = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    config, provenance = saved.get("config", {}), saved.get("provenance", {})
    if saved.get("descriptor_asset_id") != ASSET_ID or saved.get("source_row_count") != 33511:
        raise ValueError("checkpoint descriptor asset/row receipt mismatch")
    descriptors = saved.get("descriptors")
    if not torch.is_tensor(descriptors) or descriptors.shape != (33511, DESCRIPTOR_WIDTH):
        raise ValueError("checkpoint descriptor shape mismatch")
    if descriptors.dtype != torch.float32 or not torch.isfinite(descriptors).all():
        raise ValueError("checkpoint descriptors must be finite float32")
    asset = provenance.get("asset", {})
    if asset.get("id") != "M013-A1" or asset.get("sha256") != FROZEN or asset.get("source_rows") != 33511:
        raise ValueError("checkpoint frozen-asset provenance mismatch")
    if provenance.get("basis_metadata_sha256") != sha(basis_path):
        raise ValueError("checkpoint basis hash mismatch")
    expected_sources = {
        "model.py": HERE / "model.py",
        "train.py": HERE / "train.py",
        "learned_probe.py": HERE / "learned_probe.py",
        "gs_refine.py": HELPER,
    }
    source_receipts = provenance.get("sources", {})
    for name, path in expected_sources.items():
        if source_receipts.get(name) != sha(path):
            raise ValueError(f"checkpoint source hash mismatch: {name}")
    if config.get("architecture") not in ("cnn", "unet") or config.get("descriptor_width") != DESCRIPTOR_WIDTH:
        raise ValueError("unsupported learned checkpoint configuration")

    with np.load(sidecar_path, allow_pickle=False) as sidecar:
        required = {"asset_id", "source_asset_sha256", "row_ids", "descriptors"}
        if not required.issubset(sidecar.files):
            raise ValueError("descriptor sidecar is missing required arrays")
        asset_id = str(sidecar["asset_id"].item())
        asset_sha = str(sidecar["source_asset_sha256"].item())
        row_ids = sidecar["row_ids"].copy()
        sidecar_descriptors = sidecar["descriptors"].copy()
    if asset_id != ASSET_ID or asset_sha != FROZEN:
        raise ValueError("descriptor sidecar asset binding mismatch")
    if row_ids.dtype != np.int64 or row_ids.shape != (33511,) or not np.array_equal(row_ids, np.arange(33511, dtype=np.int64)):
        raise ValueError("descriptor sidecar must preserve original PLY row IDs 0..33510")
    if sidecar_descriptors.dtype != np.float32 or sidecar_descriptors.shape != (33511, DESCRIPTOR_WIDTH) or not np.isfinite(sidecar_descriptors).all():
        raise ValueError("descriptor sidecar values are invalid")
    if not np.array_equal(sidecar_descriptors, descriptors.numpy()):
        raise ValueError("descriptor sidecar does not exactly match checkpoint")
    return saved, sidecar_descriptors, {
        "checkpoint_sha256": sha(checkpoint_path), "sidecar_sha256": sha(sidecar_path),
        "source_row_count": len(row_ids), "row_ids_sha256": hashlib.sha256(row_ids.tobytes()).hexdigest(),
        "descriptor_sha256": hashlib.sha256(sidecar_descriptors.tobytes()).hexdigest(),
    }


def train_rows(train_manifest: Path, basis_path: Path, training_sha: str) -> list[dict]:
    if sha(train_manifest) != training_sha:
        raise ValueError("train-only manifest does not match checkpoint provenance")
    _, _, rows = load(train_manifest, basis_path)
    return rows


def run(args) -> None:
    output = args.output_dir.resolve()
    if output.exists():
        raise FileExistsError(output)
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS is required for real learned-feature inference")
    torch.set_num_threads(4)
    checkpoint_path = args.checkpoint.resolve()
    sidecar_path = (args.sidecar or checkpoint_path.with_name("learned-descriptors.npz")).resolve()
    basis_path, train_manifest = args.features.resolve(), args.train_manifest.resolve()
    saved, descriptor_array, binding = validate_checkpoint(checkpoint_path, sidecar_path, basis_path)
    config, provenance = saved["config"], saved["provenance"]
    training_sha = provenance["training_manifest_sha256"]

    if args.eval is not None:
        mode = "verified_eval_16"
        rows = evaluation(args.eval.resolve(), basis_path, training_sha)
        manifest_path = args.eval.resolve()
    else:
        mode = "train_only_4"
        rows = train_rows(train_manifest, basis_path, training_sha)
        manifest_path = train_manifest
    expected_count = 16 if mode == "verified_eval_16" else 4
    if len(rows) != expected_count:
        raise RuntimeError(f"unexpected {mode} row count: {len(rows)}")

    if sha(PLY) != FROZEN:
        raise RuntimeError("frozen PLY hash mismatch before inference")
    helper = load_helper()
    renderer = helper.source_receipt()
    if renderer != provenance.get("renderer"):
        raise ValueError("renderer source receipt differs from checkpoint")
    device = torch.device("mps")
    splats, raw = helper.load_splats(PLY, device)
    if len(raw) != 33511:
        raise RuntimeError("frozen PLY row count changed")
    opacity = torch.sigmoid(splats["initial_logits"]).detach()
    for key in ("means", "quats", "scales", "colors", "initial_logits"):
        splats[key] = splats[key].detach()
    before_geometry = geometry_receipt(splats, opacity)
    if not before_geometry["all_detached"]:
        raise RuntimeError("geometry must remain immutable/detached")

    descriptors = torch.from_numpy(descriptor_array).to(device)
    net = build(config["architecture"]).to(device)
    net.load_state_dict(saved["state_dict"]); net.eval()
    for row in rows:
        for key in ("raw", "alpha", "pre", "coverage", "teacher", "valid"):
            if row.get(key) is not None:
                row[key] = row[key].to(device)

    output.mkdir(parents=True)
    per_view = []
    with torch.inference_mode():
        for row in rows:
            synchronize(); projection_started = time.perf_counter()
            projected, projection_receipt = project_descriptors(
                helper, splats, opacity, descriptors, float(row["azimuth"]), row["coverage"])
            synchronize(); projection_seconds = time.perf_counter() - projection_started
            value = joint_input(row, projected)[None]
            synchronize(); model_started = time.perf_counter()
            prediction = net(value)
            synchronize(); model_seconds = time.perf_counter() - model_started
            prediction = prediction[0]
            path = output / f"nn-{tag(float(row['azimuth']))}.png"
            save(path, prediction)
            teacher_metrics = None
            if row.get("teacher") is not None and row.get("valid") is not None:
                _, teacher_metrics = losses(prediction[None], row, 0.005, 0.0)
            per_view.append({
                "id": row["id"], "azimuth": float(row["azimuth"]), "split": row["split"],
                "role": row.get("role", "teacher"), "prediction_sha256": sha(path),
                "projection_seconds": projection_seconds, "model_seconds": model_seconds,
                "projection": projection_receipt, "teacher_metrics": teacher_metrics,
            })
    synchronize()
    after_geometry = geometry_receipt(splats, opacity)
    ply_after = sha(PLY)
    if before_geometry != after_geometry or ply_after != FROZEN:
        raise RuntimeError("geometry or frozen PLY changed during inference")
    if mode == "train_only_4" and any(row["split"] != "train" for row in per_view):
        raise RuntimeError("train-only mode attempted a non-training output")
    if mode == "verified_eval_16":
        for row in per_view:
            if row["role"] == "novel" and row["teacher_metrics"] is not None:
                raise RuntimeError("novel row received invented teacher metrics")

    receipt = {
        "status": "completed_learned_feature_inference_no_quality_claim",
        "mode": mode, "rows": len(rows), "architecture": config["architecture"],
        "checkpoint_binding": binding,
        "manifest": {"path": repository_path(manifest_path), "sha256": sha(manifest_path)},
        "basis_metadata_sha256": sha(basis_path), "training_manifest_sha256": training_sha,
        "source": {"learned_infer.py_sha256": sha(Path(__file__))},
        "asset": {"id": "M013-A1", "sha256_before": FROZEN, "sha256_after": ply_after, "rows": len(raw)},
        "renderer": renderer, "geometry_before": before_geometry, "geometry_after": after_geometry,
        "timing_scope": {
            "projection_seconds": "synchronized three real Metal color passes plus detached-alpha unpremultiply; excludes model and PNG I/O",
            "model_seconds": "synchronized CNN/U-Net forward only; excludes projection and PNG I/O",
            "contention": args.contention_note,
        },
        "per_view": per_view,
        "limitations": [
            "Feasibility/quality-pilot output only; no adoption claim.",
            "A 500-step learned8 pilot differs from the 2000-step fixed-feature runs in both representation and exposure, so it is not a clean matched-causality comparison.",
        ],
    }
    (output / "inference.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"output": str(output), "mode": mode, "rows": len(rows), "checkpoint_sha256": binding["checkpoint_sha256"]}))


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("checkpoint", type=Path)
    result.add_argument("--sidecar", type=Path, help="defaults to learned-descriptors.npz beside checkpoint")
    result.add_argument("--features", type=Path, default=DEFAULT_CYCLE / "basis-001/metadata.json")
    result.add_argument("--train-manifest", type=Path, default=DEFAULT_CYCLE / "teacher/manifest-train.json")
    result.add_argument("--output-dir", type=Path, required=True)
    mode = result.add_mutually_exclusive_group()
    mode.add_argument("--train-only", action="store_true", help="explicit safe mode; also the default")
    mode.add_argument("--eval", type=Path, nargs="?", const=DEFAULT_CYCLE / "teacher/manifest-eval.json", help="explicitly enable verified 16-view evaluation")
    result.add_argument("--contention-note", default="MPS timing may be contended by concurrent official or pilot jobs; use only as a scoped run receipt")
    return result


if __name__ == "__main__":
    run(parser().parse_args())
