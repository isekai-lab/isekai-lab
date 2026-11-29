"""Render Idol and the four-view LGM baseline at corresponding orbit angles."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import sys
from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps
from plyfile import PlyData, PlyElement
import torch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "avatar-2d-gs-001"))
import capture

ANGLES = {"front": 0, "minus-35": -35, "minus-60": -60, "minus-x": -90,
          "plus-35": 35, "plus-60": 60, "plus-x": 90, "back": 180}
VIEWS = tuple(zip(capture.VIEWS, capture.AZIMUTHS))
SIZE = 640
UP = np.array([0., -1., 0.])
FOV = 49.1


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_idol(path, compatible, device):
    vertices = PlyData.read(path)["vertex"].data
    fields = ("x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
              "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3")
    missing = set(fields) - set(vertices.dtype.names or ())
    if missing:
        raise ValueError(f"Idol PLY missing {sorted(missing)}")
    data = np.empty(len(vertices), dtype=[(name, "<f4") for name in fields])
    for name in fields:
        data[name] = vertices[name]
    # Keep all splats and their stored values, omitting the unused PLY normals.
    with compatible.open("xb") as output:
        PlyData([PlyElement.describe(data, "vertex")], byte_order="<").write(output)
    return capture.gs.load_splats(compatible, device)


def idol_camera(yaw, pitch, radius, fov, target, size, azimuth=0):
    # Idol predicts from the internal z-up axis. The SDK exports each Gaussian
    # by the same +90° X rotation, which maps the positive up axis to -Y.
    angle = yaw - math.radians(azimuth)
    forward = np.array([math.sin(angle), 0., math.cos(angle)])
    away = forward * math.cos(pitch) + UP * math.sin(pitch)
    right = np.cross(UP, away)
    right /= np.linalg.norm(right)
    vertical = np.cross(away, right)
    center = target + radius * away
    rotation = np.stack([right, -vertical, -away])
    view = np.eye(4)
    view[:3, :3] = rotation
    view[:3, 3] = -rotation @ center
    focal = size * .5 / math.tan(math.radians(fov / 2))
    intrinsics = [[focal, 0., size / 2], [0., focal, size / 2], [0., 0., 1.]]
    return torch.tensor(intrinsics, dtype=torch.float32), torch.tensor(view, dtype=torch.float32)


def render(splats, camera, size, output=None):
    rgb, alpha, stats = capture.render(splats, *camera, size)
    if output:
        capture.gs.save_image(output, rgb)
        coverage = (alpha.detach().cpu().numpy().clip(0, 1) * 255 + .5).astype(np.uint8)
        Image.fromarray(coverage).save(output.with_name(f"{output.stem}-alpha.png"))
    points = np.argwhere(alpha.detach().cpu().numpy() >= .5)
    if len(points) == 0:
        raise ValueError("Camera sees no opaque silhouette")
    lo, hi = points.min(axis=0)[::-1], points.max(axis=0)[::-1] + 1
    return [int(x) for x in (*lo, *hi)], stats


def framing(idol, lgm, source_camera):
    _, reference_alpha, _ = capture.render(lgm, *capture.camera(0., 0., 256, FOV)[:2], 256)
    foreground = np.argwhere(reference_alpha.detach().cpu().numpy() >= .5)
    reference_height = int(foreground[:, 0].max() - foreground[:, 0].min() + 1)
    means = idol["means"].detach().cpu().numpy()
    opacity = idol["initial_logits"].sigmoid().detach().cpu().numpy()
    lo, hi = np.quantile(means[opacity >= .10], [.02, .98], axis=0)
    target = (lo + hi) / 2
    radius = 1.5 * (hi[1] - lo[1])
    # Refine framing from the front silhouette, never changing the geometry.
    for _ in range(2):
        box, _ = render(idol, idol_camera(source_camera["yaw"], 0, radius, FOV, target, 256), 256)
        radius *= (box[3] - box[1]) / reference_height
    return target, float(radius), reference_height


def image(path):
    with Image.open(path) as opened:
        rgba = opened.convert("RGBA")
        return Image.alpha_composite(Image.new("RGBA", rgba.size, "white"), rgba).convert("RGB")


def sheet(path, rows, tile, face=False):
    width, height = tile
    header = 25
    count = len(rows[0])
    canvas = Image.new("RGB", (count * width, len(rows) * (height + header)), "#263341")
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default(size=14)
    for row, entries in enumerate(rows):
        for column, (label, source) in enumerate(entries):
            subject = image(source)
            if face:
                size = subject.width
                subject = subject.crop(tuple(round(size * v) for v in (.20, .0, .80, .42)))
            thumbnail = ImageOps.contain(subject, (width, height), Image.Resampling.LANCZOS)
            x, y = column * width, row * (height + header)
            draw.text((x + 8, y + 5), label, fill="white", font=font)
            draw.rectangle((x, y + header, x + width - 1, y + header + height - 1), fill="white")
            canvas.paste(thumbnail, (x + (width - thumbnail.width) // 2,
                                     y + header + (height - thumbnail.height) // 2))
    canvas.save(path)


def run(args):
    source_camera = json.loads(args.idol_camera.read_text())
    if not all(key in source_camera for key in ("yaw", "pitch", "radius", "fov")):
        raise ValueError("Expected the official Idol SDK camera JSON (radians, distance, degrees)")
    args.output.mkdir(parents=True, exist_ok=False)
    device = torch.device("mps")
    idol, idol_points = load_idol(args.idol_ply, args.output / "idol-render-compatible.ply", device)
    lgm, lgm_points = capture.gs.load_splats(args.lgm_ply, device)
    references, _ = capture.lgm.load_images(SimpleNamespace(sheet=args.lgm_sheet))
    references = dict(zip(capture.VIEWS, references))
    for view, frame in references.items():
        frame.save(args.output / f"input-{view}.png")

    with torch.inference_mode():
        native = idol_camera(source_camera["yaw"], source_camera["pitch"], source_camera["radius"],
                             source_camera["fov"], np.zeros(3), SIZE)
        native_bbox, _ = render(idol, native, SIZE, args.output / "idol-native-front.png")
        center, radius, lgm_height = framing(idol, lgm, source_camera)
        figures = {}
        for view, angle in ANGLES.items():
            for model, points, camera in (
                ("LGM", lgm, capture.camera(angle, 0, SIZE, FOV)[:2]),
                ("Idol", idol, idol_camera(source_camera["yaw"], 0., radius, FOV, center, SIZE, angle)),
            ):
                file = args.output / f"{model.lower()}-{view}.png"
                bbox, stats = render(points, camera, SIZE, file)
                figures[f"{model.lower()}-{view}"] = {"bbox_xyxy": bbox, "statistics": stats,
                    "w2c": camera[1].tolist(), "intrinsics": camera[0].tolist(), "file": file.name}
    torch.mps.synchronize()
    replay = [[("Idol preprocessed input", args.idol_input),
               ("Idol / predicted source camera", args.output / "idol-native-front.png")]]
    sheet(args.output / "idol-input-replay.png", replay, (310, 310))
    full = [[(f"{view} | shared reference", args.output / f"input-{view}.png"),
             (f"{view} | Idol", args.output / f"idol-{view}.png"),
             (f"{view} | four-view LGM", args.output / f"lgm-{view}.png")]
            for view, _ in VIEWS]
    sheet(args.output / "four-views.png", full, (260, 260))
    details = [[(f"{view} | Idol", args.output / f"idol-{view}.png"),
                (f"{view} | four-view LGM", args.output / f"lgm-{view}.png")] for view in ANGLES]
    sheet(args.output / "faces.png", details, (320, 210), face=True)
    receipt = {
        "idol_ply_sha256": sha(args.idol_ply), "lgm_ply_sha256": sha(args.lgm_ply),
        "idol_input_sha256": sha(args.idol_input), "lgm_sheet_sha256": sha(args.lgm_sheet),
        "idol_native_camera": source_camera, "idol_native_front_bbox": native_bbox,
        "renderer": capture.gs.source_receipt(),
        "splat_counts": {"Idol": len(idol_points), "LGM": len(lgm_points)},
        "orbit": {"fovy_degrees": FOV, "size": SIZE, "azimuths": ANGLES, "pitch_degrees": 0,
                  "idol_yaw_radians": source_camera["yaw"], "idol_center": center.tolist(),
                  "idol_radius": radius, "lgm_center": [0, 0, 0], "lgm_radius": 1.5,
                  "lgm_front_opaque_height_at_256": lgm_height},
        "frames": figures,
        "files": {file.name: sha(file) for file in sorted(args.output.glob("*.png"))},
    }
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("idol_ply", "idol_camera", "idol_input", "lgm_ply", "lgm_sheet", "output"):
        parser.add_argument(name, type=Path)
    run(parser.parse_args())
