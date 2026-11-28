"""Build trusted smooth C4-surface normals for the M011 hand-only GS runtime study."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
M010 = ROOT / "hd-2d/character-lab/work/shared-art/master-010/implementation/densified-candidate.ply"
M010_SHA = "adc7125608b73c95c51b8dea4fd5f9807401cdcecdf97bea0b57508da6c8b72c"
M009_DIR = ROOT / "hd-2d/character-lab/work/shared-art/master-009/implementation"
M009_SOURCE = M009_DIR / "rounded-hand-source.json"
M009_SOURCE_SHA = "9aa54a10952d999c55ca0dc67737388651612978741b658706e35ad8cb8c3806"
M009_RECEIPT = M009_DIR / "receipt.json"
M009_RECEIPT_SHA = "c022cfd7dde8cbfb05346e86cfd8fda5463a5de4bc2abb8758fb22062932c80b"
M010_RECEIPT = ROOT / "hd-2d/character-lab/work/shared-art/master-010/implementation/receipt.json"
EXPECTED_FACE_SHA = {
    "left": "a06128d9d8dfdfef22af461846cf6897d2f7b47a2cd16d44937fea15e279cc8c",
    "right": "92ad740cb55b7005b151edd475b8448e126760606ed9e60a07b350a0e498bce9",
}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if not spec or not spec.loader:
        raise RuntimeError(f"cannot import {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def barycentric(points: np.ndarray, triangles: np.ndarray) -> np.ndarray:
    a, b, c = triangles[:, 0], triangles[:, 1], triangles[:, 2]
    v0, v1, v2 = b - a, c - a, points - a
    d00 = np.einsum("ij,ij->i", v0, v0)
    d01 = np.einsum("ij,ij->i", v0, v1)
    d11 = np.einsum("ij,ij->i", v1, v1)
    d20 = np.einsum("ij,ij->i", v2, v0)
    d21 = np.einsum("ij,ij->i", v2, v1)
    denom = d00 * d11 - d01 * d01
    if np.any(np.abs(denom) < 1e-20):
        raise RuntimeError("degenerate source triangle")
    v = (d11 * d20 - d01 * d21) / denom
    w = (d00 * d21 - d01 * d20) / denom
    return np.stack((1 - v - w, v, w), axis=1)


def vertex_normals(vertices: np.ndarray, faces: np.ndarray) -> np.ndarray:
    tri = vertices[faces]
    cross = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    normals = np.zeros_like(vertices)
    for corner in range(3):
        np.add.at(normals, faces[:, corner], cross)
    lengths = np.linalg.norm(normals, axis=1)
    if np.any(lengths < 1e-12):
        raise RuntimeError("untrusted zero area-weighted vertex normal")
    return normals / lengths[:, None]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    out = args.out.resolve()
    if out.exists():
        raise FileExistsError(out)
    for path, expected in ((M010, M010_SHA), (M009_SOURCE, M009_SOURCE_SHA), (M009_RECEIPT, M009_RECEIPT_SHA)):
        if sha256(path) != expected:
            raise RuntimeError(f"source drift: {path}")

    tools = ROOT / "hd-2d/character-lab/tools/gs-hand-experiments"
    sys.path.insert(0, str(tools))
    common = load_module("common", tools / "common.py")
    density = load_module("density", tools / "density.py")
    data, _, _ = common.surface.read_ply(M010)
    if len(data) != 38245:
        raise RuntimeError("M010 row count drift")
    positions = np.column_stack((data["x"], data["y"], data["z"])).astype(np.float64)
    source = json.loads(M009_SOURCE.read_text())
    receipt = json.loads(M009_RECEIPT.read_text())
    m010_receipt = json.loads(M010_RECEIPT.read_text())
    receipt_hands = {hand["name"]: hand for hand in receipt["hands"]}
    m010_hands = {hand["name"]: hand for hand in m010_receipt["hands"]}
    indices_all: list[int] = []
    normals_all: list[list[float]] = []
    confidence_all: list[float] = []
    reliability_all: list[float] = []
    hand_summaries = []
    append_offset = 34366

    for source_hand in source["hands"]:
        name = source_hand["name"]
        old = receipt_hands[name]
        dense = m010_hands[name]
        vertices = np.asarray(source_hand["positions_world_xyz"], dtype=np.float64)
        faces = np.asarray(source_hand["triangle_indices_rhs_outward"], dtype=np.int32)
        smooth_vertices = vertex_normals(vertices, faces)

        old_indices = np.asarray(old["replacement_indices"], dtype=np.int64)
        old_faces = np.asarray(old["sample_source_face_indices"], dtype=np.int32)
        old_points = positions[old_indices]
        old_bary = barycentric(old_points, vertices[faces[old_faces]])

        extra_count = int(dense["extra_hand_gs"])
        extra_points, _, extra_faces, extra_bary, _ = density.sample_weighted_surface(
            vertices, faces, source_hand["parameters"], extra_count
        )
        face_sha = hashlib.sha256(extra_faces.astype("<i4").tobytes()).hexdigest()
        if face_sha != EXPECTED_FACE_SHA[name] or face_sha != dense["face_index_sha256"]:
            raise RuntimeError(f"density face-index drift: {name}")
        extra_indices = np.arange(append_offset, append_offset + extra_count, dtype=np.int64)
        append_offset += extra_count
        extra_center_error = float(np.max(np.abs(positions[extra_indices] - extra_points)))

        indices = np.concatenate((old_indices, extra_indices))
        face_ids = np.concatenate((old_faces, extra_faces))
        bary = np.concatenate((old_bary, extra_bary))
        reconstructed = np.einsum("ni,nij->nj", bary, vertices[faces[face_ids]])
        reconstruction_error = float(np.max(np.abs(reconstructed - positions[indices])))
        interpolated = np.einsum("ni,nij->nj", bary, smooth_vertices[faces[face_ids]])
        confidence = np.linalg.norm(interpolated, axis=1)
        normals = interpolated / confidence[:, None]
        face_normals_raw = np.cross(vertices[faces[face_ids, 1]] - vertices[faces[face_ids, 0]],
                                    vertices[faces[face_ids, 2]] - vertices[faces[face_ids, 0]])
        face_normals = face_normals_raw / np.linalg.norm(face_normals_raw, axis=1)[:, None]
        face_dots = np.clip(np.einsum("ij,ij->i", normals, face_normals), -1, 1)
        angles = np.degrees(np.arccos(face_dots))
        confidence_t = np.clip((confidence - .15) / .30, 0, 1)
        confidence_t = confidence_t * confidence_t * (3 - 2 * confidence_t)
        agreement_t = np.clip((face_dots + .10) / .50, 0, 1)
        agreement_t = agreement_t * agreement_t * (3 - 2 * agreement_t)
        reliability = confidence_t * agreement_t
        lengths = np.linalg.norm(normals, axis=1)
        if not np.isfinite(normals).all() or np.max(np.abs(lengths - 1)) > 1e-12:
            raise RuntimeError(f"invalid smooth normals: {name}")
        if float(np.min(bary)) < -1e-7 or float(np.max(np.abs(bary.sum(1) - 1))) > 1e-10:
            raise RuntimeError(f"invalid barycentrics: {name}")
        if reconstruction_error > 2e-7 or extra_center_error > 2e-7:
            raise RuntimeError(f"off-surface centers: {name}")

        indices_all.extend(map(int, indices))
        normals_all.extend(normals.astype(np.float32).tolist())
        confidence_all.extend(confidence.astype(np.float32).tolist())
        reliability_all.extend(reliability.astype(np.float32).tolist())
        hand_summaries.append({
            "name": name,
            "originalRows": len(old_indices),
            "extraRows": extra_count,
            "rows": len(indices),
            "sourceVertices": len(vertices),
            "sourceFaces": len(faces),
            "extraFaceIndexSha256": face_sha,
            "minimumBarycentric": float(np.min(bary)),
            "maximumBarycentricSumError": float(np.max(np.abs(bary.sum(1) - 1))),
            "maximumSurfaceReconstructionError": reconstruction_error,
            "minimumInterpolatedNormalConfidence": float(np.min(confidence)),
            "lowConfidenceCounts": {"below0.20": int(np.count_nonzero(confidence < .20)),
                                    "below0.25": int(np.count_nonzero(confidence < .25)),
                                    "below0.35": int(np.count_nonzero(confidence < .35))},
            "smoothVersusFaceAngleDegrees": {key: float(value) for key, value in zip(
                ("p50", "p90", "p95", "p99", "max"), np.percentile(angles, (50, 90, 95, 99, 100)))},
            "smoothVersusFaceSignFlips": int(np.count_nonzero(face_dots < 0)),
            "runtimeReliabilityCounts": {"below0.25": int(np.count_nonzero(reliability < .25)),
                                         "below0.50": int(np.count_nonzero(reliability < .50)),
                                         "full1.00": int(np.count_nonzero(reliability == 1))},
            "maximumUnitLengthError": float(np.max(np.abs(lengths - 1))),
        })

    if append_offset != len(data) or len(indices_all) != 5172 or len(set(indices_all)) != 5172:
        raise RuntimeError("hand mask contract failed")
    index_array = np.asarray(indices_all, dtype="<u4")
    normal_array = np.asarray(normals_all, dtype="<f4")
    payload = {
        "schema": "m011-trusted-hand-smooth-normals-v1",
        "sourcePly": {"path": str(M010.relative_to(ROOT)), "sha256": M010_SHA, "rows": len(data)},
        "sourceSurface": {"path": str(M009_SOURCE.relative_to(ROOT)), "sha256": M009_SOURCE_SHA, "drawnAtRuntime": False},
        "method": "area-weighted source vertex normals, barycentrically interpolated at exact GS centers, then normalized",
        "mask": {"handRows": 5172, "bodyRowsWithoutNormals": 33073, "indices": indices_all,
                 "indexSha256": hashlib.sha256(index_array.tobytes()).hexdigest()},
        "normals": {"xyz": normals_all, "confidence": confidence_all, "lightingReliability": reliability_all,
                    "float32Sha256": hashlib.sha256(normal_array.tobytes()).hexdigest(),
                    "confidenceFloat32Sha256": hashlib.sha256(np.asarray(confidence_all, dtype="<f4").tobytes()).hexdigest(),
                    "finite": True, "unit": True,
                    "runtimePolicy": "use smooth normal direction; multiply lighting amount by 0.20 + 0.80*reliability, where reliability smoothly attenuates low pre-normalization confidence and smooth/face hemisphere disagreement; no face-normal replacement"},
        "hands": hand_summaries,
        "runtimeMeshDrawn": False,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
    print(json.dumps({"out": str(out), "sha256": sha256(out), "handRows": len(indices_all), "hands": hand_summaries}, indent=2))


if __name__ == "__main__":
    main()
