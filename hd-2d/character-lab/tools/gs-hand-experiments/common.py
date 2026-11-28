"""Shared pinned I/O and invariant helpers for master-006..010 hand experiments."""
from __future__ import annotations

import hashlib
import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
BASELINE = ROOT / "hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-gs-v2.ply"
BASELINE_SHA = "868044c237e521eae19fe430be7ebdd26c015e4bee98d1f94b3738894f609275"
M005_PLAN = ROOT / "hd-2d/character-lab/work/shared-art/master-005/surface-fit/frozen-plan.json"
M005_PLAN_SHA = "34dbf0e965aae96fd5b69d19d4429426832832882338d85ed1cba00ddce90e8d"
SURFACE_TOOL = ROOT / "hd-2d/character-lab/tools/gs-surface-init/gs_surface_init.py"

_flag = sys.dont_write_bytecode
sys.dont_write_bytecode = True
try:
    _spec = importlib.util.spec_from_file_location("readonly_surface_helpers", SURFACE_TOOL)
    if not _spec or not _spec.loader:
        raise RuntimeError("cannot import pinned surface helpers")
    surface = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(surface)
finally:
    sys.dont_write_bytecode = _flag

C0 = surface.C0
SURFACE_OPACITY = 0.82
NORMAL_SCALE = 0.00125
TANGENT_SCALE_BOUNDS = (0.0018, 0.0060)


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


def load_basis() -> tuple[np.ndarray, dict]:
    if sha256(BASELINE) != BASELINE_SHA:
        raise ContractError("baseline drift")
    if sha256(M005_PLAN) != M005_PLAN_SHA:
        raise ContractError("master-005 ROI plan drift")
    data, _, _ = surface.read_ply(BASELINE)
    plan = json.loads(M005_PLAN.read_text())
    if len(data) != 34366:
        raise ContractError("baseline row count mismatch")
    return data, plan


def replacement_indices(plan: dict) -> np.ndarray:
    result = np.asarray(sorted(index for hand in plan["hands"] for index in hand["replacement_indices"]), dtype=np.int64)
    if len(result) != 1293 or len(np.unique(result)) != 1293:
        raise ContractError("replacement ROI mismatch")
    return result


def sample_mesh_with_coverage(vertices: np.ndarray, faces: np.ndarray, count: int):
    """Deterministic area sampling with at least one marker on every source face."""
    triangles = vertices[faces]
    cross = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    double_area = np.linalg.norm(cross, axis=1)
    areas = double_area / 2
    if count < len(faces) or np.any(areas <= 1e-12):
        raise ContractError(f"sample budget/degenerate mesh: samples={count} faces={len(faces)}")
    face_ids = list(range(len(faces)))
    remaining = count - len(faces)
    if remaining:
        cumulative = np.cumsum(areas)
        targets = (np.arange(remaining, dtype=np.float64) + 0.5) / remaining * cumulative[-1]
        face_ids.extend(np.searchsorted(cumulative, targets, side="left").tolist())
    samples, frames = [], []
    golden = 0.6180339887498949
    for sample_id, face_id in enumerate(face_ids):
        tri = triangles[face_id]
        if sample_id < len(faces):
            bary = np.array([1 / 3, 1 / 3, 1 / 3])
        else:
            r1 = (sample_id * golden) % 1.0
            r2 = (sample_id * golden * golden + 0.5) % 1.0
            root = math.sqrt(r1)
            bary = np.array([1 - root, root * (1 - r2), root * r2])
        point = bary @ tri
        normal = cross[face_id] / double_area[face_id]
        tangent = tri[1] - tri[0]
        tangent -= normal * np.dot(tangent, normal)
        tangent /= max(np.linalg.norm(tangent), 1e-12)
        samples.append(point)
        frames.append(np.stack((tangent, np.cross(normal, tangent), normal), axis=1))
    nominal = math.sqrt(float(areas.sum()) / (math.pi * count))
    tangent_scale = float(np.clip(nominal * 1.15, *TANGENT_SCALE_BOUNDS))
    counts = np.bincount(np.asarray(face_ids), minlength=len(faces))
    metrics = {"samples": count, "source_faces": len(faces), "source_faces_marked": int(np.count_nonzero(counts)), "source_face_coverage_fraction": float(np.count_nonzero(counts) / len(faces)), "minimum_samples_per_face": int(counts.min()), "maximum_samples_per_face": int(counts.max()), "tangent_scale": tangent_scale, "normal_scale": NORMAL_SCALE, "opacity": SURFACE_OPACITY}
    if metrics["source_face_coverage_fraction"] != 1:
        raise ContractError("source face coverage incomplete")
    return np.asarray(samples), np.asarray(frames), np.asarray(face_ids, dtype=np.int32), metrics


