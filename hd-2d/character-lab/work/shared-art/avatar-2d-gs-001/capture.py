#!/usr/bin/env python3
"""Capture two avatar LGM PLYs with one fixed Metal-camera protocol."""

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import torch


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
LAB = ROOT / "hd-2d/character-lab"
SHARED = LAB / "work/shared-art"
sys.path[:0] = [str(LAB / "tools/gs-refine"), str(LAB / "tools/lgm-mps")]
import gs_refine as gs
import lgm_mps as lgm


SIZE = 256
FOVY = 49.1
RADIUS = 1.5
FACE_TARGET = (0.013, 0.323, 0.125)
FACE_RADIUS = 0.59
FACE_FOV = 30.0
INPUT_SHEETS = {
    "parallel": SHARED / "avatar-2d-002/aligned-views.png",
    "perspective": SHARED / "avatar-2d-002/projection-002/perspective-views.png",
}
VIEWS = ("front", "plus-x", "back", "minus-x")
AZIMUTHS = (0, 90, 180, -90)
EYE_BOXES = {
    "front": ((104, 49, 132, 77), (132, 49, 160, 77)),
    "plus-x": ((96, 49, 119, 77),),
    "minus-x": ((137, 49, 160, 77),),
    "back": ((98, 45, 164, 77),),
}
FACE_POSES = (("face-front", 0, 0), ("face-minus-35", -35, 0),
              ("face-plus-35", 35, 0), ("face-minus-90", -90, 0),
              ("face-plus-90", 90, 0), ("face-look-up", 0, -25))
