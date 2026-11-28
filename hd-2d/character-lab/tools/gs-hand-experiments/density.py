"""C5 pure-GS append-only density experiment on the frozen C4 hand surface."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np

import common
import rounded_prior

C4_CANDIDATE_SHA = "92717977cac9d9c2861f5fe04d0d0f841b88e84bfbc5d4e384e1b083966717d3"
C4_MESH_SHA = "9aa54a10952d999c55ca0dc67737388651612978741b658706e35ad8cb8c3806"
C4_RECEIPT_SHA = "c022cfd7dde8cbfb05346e86cfd8fda5463a5de4bc2abb8758fb22062932c80b"
EXTRA_MULTIPLIER = 3
REGION_WEIGHTS = {"distal_fingers": 1.5, "finger_valleys": 1.35, "thumb": 1.5,
                  "tapered_wrist": 1.25, "palm": 1.0}


def point_segment_distance(point: np.ndarray, start: np.ndarray, end: np.ndarray) -> float:
    delta = end - start
    t = float(np.clip(np.dot(point - start, delta) / max(np.dot(delta, delta), 1e-20), 0, 1))
    return float(np.linalg.norm(point - (start + t * delta)))


def classify_face(centroid_world: np.ndarray, parameters: dict) -> str:
    u, w = parameters["side"] * float(centroid_world[0]), float(centroid_world[2])
    thumb = parameters["thumb"]
    point = np.asarray([u, w])
    thumb_start = np.asarray([thumb["start_u"], thumb["start_w"]])
    thumb_end = np.asarray([thumb["end_u"], thumb["end_w"]])
    if point_segment_distance(point, thumb_start, thumb_end) <= thumb["radius"] * 1.5:
        return "thumb"
    if u >= parameters["palm_end_u"]:
        return "distal_fingers"
    if u >= parameters["finger_base_u"]:
        return "finger_valleys"
    length = parameters["observed_tip_u"] - parameters["wrist_u"]
    if u <= parameters["wrist_u"] + 0.25 * length:
        return "tapered_wrist"
    return "palm"


def sample_weighted_surface(vertices: np.ndarray, faces: np.ndarray, parameters: dict, count: int):
    triangles = vertices[faces]
    cross = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    double_area = np.linalg.norm(cross, axis=1)
    if np.any(double_area <= 1e-12):
        raise common.ContractError("degenerate C4 source face")
    regions = np.asarray([classify_face(center, parameters) for center in triangles.mean(1)])
    weights = double_area * 0.5 * np.asarray([REGION_WEIGHTS[region] for region in regions])
    cumulative = np.cumsum(weights)
    targets = (np.arange(count, dtype=np.float64) + 0.5) / count * cumulative[-1]
    face_ids = np.searchsorted(cumulative, targets, side="left").astype(np.int32)
    samples, frames, barycentrics = [], [], []
    golden = 0.6180339887498949
    for sample_id, face_id in enumerate(face_ids):
        r1 = ((sample_id + 1) * golden) % 1.0
        r2 = ((sample_id + 1) * golden * golden + 0.5) % 1.0
        root = math.sqrt(r1)
        bary = np.asarray([1 - root, root * (1 - r2), root * r2])
        triangle = triangles[face_id]
        normal = cross[face_id] / double_area[face_id]
        tangent = triangle[1] - triangle[0]
        tangent -= normal * np.dot(tangent, normal)
        tangent /= np.linalg.norm(tangent)
        samples.append(bary @ triangle)
        frames.append(np.stack((tangent, np.cross(normal, tangent), normal), axis=1))
        barycentrics.append(bary)
    face_counts = np.bincount(face_ids, minlength=len(faces))
    region_counts = {name: int(face_counts[regions == name].sum()) for name in REGION_WEIGHTS}
    return np.asarray(samples), np.asarray(frames), face_ids, np.asarray(barycentrics), {
        "count": count, "region_weights": REGION_WEIGHTS, "region_sample_counts": region_counts,
        "source_faces": len(faces), "source_faces_with_extra_samples": int(np.count_nonzero(face_counts)),
        "minimum_barycentric": float(np.min(barycentrics)),
        "maximum_barycentric_sum_error": float(np.max(np.abs(np.asarray(barycentrics).sum(1) - 1))),
    }


def generate(c4: np.ndarray, mesh_source: dict, c4_receipt: dict):
    receipt_by_name = {hand["name"]: hand for hand in c4_receipt["hands"]}
    extras, hand_receipts = [], []
    for source_hand in mesh_source["hands"]:
        name = source_hand["name"]
        c4_hand = receipt_by_name[name]
        vertices = np.asarray(source_hand["positions_world_xyz"], dtype=np.float64)
        faces = np.asarray(source_hand["triangle_indices_rhs_outward"], dtype=np.int32)
        if rounded_prior.mesh_array_hash(vertices, faces) != source_hand["array_sha256_float64_positions_then_int32_indices"]:
            raise common.ContractError(f"C4 mesh array drift: {name}")
        original_count = int(c4_hand["coverage"]["samples"])
        extra_count = EXTRA_MULTIPLIER * original_count
        points, frames, face_ids, barycentrics, sampling = sample_weighted_surface(
            vertices, faces, source_hand["parameters"], extra_count)
        extra = np.zeros(extra_count, dtype=c4.dtype)
        common.apply_samples(extra, np.arange(extra_count), points, frames, rounded_prior.PALETTE,
                             float(c4_hand["coverage"]["tangent_scale"]))
        reconstructed = np.einsum("ni,nij->nj", barycentrics, vertices[faces[face_ids]])
        center_error = float(np.max(np.abs(reconstructed - points)))
        if center_error > 1e-12:
            raise common.ContractError(f"off-surface sample reconstruction: {center_error}")
        extras.append(extra)
        sampling.update({"name": name, "original_c4_hand_gs_retained": original_count,
                         "extra_hand_gs": extra_count, "resulting_hand_gs": original_count + extra_count,
                         "tangent_scale_fixed_from_c4": float(c4_hand["coverage"]["tangent_scale"]),
                         "normal_scale_fixed_from_c4": common.NORMAL_SCALE,
                         "opacity_fixed_from_c4": common.SURFACE_OPACITY,
                         "palette_rgb_fixed_from_c4": rounded_prior.PALETTE.tolist(),
                         "maximum_surface_reconstruction_error": center_error,
                         "face_index_sha256": hashlib.sha256(face_ids.astype("<i4").tobytes()).hexdigest()})
        hand_receipts.append(sampling)
    return np.concatenate([c4, *extras]), hand_receipts


def command_run(args) -> None:
    c4_dir, out = args.c4_dir.resolve(), args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    candidate_path, mesh_path, receipt_path = (c4_dir / "candidate.ply", c4_dir / "rounded-hand-source.json",
                                                c4_dir / "receipt.json")
    for path, expected in ((candidate_path, C4_CANDIDATE_SHA), (mesh_path, C4_MESH_SHA),
                           (receipt_path, C4_RECEIPT_SHA)):
        if common.sha256(path) != expected:
            raise common.ContractError(f"C4 source drift: {path}")
    c4, _, _ = common.surface.read_ply(candidate_path)
    mesh_source = json.loads(mesh_path.read_text())
    c4_receipt = json.loads(receipt_path.read_text())
    scales = {hand["name"]: {"tangent": hand["coverage"]["tangent_scale"],
                             "normal": hand["coverage"]["normal_scale"]} for hand in c4_receipt["hands"]}
    counts = {hand["name"]: {"c4_retained": hand["coverage"]["samples"],
                             "extra": EXTRA_MULTIPLIER * hand["coverage"]["samples"],
                             "result": (1 + EXTRA_MULTIPLIER) * hand["coverage"]["samples"]}
              for hand in c4_receipt["hands"]}
    frozen = {"status": "frozen_before_candidate_generation", "cycle": "master-010",
              "method": "pure_gs_append_only_detail_weighted_surface_density",
              "source": {"c4_candidate_path": str(candidate_path.relative_to(common.ROOT)),
                         "c4_candidate_sha256": C4_CANDIDATE_SHA,
                         "c4_mesh_source_path": str(mesh_path.relative_to(common.ROOT)),
                         "c4_mesh_source_sha256": C4_MESH_SHA,
                         "c4_receipt_path": str(receipt_path.relative_to(common.ROOT)),
                         "c4_receipt_sha256": C4_RECEIPT_SHA},
              "counts": {"per_hand": counts, "c4_total_rows": 34366, "nonhand_rows": 33073,
                         "c4_hand_rows": 1293, "extra_hand_rows": 3879, "result_hand_rows": 5172,
                         "result_total_rows": 38245},
              "sampling": {"deterministic": True, "allocation": "triangle area times fixed region multiplier",
                           "region_weights": REGION_WEIGHTS, "all_c4_gs_retained": True},
              "fixed": {"source_surface": True, "palette": rounded_prior.PALETTE.tolist(),
                        "opacity": common.SURFACE_OPACITY, "per_hand_scales": scales,
                        "all_c4_rows_prefix_bitwise": True, "all_nonhand_rows": 33073},
              "excluded": ["runtime mesh", "mesh rendering", "fitting", "scale shrink", "image generation",
                           "new dependencies", "same-count redistribution control"],
              "known_risk": "Unshrunk overlapping .82-opacity splats may inflate silhouette or effective opacity; stable16 review must measure this against C4.",
              "quality_adopted": False}
    out.mkdir(parents=True)
    common.write_json(out / "frozen-plan.json", frozen)
    candidate, hands = generate(c4, mesh_source, c4_receipt)
    if len(candidate) != 38245 or candidate[:len(c4)].tobytes() != c4.tobytes():
        raise common.ContractError("append-only C4 prefix contract failed")
    if not all(np.isfinite(candidate[field]).all() for field in candidate.dtype.names or ()):
        raise common.ContractError("nonfinite densified candidate")
    output_path = out / "densified-candidate.ply"
    common.write_ply(output_path, candidate)
    readback, _, _ = common.surface.read_ply(output_path)
    if readback.tobytes() != candidate.tobytes():
        raise common.ContractError("densified PLY readback mismatch")
    receipt = {"status": "pure_gs_density_candidate_pending_stable16_capture",
               "plan_sha256": common.sha256(out / "frozen-plan.json"),
               "candidate": {"path": output_path.name, "sha256": common.sha256(output_path),
                             "bytes": output_path.stat().st_size, "rows": len(candidate),
                             "finite_all_fields": True},
               "preservation": {"c4_prefix_rows": len(c4), "c4_prefix_bitwise_exact": True,
                                "c4_prefix_sha256": hashlib.sha256(c4.tobytes()).hexdigest(),
                                "nonhand_rows": 33073, "nonhand_rows_bitwise_exact": True,
                                "extra_hand_rows": len(candidate) - len(c4)},
               "hands": hands, "comparison": "C4 pure-GS candidate at identical stable16 protocol",
               "runtime_mesh_used": False, "quality_adopted": False}
    common.write_json(out / "receipt.json", receipt)
    print(json.dumps({"status": receipt["status"], "candidate_sha256": receipt["candidate"]["sha256"],
                      "rows": receipt["candidate"]["rows"], "extra": receipt["preservation"]["extra_hand_rows"]}))


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--c4-dir", type=Path, required=True)
    result.add_argument("--output-dir", type=Path, required=True)
    return result


if __name__ == "__main__":
    command_run(parser().parse_args())
