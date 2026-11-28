"""Connected palm/finger/thumb template and master-007 artifact builder."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from shapely import box, constrained_delaunay_triangles, union_all
from shapely.geometry import LineString, Polygon

import common


def capsule(start, end, radius: float):
    return LineString([start, end]).buffer(radius, quad_segs=4, cap_style="round", join_style="round")


def rounded_box(u0: float, w0: float, u1: float, w1: float, radius: float):
    return box(u0 + radius, w0 + radius, u1 - radius, w1 - radius).buffer(radius, quad_segs=4, join_style="round")


def derive_parameters(data: np.ndarray, hand: dict) -> dict:
    a = common.surface.arrays(data)
    guide = np.asarray(hand["geometry_guide_indices"], dtype=np.int64)
    points = a["means"][guide]
    side = int(hand["side"])
    u, y, z = side * points[:, 0], points[:, 1], points[:, 2]
    wrist_u, observed_tip = float(np.quantile(u, 0.02)), float(np.quantile(u, 0.98))
    center_y = float(np.median(y))
    half_width = max(float(np.quantile(np.abs(z - np.median(z)), 0.92)) * 0.92, 0.024)
    length = observed_tip - wrist_u
    finger_base = wrist_u + 0.40 * length
    radius = max(half_width * 0.225, 0.0052)
    centers = [-0.69 * half_width, -0.23 * half_width, 0.23 * half_width, 0.69 * half_width]
    tips = [finger_base + factor * (observed_tip - finger_base) for factor in (0.84, 0.96, 1.0, 0.90)]
    return {"side": side, "wrist_u": wrist_u, "observed_tip_u": observed_tip, "center_y": center_y, "half_width": half_width, "palm_end_u": wrist_u + 0.48 * length, "finger_base_u": finger_base, "finger_radius": radius, "finger_centers_w": centers, "finger_tip_u": tips, "thumb": {"start_u": wrist_u + 0.20 * length, "start_w": 0.72 * half_width, "end_u": wrist_u + 0.58 * length, "end_w": 1.38 * half_width, "radius": radius * 1.15, "world_direction": "+Z body-front for both mirrored-X T-pose hands"}, "wrist_overlap_u": wrist_u - max(0.008, 0.08 * length), "palm_half_thickness": max(float((np.quantile(y, 0.86) - np.quantile(y, 0.14)) / 2) * 0.62, 0.012), "finger_half_thickness": max(float((np.quantile(y, 0.78) - np.quantile(y, 0.22)) / 2) * 0.42, 0.007), "derivation": "Source envelope/center/thickness from activated baseline rows; fixed capsule scaffolds are a connected hand prior, not final anatomical truth."}


def hand_outline(p: dict) -> tuple[Polygon, list[dict]]:
    width, radius = p["half_width"], p["finger_radius"]
    length = p["observed_tip_u"] - p["wrist_u"]
    components = [("wrist_overlap", rounded_box(p["wrist_overlap_u"], -0.62 * width, p["wrist_u"] + 0.21 * length, 0.62 * width, min(0.004, width * 0.15))), ("palm", rounded_box(p["wrist_u"], -width, p["palm_end_u"], width, min(0.006, width * 0.22)))]
    for index, (center, tip) in enumerate(zip(p["finger_centers_w"], p["finger_tip_u"])):
        components.append((f"finger_{index + 1}", capsule((p["finger_base_u"], center), (tip, center), radius * (0.92 if index in (0, 3) else 1.0))))
    thumb = p["thumb"]
    components.append(("thumb", capsule((thumb["start_u"], thumb["start_w"]), (thumb["end_u"], thumb["end_w"]), thumb["radius"])))
    merged = union_all([geometry for _, geometry in components])
    if merged.geom_type != "Polygon" or not merged.is_valid or len(merged.interiors):
        raise common.ContractError(f"anatomical union is not one hole-free polygon: {merged.geom_type}")
    receipt = [{"name": name, "area": float(geometry.area), "bounds_u_w": list(map(float, geometry.bounds))} for name, geometry in components]
    return merged, receipt


def half_thickness(u: float, w: float, p: dict) -> float:
    start, end = p["finger_base_u"], p["palm_end_u"] + 0.25 * (p["observed_tip_u"] - p["palm_end_u"])
    t = float(np.clip((u - start) / max(end - start, 1e-6), 0, 1))
    thickness = (1 - t) * p["palm_half_thickness"] + t * p["finger_half_thickness"]
    thumb = p["thumb"]
    if w > 0.8 * p["half_width"] and u < thumb["end_u"] + thumb["radius"]:
        thickness = min(thickness, p["finger_half_thickness"] * 1.08)
    distal = float(np.clip((u - (p["observed_tip_u"] - 0.01)) / 0.015, 0, 1))
    return max(thickness * (1 - 0.18 * distal), 0.0055)


def extrude_outline(outline: Polygon, p: dict):
    triangles = [g for g in constrained_delaunay_triangles(outline).geoms if g.area > 1e-12 and outline.covers(g.representative_point())]
    if not triangles:
        raise common.ContractError("constrained triangulation produced no triangles")
    point_map, points = {}, []

    def point_id(point):
        key = (round(float(point[0]), 12), round(float(point[1]), 12))
        if key not in point_map:
            point_map[key] = len(points)
            points.append(key)
        return point_map[key]

    planar = [[point_id(c) for c in list(triangle.exterior.coords)[:-1]] for triangle in triangles]
    if any(len(face) != 3 for face in planar):
        raise common.ContractError("non-triangle in triangulation")
    boundary = [point_id(c) for c in list(outline.exterior.coords)[:-1]]
    points_array, count = np.asarray(points, dtype=np.float64), len(points)
    vertices = []
    for layer in (1, -1):
        for u, w in points_array:
            vertices.append([p["side"] * u, p["center_y"] + layer * half_thickness(float(u), float(w), p), w])
    faces = []
    for face in planar:
        faces.extend((face, [index + count for index in face[::-1]]))
    for index, a in enumerate(boundary):
        b = boundary[(index + 1) % len(boundary)]
        faces.extend(([a, b, b + count], [a, b + count, a + count]))
    faces_array = np.asarray(faces, dtype=np.int32)
    if p["side"] < 0:
        faces_array = faces_array[:, ::-1]
    vertices_array = np.asarray(vertices, dtype=np.float64)
    metrics = common.mesh_metrics(vertices_array, faces_array)
    metrics.update({"outline_area": float(outline.area), "outline_vertices": len(boundary), "planar_triangles": len(planar), "variable_thickness": True, "connected_components": 1, "holes": 0})
    return vertices_array, faces_array, metrics


def build_candidate(data: np.ndarray, basis_plan: dict):
    candidate, meshes, receipts = data.copy(), [], []
    for hand in basis_plan["hands"]:
        name = hand["name"]
        rows = np.asarray(hand["replacement_indices"], dtype=np.int64)
        parameters = derive_parameters(data, hand)
        outline, components = hand_outline(parameters)
        vertices, faces, geometry = extrude_outline(outline, parameters)
        samples, frames, face_ids, coverage = common.sample_mesh_with_coverage(vertices, faces, len(rows))
        color = common.flat_skin_color(data, hand["material_source_indices"])
        common.apply_samples(candidate, rows, samples, frames, color, coverage["tangent_scale"])
        meshes.append((name, vertices, faces))
        receipts.append({"name": name, "parameters": parameters, "components": components, "geometry": geometry, "coverage": coverage, "replacement_indices": rows.tolist(), "geometry_guide_indices": hand["geometry_guide_indices"], "material_source_indices": hand["material_source_indices"], "sample_source_face_indices": face_ids.tolist(), "flat_skin_rgb": color.tolist()})
    preservation = common.preservation_receipt(data, candidate, common.replacement_indices(basis_plan))
    return candidate, meshes, receipts, preservation


def command_run(args) -> None:
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    data, basis_plan = common.load_basis()
    derived = []
    for hand in basis_plan["hands"]:
        parameters = derive_parameters(data, hand)
        outline, components = hand_outline(parameters)
        derived.append({"name": hand["name"], "parameters": parameters, "components": components, "outline_wkb_sha256": hashlib.sha256(outline.wkb).hexdigest()})
    out.mkdir(parents=True)
    plan = {"status": "frozen_before_candidate_generation", "cycle": "master-007", "method": "connected_anatomical_capsule_union_variable_thickness_extrusion", "source": {"baseline_path": str(common.BASELINE.relative_to(common.ROOT)), "baseline_sha256": common.BASELINE_SHA, "roi_plan_path": str(common.M005_PLAN.relative_to(common.ROOT)), "roi_plan_sha256": common.M005_PLAN_SHA}, "derived_hands": derived, "sampling": {"replacement_rows": 1293, "one_marker_per_source_face_required": True, "opacity": common.SURFACE_OPACITY, "normal_scale": common.NORMAL_SCALE, "tangent_scale_bounds": list(common.TANGENT_SCALE_BOUNDS)}, "material": "one robust local-baseline flat skin RGB per hand; no appearance optimization in this geometry cycle", "fixed": ["all 33073 nonhand rows bitwise", "row count/order"], "quality_adopted": False}
    common.write_json(out / "frozen-plan.json", plan)
    candidate, meshes, hands, preservation = build_candidate(data, basis_plan)
    ply, obj = out / "candidate.ply", out / "anatomical-hand-source.obj"
    common.write_ply(ply, candidate)
    common.write_obj(obj, meshes)
    receipt = {"status": "candidate_generated_pending_stable_capture", "plan_sha256": common.sha256(out / "frozen-plan.json"), "candidate": {"path": ply.name, "sha256": common.sha256(ply), "bytes": ply.stat().st_size, "rows": len(candidate)}, "mesh": {"path": obj.name, "sha256": common.sha256(obj), "bytes": obj.stat().st_size}, "hands": hands, "preservation": preservation, "optimization": "none; this cycle isolates geometry initialization", "quality_adopted": False}
    common.write_json(out / "receipt.json", receipt)
    print(json.dumps({"status": receipt["status"], "output": str(out), "candidate_sha256": receipt["candidate"]["sha256"], "triangles": {h["name"]: h["geometry"]["triangles"] for h in hands}}))


def command_validate(args) -> None:
    out = args.output_dir.resolve()
    receipt = json.loads((out / "receipt.json").read_text())
    for key in ("candidate", "mesh"):
        if common.sha256(out / receipt[key]["path"]) != receipt[key]["sha256"]:
            raise common.ContractError(f"artifact drift: {key}")
    if not receipt["preservation"]["preserved_nonhand_bytes_bitwise"] or receipt["preservation"]["preserved_nonhand_rows"] != 33073:
        raise common.ContractError("nonhand preservation mismatch")
    for hand in receipt["hands"]:
        geometry, coverage = hand["geometry"], hand["coverage"]
        if geometry["boundary_edges"] or geometry["nonmanifold_edges"] or geometry["euler_characteristic"] != 2 or geometry["connected_components"] != 1:
            raise common.ContractError(f"mesh topology failed: {hand['name']}")
        if coverage["source_face_coverage_fraction"] != 1:
            raise common.ContractError(f"coverage failed: {hand['name']}")
    print(json.dumps({"status": "pass", "candidate_sha256": receipt["candidate"]["sha256"], "mesh_sha256": receipt["mesh"]["sha256"], "nonhand_rows": receipt["preservation"]["preserved_nonhand_rows"]}))


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    sub = result.add_subparsers(dest="command", required=True)
    for name, function in (("run", command_run), ("validate", command_validate)):
        command = sub.add_parser(name)
        command.add_argument("--output-dir", type=Path, required=True)
        command.set_defaults(func=function)
    return result


if __name__ == "__main__":
    arguments = parser().parse_args()
    arguments.func(arguments)