BODY_POSES = (("body-oblique-front", 45, 0), ("body-oblique-rear", 135, 0))


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(8 * 1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def camera(azimuth, elevation, size, fovy, target=(0., 0., 0.), radius=RADIUS):
    az, el = map(math.radians, (azimuth, elevation))
    direction = torch.tensor((math.cos(el) * math.sin(az), math.sin(el), math.cos(el) * math.cos(az)))
    center = torch.tensor(target, dtype=torch.float32) + radius * direction
    backward = torch.nn.functional.normalize(center - torch.tensor(target, dtype=torch.float32), dim=0)
    right = torch.nn.functional.normalize(torch.linalg.cross(torch.tensor((0., 1., 0.)), backward), dim=0)
    up = torch.linalg.cross(backward, right)
    c2w = torch.eye(4)
    c2w[:3, :3] = torch.stack((right, up, backward), 1)
    c2w[:3, 3] = center
    view = torch.diag(torch.tensor((1., -1., -1., 1.))) @ torch.linalg.inv(c2w)
    focal = .5 * size / math.tan(math.radians(fovy) / 2)
    intrinsics = torch.tensor(((focal, 0., size / 2), (0., focal, size / 2), (0., 0., 1.)), dtype=torch.float32)
    return intrinsics, view, [float(value) for value in center]


def render(splats, intrinsics, view, size):
    rgb, alpha, info = gs.render(splats["means"], splats["quats"], splats["scales"],
        splats["initial_logits"].sigmoid(), None, intrinsics, view, size, size,
        colors=splats["colors"], background=(1., 1., 1.), backend="metal")
    return rgb, alpha, {"valid": int(info["valid_mask"].sum().item()), "intersections": int(info["isect_total"])}


def blue_footprints(image, boxes):
    rgb = np.asarray(image, dtype=np.int16)
    r, g, b = rgb.transpose(2, 0, 1)
    result = {}
    for threshold in (12, 20, 30):
        hit = (b - r > threshold) & (g - r > 9) & (b > 75)
        values = []
        for x0, y0, x1, y1 in boxes:
            y, x = np.nonzero(hit[y0:y1, x0:x1])
            values.append({"pixels": int(len(x)), "center_xy": [float(x.mean() + x0), float(y.mean() + y0)] if len(x) else None})
        result[str(threshold)] = values
    return result


def fp16_input(sheet):
    """Restore RGB from the actual float16 tensor submitted to LGM."""
    views, source = lgm.load_images(SimpleNamespace(sheet=sheet))
    network = lgm.preprocess(views).to(dtype=torch.float16).float()[0, :, :3]
    mean = torch.tensor(lgm.MEAN).view(1, 3, 1, 1)
    std = torch.tensor(lgm.STD).view(1, 3, 1, 1)
    rgb = (network * std + mean).clamp(0, 1).permute(0, 2, 3, 1)
    return rgb, source


def save_chart(path, rows, crop=None, tile=(300, 260)):
    width, height = tile
    header = 24
    chart = Image.new("RGB", (width * len(rows[0]), (height + header) * len(rows)), "#263341")
    draw = ImageDraw.Draw(chart)
    font = ImageFont.load_default(size=14)
    for row, entries in enumerate(rows):
        for column, (title, image) in enumerate(entries):
            x, y = column * width, row * (height + header)
            draw.text((x + 5, y + 4), title, fill="white", font=font)
            frame = image.crop(crop) if crop else image
            chart.paste(frame.resize(tile, Image.Resampling.NEAREST if crop else Image.Resampling.LANCZOS), (x, y + header))
    chart.save(path, compress_level=1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parallel_ply", type=Path)
    parser.add_argument("perspective_ply", type=Path)
    parser.add_argument("output_dir", type=Path, help="fresh directory")
    args = parser.parse_args()
    output = args.output_dir.resolve()
    models = {"parallel": args.parallel_ply.resolve(), "perspective": args.perspective_ply.resolve()}
    if output.exists() or not all(path.is_file() for path in models.values()) or not all(path.is_file() for path in INPUT_SHEETS.values()):
        raise FileExistsError("output must be fresh and both PLYs plus both input sheets must exist")
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS is required for this capture")
    output.mkdir(parents=True)
    receipt = {"protocol": {"native": {"size": SIZE, "fovy_degrees": FOVY, "radius": RADIUS,
                                           "background_rgb": [1, 1, 1], "views": list(VIEWS)},
                            "face": {"size": 512, "fovy_degrees": FACE_FOV, "target_xyz": FACE_TARGET,
                                     "radius": FACE_RADIUS, "poses": [row[0] for row in FACE_POSES]},
                            "body": {"size": 512, "fovy_degrees": FOVY, "target_xyz": [0, 0, 0],
                                     "radius": RADIUS, "poses": [row[0] for row in BODY_POSES]}},
               "renderer": gs.source_receipt(), "models": {}, "inputs": {}, "native_eye_footprints": {},
               "frames": {}, "cameras": {}}
    states, inputs, native, close, body = {}, {}, {}, {}, {}
    for tag in models:
        splats, raw = gs.load_splats(models[tag], torch.device("mps"))
        states[tag] = splats
        receipt["models"][tag] = {"path": str(models[tag].relative_to(ROOT)) if models[tag].is_relative_to(ROOT) else str(models[tag]),
                                  "sha256": sha256(models[tag]), "vertices": int(len(raw))}
        rgb, source = fp16_input(INPUT_SHEETS[tag])
        receipt["inputs"][tag] = {"sheet": {"path": str(INPUT_SHEETS[tag].relative_to(ROOT)), "sha256": sha256(INPUT_SHEETS[tag])},
                                  "lgm_load": source, "actual_tensor": "fp16 RGB restored after LGM normalize"}
        inputs[tag] = {}
        for index, name in enumerate(VIEWS):
            path = output / f"{tag}-input-{name}.png"
            gs.save_image(path, rgb[index])
            inputs[tag][name] = Image.open(path).convert("RGB")
            receipt["frames"][path.name] = sha256(path)
    with torch.inference_mode():
        for name, azimuth in zip(VIEWS, AZIMUTHS):
            k, view, position = camera(azimuth, 0, SIZE, FOVY)
            receipt["cameras"][name] = {"azimuth_degrees": azimuth, "elevation_degrees": 0, "position_xyz": position}
            for tag, splats in states.items():
                rgb, alpha, info = render(splats, k, view, SIZE)
                path = output / f"{tag}-native-{name}.png"
                gs.save_image(path, rgb)
                native.setdefault(tag, {})[name] = Image.open(path).convert("RGB")
                receipt["frames"][path.name] = sha256(path)
                receipt["native_eye_footprints"].setdefault(name, {})[tag] = {
                    "input": blue_footprints(inputs[tag][name], EYE_BOXES[name]),
                    "gs": blue_footprints(native[tag][name], EYE_BOXES[name]),
                    "renderer": info, "alpha_nonzero_pixels": int((alpha > .02).sum().item())}
        for name, azimuth, elevation in FACE_POSES:
            k, view, position = camera(azimuth, elevation, 512, FACE_FOV, FACE_TARGET, FACE_RADIUS)
            receipt["cameras"][name] = {"azimuth_degrees": azimuth, "elevation_degrees": elevation, "position_xyz": position}
            for tag, splats in states.items():
                rgb, _, _ = render(splats, k, view, 512)
                path = output / f"{tag}-{name}.png"
                gs.save_image(path, rgb); close.setdefault(tag, {})[name] = Image.open(path).convert("RGB")
                receipt["frames"][path.name] = sha256(path)
        for name, azimuth, elevation in BODY_POSES:
            k, view, position = camera(azimuth, elevation, 512, FOVY)
            receipt["cameras"][name] = {"azimuth_degrees": azimuth, "elevation_degrees": elevation, "position_xyz": position}
            for tag, splats in states.items():
                rgb, _, _ = render(splats, k, view, 512)
                path = output / f"{tag}-{name}.png"
                gs.save_image(path, rgb); body.setdefault(tag, {})[name] = Image.open(path).convert("RGB")
                receipt["frames"][path.name] = sha256(path)
    face_rows = []
    for view in ("front", "plus-x", "minus-x"):
        face_rows.append([(f"{view} parallel input", inputs["parallel"][view]),
                          (f"{view} parallel GS", native["parallel"][view]),
                          (f"{view} perspective input", inputs["perspective"][view]),
                          (f"{view} perspective GS", native["perspective"][view])])
    save_chart(output / "input-to-gs-face.png", face_rows, (82, 24, 174, 102), (220, 190))
    angle_rows = [[(f"{name} parallel", close["parallel"].get(name, body["parallel"].get(name))),
                   (f"{name} perspective", close["perspective"].get(name, body["perspective"].get(name)))]
                  for name, *_ in FACE_POSES + BODY_POSES]
    save_chart(output / "parallel-to-perspective-angles.png", angle_rows, None, (300, 300))
    for path in (output / "input-to-gs-face.png", output / "parallel-to-perspective-angles.png"):
        receipt["frames"][path.name] = sha256(path)
    (output / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"output": str(output), "parallel_vertices": receipt["models"]["parallel"]["vertices"],
                      "perspective_vertices": receipt["models"]["perspective"]["vertices"]}))


if __name__ == "__main__":
    main()
