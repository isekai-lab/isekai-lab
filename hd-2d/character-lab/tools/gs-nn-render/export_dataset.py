#!/usr/bin/env python3
"""Export the frozen branch-A Gaussian splat as an eight-view NN render set."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
GS_REFINE = ROOT / "hd-2d/character-lab/tools/gs-refine/gs_refine.py"
PLY = ROOT / "hd-2d/character-lab/work/shared-art/master-013/implementation/official-run-001/branch-a-infer/branch-a-flat-inferred.ply"
PLY_SHA256 = "400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a"
DEFAULT_OUTPUT = ROOT / "hd-2d/character-lab/work/nn-render/cycle-001/dataset-002"
AZIMUTHS = (0, 45, 90, 135, 180, 225, 270, 315)
SIZE = 256


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(8 * 1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def gs_helpers():
    spec = importlib.util.spec_from_file_location("frozen_gs_refine", GS_REFINE)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load GS helper: {GS_REFINE}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def save_alpha(save_image, path: Path, alpha: torch.Tensor) -> None:
    # The helper deliberately writes RGB PNGs; replicate actual alpha into RGB
    # so it remains directly inspectable without inventing a normal/depth map.
    save_image(path, alpha[..., None].expand(-1, -1, 3))


def contact_sheet(images: list[Path], destination: Path) -> None:
    sheet = Image.new("RGB", (SIZE * 4, SIZE * 2))
    for index, path in enumerate(images):
        with Image.open(path) as image:
            sheet.paste(image.convert("RGB"), ((index % 4) * SIZE, (index // 4) * SIZE))
    sheet.save(destination)


def export(output_dir: Path) -> None:
    output_dir = output_dir.resolve()
    if output_dir.exists():
        raise FileExistsError(f"refusing to overwrite existing dataset: {output_dir}")
    actual_hash = sha256(PLY)
    if actual_hash != PLY_SHA256:
        raise RuntimeError(f"frozen PLY hash mismatch: expected {PLY_SHA256}, got {actual_hash}")
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS is required for the frozen Metal renderer")

    output_dir.mkdir(parents=True)
    helpers = gs_helpers()
    device = torch.device("mps")
    splats, raw = helpers.load_splats(PLY, device)
    opacity = torch.sigmoid(splats["initial_logits"])
    rgb_files: list[Path] = []
    rows: list[dict] = []
    with torch.inference_mode():
        for row_id, azimuth in enumerate(AZIMUTHS):
            K, view, position = helpers.camera(float(azimuth))
            rgb, alpha, info = helpers.render(
                splats["means"], splats["quats"], splats["scales"], opacity, None,
                K, view, SIZE, SIZE, colors=splats["colors"], background=(1.0, 1.0, 1.0), backend="metal",
            )
            rgb_path = output_dir / f"rgb-{azimuth:03d}.png"
            alpha_path = output_dir / f"alpha-{azimuth:03d}.png"
            helpers.save_image(rgb_path, rgb)
            save_alpha(helpers.save_image, alpha_path, alpha)
            rgb_files.append(rgb_path)
            rows.append({
                "frame_id": row_id,
                "source_row_id": {"namespace": "asset:M013-A1:body:sourcePLYRow", "count": len(raw), "range_inclusive": [0, len(raw) - 1], "value": None, "note": "frame does not identify one GS point"},
                "azimuth_degrees": azimuth,
                "pose_id": "A1",
                "rgb_png": rgb_path.name,
                "alpha_png": alpha_path.name,
                "camera": {"K": K.tolist(), "view": view.tolist(), "position_xyz": position, "near_far": "unknown; helper camera does not establish clipping convention"},
                "colors": {"source": "PLY f_dc DC RGB", "encoding": "RGB 0..1; transfer/linearity not established", "background_rgb": [1.0, 1.0, 1.0]},
                "file_sha256": {"rgb": sha256(rgb_path), "alpha": sha256(alpha_path)},
                "render_validity": {"valid_splats": int(info["valid_mask"].sum().item()), "intersections": int(info["isect_total"])},
                "maps": {"alpha": {"present": True, "source": "renderer alpha"}, "depth": {"present": False, "reason": "not exported; no fake map"}, "normal": {"present": False, "reason": "not exported; no fake map"}},
            })
    torch.mps.synchronize()
    contact = output_dir / "contact-rgb-2x4.png"
    contact_sheet(rgb_files, contact)
    metadata = {
        "schema_version": 2,
        "dataset_id": "nn-render/cycle-001/dataset-002",
        "frozen_input": {"path": str(PLY.relative_to(ROOT)), "sha256": actual_hash, "vertices": len(raw)},
        "renderer": helpers.source_receipt(),
        "helper": {"path": str(GS_REFINE.relative_to(ROOT)), "sha256": sha256(GS_REFINE)},
        "canonical_transform": {"name": "native", "matrix_4x4": [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], "handedness": "right", "up_axis": "Y", "origin": "centered", "normalization": "none", "foot_height": "pending integration"},
        "pose": {"id": "A1", "frozen": True, "time": 0, "static": True},
        "point_identity": {"namespace": "asset:M013-A1:body:sourcePLYRow", "range_inclusive": [0, len(raw) - 1], "static_bind": True},
        "image": {"width": SIZE, "height": SIZE, "rgb": "PNG RGB", "alpha": "PNG grayscale encoded as replicated RGB"},
        "contact_sheet": {"path": contact.name, "layout": "4 columns x 2 rows", "labelled": False, "order_row_major_azimuths": list(AZIMUTHS)},
        "map_validity": {"alpha": "rendered", "depth": "not exported/unknown", "normal": "not exported/unknown", "material_id": "unsupported", "part_id": "unsupported", "motion_features": "unsupported", "canonical_position_features": "not exported"},
        "rows": rows,
    }
    with (output_dir / "metadata.json").open("x", encoding="utf-8") as destination:
        json.dump(metadata, destination, indent=2)
        destination.write("\n")
    print(json.dumps({"output": str(output_dir), "rows": len(rows), "contact_sheet": contact.name}))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    export(parser.parse_args().output_dir)


if __name__ == "__main__":
    main()
