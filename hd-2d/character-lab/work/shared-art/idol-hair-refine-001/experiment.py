"""Select one tuft by visible splat contribution, then render a local edit."""

import argparse
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw
from plyfile import PlyData
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation
import torch

from visibility import attribute, project

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "idol-lgm-001"))
from compare import capture, idol_camera, load_idol

XYZ = ("x", "y", "z")
CARDINAL = ("front", "plus-x", "back", "minus-x")
CROP = (200, 12, 446, 226)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_text())


def write(path, record):
    path.write_text(json.dumps(record, indent=2) + "\n")


def smooth(value):
    value = np.clip(value, 0.0, 1.0)
    return value * value * (3.0 - 2.0 * value)


def camera_arrays(review, view):
    frame = review["frames"][f"idol-{view}"]
    return np.array(frame["intrinsics"]), np.array(frame["w2c"])


def labels_for(plan, view):
    mask = Image.new("L", (plan["size"], plan["size"]))
    draw = ImageDraw.Draw(mask)
    for name, value in (("tuft_polygons", 1), ("protected_polygons", 2)):
        if view in plan[name]:
            draw.polygon([tuple(point) for point in plan[name][view]], fill=value)
    return np.asarray(mask)


def annotate(source, labels):
    frame = np.array(source.convert("RGB"), dtype=np.float64)
    for value, color in ((1, (10, 220, 235)), (2, (244, 85, 125))):
        pixels = labels == value
        frame[pixels] = 0.60 * frame[pixels] + 0.40 * np.array(color)
    return Image.fromarray(frame.astype(np.uint8))


def image(path):
    with Image.open(path) as opened:
        return opened.convert("RGB")


def coverage(path):
    with Image.open(path.with_name(f"{path.stem}-alpha.png")) as opened:
        return np.asarray(opened).copy() >= 128


def extend_coverage(vertices, moved, displacement, stretch):
    scale_names = ("scale_0", "scale_1", "scale_2")
    quat_names = ("rot_0", "rot_1", "rot_2", "rot_3")
    quaternions = np.column_stack([vertices[name][moved] for name in quat_names])
    scales = np.column_stack([vertices[name][moved] for name in scale_names]).astype(np.float64)
    axes = Rotation.from_quat(quaternions, scalar_first=True).as_matrix()
    radii_axes = axes * np.exp(scales)[:, None, :]
    extension = stretch * displacement[moved]
    covariance = radii_axes @ radii_axes.transpose(0, 2, 1) + extension[:, :, None] * extension[:, None, :]
    eigenvalues, basis = np.linalg.eigh(covariance)
    basis[:, :, 0] *= np.linalg.det(basis)[:, None]
    rotations = Rotation.from_matrix(basis).as_quat(scalar_first=True)
    for axis, name in enumerate(scale_names):
        vertices[name][moved] = 0.5 * np.log(eigenvalues[:, axis])
    for axis, name in enumerate(quat_names):
        vertices[name][moved] = rotations[:, axis]


def montage(path, rows, crop=CROP):
    capture.save_chart(path, rows, crop=crop,
                       tile=(crop[2] - crop[0], crop[3] - crop[1]))


def at(vertices, index):
    return np.array([vertices[name][index] for name in XYZ], dtype=np.float64)


def view_xy(point, camera):
    intrinsics, w2c = camera
    in_camera = w2c[:3, :3] @ point + w2c[:3, 3]
    projected = intrinsics @ in_camera
    return projected[:2] / projected[2]


def plot_save(splats, camera, size, path):
    tensors = tuple(torch.as_tensor(value, dtype=torch.float32) for value in camera)
    with torch.inference_mode():
        rgb, alpha, _ = capture.render(splats, *tensors, size)
    capture.gs.save_image(path, rgb)
    alpha = np.rint(255 * np.clip(alpha.detach().cpu().numpy(), 0, 1)).astype(np.uint8)
    Image.fromarray(alpha).save(path.with_name(f"{path.stem}-alpha.png"))


def make_projection(vertices, cameras, masks):
    points = {}
    scores = {}
    for view, camera in cameras.items():
        points[view], _, _ = project(vertices, *camera)
        scores[view] = attribute(vertices, *camera, masks[view])
        print(f"Measured visible splat contributions: {view}", flush=True)
    return points, scores


