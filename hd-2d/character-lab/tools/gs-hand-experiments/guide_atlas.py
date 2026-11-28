"""Render calibrated hand-only 2x2 guide atlases for the master-007 geometry."""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw

import common
from metal_gauss import render

SIZE = 512
ATLAS_SIZE = 1024
RADIUS = 0.22
FOV = 42.0
VIEWS = (("top", np.array([0.0, 1.0, 0.0])), ("bottom", np.array([0.0, -1.0, 0.0])), ("front", np.array([0.0, 0.0, 1.0])), ("back", np.array([0.0, 0.0, -1.0])))


def camera(target: np.ndarray, direction: np.ndarray, device: torch.device):
    direction = direction / np.linalg.norm(direction)
    position = target + direction * RADIUS
    forward = torch.tensor(direction, dtype=torch.float32)
    up_seed = torch.tensor([0.0, 0.0, 1.0]) if abs(direction[1]) > 0.9 else torch.tensor([0.0, 1.0, 0.0])
    right = torch.linalg.cross(up_seed, forward)
    right /= right.norm()
    up = torch.linalg.cross(forward, right)
    c2w = torch.eye(4)
    c2w[:3, :3] = torch.stack((right, up, forward), 1)
    c2w[:3, 3] = torch.tensor(position, dtype=torch.float32)
    gl_to_cv = torch.diag(torch.tensor([1.0, -1.0, -1.0, 1.0]))
    view = (gl_to_cv @ torch.linalg.inv(c2w)).to(device)
    focal = 0.5 * SIZE / math.tan(0.5 * math.radians(FOV))
    k = torch.tensor([[focal, 0, SIZE / 2], [0, focal, SIZE / 2], [0, 0, 1]], dtype=torch.float32, device=device)
    return k, view, {"target": target.tolist(), "position": position.tolist(), "direction_from_target": direction.tolist(), "radius": RADIUS, "fovy_degrees": FOV, "width": SIZE, "height": SIZE, "K": k.cpu().tolist(), "world_to_cv": view.cpu().tolist()}


def landmarks(parameters: dict):
    side, y = parameters["side"], parameters["center_y"]
    result = {"wrist_attachment": [side * parameters["wrist_overlap_u"], y, 0.0], "wrist_center": [side * parameters["wrist_u"], y, 0.0], "palm_center": [side * (parameters["wrist_u"] + parameters["palm_end_u"]) / 2, y, 0.0]}
    for index, (tip, w) in enumerate(zip(parameters["finger_tip_u"], parameters["finger_centers_w"]), 1):
        result[f"finger_{index}_tip"] = [side * tip, y, w]
    thumb = parameters["thumb"]
    result["thumb_tip"] = [side * thumb["end_u"], y, thumb["end_w"]]
    return result


def project(point, k: torch.Tensor, view: torch.Tensor):
    p = torch.tensor([*point, 1.0], dtype=torch.float32, device=view.device)
    cv = (view @ p)[:3]
    pixel = k @ cv
    return [float((pixel[0] / pixel[2]).cpu()), float((pixel[1] / pixel[2]).cpu()), float(cv[2].cpu())]


def subset_splats(splats: dict, rows: torch.Tensor):
    return {key: splats[key][rows] for key in ("means", "quats", "scales", "colors", "initial_logits")}


def save_rgb(path: Path, rgb: torch.Tensor):
    pixels = np.clip(rgb.detach().float().cpu().numpy() * 255 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(pixels).save(path)


def command_render(args):
    candidate = args.candidate.resolve()
    receipt_path = candidate.parent / "receipt.json"
    receipt = json.loads(receipt_path.read_text())
    candidate_sha = common.sha256(candidate)
    allowed_sha = {receipt["candidate"]["sha256"]}
    controlled_path = candidate.parent / "controlled-addendum.json"
    if controlled_path.is_file():
        allowed_sha.add(json.loads(controlled_path.read_text()).get("output", {}).get("sha256"))
    if candidate_sha not in allowed_sha:
        raise common.ContractError("candidate drift/unrecognized additive candidate")
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS unavailable")
    out.mkdir(parents=True)
    device = torch.device("mps")
    splats, _ = common.surface.old.load_splats(candidate, device)
    hand_receipts = {hand["name"]: hand for hand in receipt["hands"]}
    atlas_receipt = {"status": "complete", "candidate_sha256": candidate_sha, "renderer_revision": common.surface.old.SOURCE_REV, "device": "mps", "backend": "metal", "views": {}, "atlases": {}, "role": "calibrated actual-geometry guide; separate from identity/source art"}
    for hand_name in ("left", "right"):
        hand = hand_receipts[hand_name]
        rows_np = np.asarray(hand["replacement_indices"], dtype=np.int64)
        rows = torch.tensor(rows_np, dtype=torch.long, device=device)
        hs = subset_splats(splats, rows)
        target = hs["means"].mean(0).detach().cpu().numpy()
        marks = landmarks(hand["parameters"])
        panels = []
        atlas_receipt["views"][hand_name] = {}
        for view_name, direction in VIEWS:
            k, view, camera_receipt = camera(target, direction, device)
            rgb, alpha, info = render(hs["means"], hs["quats"], hs["scales"], torch.sigmoid(hs["initial_logits"]), None, k, view, SIZE, SIZE, colors=hs["colors"], background=(1.0, 1.0, 1.0), backend="metal")
            torch.mps.synchronize()
            path = out / f"{hand_name}_{view_name}.png"
            save_rgb(path, rgb)
            mask = alpha.detach().cpu().numpy() > 0.02
            ys, xs = np.nonzero(mask)
            if not len(xs):
                raise common.ContractError(f"empty render {hand_name}/{view_name}")
            bbox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
            projected = {name: {"world_xyz": point, "pixel_xy_depth": project(point, k, view)} for name, point in marks.items()}
            atlas_receipt["views"][hand_name][view_name] = {"path": path.name, "sha256": common.sha256(path), "camera": camera_receipt, "alpha_bbox_xyxy": bbox, "alpha_pixels": int(mask.sum()), "landmarks": projected, "valid_splats": int(info["valid_mask"].sum().item()), "source_rows": rows_np.tolist()}
            panels.append((view_name, Image.open(path).convert("RGB")))
        atlas = Image.new("RGB", (ATLAS_SIZE, ATLAS_SIZE), "white")
        draw = ImageDraw.Draw(atlas)
        for index, (view_name, panel) in enumerate(panels):
            x, y = (index % 2) * SIZE, (index // 2) * SIZE
            atlas.paste(panel, (x, y))
            draw.rectangle((x + 8, y + 8, x + 92, y + 30), fill="white")
            draw.text((x + 12, y + 11), view_name, fill="black")
        atlas_path = out / f"guide-atlas-{hand_name}.png"
        atlas.save(atlas_path)
        atlas_receipt["atlases"][hand_name] = {"path": atlas_path.name, "sha256": common.sha256(atlas_path), "width": ATLAS_SIZE, "height": ATLAS_SIZE, "layout": [["top", "bottom"], ["front", "back"]]}
    common.write_json(out / "receipt.json", atlas_receipt)
    print(json.dumps({"status": "complete", "output": str(out), "atlases": atlas_receipt["atlases"]}))


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--candidate", type=Path, required=True)
    result.add_argument("--output-dir", type=Path, required=True)
    return result


if __name__ == "__main__":
    arguments = parser().parse_args()
    command_render(arguments)
