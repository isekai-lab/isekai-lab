#!/usr/bin/env python3
"""Render official LGM examples and the frozen hero with one camera protocol.

This is a diagnostic, not a quality score. The public LGM Space produces its
own four views by ImageDream. We retain those four views as the target for the
official PLY. The hero target is the already frozen four-view LGM input.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import torch


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
CAPTURE = HERE.parent / "avatar-2d-gs-001"
sys.path.insert(0, str(CAPTURE))
import capture as common  # noqa: E402


SIZE = 256
FOVY = 49.1
RADIUS = 1.5
VIEWS = ("front", "plus-x", "back", "minus-x")
AZIMUTHS = (0, 90, 180, -90)
OBLIQUES = (("minus-60", -60), ("minus-35", -35),
            ("plus-35", 35), ("plus-60", 60))
BACKGROUND = (255, 255, 255)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while block := handle.read(8 * 1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def save_tensor(path: Path, tensor: torch.Tensor) -> None:
    common.gs.save_image(path, tensor)


def image(path: Path) -> Image.Image:
    with Image.open(path) as opened:
        return opened.convert("RGB")


def split_grid(path: Path) -> list[Image.Image]:
    """Decode the LGM Space's 2x2 input grid into LGM's inference order."""
    with Image.open(path) as opened:
        grid = opened.convert("RGB")
    width, height = grid.size
    if width != height or width % 2:
        raise ValueError(f"expected a square 2x2 grid: {path}")
    side = width // 2
    boxes = ((0, 0, side, side), (side, 0, width, side),
             (0, side, side, height), (side, side, width, height))
    return [grid.crop(box).resize((SIZE, SIZE), Image.Resampling.BILINEAR) for box in boxes]


def hero_input(path: Path) -> list[Image.Image]:
    tensor, _ = common.fp16_input(path)
    result = []
    for frame in tensor:
        pixels = (frame.detach().cpu().numpy().clip(0, 1) * 255 + .5).astype(np.uint8)
        result.append(Image.fromarray(pixels))
    return result


def load_case(label: str, directory: Path, hero: bool, reference_override: Path | None = None) -> dict:
    directory = directory.resolve()
    reference = reference_override.resolve() if reference_override else directory / ("flat-input.png" if hero else "view-grid.webp")
    official = directory / ("flat.ply" if hero else "official.ply")
    if not reference.is_file() or not official.is_file():
        raise FileNotFoundError(f"{label} requires {reference.name} and {official.name}")
    local = directory / "local.ply"
    return {
        "label": label,
        "directory": directory,
        "reference": reference,
        "official": official,
        "local": local if local.is_file() else None,
        "inputs": hero_input(reference) if hero else split_grid(reference),
        "kind": "frozen four-view input" if hero else "official ImageDream four-view grid",
        "source": next((candidate for candidate in (directory / "source.png", directory / "source.jpg")
                        if candidate.is_file()), None),
    }


def mask_from_input(frame: Image.Image) -> np.ndarray:
    rgb = np.asarray(frame, dtype=np.int16)
    return np.max(255 - rgb, axis=-1) > 18


def bbox(mask: np.ndarray) -> list[int] | None:
    ys, xs = np.where(mask)
    if not len(xs):
        return None
    return [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]


def iou(one: np.ndarray, two: np.ndarray) -> float:
    union = np.logical_or(one, two).sum()
    return float(np.logical_and(one, two).sum() / union) if union else 0.0


def render(splats: dict[str, torch.Tensor], azimuth: float, size: int) -> tuple[torch.Tensor, torch.Tensor, dict]:
    intrinsics, view, position = common.camera(azimuth, 0, size, FOVY, (0, 0, 0), RADIUS)
    rgb, alpha, info = common.render(splats, intrinsics, view, size)
    return rgb, alpha, {
        "azimuth_degrees": azimuth,
        "position_xyz": position,
        "valid": int(info["valid"]),
        "intersections": int(info["intersections"]),
    }


def tensor_image(tensor: torch.Tensor) -> Image.Image:
    pixels = (tensor.detach().cpu().numpy().clip(0, 1) * 255 + .5).astype(np.uint8)
    return Image.fromarray(pixels)


def frame_metrics(target: Image.Image, rgb: torch.Tensor, alpha: torch.Tensor) -> dict:
    expected = np.asarray(target, dtype=np.float32) / 255
    actual = rgb.detach().cpu().numpy()
    source_mask = mask_from_input(target)
    coverage = alpha.detach().cpu().numpy() >= .02
    result = {
        "target_bbox_xyxy": bbox(source_mask),
        "render_bbox_xyxy": bbox(coverage),
        "mask_iou_at_alpha_0.02": round(iou(source_mask, coverage), 6),
        "target_foreground_pixels": int(source_mask.sum()),
        "render_foreground_pixels": int(coverage.sum()),
        "rgb_l1_all": round(float(np.abs(actual - expected).mean()), 6),
    }
    if source_mask.any():
        result["rgb_l1_source_foreground"] = round(float(np.abs(actual - expected)[source_mask].mean()), 6)
    return result


def fit_tile(frame: Image.Image, width: int, height: int) -> Image.Image:
    """Fit an image within a tile without changing its aspect ratio."""
    scale = min(width / frame.width, height / frame.height)
    resized = frame.resize((round(frame.width * scale), round(frame.height * scale)), Image.Resampling.LANCZOS)
    tile = Image.new("RGB", (width, height), BACKGROUND)
    tile.paste(resized, ((width - resized.width) // 2, (height - resized.height) // 2))
    return tile


def crop_square(frames: list[Image.Image], margin: int = 14) -> tuple[int, int, int, int]:
    masks = [mask_from_input(frame) for frame in frames]
    combined = np.logical_or.reduce(masks)
    bounds = bbox(combined)
    if bounds is None:
        return (0, 0, SIZE, SIZE)
    x0, y0, x1, y1 = bounds
    side = max(x1 - x0, y1 - y0) + margin * 2
    center_x, center_y = (x0 + x1) / 2, (y0 + y1) / 2
    x0, y0 = round(center_x - side / 2), round(center_y - side / 2)
    return x0, y0, x0 + side, y0 + side


def padded_crop(frame: Image.Image, box: tuple[int, int, int, int]) -> Image.Image:
    x0, y0, x1, y1 = box
    canvas = Image.new("RGB", (x1 - x0, y1 - y0), BACKGROUND)
    source = (max(0, x0), max(0, y0), min(frame.width, x1), min(frame.height, y1))
    destination = (max(0, -x0), max(0, -y0))
    canvas.paste(frame.crop(source), destination)
    return canvas


def sheet(path: Path, rows: list[tuple[str, list[Image.Image | None]]], columns: list[str], crop: bool) -> None:
    header, tile = 24, 232
    width, height = len(columns) * tile, len(rows) * (tile + header)
    canvas = Image.new("RGB", (width, height), (37, 51, 65))
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default(size=13)
    for row, (label, frames) in enumerate(rows):
        present = [frame for frame in frames if frame is not None]
        box = crop_square(present) if crop and present else (0, 0, SIZE, SIZE)
        for column, frame in enumerate(frames):
            x, y = column * tile, row * (tile + header)
            title = f"{label} | {columns[column]}"
            draw.text((x + 5, y + 5), title, fill="white", font=font)
            if frame is None:
                continue
            subject = padded_crop(frame, box) if crop else frame
            canvas.paste(fit_tile(subject, tile, tile), (x, y + header))
    canvas.save(path, compress_level=1)


def source_record(path: Path) -> dict:
    return {"path": str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path),
            "sha256": sha256(path), "bytes": path.stat().st_size}


def run(args: argparse.Namespace) -> None:
    if args.output.exists():
        raise FileExistsError(f"fresh output directory required: {args.output}")
    if not torch.backends.mps.is_available():
        raise RuntimeError("This capture requires the existing Metal renderer on MPS")
    cases = [load_case("hero", args.hero_dir, True, args.hero_input)]
    for raw in args.case:
        label, separator, value = raw.partition("=")
        if not separator or not label:
            raise ValueError("--case must have label=directory")
        cases.append(load_case(label, Path(value), False))
    args.output.mkdir(parents=True)
    device = torch.device("mps")
    receipt = {
        "purpose": "fixed-camera diagnostic only; values do not establish face fidelity",
        "recipe": {
            "argv": sys.argv,
            "python": sys.version,
            "script": source_record(Path(__file__).resolve()),
            "input_order": "view-grid quadrants: front, plus-x, back, minus-x",
            "review_crop": "raw 256px native renders; shared union foreground crop with padding, no recenter",
        },
        "renderer": common.gs.source_receipt(),
        "camera": {"size": SIZE, "fovy_degrees": FOVY, "radius": RADIUS,
                   "target_xyz": [0, 0, 0], "views": dict(zip(VIEWS, AZIMUTHS)),
                   "obliques": dict(OBLIQUES)},
        "cases": {},
        "files": {},
    }
    native_rows, oblique_rows, provenance_rows = [], [], []
    with torch.inference_mode():
        for case in cases:
            # The hero PLY is a frozen earlier local run, not an official LGM asset.
            models = {"baseline" if case["label"] == "hero" else "official": case["official"]}
            if case["local"]:
                models["local"] = case["local"]
            states = {}
            case_receipt = {
                "kind": case["kind"], "reference": source_record(case["reference"]),
                "models": {name: source_record(path) for name, path in models.items()},
                "native": {}, "obliques": {},
            }
            reference_paths = []
            for view, frame in zip(VIEWS, case["inputs"]):
                output = args.output / f"{case['label']}-input-{view}.png"
                frame.save(output)
                reference_paths.append(output)
                receipt["files"][output.name] = sha256(output)
            if case["source"]:
                source = image(case["source"])
                source_output = args.output / f"{case['label']}-source{case['source'].suffix.lower()}"
                source.save(source_output)
                receipt["files"][source_output.name] = sha256(source_output)
                case_receipt["source"] = source_record(case["source"])
                provenance_rows.append((f"{case['label']} source → LGM inputs", [source, *case["inputs"]]))
            for model_name, ply in models.items():
                splats, raw = common.gs.load_splats(ply, device)
                states[model_name] = splats
                case_receipt["models"][model_name]["vertices"] = int(len(raw))
            rendered = {name: {} for name in models}
            for view, azimuth, target in zip(VIEWS, AZIMUTHS, case["inputs"]):
                case_receipt["native"][view] = {}
                for model_name, splats in states.items():
                    rgb, alpha, metadata = render(splats, azimuth, SIZE)
                    output = args.output / f"{case['label']}-{model_name}-native-{view}.png"
                    alpha_output = args.output / f"{case['label']}-{model_name}-alpha-{view}.png"
                    save_tensor(output, rgb)
                    save_tensor(alpha_output, alpha[..., None].expand(-1, -1, 3))
                    receipt["files"][output.name] = sha256(output)
                    receipt["files"][alpha_output.name] = sha256(alpha_output)
                    rendered[model_name][view] = image(output)
                    case_receipt["native"][view][model_name] = {
                        **metadata, **frame_metrics(target, rgb, alpha),
                    }
                if "official" in rendered and "local" in rendered:
                    first = np.asarray(rendered["official"][view], dtype=np.float32) / 255
                    second = np.asarray(rendered["local"][view], dtype=np.float32) / 255
                    case_receipt["native"][view]["official_vs_local_rgb_l1_all"] = round(
                        float(np.abs(first - second).mean()), 6)
            native_rows.append((f"{case['label']} input", case["inputs"]))
            for model_name in models:
                native_rows.append((f"{case['label']} {model_name}", [rendered[model_name][view] for view in VIEWS]))
            for view, azimuth in OBLIQUES:
                case_receipt["obliques"][view] = {}
                images = []
                for model_name, splats in states.items():
                    rgb, alpha, metadata = render(splats, azimuth, SIZE)
                    output = args.output / f"{case['label']}-{model_name}-{view}.png"
                    alpha_output = args.output / f"{case['label']}-{model_name}-alpha-{view}.png"
                    save_tensor(output, rgb)
                    save_tensor(alpha_output, alpha[..., None].expand(-1, -1, 3))
                    receipt["files"][output.name] = sha256(output)
                    receipt["files"][alpha_output.name] = sha256(alpha_output)
                    rendered_image = image(output)
                    images.append(rendered_image)
                    case_receipt["obliques"][view][model_name] = {
                        **metadata, "render_bbox_xyxy": bbox(alpha.detach().cpu().numpy() >= .02),
                        "render_foreground_pixels": int((alpha >= .02).sum().item()),
                    }
                oblique_rows.append((f"{case['label']} {view}", [
                    images[0] if images else None,
                    images[1] if len(images) > 1 else None,
                ]))
            receipt["cases"][case["label"]] = case_receipt
    torch.mps.synchronize()
    sheet(args.output / "native-comparison.png", native_rows, list(VIEWS), crop=False)
    sheet(args.output / "oblique-comparison.png", oblique_rows,
          ["reference PLY", "local rerun"], crop=True)
    if provenance_rows:
        sheet(args.output / "input-provenance.png", provenance_rows,
              ["source", *VIEWS], crop=False)
    for path in (args.output / "native-comparison.png", args.output / "oblique-comparison.png",
                 args.output / "input-provenance.png"):
        if not path.exists():
            continue
        receipt["files"][path.name] = sha256(path)
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"output": str(args.output), "cases": list(receipt["cases"])}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="a fresh directory")
    parser.add_argument("--case", action="append", default=[], metavar="LABEL=DIR",
                        help="public LGM Space output directory, repeatable")
    parser.add_argument("--hero-dir", type=Path,
                        default=ROOT / ".local/artifacts/avatar-flat-gs-001",
                        help="contains frozen flat.ply")
    parser.add_argument("--hero-input", type=Path,
                        default=ROOT / "hd-2d/character-lab/work/shared-art/avatar-flat-gs-001/flat-input.png",
                        help="frozen hero four-view sheet")
    run(parser.parse_args())