def flat_skin_color(data: np.ndarray, source_indices: list[int]) -> np.ndarray:
    a = surface.arrays(data)
    indices = np.asarray(source_indices, dtype=np.int64)
    colors, opacity = a["rgb"][indices], a["opacity"][indices]
    brightness = colors.sum(1)
    keep = np.argsort(brightness)[len(colors) // 10: len(colors) - len(colors) // 10]
    result = (colors[keep] * opacity[keep, None]).sum(0) / opacity[keep].sum()
    return np.clip(result, 0.02, 0.98)


def apply_samples(candidate: np.ndarray, rows: np.ndarray, samples: np.ndarray, frames: np.ndarray, rgb: np.ndarray, tangent_scale: float) -> None:
    if len(rows) != len(samples):
        raise ContractError("row/sample count mismatch")
    opacity_logit = math.log(SURFACE_OPACITY / (1 - SURFACE_OPACITY))
    for offset, row_index in enumerate(rows):
        row = candidate[row_index]
        row["x"], row["y"], row["z"] = samples[offset]
        color = rgb if rgb.ndim == 1 else rgb[offset]
        for channel, field in enumerate(("f_dc_0", "f_dc_1", "f_dc_2")):
            row[field] = (color[channel] - 0.5) / C0
        row["opacity"] = opacity_logit
        for value, field in zip((tangent_scale, tangent_scale, NORMAL_SCALE), ("scale_0", "scale_1", "scale_2")):
            row[field] = math.log(value)
        quaternion = surface.rotation_matrix_to_quaternion(frames[offset])
        for value, field in zip(quaternion, ("rot_0", "rot_1", "rot_2", "rot_3")):
            row[field] = value


def preservation_receipt(source: np.ndarray, candidate: np.ndarray, replaced: np.ndarray) -> dict:
    return surface.row_preservation(source, candidate, replaced)


def write_ply(path: Path, data: np.ndarray) -> None:
    surface.write_ply(path, data)


def write_obj(path: Path, meshes) -> None:
    surface.write_obj(path, meshes)


def mesh_metrics(vertices: np.ndarray, faces: np.ndarray) -> dict:
    return surface.mesh_metrics(vertices, faces)


def signed_volume(vertices: np.ndarray, faces: np.ndarray) -> float:
    """RHS signed volume for a consistently wound closed triangle component."""
    triangles = vertices[faces]
    return float(np.einsum("ij,ij->i", triangles[:, 0], np.cross(triangles[:, 1], triangles[:, 2])).sum() / 6)


def edge_orientation_conflicts(faces: np.ndarray) -> tuple[int, int]:
    """Return (same-direction conflicts, invalid-incidence edges)."""
    uses: dict[tuple[int, int], list[int]] = {}
    for face in faces:
        for a, b in ((face[0], face[1]), (face[1], face[2]), (face[2], face[0])):
            ia, ib = int(a), int(b)
            key = (min(ia, ib), max(ia, ib))
            uses.setdefault(key, []).append(1 if (ia, ib) == key else -1)
    invalid = sum(len(directions) != 2 for directions in uses.values())
    conflicts = sum(len(directions) == 2 and directions[0] == directions[1] for directions in uses.values())
    return conflicts, invalid


def orient_closed_faces_outward(vertices: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, dict]:
    """Make shared-edge winding consistent, then select outward per component by volume."""
    before_conflicts, before_invalid = edge_orientation_conflicts(faces)
    if before_invalid:
        raise ContractError(f"cannot orient nonmanifold/open mesh: invalid incidence edges={before_invalid}")
    edge_uses: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for face_id, face in enumerate(faces):
        for a, b in ((face[0], face[1]), (face[1], face[2]), (face[2], face[0])):
            ia, ib = int(a), int(b)
            key = (min(ia, ib), max(ia, ib))
            edge_uses.setdefault(key, []).append((face_id, 1 if (ia, ib) == key else -1))
    adjacency: list[list[tuple[int, bool]]] = [[] for _ in faces]
    for uses in edge_uses.values():
        (a, direction_a), (b, direction_b) = uses
        must_differ = direction_a == direction_b
        adjacency[a].append((b, must_differ))
        adjacency[b].append((a, must_differ))
    flips: list[bool | None] = [None] * len(faces)
    components: list[list[int]] = []
    for root in range(len(faces)):
        if flips[root] is not None:
            continue
        flips[root] = False
        component, stack = [], [root]
        while stack:
            current = stack.pop()
            component.append(current)
            for neighbor, must_differ in adjacency[current]:
                required = bool(flips[current]) ^ must_differ
                if flips[neighbor] is None:
                    flips[neighbor] = required
                    stack.append(neighbor)
                elif flips[neighbor] != required:
                    raise ContractError("mesh is not orientable")
        components.append(component)
    oriented = faces.copy()
    for face_id, flip in enumerate(flips):
        if flip:
            oriented[face_id] = oriented[face_id, ::-1]
    component_receipts = []
    for face_ids in components:
        selected = np.asarray(face_ids, dtype=np.int64)
        volume = signed_volume(vertices, oriented[selected])
        if abs(volume) <= 1e-15:
            raise ContractError("closed component has zero signed volume")
        reversed_for_outward = volume < 0
        if reversed_for_outward:
            oriented[selected] = oriented[selected, ::-1]
            volume = -volume
        component_receipts.append({"faces": len(face_ids), "signed_volume": volume,
                                   "reversed_for_positive_rhs_volume": reversed_for_outward})
    after_conflicts, after_invalid = edge_orientation_conflicts(oriented)
    if after_conflicts or after_invalid:
        raise ContractError(f"winding repair failed: conflicts={after_conflicts} invalid={after_invalid}")
    return oriented, {"algorithm": "shared_edge_bfs_then_positive_rhs_signed_volume_per_component",
                      "before_edge_orientation_conflicts": before_conflicts,
                      "before_invalid_incidence_edges": before_invalid,
                      "after_edge_orientation_conflicts": after_conflicts,
                      "after_invalid_incidence_edges": after_invalid,
                      "connected_face_components": len(components),
                      "components": component_receipts}
