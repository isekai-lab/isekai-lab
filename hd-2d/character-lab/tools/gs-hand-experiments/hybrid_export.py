"""CANCELED C5 hybrid proposal retained as evidence; execution is forbidden."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

import common
import rounded_prior


def array_sha256(value: np.ndarray, dtype: str) -> str:
    return hashlib.sha256(np.asarray(value, dtype=dtype).tobytes()).hexdigest()


def outward_normals(vertices: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    triangles = vertices[faces]
    raw = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    lengths = np.linalg.norm(raw, axis=1)
    if np.any(lengths <= 1e-12):
        raise common.ContractError("degenerate C4 triangle")
    face_normals = raw / lengths[:, None]
    vertex_normals = np.zeros_like(vertices, dtype=np.float64)
    for corner in range(3):
        np.add.at(vertex_normals, faces[:, corner], raw)
    vertex_lengths = np.linalg.norm(vertex_normals, axis=1)
    if np.any(vertex_lengths <= 1e-12):
        raise common.ContractError("undefined C4 vertex normal")
    vertex_normals /= vertex_lengths[:, None]
    return face_normals, vertex_normals


def build_hand_payload(source_hand: dict) -> dict:
    vertices = np.asarray(source_hand["positions_world_xyz"], dtype=np.float64)
    faces = np.asarray(source_hand["triangle_indices_rhs_outward"], dtype=np.int32)
    expected = source_hand["array_sha256_float64_positions_then_int32_indices"]
    if rounded_prior.mesh_array_hash(vertices, faces) != expected:
        raise common.ContractError(f"C4 mesh array drift: {source_hand['name']}")
    conflicts, invalid = common.edge_orientation_conflicts(faces)
    metrics = common.mesh_metrics(vertices, faces)
    volume = common.signed_volume(vertices, faces)
    if conflicts or invalid or volume <= 0:
        raise common.ContractError(
            f"C4 mesh winding invalid: conflicts={conflicts} invalid={invalid} volume={volume}")
    face_normals, vertex_normals = outward_normals(vertices, faces)
    colors = np.broadcast_to(np.asarray(source_hand["palette_rgb"], dtype=np.float64), vertices.shape).copy()
    hashes = {
        "positions_float64_le_sha256": array_sha256(vertices, "<f8"),
        "indices_int32_le_sha256": array_sha256(faces, "<i4"),
        "face_normals_float64_le_sha256": array_sha256(face_normals, "<f8"),
        "vertex_normals_float64_le_sha256": array_sha256(vertex_normals, "<f8"),
        "colors_float64_le_sha256": array_sha256(colors, "<f8"),
        "positions_then_indices_sha256": expected,
    }
    return {"name": source_hand["name"], "positions_world_xyz": vertices.tolist(),
            "triangle_indices_rhs_outward": faces.tolist(),
            "face_normals_world_xyz_outward": face_normals.tolist(),
            "vertex_normals_world_xyz_outward_area_weighted": vertex_normals.tolist(),
            "colors_linear_rgb_flat_c1_palette": colors.tolist(),
            "parameters": source_hand["parameters"],
            "geometry": {**metrics, "signed_volume": volume, "edge_orientation_conflicts": conflicts,
                         "invalid_incidence_edges": invalid, "rhs_outward_winding": True},
            "hashes": hashes}


def command_run(args) -> None:
    raise common.ContractError("CANCELED by user steering: runtime mesh mixing is forbidden")
    c4 = args.c4_dir.resolve()
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    receipt_path, mesh_path, candidate_path = c4 / "receipt.json", c4 / "rounded-hand-source.json", c4 / "candidate.ply"
    receipt = json.loads(receipt_path.read_text())
    if common.sha256(candidate_path) != receipt["candidate"]["sha256"]:
        raise common.ContractError("C4 candidate drift")
    if common.sha256(mesh_path) != receipt["mesh_source"]["sha256"]:
        raise common.ContractError("C4 mesh source drift")
    mesh_source = json.loads(mesh_path.read_text())
    candidate, _, _ = common.surface.read_ply(candidate_path)
    baseline, basis = common.load_basis()
    rows = common.replacement_indices(basis)
    keep = np.ones(len(candidate), dtype=bool)
    keep[rows] = False
    if len(candidate) != 34366 or int(keep.sum()) != 33073:
        raise common.ContractError("C4 row split mismatch")
    if candidate[keep].tobytes() != baseline[keep].tobytes():
        raise common.ContractError("C4 non-hand rows are not exact baseline rows")
    hands = [build_hand_payload(hand) for hand in mesh_source["hands"]]
    out.mkdir(parents=True)
    frozen = {"status": "frozen_before_export", "cycle": "master-010", "method": "hybrid_exact_c4_split_export",
              "source": {"c4_candidate_path": str(candidate_path.relative_to(common.ROOT)),
                         "c4_candidate_sha256": common.sha256(candidate_path),
                         "c4_receipt_path": str(receipt_path.relative_to(common.ROOT)),
                         "c4_receipt_sha256": common.sha256(receipt_path),
                         "c4_mesh_source_path": str(mesh_path.relative_to(common.ROOT)),
                         "c4_mesh_source_sha256": common.sha256(mesh_path)},
              "contract": {"body_rows": 33073, "excluded_hand_rows": 1293,
                           "hand_mesh": "exact C4 float64 world positions and int32 outward-wound indices",
                           "runtime_presentation": "not implemented by this export; separate Terra-owned C5 work"},
              "quality_adopted": False}
    common.write_json(out / "frozen-plan.json", frozen)
    body_path = out / "body-only.ply"
    common.write_ply(body_path, candidate[keep])
    body_payload = candidate[keep].tobytes()
    handmesh = {"schema": "c5-hybrid-handmesh-v1", "coordinate_system": "right-handed world XYZ",
                "index_winding": "counter-clockwise when viewed from outside",
                "normal_semantics": "outward; derived from exact C4 RHS-wound triangles",
                "material": {"model": "flat vertex color input for later runtime toon/shading presentation",
                             "opacity": common.SURFACE_OPACITY,
                             "lighting_baked_into_color": False},
                "source_hashes": frozen["source"], "hands": hands}
    handmesh_path = out / "handmesh.json"
    common.write_json(handmesh_path, handmesh)
    body_read, _, _ = common.surface.read_ply(body_path)
    if len(body_read) != 33073 or body_read.tobytes() != body_payload:
        raise common.ContractError("body-only PLY did not preserve exact non-hand rows")
    export_receipt = {"status": "export_ready_for_separate_runtime_presentation",
                      "plan_sha256": common.sha256(out / "frozen-plan.json"),
                      "body": {"path": body_path.name, "sha256": common.sha256(body_path),
                               "bytes": body_path.stat().st_size, "rows": len(body_read),
                               "exact_row_payload_sha256": hashlib.sha256(body_payload).hexdigest(),
                               "matches_c4_nonhand_bitwise": True},
                      "handmesh": {"path": handmesh_path.name, "sha256": common.sha256(handmesh_path),
                                   "bytes": handmesh_path.stat().st_size, "hands": len(hands),
                                   "vertices": sum(hand["geometry"]["vertices"] for hand in hands),
                                   "triangles": sum(hand["geometry"]["triangles"] for hand in hands),
                                   "exact_c4_mesh_arrays": True, "rhs_outward_winding": True},
                      "runtime_presentation_implemented": False, "quality_adopted": False}
    common.write_json(out / "receipt.json", export_receipt)
    print(json.dumps({"status": export_receipt["status"], "body_sha256": export_receipt["body"]["sha256"],
                      "handmesh_sha256": export_receipt["handmesh"]["sha256"]}))


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--c4-dir", type=Path, required=True)
    result.add_argument("--output-dir", type=Path, required=True)
    return result


if __name__ == "__main__":
    command_run(parser().parse_args())
