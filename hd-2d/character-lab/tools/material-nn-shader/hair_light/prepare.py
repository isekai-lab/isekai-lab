#!/usr/bin/env python3
"""Prepare an inspectable semantic hair gate and proxy head normals.

This stage uses no appearance target.  The gate is calibrated only from the
existing weak cardinal GS material seeds, original foreground colour, alpha,
and canonical vertical position.  Ellipsoid normals/tangents are an explicit
geometric proxy, not recovered GS surface normals.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ANGLES = ("000", "022p5", "045", "067p5", "090", "112p5", "135", "157p5",
          "180", "202p5", "225", "247p5", "270", "292p5", "315", "337p5")
PICKS = ("000", "090", "180", "270", "045", "135", "225", "315")


def root_from(here: Path) -> Path:
    for parent in (here, *here.parents):
        if (parent / "package.json").is_file() and (parent / "hd-2d").is_dir():
            return parent
    raise RuntimeError(f"repository root not found from {here}")


ROOT = root_from(Path(__file__).resolve())
BASIS = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002/basis-001"
SEEDS = ROOT / "hd-2d/character-lab/work/material-nn-shader/demo-001/inputs/material-seeds.json"


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def rgb(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"), np.float32) / 255.0


def alpha(tag: str) -> np.ndarray:
    return rgb(BASIS / f"alpha-{tag}.png")[..., 0]


def xyz(tag: str) -> np.ndarray:
    return np.load(BASIS / f"pre64-{tag}.npy", allow_pickle=False)[..., :3].astype(np.float32)


def unmatte(raw: np.ndarray, a: np.ndarray) -> np.ndarray:
    """Basis RGB is already white-matted; undo that once for classification."""
    return np.clip((raw - (1.0 - a[..., None])) / np.maximum(a[..., None], 0.05), 0, 1)


def dilate(mask: np.ndarray, radius: int = 1) -> np.ndarray:
    padded = np.pad(mask, radius)
    out = np.zeros_like(mask)
    for dy in range(radius * 2 + 1):
        for dx in range(radius * 2 + 1):
            out |= padded[dy:dy + mask.shape[0], dx:dx + mask.shape[1]]
    return out


def save(array: np.ndarray, path: Path) -> None:
    if array.ndim == 2:
        array = np.repeat(array[..., None], 3, axis=2)
    Image.fromarray(np.clip(array * 255 + .5, 0, 255).astype(np.uint8), "RGB").save(path)


def seed_pixels() -> tuple[np.ndarray, np.ndarray]:
    doc = json.loads(SEEDS.read_text())
    pos, neg = [], []
    for anchor in doc["gs_anchors"]:
        if anchor["split"] != "train":
            continue
        tag = anchor["view_id"]
        raw, a, p = rgb(BASIS / f"rgb-{tag}.png"), alpha(tag), xyz(tag)
        fg = unmatte(raw, a)
        for item in anchor["seed_boxes"]:
            x, y, w, h = item["box"]
            valid = a[y:y+h, x:x+w] > .2
            values = np.c_[fg[y:y+h, x:x+w][valid], p[y:y+h, x:x+w, 1][valid]]
            (pos if item["material"] == "hair" else neg).append(values)
    return np.concatenate(pos), np.concatenate(neg)


def gate_parameters() -> dict:
    pos, neg = seed_pixels()
    # Weak boxes are not exact boundaries. Quantiles plus a documented colour
    # margin retain the seeded hair material without turning boxes into masks.
    lo = np.quantile(pos[:, :3], .01, axis=0) - .025
    hi = np.quantile(pos[:, :3], .99, axis=0) + .025
    height_min = float(np.quantile(pos[:, 3], .01) - .025)
    return {
        "foreground_rgb_low": np.clip(lo, 0, 1).tolist(),
        "foreground_rgb_high": np.clip(hi, 0, 1).tolist(),
        "canonical_height_min_encoded": height_min,
        "positive_seed_pixels": int(len(pos)),
        "negative_seed_pixels": int(len(neg)),
        "positive_rgb_median": np.median(pos[:, :3], axis=0).tolist(),
        "positive_height_quantiles": np.quantile(pos[:, 3], [.01, .5, .99]).tolist(),
        "negative_height_quantiles": np.quantile(neg[:, 3], [.01, .5, .99]).tolist(),
    }


def make_gate(tag: str, params: dict) -> np.ndarray:
    raw, a, p = rgb(BASIS / f"rgb-{tag}.png"), alpha(tag), xyz(tag)
    fg = unmatte(raw, a)
    lo, hi = np.asarray(params["foreground_rgb_low"]), np.asarray(params["foreground_rgb_high"])
    core = (a > .1) & (p[..., 1] >= params["canonical_height_min_encoded"])
    core &= np.all((fg >= lo) & (fg <= hi), axis=-1)
    # One-pixel semantic growth is constrained by a looser material colour box
    # and head height, so boots/pouch/skin cannot enter through connectivity.
    loose = (a > .1) & (p[..., 1] >= params["canonical_height_min_encoded"] - .015)
    loose &= np.all((fg >= lo - .04) & (fg <= hi + .04), axis=-1)
    return core | (dilate(core, 1) & loose)


def ellipsoid(gates: dict[str, np.ndarray]) -> dict:
    points = []
    for tag in ANGLES:
        p = xyz(tag) * 2 - 1
        points.append(p[gates[tag]])
    cloud = np.concatenate(points)
    center = np.median(cloud, axis=0)
    radii = np.quantile(np.abs(cloud - center), .98, axis=0) * 1.08
    return {"center_xyz": center.tolist(), "radii_xyz": radii.tolist(),
            "samples_all_16": int(len(cloud))}


def proxy_fields(tag: str, gate: np.ndarray, model: dict) -> tuple[np.ndarray, np.ndarray]:
    p = xyz(tag) * 2 - 1
    center, radii = np.asarray(model["center_xyz"]), np.asarray(model["radii_xyz"])
    normal = (p - center) / np.maximum(radii * radii, 1e-6)
    normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-6)
    up = np.array([0., 1., 0.], np.float32)
    tangent = up - normal * np.sum(normal * up, axis=-1, keepdims=True)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=-1, keepdims=True), 1e-6)
    normal[~gate] = 0; tangent[~gate] = 0
    return normal.astype(np.float32), tangent.astype(np.float32)


def contact(out: Path) -> None:
    font = ImageFont.load_default(); cell = 256; title = 18
    sheet = Image.new("RGB", (cell * 4, (cell + title) * len(PICKS)), "white")
    draw = ImageDraw.Draw(sheet)
    kinds = ("overlay", "mask", "normal", "tangent")
    for y, tag in enumerate(PICKS):
        for x, kind in enumerate(kinds):
            image = Image.open(out / f"{kind}-{tag}.png").convert("RGB")
            sheet.paste(image, (x * cell, y * (cell + title)))
            draw.text((x * cell + 3, y * (cell + title) + cell + 2),
                      f"{tag.replace('p5','.5')} {kind}", fill=(20, 20, 20), font=font)
    sheet.save(out / "contact-mask-proxy-8.png")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args(); out = args.output.resolve()
    if out.exists():
        raise RuntimeError(f"refuse to overwrite {out}")
    out.mkdir(parents=True); (out / "source").mkdir()
    shutil.copy2(Path(__file__), out / "source" / "prepare.py")
    command = {"argv": sys.argv, "cwd": str(Path.cwd().resolve().relative_to(ROOT)),
               "source_sha256": sha(out / "source" / "prepare.py")}
    (out / "command.json").write_text(json.dumps(command, indent=2) + "\n")
    params = gate_parameters(); gates = {tag: make_gate(tag, params) for tag in ANGLES}
    proxy = ellipsoid(gates)
    rows = []
    for tag in ANGLES:
        gate = gates[tag]; normal, tangent = proxy_fields(tag, gate, proxy)
        raw = rgb(BASIS / f"rgb-{tag}.png"); overlay = raw.copy()
        overlay[gate] = overlay[gate] * .35 + np.array([1., .25, .75]) * .65
        save(gate.astype(np.float32), out / f"mask-{tag}.png")
        save(overlay, out / f"overlay-{tag}.png")
        save((normal + 1) * .5 * gate[..., None], out / f"normal-{tag}.png")
        save((tangent + 1) * .5 * gate[..., None], out / f"tangent-{tag}.png")
        np.savez_compressed(out / f"proxy-{tag}.npz", mask=gate, normal=normal, tangent=tangent)
        rows.append({"angle": tag, "hair_pixels": int(gate.sum()),
                     "raw_sha256": sha(BASIS / f"rgb-{tag}.png"),
                     "proxy_sha256": sha(out / f"proxy-{tag}.npz")})
    contact(out)
    report = {
        "experiment": "material-hair-light-001 prefit gate/proxy review",
        "status": "prefit_review_only_no_appearance_target_used",
        "source_sha256": command["source_sha256"],
        "basis_metadata_sha256": sha(BASIS / "metadata.json"),
        "seed_source": str(SEEDS.relative_to(ROOT)), "seed_source_sha256": sha(SEEDS),
        "classification": "white-matte undone once; weak-seed RGB range plus canonical head height; no screen rectangles at inference",
        "proxy_disclosure": "single ellipsoid gradient and projected world-up tangent; approximate, not true GS normals or hair flow",
        "gate_parameters": params, "ellipsoid": proxy, "rows": rows,
    }
    (out / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"output": str(out.relative_to(ROOT)), "hair_pixels": {r["angle"]: r["hair_pixels"] for r in rows}, "source_sha256": command["source_sha256"]}))


if __name__ == "__main__":
    main()
