#!/usr/bin/env python3
"""Build read-only visual-review HTML from the RSI loop's generated PNGs.

The source PNGs are never transformed, cropped, or written.  HTML uses the
source files directly and CSS positions them inside clipped inspection frames.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import os
from collections import Counter
from pathlib import Path
from typing import Any

from PIL import Image


CASES = ("villager", "hero", "red-dragon")
VERSIONS = ("v1", "v2")
ROOT = Path(__file__).resolve().parents[1]
DEFAULT_RUN_ROOT = ROOT / "runs" / "loop-01"
REFERENCES = (
    ROOT / "references" / "octopath-official-scene.jpg",
    ROOT / "references" / "octopath-press-dragon.jpg",
)


def relative_url(source: Path, page: Path) -> str:
    return html.escape(os.path.relpath(source, page.parent).replace(os.sep, "/"), quote=True)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def edge_color(image: Image.Image) -> tuple[int, int, int]:
    rgb = image.convert("RGB")
    width, height = rgb.size
    samples = []
    for x in range(width):
        samples.append(rgb.getpixel((x, 0)))
        samples.append(rgb.getpixel((x, height - 1)))
    for y in range(1, max(1, height - 1)):
        samples.append(rgb.getpixel((0, y)))
        samples.append(rgb.getpixel((width - 1, y)))
    return Counter(samples).most_common(1)[0][0]


def approximate_bbox(path: Path) -> dict[str, Any]:
    """Return an approximate subject box; never changes the source image."""
    with Image.open(path) as opened:
        rgba = opened.convert("RGBA")
        width, height = rgba.size
        alpha = rgba.getchannel("A")
        alpha_bbox = alpha.getbbox() if alpha.getextrema()[0] < 255 else None
        representative = edge_color(rgba)
        if alpha_bbox:
            box = alpha_bbox
            method = "alpha-nontransparent"
        else:
            # Generated PNG backgrounds are normally uniform.  This is intentionally
            # only an approximation: gradients, shadows, and textured backgrounds can
            # make the result too large or too small.
            threshold_squared = 30 * 30
            pixels = rgba.convert("RGB").load()
            left, top, right, bottom = width, height, -1, -1
            for y in range(height):
                for x in range(width):
                    red, green, blue = pixels[x, y]
                    distance = ((red - representative[0]) ** 2 + (green - representative[1]) ** 2 + (blue - representative[2]) ** 2)
                    if distance > threshold_squared:
                        left, top = min(left, x), min(top, y)
                        right, bottom = max(right, x), max(bottom, y)
            box = (left, top, right + 1, bottom + 1) if right >= left else None
            method = "edge-representative-color-distance"
        if not box or box[2] <= box[0] or box[3] <= box[1]:
            box = (0, 0, width, height)
            method = "fallback-full-image"
        return {
            "x": box[0], "y": box[1], "width": box[2] - box[0], "height": box[3] - box[1],
            "method": method,
            "edgeRepresentativeRgb": list(representative),
            "warning": "Approximate subject bbox; shadows, gradients, and backgrounds can make it inaccurate.",
        }


def measure(path: Path) -> dict[str, Any]:
    with Image.open(path) as image:
        width, height = image.size
        mode = image.mode
    return {"source": str(path.name), "sha256": sha256(path), "width": width, "height": height, "mode": mode, "bbox": approximate_bbox(path)}


def css() -> str:
    return """
