#!/usr/bin/env python3
"""Build and photometrically fit one bounded data-derived closed-hand GS surface."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import math
import os
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
BASELINE = ROOT / "hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-gs-v2.ply"
BASELINE_SHA = "868044c237e521eae19fe430be7ebdd26c015e4bee98d1f94b3738894f609275"
OLD_TOOL = ROOT / "hd-2d/character-lab/tools/gs-refine/gs_refine.py"
LOCAL = ROOT / ".local/character-master/gs-refine"
os.environ.setdefault("TORCH_EXTENSIONS_DIR", str(LOCAL / "torch_extensions"))

_old_flag = sys.dont_write_bytecode
sys.dont_write_bytecode = True
try:
    _spec = importlib.util.spec_from_file_location("validated_gs_refine_helpers", OLD_TOOL)
    if not _spec or not _spec.loader:
        raise RuntimeError("cannot load validated GS helpers")
    old = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(old)
finally:
    sys.dont_write_bytecode = _old_flag

C0 = 0.28209479177387814
FIELDS = ("x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3")
DTYPE = np.dtype([(name, "<f4") for name in FIELDS])
SIDES = (("left", -1), ("right", 1))
SIZE = 256
STEPS = 60
CHECKPOINTS = (0, 20, 40, 60)
SELECTOR = {
    "minimum_outward_x": 0.4,
    "maximum_outward_x": 0.5,
    "y_range": [0.145, 0.212],
    "absolute_z_max": 0.035,
    "minimum_activated_opacity": 0.2,
    "minimum_skin_rgb": [0.7, 0.5, 0.3],
}
STATION_QUANTILES = [0.02, 0.14, 0.28, 0.43, 0.58, 0.72, 0.85, 0.96]
RADIAL_SEGMENTS = 16
SURFACE_OPACITY = 0.82
TANGENT_SCALE_BOUNDS = (0.0020, 0.0065)
NORMAL_SCALE = 0.00125
CAMERA_RADIUS = 0.18
CAMERA_FOV = 35.0
LEARNING_RATE = 0.04
COLOR_ANCHOR_WEIGHT = 0.05


class ContractError(RuntimeError):
    pass


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(8 * 1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def write_json(path: Path, value: dict) -> None:
    with path.open("x") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")


def read_ply(path: Path) -> tuple[np.ndarray, bytes, bytes]:
    with path.open("rb") as stream:
        header = []
        while True:
            line = stream.readline()
            if not line:
                raise ContractError("truncated PLY header")
            header.append(line)
            if line.strip() == b"end_header":
                break
        header_bytes = b"".join(header)
        text = header_bytes.decode("ascii")
        count_line = next((line for line in text.splitlines() if line.startswith("element vertex ")), None)
        properties = tuple(line.split()[-1] for line in text.splitlines() if line.startswith("property float "))
        if "format binary_little_endian 1.0" not in text or count_line is None or properties != FIELDS:
            raise ContractError("unsupported PLY schema")
        count = int(count_line.split()[-1])
        payload = stream.read()
    if len(payload) != count * DTYPE.itemsize:
        raise ContractError("PLY payload size mismatch")
    return np.frombuffer(payload, dtype=DTYPE, count=count).copy(), header_bytes, payload


def write_ply(path: Path, data: np.ndarray) -> None:
    lines = ["ply", "format binary_little_endian 1.0", f"element vertex {len(data)}"]
    lines += [f"property float {name}" for name in FIELDS]
    lines += ["end_header", ""]
    with path.open("xb") as stream:
        stream.write("\n".join(lines).encode("ascii"))
        stream.write(data.tobytes())


def arrays(data: np.ndarray) -> dict[str, np.ndarray]:
    stack = lambda names: np.stack([data[name] for name in names], 1).astype(np.float64)
    return {
        "means": stack(("x", "y", "z")),
        "rgb": np.clip(stack(("f_dc_0", "f_dc_1", "f_dc_2")) * C0 + 0.5, 0, 1),
        "opacity": 1 / (1 + np.exp(-np.asarray(data["opacity"], dtype=np.float64))),
        "scales": np.exp(stack(("scale_0", "scale_1", "scale_2"))),
    }


def select_hand(data: np.ndarray, side: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    a = arrays(data)
    m, rgb, opacity = a["means"], a["rgb"], a["opacity"]
    outward = side * m[:, 0]
    replacement = (outward >= SELECTOR["minimum_outward_x"]) & (outward <= SELECTOR["maximum_outward_x"])
    replacement &= (m[:, 1] >= SELECTOR["y_range"][0]) & (m[:, 1] <= SELECTOR["y_range"][1]) & (np.abs(m[:, 2]) <= SELECTOR["absolute_z_max"])
    # Every row in the bounded hand box is replaced, including low-opacity sheet ghosts.
    # Only activated rows guide geometry, and only activated skin rows guide material colour.
    guide = replacement & (opacity >= SELECTOR["minimum_activated_opacity"])
    skin = guide & np.all(rgb >= np.asarray(SELECTOR["minimum_skin_rgb"]), axis=1) & (rgb[:, 0] >= rgb[:, 1])
    replacement_indices, guide_indices, skin_indices = np.flatnonzero(replacement), np.flatnonzero(guide), np.flatnonzero(skin)
    expected = 629 if side < 0 else 664
    expected_guide = 338 if side < 0 else 350
    expected_skin = 66 if side < 0 else 67
    if len(replacement_indices) != expected or len(guide_indices) != expected_guide or len(skin_indices) != expected_skin:
        raise ContractError(f"frozen hand selector mismatch: {len(replacement_indices)}/{len(guide_indices)}/{len(skin_indices)} != {expected}/{expected_guide}/{expected_skin}")
    return replacement_indices, guide_indices, skin_indices


def robust_stations(data: np.ndarray, side: int, local_indices: np.ndarray) -> list[dict]:
    a = arrays(data)
    means = a["means"]
    local = means[local_indices]
    u = side * local[:, 0]
    stations = []
    for q in STATION_QUANTILES:
        uq = float(np.quantile(u, q))
        nearest = local[np.argsort(np.abs(u - uq))[:48]]
        center_y = float(np.median(nearest[:, 1]))
        center_z = float(np.median(nearest[:, 2]))
        radius_y = max(float((np.quantile(nearest[:, 1], 0.9) - np.quantile(nearest[:, 1], 0.1)) / 2), 0.008)
        radius_z = max(float((np.quantile(nearest[:, 2], 0.9) - np.quantile(nearest[:, 2], 0.1)) / 2), 0.010)
        stations.append({"u": uq, "center_y": center_y, "center_z": center_z, "radius_y": radius_y, "radius_z": radius_z})
    # A local moving average removes sheet-to-sheet jitter without changing the observed endpoints.
    for key in ("center_y", "center_z", "radius_y", "radius_z"):
        values = [s[key] for s in stations]
        smooth = values[:]
        for index in range(1, len(values) - 1):
            smooth[index] = 0.25 * values[index - 1] + 0.5 * values[index] + 0.25 * values[index + 1]
        for station, value in zip(stations, smooth):
            station[key] = float(value)
    return stations


def build_mesh(name: str, side: int, stations: list[dict]) -> tuple[np.ndarray, np.ndarray, dict]:
    vertices = []
    # Data-derived wrist disk overlaps the observed wrist cross-section; the far end tapers to one pole.
    wrist = stations[0]
    vertices.append([side * wrist["u"], wrist["center_y"], wrist["center_z"]])
    for station in stations:
        for radial in range(RADIAL_SEGMENTS):
            angle = 2 * math.pi * radial / RADIAL_SEGMENTS
            vertices.append([
                side * station["u"],
                station["center_y"] + station["radius_y"] * math.cos(angle),
                station["center_z"] + station["radius_z"] * math.sin(angle),
            ])
    last = stations[-1]
    penultimate = stations[-2]
    tip_extension = max((last["u"] - penultimate["u"]) * 0.55, 0.003)
    tip_index = len(vertices)
    vertices.append([side * (last["u"] + tip_extension), last["center_y"], last["center_z"]])
    faces = []
    first_ring = 1
    for radial in range(RADIAL_SEGMENTS):
        nxt = (radial + 1) % RADIAL_SEGMENTS
        # Reverse winding on the mirrored hand so normals remain exterior.
        face = [0, first_ring + nxt, first_ring + radial]
        faces.append(face if side > 0 else face[::-1])
    for ring in range(len(stations) - 1):
        a0 = 1 + ring * RADIAL_SEGMENTS
        b0 = a0 + RADIAL_SEGMENTS
        for radial in range(RADIAL_SEGMENTS):
            nxt = (radial + 1) % RADIAL_SEGMENTS
            pair = [[a0 + radial, a0 + nxt, b0 + nxt], [a0 + radial, b0 + nxt, b0 + radial]]
            faces.extend(pair if side > 0 else [face[::-1] for face in pair])
    last_ring = 1 + (len(stations) - 1) * RADIAL_SEGMENTS
    for radial in range(RADIAL_SEGMENTS):
        nxt = (radial + 1) % RADIAL_SEGMENTS
        face = [last_ring + radial, last_ring + nxt, tip_index]
        faces.append(face if side > 0 else face[::-1])
    v, f = np.asarray(vertices, dtype=np.float64), np.asarray(faces, dtype=np.int32)
    metrics = mesh_metrics(v, f)
    metrics.update({"name": name, "stations": stations, "radial_segments": RADIAL_SEGMENTS, "wrist_overlap": True, "tip_tapered_to_single_pole": True})
    return v, f, metrics


def mesh_metrics(vertices: np.ndarray, faces: np.ndarray) -> dict:
    edge_counts: dict[tuple[int, int], int] = {}
    for face in faces:
        for a, b in ((face[0], face[1]), (face[1], face[2]), (face[2], face[0])):
            edge = tuple(sorted((int(a), int(b))))
            edge_counts[edge] = edge_counts.get(edge, 0) + 1
    triangles = vertices[faces]
    area = 0.5 * np.linalg.norm(np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0]), axis=1)
    boundary = sum(count == 1 for count in edge_counts.values())
    nonmanifold = sum(count != 2 for count in edge_counts.values())
    euler = len(vertices) - len(edge_counts) + len(faces)
    if boundary or nonmanifold or euler != 2 or np.any(area <= 1e-12):
        raise ContractError(f"surface is not a nondegenerate watertight genus-0 manifold: boundary={boundary} nonmanifold={nonmanifold} euler={euler}")
    return {"vertices": len(vertices), "triangles": len(faces), "edges": len(edge_counts), "boundary_edges": boundary, "nonmanifold_edges": nonmanifold, "euler_characteristic": euler, "surface_area": float(area.sum()), "minimum_triangle_area": float(area.min())}


def rotation_matrix_to_quaternion(matrix: np.ndarray) -> np.ndarray:
    m = matrix
    trace = float(np.trace(m))
    if trace > 0:
        s = math.sqrt(trace + 1.0) * 2
        q = np.array([0.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s])
    else:
        i = int(np.argmax(np.diag(m)))
        if i == 0:
            s = math.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
            q = np.array([(m[2, 1] - m[1, 2]) / s, 0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s])
        elif i == 1:
            s = math.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
            q = np.array([(m[0, 2] - m[2, 0]) / s, (m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s])
        else:
            s = math.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
            q = np.array([(m[1, 0] - m[0, 1]) / s, (m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s])
    return q / np.linalg.norm(q)


def sample_surface(vertices: np.ndarray, faces: np.ndarray, count: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, dict]:
    triangles = vertices[faces]
    cross = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    double_area = np.linalg.norm(cross, axis=1)
    area = double_area / 2
    cumulative = np.cumsum(area)
    targets = (np.arange(count, dtype=np.float64) + 0.5) / count * cumulative[-1]
    face_ids = np.searchsorted(cumulative, targets, side="left")
    golden = 0.6180339887498949
    samples, frames = [], []
    for sample_id, face_id in enumerate(face_ids):
        tri = triangles[face_id]
        r1 = (sample_id * golden) % 1.0
        r2 = (sample_id * golden * golden + 0.5) % 1.0
        root = math.sqrt(r1)
        bary = np.array([1 - root, root * (1 - r2), root * r2])
        point = bary @ tri
        normal = cross[face_id] / double_area[face_id]
        tangent = tri[1] - tri[0]
        tangent = tangent - normal * np.dot(tangent, normal)
        tangent /= np.linalg.norm(tangent)
        bitangent = np.cross(normal, tangent)
        samples.append(point)
        frames.append(np.stack((tangent, bitangent, normal), axis=1))
    nominal = math.sqrt(float(area.sum()) / (math.pi * count))
    tangent_scale = float(np.clip(nominal * 1.15, *TANGENT_SCALE_BOUNDS))
    metrics = {"samples": count, "area_per_sample": float(area.sum() / count), "tangent_scale": tangent_scale, "normal_scale": NORMAL_SCALE, "opacity": SURFACE_OPACITY, "coverage_constraint": "fixed centers/frames/scales and opacity; RGB-only optimization"}
    return np.asarray(samples), np.asarray(frames), face_ids, metrics


def nearest_skin_colors(data: np.ndarray, skin_indices: np.ndarray, samples: np.ndarray) -> np.ndarray:
    a = arrays(data)
    means, colors = a["means"][skin_indices], a["rgb"][skin_indices]
    result = []
    for sample in samples:
        nearest = np.argsort(np.linalg.norm(means - sample[None, :], axis=1))[:8]
        result.append(np.median(colors[nearest], axis=0))
    return np.clip(np.asarray(result), 1e-4, 1 - 1e-4)


def initialize_surface(data: np.ndarray) -> tuple[np.ndarray, list[dict], list[tuple[str, np.ndarray, np.ndarray]]]:
    candidate = data.copy()
    records, meshes = [], []
    for name, side in SIDES:
        replacement_indices, guide_indices, skin_indices = select_hand(data, side)
        stations = robust_stations(data, side, guide_indices)
        vertices, faces, geometry = build_mesh(name, side, stations)
        samples, frames, face_ids, sampling = sample_surface(vertices, faces, len(replacement_indices))
        colors = nearest_skin_colors(data, skin_indices, samples)
        tangent_scale = sampling["tangent_scale"]
        for offset, row_index in enumerate(replacement_indices):
            point, frame = samples[offset], frames[offset]
            q = rotation_matrix_to_quaternion(frame)
            candidate[row_index]["x"], candidate[row_index]["y"], candidate[row_index]["z"] = point
            for channel, field in enumerate(("f_dc_0", "f_dc_1", "f_dc_2")):
                candidate[row_index][field] = (colors[offset, channel] - 0.5) / C0
            candidate[row_index]["opacity"] = math.log(SURFACE_OPACITY / (1 - SURFACE_OPACITY))
            for value, field in zip((tangent_scale, tangent_scale, NORMAL_SCALE), ("scale_0", "scale_1", "scale_2")):
                candidate[row_index][field] = math.log(value)
            for value, field in zip(q, ("rot_0", "rot_1", "rot_2", "rot_3")):
                candidate[row_index][field] = value
        records.append({"name": name, "side": side, "replacement_indices": replacement_indices.tolist(), "geometry_guide_indices": guide_indices.tolist(), "material_source_indices": skin_indices.tolist(), "low_opacity_rows_removed": int(len(replacement_indices) - len(guide_indices)), "geometry": geometry, "sampling": sampling, "sample_face_indices": face_ids.tolist()})
        meshes.append((name, vertices, faces))
    return candidate, records, meshes


def write_obj(path: Path, meshes: list[tuple[str, np.ndarray, np.ndarray]]) -> None:
    lines = ["# Data-derived watertight hand scaffold; world coordinates"]
    offset = 1
    for name, vertices, faces in meshes:
        lines.append(f"o {name}_closed_hand_surface")
        lines.extend(f"v {v[0]:.9g} {v[1]:.9g} {v[2]:.9g}" for v in vertices)
        lines.extend(f"f {f[0]+offset} {f[1]+offset} {f[2]+offset}" for f in faces)
        offset += len(vertices)
    with path.open("x") as stream:
        stream.write("\n".join(lines) + "\n")


def row_preservation(source: np.ndarray, candidate: np.ndarray, replaced: np.ndarray) -> dict:
    keep = np.ones(len(source), dtype=bool)
    keep[replaced] = False
    source_bytes = source[keep].tobytes()
    candidate_bytes = candidate[keep].tobytes()
    if source_bytes != candidate_bytes:
        raise ContractError("non-hand rows changed")
    return {"total_rows": len(source), "replacement_rows": len(replaced), "preserved_nonhand_rows": int(keep.sum()), "preserved_nonhand_bytes_bitwise": True, "source_nonhand_sha256": hashlib.sha256(source_bytes).hexdigest(), "candidate_nonhand_sha256": hashlib.sha256(candidate_bytes).hexdigest(), "reordered": False}


def command_freeze(args) -> None:
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    if sha256(BASELINE) != BASELINE_SHA:
        raise ContractError("baseline SHA mismatch")
    data, _, _ = read_ply(BASELINE)
    if len(data) != 34366:
        raise ContractError("baseline row count mismatch")
    candidate, hands, meshes = initialize_surface(data)
    replaced = np.asarray(sorted(index for hand in hands for index in hand["replacement_indices"]), dtype=np.int64)
    preservation = row_preservation(data, candidate, replaced)
    out.mkdir(parents=True)
    init_ply = out / "initial-surface.ply"
    init_obj = out / "initial-surface.obj"
    write_ply(init_ply, candidate)
    write_obj(init_obj, meshes)
    plan = {
        "status": "frozen_before_fit",
        "version": 1,
        "baseline": {"path": str(BASELINE.relative_to(ROOT)), "sha256": BASELINE_SHA, "rows": len(data)},
        "renderer": {"revision": old.SOURCE_REV, "backend": "metal", "device": "mps", "environment": ".local/character-master/gs-refine/venv"},
        "selector": SELECTOR,
        "geometry": {"station_quantiles": STATION_QUANTILES, "radial_segments": RADIAL_SEGMENTS, "tangent_scale_bounds": TANGENT_SCALE_BOUNDS, "normal_scale": NORMAL_SCALE, "fixed_surface_during_fit": True},
        "optimization": {"authorized_fields": ["f_dc_0", "f_dc_1", "f_dc_2"], "steps": STEPS, "checkpoints": list(CHECKPOINTS), "optimizer": "Adam", "learning_rate": LEARNING_RATE, "loss": "masked composite RGB L1 + initial RGB anchor", "color_anchor_weight": COLOR_ANCHOR_WEIGHT, "trajectory_count": 1, "opacity_floor": SURFACE_OPACITY},
        "targets": {"roles": ["left_front", "left_back", "right_front", "right_back"], "source": "exact baseline rendered by pinned Metal backend", "camera_radius": CAMERA_RADIUS, "fovy_degrees": CAMERA_FOV, "claim": "baseline appearance preservation only; not anatomical ground truth", "excluded_from_loss": "top, side, and oblique unknown views"},
        "hands": hands,
        "preservation": preservation,
        "initial_ply": {"path": init_ply.name, "sha256": sha256(init_ply), "bytes": init_ply.stat().st_size},
        "mesh": {"path": init_obj.name, "sha256": sha256(init_obj), "bytes": init_obj.stat().st_size},
        "quality_adopted": False,
    }
    write_json(out / "frozen-plan.json", plan)
    write_json(out / "initial-receipt.json", {"status": "initialized_not_fit", "plan_sha256": sha256(out / "frozen-plan.json"), "initial_ply": plan["initial_ply"], "mesh": plan["mesh"], "preservation": preservation, "hands": [{"name": h["name"], "geometry": h["geometry"], "sampling": h["sampling"]} for h in hands]})
    print(json.dumps({"status": plan["status"], "output": str(out), "replacement_rows": len(replaced), "plan_sha256": sha256(out / "frozen-plan.json")}))


def look_at_camera(center: np.ndarray, direction: np.ndarray, device: torch.device) -> tuple[torch.Tensor, torch.Tensor, dict]:
    direction = direction / np.linalg.norm(direction)
    position = center + direction * CAMERA_RADIUS
    forward = torch.tensor(direction, dtype=torch.float32)
    world_up = torch.tensor([0.0, 1.0, 0.0])
    if abs(float(torch.dot(forward, world_up))) > 0.98:
        world_up = torch.tensor([0.0, 0.0, 1.0])
    right = torch.linalg.cross(world_up, forward)
    right = right / right.norm()
    up = torch.linalg.cross(forward, right)
    c2w = torch.eye(4)
    c2w[:3, :3] = torch.stack((right, up, forward), 1)
    c2w[:3, 3] = torch.tensor(position, dtype=torch.float32)
    gl_to_cv = torch.diag(torch.tensor([1.0, -1.0, -1.0, 1.0]))
    view = (gl_to_cv @ torch.linalg.inv(c2w)).to(device)
    focal = 0.5 * SIZE / math.tan(0.5 * math.radians(CAMERA_FOV))
    k = torch.tensor([[focal, 0, SIZE / 2], [0, focal, SIZE / 2], [0, 0, 1]], dtype=torch.float32, device=device)
    receipt = {"center": center.tolist(), "position": position.tolist(), "direction_from_target": direction.tolist(), "radius": CAMERA_RADIUS, "fovy_degrees": CAMERA_FOV, "K": k.cpu().tolist(), "world_to_cv": view.cpu().tolist()}
    return k, view, receipt


def hand_centers(plan: dict, source: np.ndarray) -> dict[str, np.ndarray]:
    means = arrays(source)["means"]
    return {hand["name"]: np.median(means[np.asarray(hand["replacement_indices"], dtype=np.int64)], axis=0) for hand in plan["hands"]}


def render_scene(splats: dict, colors: torch.Tensor, opacities: torch.Tensor, camera: dict):
    from metal_gauss import render
    return render(splats["means"], splats["quats"], splats["scales"], opacities, None, camera["K"], camera["view"], SIZE, SIZE, colors=colors, background=(1.0, 1.0, 1.0), backend="metal")


def save_image(path: Path, tensor: torch.Tensor) -> None:
    image = np.clip(tensor.detach().float().cpu().numpy() * 255 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(image).save(path)


def masked_loss(rendered: dict, targets: dict, color_values: torch.Tensor, initial_colors: torch.Tensor) -> tuple[torch.Tensor, dict]:
    total = torch.zeros((), device=color_values.device)
    per = {}
    for name, (rgb, _alpha, _info) in rendered.items():
        target_rgb, mask = targets[name]
        value = ((rgb - target_rgb).abs().mean(-1) * mask).sum() / mask.sum()
        per[name] = value
        total = total + value
    photometric = total / len(rendered)
    anchor = (color_values - initial_colors).square().mean()
    return photometric + COLOR_ANCHOR_WEIGHT * anchor, {"photometric_rgb_l1": photometric, "color_anchor": anchor, **{f"rgb_l1_{key}": value for key, value in per.items()}}


def make_targets(source_splats: dict, plan: dict, raw: np.ndarray, device: torch.device, directory: Path) -> tuple[dict, dict, dict]:
    centers = hand_centers(plan, raw)
    cameras, targets, receipt = {}, {}, {}
    source_colors = source_splats["colors"]
    source_opacity = torch.sigmoid(source_splats["initial_logits"])
    directory.mkdir(exist_ok=False)
    for hand in ("left", "right"):
        for role, direction in (("front", np.array([0.0, 0.0, 1.0])), ("back", np.array([0.0, 0.0, -1.0]))):
            name = f"{hand}_{role}"
            k, view, camera_receipt = look_at_camera(centers[hand], direction, device)
            cameras[name] = {"K": k, "view": view}
            with torch.no_grad():
                rgb, alpha, info = render_scene(source_splats, source_colors, source_opacity, cameras[name])
            mask = F.max_pool2d((alpha > 0.02).float()[None, None], 9, 1, 4)[0, 0]
            targets[name] = (rgb.detach(), mask.detach())
            save_image(directory / f"{name}.png", rgb)
            receipt[name] = {"camera": camera_receipt, "target_sha256": sha256(directory / f"{name}.png"), "mask_pixels": int(mask.sum().item()), "valid_splats": int(info["valid_mask"].sum().item()), "claim": "baseline appearance preservation target; not anatomical ground truth"}
    return cameras, targets, receipt


def exact_gradient_check(candidate_splats: dict, cameras: dict, targets: dict, replacement: torch.Tensor, initial_colors: torch.Tensor) -> dict:
    base = torch.logit(initial_colors).detach().clone().requires_grad_(True)

    def objective(logits: torch.Tensor):
        all_colors = candidate_splats["colors"].detach().clone()
        all_colors[replacement] = torch.sigmoid(logits)
        opacity = torch.sigmoid(candidate_splats["initial_logits"])
        rendered = {name: render_scene(candidate_splats, all_colors, opacity, camera) for name, camera in cameras.items()}
        return masked_loss(rendered, targets, torch.sigmoid(logits), initial_colors)[0]

    loss = objective(base)
    loss.backward()
    torch.mps.synchronize()
    flat_index = (len(base) // 2, 1)
    analytic = float(base.grad[flat_index].detach().cpu())
    epsilon = 0.01
    with torch.no_grad():
        plus, minus = base.detach().clone(), base.detach().clone()
        plus[flat_index] += epsilon
        minus[flat_index] -= epsilon
        numeric = float(((objective(plus) - objective(minus)) / (2 * epsilon)).detach().cpu())
    abs_error = abs(analytic - numeric)
    scale = max(abs(analytic), abs(numeric), 1e-6)
    relative_error = abs_error / scale
    passed = abs_error < 2e-4 or relative_error < 0.08
    result = {"status": "pass" if passed else "fail", "objective": "exact masked RGB loss + color anchor", "parameter": f"surface_color_logit[{flat_index[0]},{flat_index[1]}]", "epsilon": epsilon, "analytic": analytic, "numeric": numeric, "absolute_error": abs_error, "relative_error": relative_error, "tolerance": {"absolute": 0.0002, "relative": 0.08}, "renderer_revision": old.SOURCE_REV}
    if not passed:
        raise ContractError(f"gradient check failed: {result}")
    return result


def export_checkpoint(path: Path, initial_raw: np.ndarray, replacement: np.ndarray, colors: torch.Tensor, source_raw: np.ndarray) -> dict:
    data = initial_raw.copy()
    rgb = colors.detach().float().cpu().numpy()
    for channel, field in enumerate(("f_dc_0", "f_dc_1", "f_dc_2")):
        data[field][replacement] = (rgb[:, channel] - 0.5) / C0
    preserve = row_preservation(source_raw, data, replacement)
    # The scaffold fields are immutable relative to initialization, including opacity coverage.
    fixed = ("x", "y", "z", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3")
    if any(not np.array_equal(data[field], initial_raw[field]) for field in fixed):
        raise ContractError("surface scaffold changed during optimization")
    write_ply(path, data)
    return {"path": path.name, "sha256": sha256(path), "bytes": path.stat().st_size, "rows": len(data), "nonhand": preserve, "fixed_surface_fields": list(fixed), "authorized_fields": ["f_dc_0", "f_dc_1", "f_dc_2"]}


def command_fit(args) -> None:
    run = args.run_dir.resolve()
    plan_path = run / "frozen-plan.json"
    receipt_path = run / "run-receipt.json"
    if receipt_path.exists() or (run / "targets").exists():
        raise FileExistsError("fit output already exists")
    plan = json.loads(plan_path.read_text())
    if plan.get("status") != "frozen_before_fit" or plan["baseline"]["sha256"] != BASELINE_SHA:
        raise ContractError("frozen plan mismatch")
    if sha256(run / plan["initial_ply"]["path"]) != plan["initial_ply"]["sha256"] or sha256(run / plan["mesh"]["path"]) != plan["mesh"]["sha256"]:
        raise ContractError("frozen initialization drift")
    if not torch.backends.mps.is_available():
        raise RuntimeError("MPS unavailable")
    device = torch.device("mps")
    source_splats, source_raw = old.load_splats(BASELINE, device)
    candidate_splats, initial_raw = old.load_splats(run / "initial-surface.ply", device)
    replacement_np = np.asarray(sorted(index for hand in plan["hands"] for index in hand["replacement_indices"]), dtype=np.int64)
    replacement = torch.tensor(replacement_np, dtype=torch.long, device=device)
    cameras, targets, target_receipt = make_targets(source_splats, plan, source_raw, device, run / "targets")
    initial_colors = candidate_splats["colors"][replacement].detach().clamp(1e-4, 1 - 1e-4)
    gradient = exact_gradient_check(candidate_splats, cameras, targets, replacement, initial_colors)
    write_json(run / "gradient-check.json", gradient)
    checkpoint_dir = run / "checkpoints"
    checkpoint_dir.mkdir()
    checkpoint_receipts = []
    checkpoint_receipts.append(export_checkpoint(checkpoint_dir / "step-000.ply", initial_raw, replacement_np, initial_colors, source_raw))
    logits = torch.logit(initial_colors).clone().requires_grad_(True)
    optimizer = torch.optim.Adam([logits], lr=LEARNING_RATE, betas=(0.9, 0.999))
    opacity = torch.sigmoid(candidate_splats["initial_logits"]).detach()
    curve = []
    started = time.monotonic()
    for step in range(1, STEPS + 1):
        optimizer.zero_grad(set_to_none=True)
        all_colors = candidate_splats["colors"].detach().clone()
        colors = torch.sigmoid(logits)
        all_colors[replacement] = colors
        rendered = {name: render_scene(candidate_splats, all_colors, opacity, camera) for name, camera in cameras.items()}
        loss, parts = masked_loss(rendered, targets, colors, initial_colors)
        if not torch.isfinite(loss):
            raise ContractError(f"non-finite loss at step {step}")
        loss.backward()
        if logits.grad is None or not torch.isfinite(logits.grad).all():
            raise ContractError(f"invalid gradient at step {step}")
        optimizer.step()
        if step == 1 or step % 10 == 0:
            torch.mps.synchronize()
            curve.append({"step": step, "loss_before_update": float(loss.detach().cpu()), **{key: float(value.detach().cpu()) for key, value in parts.items()}, "gradient_abs_mean": float(logits.grad.abs().mean().detach().cpu()), "minimum_surface_opacity": SURFACE_OPACITY})
        if step in CHECKPOINTS:
            item = export_checkpoint(checkpoint_dir / f"step-{step:03d}.ply", initial_raw, replacement_np, torch.sigmoid(logits), source_raw)
            item["step"] = step
            checkpoint_receipts.append(item)
    torch.mps.synchronize()
    final_path = run / "final-surface.ply"
    final_receipt = export_checkpoint(final_path, initial_raw, replacement_np, torch.sigmoid(logits), source_raw)
    # Preserve the exact initialization mesh as the final fixed scaffold artifact too.
    final_mesh = run / "final-surface.obj"
    with (run / "initial-surface.obj").open("rb") as source, final_mesh.open("xb") as target:
        target.write(source.read())
    receipt = {"status": "completed_60_steps_pending_visual_review", "plan_sha256": sha256(plan_path), "renderer_revision": old.SOURCE_REV, "device": "mps", "steps_completed": STEPS, "trajectory_count": 1, "targets": target_receipt, "gradient_check": {"path": "gradient-check.json", "sha256": sha256(run / "gradient-check.json"), "status": gradient["status"]}, "curve": curve, "checkpoints": checkpoint_receipts, "final": final_receipt, "final_mesh": {"path": final_mesh.name, "sha256": sha256(final_mesh), "identical_to_initial_scaffold": sha256(final_mesh) == sha256(run / "initial-surface.obj")}, "optimization_scope": "replacement-row RGB only; surface centers, normals, tangent scales, opacity and nonhand rows fixed", "unknown_views": "top/side/oblique excluded from loss and require independent render review", "quality_adopted": False, "elapsed_seconds": time.monotonic() - started}
    write_json(receipt_path, receipt)
    print(json.dumps({"status": receipt["status"], "output": str(run), "steps": STEPS, "initial_loss": curve[0]["loss_before_update"], "final_loss": curve[-1]["loss_before_update"], "final_sha256": final_receipt["sha256"]}))


def command_validate(args) -> None:
    run = args.run_dir.resolve()
    plan = json.loads((run / "frozen-plan.json").read_text())
    receipt = json.loads((run / "run-receipt.json").read_text())
    if receipt["status"] != "completed_60_steps_pending_visual_review" or receipt["steps_completed"] != STEPS or receipt["trajectory_count"] != 1:
        raise ContractError("run completion mismatch")
    for item in plan["initial_ply"], plan["mesh"]:
        if sha256(run / item["path"]) != item["sha256"]:
            raise ContractError(f"frozen artifact drift: {item['path']}")
    for item in receipt["checkpoints"] + [receipt["final"]]:
        path = run / ("checkpoints" if item in receipt["checkpoints"] else "") / item["path"]
        if sha256(path) != item["sha256"]:
            raise ContractError(f"checkpoint drift: {path}")
        if not item["nonhand"]["preserved_nonhand_bytes_bitwise"]:
            raise ContractError("nonhand invariant absent")
    print(json.dumps({"status": "pass", "run": str(run), "steps": STEPS, "checkpoints": len(receipt["checkpoints"]), "final_sha256": receipt["final"]["sha256"]}))


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    sub = result.add_subparsers(dest="command", required=True)
    freeze = sub.add_parser("freeze")
    freeze.add_argument("--output-dir", type=Path, required=True)
    freeze.set_defaults(func=command_freeze)
    fit = sub.add_parser("fit")
    fit.add_argument("--run-dir", type=Path, required=True)
    fit.set_defaults(func=command_fit)
    validate = sub.add_parser("validate")
    validate.add_argument("--run-dir", type=Path, required=True)
    validate.set_defaults(func=command_validate)
    return result


if __name__ == "__main__":
    arguments = parser().parse_args()
    arguments.func(arguments)
