"""Compare the two Idol runs with the same rendering and review crops."""

import argparse
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "idol-lgm-001"))
from compare import ANGLES, sheet


SETTINGS = ("original_input_sha256", "snapshots", "sdk_revision", "device", "dinov3_dtype",
            "python_packages", "mode", "num_gaussians", "seed", "query_rows_per_attention_block",
            "cfg_strength", "rescale_t")


def receipt(directory):
    record = json.loads((directory / "receipt.json").read_text())
    for name, digest in record["files"].items():
        if hashlib.sha256((directory / name).read_bytes()).hexdigest() != digest:
            raise ValueError(f"Digest mismatch for {directory / name}")
    return record


def gray_head_pixels(directory, view):
    # Match the fixed head window used for the first comparison. This measures
    # a visible color difference, not the completeness of the hair geometry.
    with Image.open(directory / f"idol-{view}.png") as rendered:
        rgb = np.asarray(rendered.convert("RGB"), dtype=np.int16)[32:178, 215:425]
    with Image.open(directory / f"idol-{view}-alpha.png") as rendered_alpha:
        alpha = np.asarray(rendered_alpha.convert("L"))[32:178, 215:425]
    high, low = rgb.max(axis=2), rgb.min(axis=2)
    solid = alpha >= 200
    gray = (high - low <= 18) & (high < 155) & (low > 40)
    count = int(solid.sum())
    hits = int((solid & gray).sum())
    return {"gray_pixels": hits, "covered_pixels": count, "gray_fraction": hits / count if count else None}


def run(args):
    baseline = receipt(args.baseline)
    candidate = receipt(args.candidate)
    if (baseline["steps"], candidate["steps"]) != (10, 50):
        raise ValueError("Expected 10- and 50-step Idol receipts")
    unmatched = [setting for setting in SETTINGS if baseline[setting] != candidate[setting]]
    if unmatched:
        raise ValueError(f"Unmatched generation settings: {unmatched}")
    baseline_review = receipt(args.baseline_review)
    candidate_review = receipt(args.candidate_review)
    for inference, review in ((baseline, baseline_review), (candidate, candidate_review)):
        if inference["files"]["hero.ply"] != review["idol_ply_sha256"]:
            raise ValueError("The review did not use the inference PLY")
    for setting in ("renderer", "lgm_ply_sha256", "lgm_sheet_sha256"):
        if baseline_review[setting] != candidate_review[setting]:
            raise ValueError(f"Unmatched review setting: {setting}")
    for setting in ("fovy_degrees", "size", "azimuths", "pitch_degrees"):
        if baseline_review["orbit"][setting] != candidate_review["orbit"][setting]:
            raise ValueError(f"Unmatched orbit setting: {setting}")
    args.output.mkdir(parents=True, exist_ok=False)
    dirs = (("10 steps", args.baseline_review), ("50 steps", args.candidate_review))
    rows = [[(f"{view} | {label}", directory / f"idol-{view}.png")
             for label, directory in dirs] for view in ANGLES]
    sheet(args.output / "faces-10-vs-50.png", rows, (320, 210), face=True)
    sheet(args.output / "full-10-vs-50.png",
          [row for row, view in zip(rows, ANGLES) if view in ("front", "minus-x", "plus-x", "back")],
          (280, 280))
    result = {
        "fixed_generation_settings": {name: candidate[name] for name in SETTINGS},
        "prepared_input_digest_matches": baseline["files"]["idol-input.png"] == candidate["files"]["idol-input.png"],
        "posterior_color_measurement": {
            label: {view: gray_head_pixels(directory, view)
                    for view in ("front", "minus-x", "plus-x", "back")}
            for label, directory in dirs},
        "inference_elapsed_seconds": {"10 steps": baseline["elapsed_seconds"],
                                      "50 steps": candidate["elapsed_seconds"]},
        "files": {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                  for path in sorted(args.output.glob("*.png"))},
    }
    (args.output / "receipt.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("baseline", "candidate", "baseline_review", "candidate_review", "output"):
        parser.add_argument(name, type=Path)
    run(parser.parse_args())