<style>
* { box-sizing: border-box; } body { margin: 0; padding: 28px; background: #12151c; color: #edf0f5; font: 16px/1.45 system-ui, sans-serif; }
h1, h2, h3, p { margin: 0 0 12px; } .notice { color: #cdd4df; } .case, .references { margin: 24px 0; padding: 20px; border: 1px solid #425064; border-radius: 10px; background: #1a202a; }
.comparison, .reference-row { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start; } .candidate { min-width: 0; } .candidate h3 { text-align: center; }
.art-frame { position: relative; overflow: hidden; background: #d8d6cf; border: 1px solid #7c8491; border-radius: 4px; } .art-frame img { position: absolute; max-width: none; display: block; image-rendering: pixelated; }
.large { margin: 8px auto 16px; } .small { margin: 8px auto; } .reference { position: relative; overflow: hidden; width: 460px; height: 180px; background: #090b0f; border-radius: 4px; } .reference img, .base-reference img { width: 100%; height: 100%; object-fit: contain; display: block; } .reference-crops, .base-row { display: flex; flex-wrap: wrap; gap: 20px; justify-content: center; margin-top: 12px; } .reference-crop { position: relative; overflow: hidden; background: #090b0f; border: 1px solid #7c8491; } .reference-crop img { position: absolute; max-width: none; display: block; image-rendering: pixelated; } .crop-caption { width: 100%; text-align: center; font-size: 13px; } .base-reference { width: 160px; height: 160px; overflow: hidden; background: #090b0f; border: 1px solid #7c8491; }
.packet { width: 1000px; min-height: 900px; padding: 20px; background: #f1eee7; color: #1b1b1b; } .packet .reference-row { min-height: 170px; justify-content: center; } .packet .reference { width: 440px; height: 160px; } .packet .candidate { flex: 1; min-width: 0; text-align: center; } .packet .comparison { justify-content: center; gap: 28px; flex-wrap: nowrap; } .packet .cohesion-sets { display: grid; gap: 16px; } .packet h1 { text-align: center; font-size: 22px; } .packet .dimension { margin: -8px 0 8px; font-size: 13px; } .packet .reference-crop { flex: 0 0 auto; } .packet .base-row { min-height: 172px; }
@media (max-width: 1040px) { .packet { transform-origin: top left; } }
</style>"""


def art_frame(source: Path, page: Path, item: dict[str, Any], display_height: int, kind: str) -> str:
    bbox = item["bbox"]
    scale = display_height / bbox["height"]
    frame_width = max(1, math.ceil(bbox["width"] * scale))
    image_width, image_height = item["width"] * scale, item["height"] * scale
    left, top = -bbox["x"] * scale, -bbox["y"] * scale
    return (f'<div class="art-frame {kind}" style="width:{frame_width}px;height:{display_height}px">'
            f'<img src="{relative_url(source, page)}" alt="" aria-label="candidate" '
            f'style="width:{image_width:.3f}px;height:{image_height:.3f}px;left:{left:.3f}px;top:{top:.3f}px"></div>')


def load_reference_crops(path: Path | None) -> list[dict[str, Any]]:
    if path is None or not path.is_file():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    source = path.parent / data.get("source", "")
    if not source.is_file():
        return []
    crops = []
    for box in data.get("boxes", []):
        if all(isinstance(box.get(key), (int, float)) and box[key] > 0 for key in ("x", "y", "width", "height", "targetHeightPx")):
            crops.append({"source": source, **box})
    return crops


def crop_frame(crop: dict[str, Any], page: Path) -> str:
    scale = crop["targetHeightPx"] / crop["height"]
    width = max(1, math.ceil(crop["width"] * scale))
    with Image.open(crop["source"]) as image:
        image_width, image_height = image.size
    return (f'<div class="reference-crop" style="width:{width}px;height:{crop["targetHeightPx"]}px">'
            f'<img src="{relative_url(crop["source"], page)}" alt="" '
            f'style="width:{image_width * scale:.3f}px;height:{image_height * scale:.3f}px;left:{-crop["x"] * scale:.3f}px;top:{-crop["y"] * scale:.3f}px"></div>')


def reference_bundle(page: Path, crops: list[dict[str, Any]], show_base: Path | None) -> tuple[str, int]:
    entries = []
    for reference in REFERENCES:
        if reference.is_file():
            entries.append(f'<div class="reference"><img src="{relative_url(reference, page)}" alt=""></div>')
    content = '<div class="reference-row">' + ''.join(entries) + '</div>'
    packet_height = 170
    if crops:
        content += '<div class="reference-crops">' + ''.join(crop_frame(crop, page) for crop in crops) + '<p class="crop-caption">Approximate reference crops; scene effects may remain.</p></div>'
        packet_height += max(int(crop["targetHeightPx"]) for crop in crops) + 44
    if show_base and show_base.is_file():
        content += f'<div class="base-row"><div class="base-reference"><img src="{relative_url(show_base, page)}" alt=""></div></div>'
        packet_height += 172
    return content, packet_height


def candidate_block(label: str, source: Path, item: dict[str, Any], page: Path, case: str, large_height: int | None = None) -> str:
    small = 256 if case == "red-dragon" else 96
    default_large = 384 if case == "red-dragon" else 288
    large = large_height or default_large
    caption = f'<p class="dimension">Large view: {large}px subject height</p>' if large != default_large else ""
    return (f'<section class="candidate"><h3>{html.escape(label)}</h3>'
            f'{art_frame(source, page, item, large, "large")}'
            f'{caption}'
            f'{art_frame(source, page, item, small, "small")}</section>')


def document(title: str, content: str, packet: bool = False, packet_size: tuple[int, int] | None = None) -> str:
    body_class = ' class="packet"' if packet else ''
    body_style = f' style="width:{packet_size[0]}px;min-height:{packet_size[1]}px"' if packet and packet_size else ''
    return f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title>{css()}</head><body{body_class}{body_style}><h1>{html.escape(title)}</h1>{content}</body></html>\n'


def write_page(path: Path, title: str, content: str, packet: bool = False, packet_size: tuple[int, int] | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(document(title, content, packet, packet_size), encoding="utf-8")


def packet_layout(case: str, items: list[dict[str, Any]], reference_height: int = 170) -> tuple[int, int, int]:
    """Return shared large height, packet width, and viewport height.

    The packet's large views use one scale across A/B.  Small views remain at
    their protocol height; unusually wide future candidates enlarge the packet
    rather than clipping or shrinking that required view.
    """
    default_large = 384 if case == "red-dragon" else 288
    small_height = 256 if case == "red-dragon" else 96
    widest_ratio = max(item["bbox"]["width"] / item["bbox"]["height"] for item in items)
    large_height = min(default_large, max(1, math.floor(440 / widest_ratio)))
    candidate_width = max(math.ceil(widest_ratio * large_height), math.ceil(widest_ratio * small_height))
    packet_width = max(1000, 40 + len(items) * candidate_width + (len(items) - 1) * 28)
    # 20px body padding, empty-title line, reference row, and the candidate's
    # label/frame margins.  Keep the common packet at 900px when it fits.
    candidate_height = large_height + small_height + 80
    # A 1000px capture viewport leaves safe vertical room for references and
    # both views; the manifest gives the screenshot helper the exact contract.
    packet_height = max(1000, 40 + 44 + reference_height + candidate_height + 8)
    return large_height, packet_width, packet_height


def cohesion_layout(items_by_case: dict[str, list[dict[str, Any]]], reference_height: int) -> tuple[int, int]:
    widths = []
    for case in CASES:
        display_height = 256 if case == "red-dragon" else 96
        widths.append(max(math.ceil(item["bbox"]["width"] * display_height / item["bbox"]["height"]) for item in items_by_case[case]))
    width = max(1000, 40 + sum(widths) + 2 * 28)
    height = max(1000, 40 + 44 + reference_height + 2 * (256 + 50) + 16)
    return width, height


def cohesion_set(label: str, case_items: dict[str, tuple[Path, dict[str, Any]]], page: Path) -> str:
    cards = []
    for case in CASES:
        source, item = case_items[case]
        display_height = 256 if case == "red-dragon" else 96
        # Equal flex columns can push a wide monster outside the viewport even
        # when the summed artwork widths fit. Reserve each frame's actual width.
        frame_width = max(1, math.ceil(item["bbox"]["width"] * display_height / item["bbox"]["height"]))
        cards.append(f'<div class="candidate" style="flex:0 0 {frame_width}px;width:{frame_width}px">{art_frame(source, page, item, display_height, "small")}</div>')
    return f'<section class="candidate"><h3>{html.escape(label)}</h3><div class="comparison">{"".join(cards)}</div></section>'


def main() -> None:
    parser = argparse.ArgumentParser(description="Build read-only RSI review packets.")
    parser.add_argument("--run-root", type=Path, default=DEFAULT_RUN_ROOT)
    parser.add_argument("--output-root", type=Path, default=None)
    parser.add_argument("--versions", nargs=2, metavar=("BASELINE", "CANDIDATE"), default=VERSIONS)
    parser.add_argument("--reference-crops", type=Path, default=None)
    parser.add_argument("--show-base", type=Path, default=None)
    parser.add_argument("--include-cohesion", action="store_true")
    args = parser.parse_args()
    baseline, candidate = args.versions
    run_root = args.run_root.resolve()
    output_root = (args.output_root or run_root / "review").resolve()
    output_root.mkdir(parents=True, exist_ok=True)
    crops = load_reference_crops(args.reference_crops.resolve() if args.reference_crops else None)
    show_base = args.show_base.resolve() if args.show_base else None

    candidates: dict[str, dict[str, tuple[Path, dict[str, Any]]]] = {case: {} for case in CASES}
    protocol_file = run_root / "protocol.json"
    protocol_version = (json.loads(protocol_file.read_text()).get("protocolVersion", "character-art-rsi-v1")
                        if protocol_file.is_file() else "character-art-rsi-v1")
    measurements: dict[str, Any] = {
        "protocolVersion": protocol_version, "bboxNote": "Approximate subject bounds; no source image was modified.", "images": {}
    }
    for version in (baseline, candidate):
        for case in CASES:
            source = run_root / version / f"{case}.png"
            if not source.is_file():
                continue
            item = measure(source)
            candidates[case][version] = (source, item)
            measurements["images"][f"{version}/{case}"] = item
    (output_root / "measurements.json").write_text(json.dumps(measurements, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    review_references, _ = reference_bundle(output_root / "review.html", crops, show_base)
    review_sections = [f'<section class="references"><h2>Reference images</h2>{review_references}</section>']
    for case in CASES:
        present = candidates[case]
        if not present:
            review_sections.append(f'<section class="case"><h2>{case}</h2><p class="notice">No candidate image available yet.</p></section>')
            continue
        blocks = [candidate_block(version, source, item, output_root / "review.html", case) for version, (source, item) in present.items()]
        review_sections.append(f'<section class="case"><h2>{case}</h2><div class="comparison">{"".join(blocks)}</div></section>')
    write_page(output_root / "review.html", "Character art comparison", ''.join(review_sections))

    baseline_page = output_root / f"blind-{baseline}.html"
    baseline_references, _ = reference_bundle(baseline_page, crops, show_base)
    v1_sections = [baseline_references]
    for case in CASES:
        if baseline in candidates[case]:
            source, item = candidates[case][baseline]
            v1_sections.append(f'<section class="case"><h2>{case}</h2><div class="comparison">{candidate_block("A", source, item, baseline_page, case)}</div></section>')
    write_page(baseline_page, "Blind candidate review", ''.join(v1_sections))

    pair_page = output_root / "blind-pairs.html"
    pair_references, _ = reference_bundle(pair_page, crops, show_base)
    pair_sections, blind_map = [pair_references], {}
    for case in CASES:
        if not {baseline, candidate}.issubset(candidates[case]):
            continue
        ordered = (baseline, candidate) if int(hashlib.sha256(case.encode()).hexdigest(), 16) % 2 == 0 else (candidate, baseline)
        blind_map[case] = {"A": ordered[0], "B": ordered[1]}
        blocks = []
        for label, version in zip(("A", "B"), ordered):
            source, item = candidates[case][version]
            blocks.append(candidate_block(label, source, item, pair_page, case))
        pair_sections.append(f'<section class="case"><h2>{case}</h2><div class="comparison">{"".join(blocks)}</div></section>')
    write_page(output_root / "blind-pairs.html", "Blind pair review", ''.join(pair_sections))
    packet_manifest: dict[str, list[dict[str, Any]]] = {"entries": []}
    for case in CASES:
        if baseline in candidates[case]:
            source, item = candidates[case][baseline]
            page = output_root / "packets" / baseline / f"{case}-A.html"
            references, reference_height = reference_bundle(page, crops, show_base)
            large_height, packet_width, packet_height = packet_layout(case, [item], reference_height)
            content = references + '<div class="comparison">' + candidate_block("A", source, item, page, case, large_height) + '</div>'
            write_page(page, "", content, packet=True, packet_size=(packet_width, packet_height))
            packet_manifest["entries"].append({"html": str(page.relative_to(output_root)).replace(os.sep, "/"), "width": packet_width, "height": packet_height})
        if {baseline, candidate}.issubset(candidates[case]):
            page = output_root / "packets" / "pairs" / f"{case}.html"
            ordered = (blind_map[case]["A"], blind_map[case]["B"])
            pair_items = [candidates[case][version][1] for version in ordered]
            references, reference_height = reference_bundle(page, crops, show_base)
            large_height, packet_width, packet_height = packet_layout(case, pair_items, reference_height)
            blocks = []
            for label, version in zip(("A", "B"), ordered):
                source, item = candidates[case][version]
                blocks.append(candidate_block(label, source, item, page, case, large_height))
            write_page(page, "", references + '<div class="comparison">' + ''.join(blocks) + '</div>', packet=True, packet_size=(packet_width, packet_height))
            packet_manifest["entries"].append({"html": str(page.relative_to(output_root)).replace(os.sep, "/"), "width": packet_width, "height": packet_height})
    if args.include_cohesion and all({baseline, candidate}.issubset(candidates[case]) for case in CASES):
        ordered = (baseline, candidate) if int(hashlib.sha256(b"_cohesion").hexdigest(), 16) % 2 == 0 else (candidate, baseline)
        blind_map["_cohesion"] = {"A": ordered[0], "B": ordered[1]}
        page = output_root / "packets" / "cohesion.html"
        references, reference_height = reference_bundle(page, crops, show_base)
        items_for_width = {case: [candidates[case][version][1] for version in ordered] for case in CASES}
        packet_width, packet_height = cohesion_layout(items_for_width, reference_height)
        sets = []
        for label, version in zip(("A", "B"), ordered):
            sets.append(cohesion_set(label, {case: candidates[case][version] for case in CASES}, page))
        write_page(page, "", references + '<div class="cohesion-sets">' + ''.join(sets) + '</div>', packet=True, packet_size=(packet_width, packet_height))
        packet_manifest["entries"].append({"html": str(page.relative_to(output_root)).replace(os.sep, "/"), "width": packet_width, "height": packet_height})
    (output_root / "blind-map.json").write_text(json.dumps(blind_map, indent=2) + "\n", encoding="utf-8")
    (output_root / "packet-manifest.json").write_text(json.dumps(packet_manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
