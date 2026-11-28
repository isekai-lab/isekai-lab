"""Independent-review-driven compact rounded hand prior for later master-009 use."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from shapely import box, constrained_delaunay_triangles, union_all
from shapely.geometry import LineString, Point, Polygon

import anatomical
import common

EDGE_HALF_HEIGHT = 0.002
C2_CONTROL = common.ROOT / "hd-2d/character-lab/work/shared-art/master-007/implementation/candidate-controlled-v2.ply"
C2_CONTROL_SHA = "adfd6a44685c1b7976314cd39d93e7d6b6e3fd7607696ee597d2575d8d673a44"
C2_REVIEW = common.ROOT / "hd-2d/character-lab/work/shared-art/master-007/evaluation.json"
C2_REVIEW_SHA = "39d3bcb53153c6658f2338d0b59346c75cf33ca56178b23c1e868c676e8ad32f"
C3_CAPTURE = common.ROOT / "hd-2d/character-lab/work/shared-art/hand-study-001/inspection/captures-c008-001/capture-receipt.json"
C3_CAPTURE_SHA = "5497d1f43788237846793d2838ff59dc1908c8b55a49f3242813af884e52b94b"
PALETTE = np.asarray([0.996078431372549, 0.7098039215686275, 0.49411764705882355])


def compact_parameters(data: np.ndarray, hand: dict) -> dict:
    p = anatomical.derive_parameters(data, hand)
    length = p["observed_tip_u"] - p["wrist_u"]
    p["half_width"] *= 0.75
    p["palm_end_u"] = p["wrist_u"] + 0.50 * length
    p["finger_base_u"] = p["wrist_u"] + 0.43 * length
    p["finger_radius"] *= 0.82
    p["finger_centers_w"] = [factor * p["half_width"] for factor in (-0.58, -0.20, 0.20, 0.58)]
    factors = (0.82, 0.96, 1.0, 0.89)
    p["finger_tip_u"] = [p["finger_base_u"] + factor * (p["observed_tip_u"] - p["finger_base_u"]) for factor in factors]
    old_thumb = p["thumb"]
    start_u = p["wrist_u"] + 0.22 * length
    p["thumb"] = {"start_u": start_u, "start_w": 0.64 * p["half_width"], "end_u": start_u + 0.75 * (old_thumb["end_u"] - old_thumb["start_u"]), "end_w": 1.14 * p["half_width"], "radius": p["finger_radius"] * 0.96, "world_direction": "+Z body-front for both mirrored-X T-pose hands"}
    p["wrist_overlap_u"] = p["wrist_u"] - max(0.008, 0.08 * length)
    p["review_response"] = {"palm_half_width_factor_from_c2": 0.75, "finger_spread_reduced": True, "thumb_vector_factor_from_c2": 0.75, "thumb_radius_reduced": True, "rounded_distance_profile": True, "source": "Independent C2 art review rejected oversized fan/starfish silhouette, abrupt wrist, and poor finger taper."}
    p["derivation"] = "Independent-review-driven compact rounded template prior; not anatomical ground truth and not fitted to generated C2 references."
    return p


def compact_outline(p: dict):
    width, radius = p["half_width"], p["finger_radius"]
    length = p["observed_tip_u"] - p["wrist_u"]
    connector = Polygon([(p["wrist_overlap_u"], -0.46 * width), (p["wrist_overlap_u"], 0.46 * width), (p["wrist_u"] + 0.25 * length, 0.78 * width), (p["wrist_u"] + 0.25 * length, -0.78 * width)])
    palm = box(p["wrist_u"] + 0.004, -width + 0.004, p["palm_end_u"] - 0.004, width - 0.004).buffer(0.004, quad_segs=3, join_style="round")
    components = [("tapered_wrist", connector), ("compact_palm", palm)]
    for index, (center, tip) in enumerate(zip(p["finger_centers_w"], p["finger_tip_u"])):
        finger_radius = radius * (0.88 if index in (0, 3) else 1.0)
        components.append((f"finger_{index + 1}", LineString([(p["finger_base_u"], center), (tip, center)]).buffer(finger_radius, quad_segs=3, cap_style="round")))
    thumb = p["thumb"]
    components.append(("thumb", LineString([(thumb["start_u"], thumb["start_w"]), (thumb["end_u"], thumb["end_w"])]).buffer(thumb["radius"], quad_segs=3, cap_style="round")))
    merged = union_all([geometry for _, geometry in components])
    if merged.geom_type != "Polygon" or not merged.is_valid or len(merged.interiors):
        raise common.ContractError(f"compact union failed: {merged.geom_type}")
    return merged, [{"name": name, "area": float(geometry.area), "bounds_u_w": list(map(float, geometry.bounds))} for name, geometry in components]


def interior_prior(u: float, w: float, p: dict) -> float:
    thumb = p["thumb"]
    if w > 0.72 * p["half_width"] and u <= thumb["end_u"] + thumb["radius"]:
        return p["finger_half_thickness"] * 0.92
    start, end = p["finger_base_u"], p["palm_end_u"]
    blend = float(np.clip((u - start) / max(end - start, 1e-6), 0, 1))
    return (1 - blend) * p["palm_half_thickness"] + blend * p["finger_half_thickness"]


def rounded_half_height(u: float, w: float, outline: Polygon, p: dict) -> float:
    distance = float(outline.boundary.distance(Point(u, w)))
    radius = max(p["finger_radius"] * 0.9, 0.0035)
    t = float(np.clip(distance / radius, 0, 1))
    smooth = t * t * (3 - 2 * t)
    return EDGE_HALF_HEIGHT + (interior_prior(u, w, p) - EDGE_HALF_HEIGHT) * smooth


def rounded_extrusion(outline: Polygon, p: dict):
    triangles = [g for g in constrained_delaunay_triangles(outline).geoms if g.area > 1e-12 and outline.covers(g.representative_point())]
    points_map, points = {}, []

    def pid(point):
        key = (round(float(point[0]), 12), round(float(point[1]), 12))
        if key not in points_map:
            points_map[key] = len(points)
            points.append(key)
        return points_map[key]

    planar = [[pid(c) for c in list(triangle.exterior.coords)[:-1]] for triangle in triangles]
    boundary = [pid(c) for c in list(outline.exterior.coords)[:-1]]
    base_count = len(points)
    vertices = []
    for layer in (1, -1):
        for u, w in points:
            # All constrained triangulation vertices lie on the exterior outline.
            vertices.append([p["side"] * u, p["center_y"] + layer * EDGE_HALF_HEIGHT, w])
    faces = []
    centroid_markers = []
    for face_id, face in enumerate(planar):
        coords = np.asarray([points[index] for index in face], dtype=np.float64)
        u, w = coords.mean(0)
        height = rounded_half_height(float(u), float(w), outline, p)
        top_center = len(vertices)
        vertices.append([p["side"] * u, p["center_y"] + height, w])
        bottom_center = len(vertices)
        vertices.append([p["side"] * u, p["center_y"] - height, w])
        for index, a in enumerate(face):
            b = face[(index + 1) % 3]
            faces.append([a, b, top_center])
            faces.append([b + base_count, a + base_count, bottom_center])
        centroid_markers.append({"planar_face": face_id, "u_w": [float(u), float(w)], "half_height": height})
    for index, a in enumerate(boundary):
        b = boundary[(index + 1) % len(boundary)]
        faces.extend(([a, b, b + base_count], [a, b + base_count, a + base_count]))
    vertex_array = np.asarray(vertices, dtype=np.float64)
    face_array, winding = common.orient_closed_faces_outward(
        vertex_array, np.asarray(faces, dtype=np.int32))
    metrics = common.mesh_metrics(vertex_array, face_array)
    metrics.update({"outline_area": float(outline.area), "outline_vertices": len(boundary), "planar_triangles": len(planar), "centroid_subdivision": True, "edge_half_height": EDGE_HALF_HEIGHT, "connected_components": 1, "holes": 0, "centroid_height_min": float(min(x["half_height"] for x in centroid_markers)), "centroid_height_max": float(max(x["half_height"] for x in centroid_markers)), "winding": winding, "signed_volume": common.signed_volume(vertex_array, face_array), "rhs_outward_winding": True})
    return vertex_array, face_array, metrics, centroid_markers


def build_candidate(data: np.ndarray, basis_plan: dict):
    candidate, meshes, receipts = data.copy(), [], []
    for hand in basis_plan["hands"]:
        rows = np.asarray(hand["replacement_indices"], dtype=np.int64)
        p = compact_parameters(data, hand)
        outline, components = compact_outline(p)
        vertices, faces, geometry, centers = rounded_extrusion(outline, p)
        samples, frames, face_ids, coverage = common.sample_mesh_with_coverage(vertices, faces, len(rows))
        common.apply_samples(candidate, rows, samples, frames, PALETTE, coverage["tangent_scale"])
        meshes.append((hand["name"], vertices, faces))
        receipts.append({"name": hand["name"], "parameters": p, "components": components, "geometry": geometry, "centroid_markers": centers, "coverage": coverage, "replacement_indices": rows.tolist(), "sample_source_face_indices": face_ids.tolist(), "palette_rgb": PALETTE.tolist()})
    return candidate, meshes, receipts, common.preservation_receipt(data, candidate, common.replacement_indices(basis_plan))


def mesh_array_hash(vertices: np.ndarray, faces: np.ndarray) -> str:
    digest = hashlib.sha256()
    digest.update(np.asarray(vertices, dtype="<f8").tobytes())
    digest.update(np.asarray(faces, dtype="<i4").tobytes())
    return digest.hexdigest()


def write_mesh_source(path: Path, meshes, hands: list[dict]) -> dict:
    by_name = {hand["name"]: hand for hand in hands}
    payload_hands = []
    for name, vertices, faces in meshes:
        payload_hands.append({"name": name, "positions_world_xyz": vertices.tolist(),
                              "triangle_indices_rhs_outward": faces.tolist(),
                              "palette_rgb": PALETTE.tolist(),
                              "parameters": by_name[name]["parameters"],
                              "geometry": by_name[name]["geometry"],
                              "array_sha256_float64_positions_then_int32_indices": mesh_array_hash(vertices, faces)})
    payload = {"schema": "c4-rounded-hand-mesh-source-v1", "coordinate_system": "right-handed world XYZ",
               "winding": "RHS counter-clockwise when viewed from outside; positive signed volume",
               "hands": payload_hands}
    common.write_json(path, payload)
    return {"path": path.name, "sha256": common.sha256(path), "bytes": path.stat().st_size,
            "hand_array_sha256": {hand["name"]: hand["array_sha256_float64_positions_then_int32_indices"] for hand in payload_hands}}


def command_run(args):
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    for path, expected in ((C2_CONTROL, C2_CONTROL_SHA), (C2_REVIEW, C2_REVIEW_SHA),
                           (C3_CAPTURE, C3_CAPTURE_SHA)):
        if common.sha256(path) != expected:
            raise common.ContractError(f"prerequisite drift: {path}")
    data, basis = common.load_basis()
    derived = []
    for hand in basis["hands"]:
        p = compact_parameters(data, hand)
        outline, components = compact_outline(p)
        derived.append({"name": hand["name"], "parameters": p, "components": components, "outline_wkb_sha256": hashlib.sha256(outline.wkb).hexdigest()})
    out.mkdir(parents=True)
    plan = {"status": "frozen_before_candidate_generation", "cycle": "master-009", "method": "review_driven_compact_rounded_centroid_subdivision_prior", "source": {"baseline_sha256": common.BASELINE_SHA, "roi_plan_sha256": common.M005_PLAN_SHA, "comparison_control": {"cycle": "master-007 C2 controlled", "path": str(C2_CONTROL.relative_to(common.ROOT)), "sha256": C2_CONTROL_SHA}, "independent_review": {"path": str(C2_REVIEW.relative_to(common.ROOT)), "sha256": C2_REVIEW_SHA, "finding": "C2 rejected for oversized fan/starfish shape, abrupt wrist, poor finger taper"}, "c3_validation_prerequisite": {"role": "completed stable-capture validation only; not comparison control", "capture_receipt_path": str(C3_CAPTURE.relative_to(common.ROOT)), "capture_receipt_sha256": C3_CAPTURE_SHA}, "excluded_comparison": "master-008 C3 is validation evidence, not the C4 visual comparison control"}, "derived_hands": derived, "surface": {"edge_half_height": EDGE_HALF_HEIGHT, "centroid_distance_profile": True, "all_source_faces_must_be_sampled": True, "winding": "shared-edge BFS consistency followed by positive RHS signed volume per connected component"}, "material": {"palette_rgb": PALETTE.tolist(), "source": "master-006 audited palette", "opacity": common.SURFACE_OPACITY}, "fixed": {"total_rows": 34366, "replacement_rows": 1293, "nonhand_rows_bitwise": 33073}, "optimization": "none; fixed independent-review-driven template-prior variant", "nonclaim": "not fitted to generated C2 references and not anatomical ground truth", "quality_adopted": False}
    common.write_json(out / "frozen-plan.json", plan)
    candidate, meshes, hands, preservation = build_candidate(data, basis)
    ply, obj = out / "candidate.ply", out / "rounded-hand-source.obj"
    common.write_ply(ply, candidate)
    common.write_obj(obj, meshes)
    mesh_source = write_mesh_source(out / "rounded-hand-source.json", meshes, hands)
    receipt = {"status": "candidate_generated_pending_stable_capture", "plan_sha256": common.sha256(out / "frozen-plan.json"), "candidate": {"path": ply.name, "sha256": common.sha256(ply), "bytes": ply.stat().st_size, "rows": len(candidate)}, "mesh": {"path": obj.name, "sha256": common.sha256(obj), "bytes": obj.stat().st_size}, "mesh_source": mesh_source, "hands": hands, "preservation": preservation, "quality_adopted": False}
    common.write_json(out / "receipt.json", receipt)
    print(json.dumps({"status": receipt["status"], "candidate_sha256": receipt["candidate"]["sha256"], "triangles": {h["name"]: h["geometry"]["triangles"] for h in hands}}))


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--output-dir", type=Path, required=True)
    return result


if __name__ == "__main__":
    args = parser().parse_args()
    command_run(args)