def select(plan, vertices, cameras, masks):
    side, rear = plan["side"], plan["rear"]
    points, scores = make_projection(vertices, cameras, masks)
    side_tip, rear_tip = np.array(plan["side_tip_xy"]), np.array(plan["rear_tip_xy"])
    side_xy, rear_xy = points[side], points[rear]
    evidence = [
        score[:, 1] / np.maximum(score.sum(axis=1), 1e-9) for score in (scores[side], scores[rear])
    ]
    visibility = np.minimum(scores[side][:, 1], scores[rear][:, 1])
    protected = np.maximum.reduce([score[:, 2] for score in scores.values()])
    support = (visibility >= 0.06) & (np.minimum(*evidence) >= 0.10) & (protected < 0.025)
    side_ramp = smooth((side_xy[:, 0] - plan["side_root_x"]) / (side_tip[0] - plan["side_root_x"]))
    rear_ramp = smooth((plan["rear_root_x"] - rear_xy[:, 0]) / (plan["rear_root_x"] - rear_tip[0]))
    center_y = smooth(1 - np.abs(side_xy[:, 1] - side_tip[1]) / 26)
    mask_ramp = smooth(np.minimum(*evidence) / 0.65)
    weights = np.where(support, side_ramp * rear_ramp * center_y * mask_ramp, 0.0)
    weights[weights < 0.015] = 0
    if np.count_nonzero(weights) < 6:
        raise ValueError(f"Only {np.count_nonzero(weights)} splats pass two-view selection")

    candidates = np.flatnonzero(weights > 0)
    distances = (np.linalg.norm(side_xy[candidates] - side_tip, axis=1)
                 + np.linalg.norm(rear_xy[candidates] - rear_tip, axis=1))
    index = int(candidates[np.argmin(distances)])
    if float(distances.min()) > 36:
        raise ValueError("No selected splat is close to the tip in both cameras")
    origin = at(vertices, index)
    goals = {
        view: view_xy(origin, cameras[view]) + np.array(plan[f"{key}_shift_xy"])
        for view, key in ((side, "side"), (rear, "rear"))
    }
    fit = least_squares(
        lambda offset: np.concatenate([view_xy(origin + offset, cameras[v]) - goal for v, goal in goals.items()]),
        np.zeros(3),
    )
    if not fit.success or np.max(np.abs(fit.fun)) > 3.0:
        raise ValueError(f"Tip shift is inconsistent between cameras: {fit.fun}")
    # The nearest splat gets the requested shift; higher-weight neighbors are capped at it.
    displacement = np.minimum(1.0, weights / weights[index])[:, None] * fit.x
    summary = {
        "selected_splats": int(np.count_nonzero(weights)),
        "tip_splat_row": index,
        "tip_selection_distance_px": float(distances.min()),
        "tip_displacement_xyz": fit.x.tolist(),
        "tip_targets_px": {view: target.tolist() for view, target in goals.items()},
        "tip_reprojection_error_px": {view: float(np.linalg.norm(view_xy(origin + fit.x, cameras[view]) - goal))
                                      for view, goal in goals.items()},
        "selected_protected_visible_alpha_px_max": float(protected[weights > 0].max()),
        "contribution": {"minimum_tuft_alpha_px_each_view": 0.06, "minimum_tuft_fraction_each_view": 0.10,
                         "maximum_protected_alpha_px_per_view_exclusive": 0.025},
    }
    return origin, fit.x, displacement, summary


def mark_move(frame, start, end):
    frame = frame.copy()
    draw = ImageDraw.Draw(frame)
    x, y = start
    draw.ellipse((x - 2, y - 2, x + 2, y + 2), fill="#2ce5ff", outline="#112e35")
    x, y = end
    draw.line([tuple(start), tuple(end)], fill="#1ad3e9", width=2)
    draw.line((x - 3, y, x + 3, y), fill="#1ad3e9", width=2)
    draw.line((x, y - 3, x, y + 3), fill="#1ad3e9", width=2)
    return frame


def propose(args, review):
    plan = read(args.plan)
    size = int(review["orbit"]["size"])
    if plan["size"] != size:
        raise ValueError("Annotation resolution differs from review")
    cameras = {view: camera_arrays(review, view) for view in CARDINAL}
    masks = {view: labels_for(plan, view) for view in CARDINAL}
    model = PlyData.read(args.ply)
    vertices = model["vertex"].data
    origin, tip_move, displacement, summary = select(plan, vertices, cameras, masks)
    moved = np.any(displacement != 0, axis=1)
    args.output.mkdir(parents=True, exist_ok=False)
    np.save(args.output / "displacement.npy", displacement, allow_pickle=False)
    splats, _ = load_idol(args.ply, args.output / "render-compatible.ply", torch.device("mps"))
    highlight = dict(splats)
    highlight["colors"] = splats["colors"].clone()
    highlight["colors"][torch.as_tensor(moved, device="mps")] = torch.tensor((0.06, 0.85, 1.0), device="mps")
    rows = []
    for view, camera in cameras.items():
        source = image(args.review / f"idol-{view}.png")
        Image.fromarray(masks[view]).save(args.output / f"mask-{view}.png")
        output = args.output / f"selected-{view}.png"
        plot_save(highlight, camera, size, output)
        projection = mark_move(source, view_xy(origin, camera), view_xy(origin + tip_move, camera))
        rows.append([(f"{view} | tuft and protection", annotate(source, masks[view])),
                     (f"{view} | selected splats", image(output)),
                     (f"{view} | tip displacement", projection)])
    montage(args.output / "selection.png", rows)
    summary["baseline_sha256"] = sha(args.ply)
    summary["source_review_sha256"] = sha(args.review / "receipt.json")
    summary["plan_sha256"] = sha(args.plan)
    summary["displacement_sha256"] = sha(args.output / "displacement.npy")
    write(args.output / "receipt.json", summary)
    print(json.dumps(summary, indent=2))


