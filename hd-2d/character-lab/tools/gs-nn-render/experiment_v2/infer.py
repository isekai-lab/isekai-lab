#!/usr/bin/env python3
"""Fresh-process inference over the verified cycle-002 evaluation manifest."""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

from model import build
from train import load, losses, make_input, resolve, sha, validate_basis, verify_admitted_sample


def save(path: Path, value: torch.Tensor) -> None:
    pixels = (value.detach().cpu().clamp(0, 1).permute(1, 2, 0).numpy() * 255 + 0.5).astype(np.uint8)
    Image.fromarray(pixels).save(path)


def tag(angle: float) -> str:
    return f"{int(angle):03d}" if angle.is_integer() else f"{int(angle):03d}p5"


def evaluation(path: Path, basis_path: Path, checkpoint_training_sha: str) -> list[dict]:
    path, basis_path = path.resolve(), basis_path.resolve()
    manifest = json.loads(path.read_text())
    base = path.parent
    if manifest.get("version") != 1 or not isinstance(manifest.get("samples"), list):
        raise ValueError("requires v1 evaluation manifest")
    training_path = resolve(base, manifest.get("training_manifest", ""))
    if not training_path.is_file() or sha(training_path) != manifest.get("training_manifest_sha256"):
        raise ValueError("evaluation training_manifest hash mismatch")
    if sha(training_path) != checkpoint_training_sha:
        raise ValueError("evaluation manifest is not linked to checkpoint training data")
    declared_basis = resolve(base, manifest.get("basis_metadata", ""))
    if not declared_basis.is_file() or sha(declared_basis) != sha(basis_path):
        raise ValueError("evaluation basis does not hash-match --features")

    training_json, _, _ = load(training_path, basis_path)
    _, basis_rows = validate_basis(basis_path)
    samples = manifest["samples"]
    ids = [sample.get("id") for sample in samples]
    angles = [float(sample["azimuth"]) for sample in samples]
    if len(samples) != 16 or len(set(ids)) != 16 or len(set(angles)) != 16 or set(angles) != {i * 22.5 for i in range(16)}:
        raise ValueError("evaluation requires one unique row for every basis angle")

    expected_train = {float(sample["azimuth"]): sample for sample in training_json["samples"]}
    teacher_angles, regression_angles, novel_angles = set(), set(), set()
    rows = []
    teacher_keys = ("id", "azimuth", "split", "role", "admitted", "teacher", "audit", "validity_mask", "teacher_sha256", "audit_sha256", "validity_mask_sha256")
    for sample, angle in zip(samples, angles):
        role, split = sample.get("role"), sample.get("split")
        if role == "novel":
            if split != "novel" or sample.get("admitted") or sample.get("teacher") is not None or sample.get("audit") is not None:
                raise ValueError("novel rows must be teacher-free and unadmitted")
            teacher = valid = None
            novel_angles.add(angle)
        elif role == "teacher" and split in ("train", "regression_test"):
            teacher, valid, _ = verify_admitted_sample(base, sample)
            if split == "train":
                source = expected_train.get(angle)
                if source is None or any(sample.get(key) != source.get(key) for key in teacher_keys):
                    raise ValueError("evaluation train row differs from frozen training manifest")
                teacher_angles.add(angle)
            else:
                regression_angles.add(angle)
        else:
            raise ValueError("invalid evaluation role/split")
        basis = basis_rows[angle]
        rows.append({
            "id": sample["id"], "azimuth": angle, "split": split, "role": role,
            "raw": basis["raw"], "alpha": basis["alpha"], "pre": basis["pre"],
            "coverage": basis["coverage"], "teacher": teacher, "valid": valid,
        })
    if teacher_angles != {0.0, 90.0, 180.0, 270.0} or regression_angles != {45.0, 135.0, 225.0, 315.0}:
        raise ValueError("teacher split angles do not match the frozen evaluation policy")
    if novel_angles != {22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5}:
        raise ValueError("novel angle set does not match the frozen evaluation policy")
    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path, help="verified manifest-eval.json")
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--features", type=Path, required=True, help="cycle-002 basis metadata.json")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--device", choices=("cpu", "mps"), default="cpu")
    args = parser.parse_args()
    output = args.output_dir.resolve()
    if output.exists(): raise FileExistsError(output)
    if args.device == "mps" and not torch.backends.mps.is_available(): raise RuntimeError("MPS unavailable")

    torch.set_num_threads(4)
    checkpoint_path, basis_path = args.checkpoint.resolve(), args.features.resolve()
    saved = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    config = saved["config"]
    provenance = saved.get("provenance", {})
    training_sha = provenance.get("training_manifest_sha256", config.get("training_manifest_sha256"))
    basis_sha = provenance.get("basis_metadata_sha256", config.get("basis_metadata_sha256"))
    if training_sha is None or basis_sha != sha(basis_path):
        raise ValueError("checkpoint provenance mismatch")
    expected_model_source = provenance.get("sources", {}).get("model.py")
    if expected_model_source and expected_model_source != sha(Path(__file__).with_name("model.py")):
        raise ValueError("checkpoint model source differs from inference model source")
    rows = evaluation(args.manifest, basis_path, training_sha)

    device = torch.device(args.device)
    for row in rows:
        for key in ("raw", "alpha", "pre", "coverage", "teacher", "valid"):
            if row[key] is not None: row[key] = row[key].to(device)
        row["input"] = make_input(row, config["feature_mode"], config["max_frequency"])[0]
    net = build(config["architecture"]).to(device)
    net.load_state_dict(saved["state_dict"]); net.eval()
    output.mkdir(parents=True)

    # Warm-up is outside all reported timings. Each reported duration is model-only.
    with torch.inference_mode(): net(rows[0]["input"][None])
    if device.type == "mps": torch.mps.synchronize()
    report = []
    with torch.inference_mode():
        for row in rows:
            if device.type == "mps": torch.mps.synchronize()
            started = time.perf_counter()
            prediction = net(row["input"][None])
            if device.type == "mps": torch.mps.synchronize()
            duration = time.perf_counter() - started
            prediction = prediction[0]
            output_path = output / f"nn-{tag(row['azimuth'])}.png"
            save(output_path, prediction)
            metrics = None
            if row["role"] == "teacher":
                _, metrics = losses(prediction[None], row, config["tv_weight"], config["edge_weight"])
            report.append({
                "id": row["id"], "split": row["split"], "role": row["role"], "azimuth": row["azimuth"],
                "prediction_sha256": sha(output_path), "model_inference_seconds": duration, "teacher_metrics": metrics,
            })
    receipt = {
        "status": "fresh_checkpoint_inference", "checkpoint_sha256": sha(checkpoint_path),
        "evaluation_manifest_sha256": sha(args.manifest), "basis_metadata_sha256": sha(basis_path),
        "sources": {"infer.py": sha(Path(__file__)), "model.py": sha(Path(__file__).with_name("model.py"))},
        "config": config, "timing_scope": "synchronized warmed model forward only; excludes PNG I/O",
        "per_view": report,
    }
    (output / "inference.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