def apply(args, review):
    # A proposal is tied to the exact input rows and the saved camera/annotation.
    proposal = read(args.proposal / "receipt.json")
    plan = read(args.plan)
    for name, path in (("baseline_sha256", args.ply), ("plan_sha256", args.plan),
                       ("source_review_sha256", args.review / "receipt.json"),
                       ("displacement_sha256", args.proposal / "displacement.npy")):
        if proposal[name] != sha(path):
            raise ValueError(f"Proposal changed: {path}")
    displacement = np.load(args.proposal / "displacement.npy", allow_pickle=False)
    model = PlyData.read(args.ply)
    vertices = model["vertex"].data
    if displacement.shape != (len(vertices), 3) or not np.isfinite(displacement).all():
        raise ValueError("Invalid row displacements")
    moved = np.any(displacement != 0, axis=1)
    for axis, name in enumerate(XYZ):
        vertices[name][moved] += displacement[moved, axis]
    if args.stretch:
        extend_coverage(vertices, moved, displacement, args.stretch)
    args.output.mkdir(parents=True, exist_ok=False)
    candidate_path = args.output / "hero.ply"
    model.write(candidate_path)
    device = torch.device("mps")
    candidate, _ = load_idol(candidate_path, args.output / "render-compatible.ply", device)
    base, _ = capture.gs.load_splats(args.proposal / "render-compatible.ply", device)
    camera_metadata = review["orbit"]
    size = int(camera_metadata["size"])
    rows = []
    metrics = {}
    cameras = {view: camera_arrays(review, view) for view in CARDINAL + ("plus-35", "minus-35")}
    for view, angle in (("plus-135", 135), ("minus-135", -135)):
        cameras[view] = idol_camera(camera_metadata["idol_yaw_radians"], 0., camera_metadata["idol_radius"],
                                    camera_metadata["fovy_degrees"], np.array(camera_metadata["idol_center"]),
                                    size, angle)
    for view, camera in cameras.items():
        baseline_path = args.review / f"idol-{view}.png"
        if not baseline_path.exists():
            baseline_path = args.output / f"baseline-{view}.png"
            plot_save(base, camera, size, baseline_path)
        destination = args.output / f"candidate-{view}.png"
        plot_save(candidate, camera, size, destination)
        before, after = image(baseline_path), image(destination)
        metrics[view] = {}
        if view in CARDINAL:
            mask = labels_for(plan, view) == 2
            delta = np.abs(np.asarray(before, dtype=np.int16) - np.asarray(after, dtype=np.int16))
            metrics[view] = {"max_protected_rgb_delta": int(delta[mask].max()),
                             "mean_protected_rgb_delta": float(delta[mask].mean()),
                             "protected_pixels_rgb_delta_gt_3": int(np.any(delta[mask] > 3, axis=1).sum())}
        if view == plan["side"]:
            baseline_coverage, result_coverage = coverage(baseline_path), coverage(destination)
            y = np.arange(max(0, plan["side_tip_xy"][1] - 24), plan["side_tip_xy"][1] + 25)
            x = np.arange(size)
            before_edge = (baseline_coverage[y] * x).max(axis=1)
            after_edge = (result_coverage[y] * x).max(axis=1)
            peak = int(np.argmax(after_edge - before_edge))
            metrics[view]["right_edge_peak_row"] = int(y[peak])
            metrics[view]["right_edge_before_after"] = [int(before_edge[peak]), int(after_edge[peak])]
        rows.append([(f"{view} | baseline", before), (f"{view} | moved splats", after)])
    montage(args.output / "comparison.png", rows)
    report = {"candidate_sha256": sha(candidate_path), "proposal_sha256": sha(args.proposal / "receipt.json"),
              "changed_vertex_rows": int(moved.sum()), "directional_stretch": args.stretch, "metrics": metrics}
    write(args.output / "receipt.json", report)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("propose", "apply"))
    parser.add_argument("ply", type=Path)
    parser.add_argument("review", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--plan", default=HERE / "tuft.json", type=Path)
    parser.add_argument("--proposal", type=Path)
    parser.add_argument("--stretch", type=float, default=0.0,
                        help="Extend splat coverage in the direction of its motion, in fractions of the motion")
    args = parser.parse_args()
    if not 0 <= args.stretch <= 1:
        parser.error("--stretch must be between 0 and 1")
    review = read(args.review / "receipt.json")
    if review["idol_ply_sha256"] != sha(args.ply):
        raise ValueError("Input PLY differs from the one rendered in the review")
    if args.stage == "propose":
        propose(args, review)
    elif args.proposal is None:
        parser.error("apply requires --proposal")
    else:
        apply(args, review)
