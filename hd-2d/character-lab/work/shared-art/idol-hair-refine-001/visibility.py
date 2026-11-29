"""CPU Gaussian-splat visibility attribution for the Idol hair refinement.

The projection and blend rules deliberately mirror the local ``metal_gauss``
renderer used by ``avatar-2d-gs-001``: wxyz rotations, exponential scales,
the 0.3-pixel EWA low-pass filter, pixel centres at ``(x+.5, y+.5)``, and
front-to-back alpha compositing.  This is an attribution pass, not a general
image renderer: it only visits the bounding rectangle of nonzero labels, but
every valid splat remains an occluder.  Within that rectangle its per-splat
pixel work is restricted by the Metal backend's 16-pixel tile-bin bounds.

``attribute`` returns one row per input vertex and three columns:

* 0: labels 0 and 3 (ignored / other) inside the rendered rectangle;
* 1: selected tuft (label 1);
* 2: protected ear, face, or front hair (label 2).

Each entry is the sum over matching pixels of ``T_before * alpha_at_pixel``.
It is therefore a visibility-weighted alpha mass, rather than an area
fraction; a splat can contribute more than one because it can cover many
pixels.  Pixels outside the nonzero-label rectangle are intentionally not
counted.
"""

from __future__ import annotations

import numpy as np


_REQUIRED = (
    "x", "y", "z", "opacity", "scale_0", "scale_1", "scale_2",
    "rot_0", "rot_1", "rot_2", "rot_3",
)
_ALPHA_FLOOR = 1.0 / 255.0
_NEAR = 0.01
_FAR = 100.0
_BLUR = 0.3


def _fields(vertices: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Extract raw LGM/Idol Gaussian PLY fields as float64 arrays."""
    vertices = np.asarray(vertices)
    names = vertices.dtype.names
    if names is None:
        raise TypeError("vertices must be a structured raw Gaussian PLY array")
    missing = [name for name in _REQUIRED if name not in names]
    if missing:
        raise ValueError(f"vertices missing required PLY fields: {missing}")
    means = np.column_stack([vertices[name] for name in ("x", "y", "z")]).astype(np.float64)
    logits = np.asarray(vertices["opacity"], dtype=np.float64)
    scales = np.exp(np.column_stack([vertices[name] for name in ("scale_0", "scale_1", "scale_2")]))
    quats = np.column_stack([vertices[name] for name in ("rot_0", "rot_1", "rot_2", "rot_3")]).astype(np.float64)
    return means, logits, scales, quats


def _rotation_wxyz(quats: np.ndarray) -> np.ndarray:
    """Normalise PLY wxyz quaternions and return their rotation matrices."""
    norm = np.linalg.norm(quats, axis=1, keepdims=True)
    # torch_ref clamps the divisor; its algebra consequently maps an all-zero
    # quaternion to the identity matrix (the same result as the formula here).
    q = quats / np.maximum(norm, 1e-12)
    w, x, y, z = q.T
    return np.stack((
        1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
        2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
        2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
    ), axis=1).reshape(-1, 3, 3)


def _image_size(intrinsics: np.ndarray) -> tuple[int, int]:
    """Recover receipt framebuffer size from its principal point convention."""
    width = int(round(2.0 * float(intrinsics[0, 2])))
    height = int(round(2.0 * float(intrinsics[1, 2])))
    if width <= 0 or height <= 0:
        raise ValueError("intrinsics must use positive principal-point image dimensions")
    return width, height


def _prepared(vertices: np.ndarray, intrinsics: np.ndarray, w2c: np.ndarray):
    """Shared renderer-equivalent projection details, including validity/radius."""
    intrinsics = np.asarray(intrinsics, dtype=np.float64)
    w2c = np.asarray(w2c, dtype=np.float64)
    if intrinsics.shape != (3, 3) or w2c.shape != (4, 4):
        raise ValueError("intrinsics must be (3,3) and w2c must be (4,4)")
    if not np.isfinite(intrinsics).all() or not np.isfinite(w2c).all():
        raise ValueError("intrinsics and w2c must be finite")
    fx, fy, cx, cy = intrinsics[0, 0], intrinsics[1, 1], intrinsics[0, 2], intrinsics[1, 2]
    if fx <= 0 or fy <= 0:
        raise ValueError("intrinsics focal lengths must be positive")
    width, height = _image_size(intrinsics)
    means, logits, scales, quats = _fields(vertices)
    rotation = _rotation_wxyz(quats)
    scaled_rotation = rotation * scales[:, None, :]
    cov3d = scaled_rotation @ np.swapaxes(scaled_rotation, 1, 2)

    camera_rotation = w2c[:3, :3]
    p_cam = means @ camera_rotation.T + w2c[:3, 3]
    depth = p_cam[:, 2]
    zc = np.maximum(depth, _NEAR)
    xy = np.column_stack((fx * p_cam[:, 0] / zc + cx, fy * p_cam[:, 1] / zc + cy))

    # This is the same off-axis Jacobian clamp as torch_ref.project.
    lim_x = 1.3 * (0.5 * width / fx)
    lim_y = 1.3 * (0.5 * height / fy)
    tx = np.clip(p_cam[:, 0] / zc, -lim_x, lim_x) * zc
    ty = np.clip(p_cam[:, 1] / zc, -lim_y, lim_y) * zc
    zero = np.zeros_like(zc)
    jacobian = np.stack((
        np.stack((fx / zc, zero, -fx * tx / (zc * zc)), axis=1),
        np.stack((zero, fy / zc, -fy * ty / (zc * zc)), axis=1),
    ), axis=1)
    transform = jacobian @ camera_rotation
    cov2d = transform @ cov3d @ np.swapaxes(transform, 1, 2)
    cov2d += _BLUR * np.eye(2, dtype=np.float64)
    a, b, c = cov2d[:, 0, 0], cov2d[:, 0, 1], cov2d[:, 1, 1]
    determinant = a * c - b * b
    safe_det = np.maximum(determinant, 1e-12)
    inverse = np.stack((c / safe_det, -b / safe_det, -b / safe_det, a / safe_det), axis=1).reshape(-1, 2, 2)
    mid = 0.5 * (a + c)
    radius = 3.0 * np.sqrt(np.maximum(mid + np.sqrt(np.maximum(mid * mid - safe_det, 0.0)), 1e-12))
    valid = ((depth > _NEAR) & (depth < _FAR) & (determinant > 1e-12)
             & (radius < max(width, height))
             & (xy[:, 0] + radius > 0) & (xy[:, 0] - radius < width)
             & (xy[:, 1] + radius > 0) & (xy[:, 1] - radius < height))
    opacity = np.where(logits >= 0, 1.0 / (1.0 + np.exp(-logits)), np.exp(logits) / (1.0 + np.exp(logits)))
    return xy, depth, inverse, radius, valid, opacity, width, height


def project(vertices: np.ndarray, intrinsics: np.ndarray, w2c: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Project raw PLY vertices to ``(xy[N,2], depth[N], inverse_covariance[N,2,2])``.

    All three arrays are float64.  As in the renderer, callers should regard
    points outside its near/far/frustum tests as non-rasterizable; this compact
    API intentionally returns projection data without a separate validity mask.
    """
    xy, depth, inverse, *_ = _prepared(vertices, intrinsics, w2c)
    return xy, depth, inverse


def attribute(vertices: np.ndarray, intrinsics: np.ndarray, w2c: np.ndarray, labels: np.ndarray) -> np.ndarray:
    """Return float64 ``(N,3)`` visibility-weighted alpha attribution.

    ``labels`` is a uint8 ``(H,W)`` image using 0 ignore, 1 selected tuft,
    2 protected, and 3 other.  Labels 0 and 3 both accrue to output column 0.
    All splats rasterize as occluders even when their own contribution lands in
    a protected or ignored column.
    """
    labels = np.asarray(labels)
    if labels.ndim != 2 or labels.dtype != np.uint8:
        raise TypeError("labels must be a 2-D uint8 array")
    xy, depth, inverse, radius, valid, opacity, width, height = _prepared(vertices, intrinsics, w2c)
    if labels.shape != (height, width):
        raise ValueError(f"labels shape {labels.shape} does not match camera image {(height, width)}")
    out = np.zeros((len(xy), 3), dtype=np.float64)
    meaningful = labels != 0
    if not meaningful.any():
        return out
    yy, xx = np.nonzero(meaningful)
    x0, x1 = int(xx.min()), int(xx.max()) + 1
    y0, y1 = int(yy.min()), int(yy.max()) + 1
    classes = np.where(labels[y0:y1, x0:x1] == 1, 1, np.where(labels[y0:y1, x0:x1] == 2, 2, 0)).reshape(-1)
    grid_y, grid_x = np.mgrid[y0:y1, x0:x1]
    pixels = np.column_stack((grid_x.reshape(-1) + 0.5, grid_y.reshape(-1) + 0.5))
    transmittance = np.ones(len(pixels), dtype=np.float64)

    # Stable depth sorting follows the tile-list contract.  Full-image validity
    # remains important: it preserves the renderer's giant-splat rejection.
    # Metal's active backend bins with fixed 16x16 tiles, before its exact
    # alpha-floor test.  Restricting this CPU pass to the same contiguous tile
    # rectangle avoids testing every ROI pixel for every splat without dropping
    # any pixel the backend would have considered.
    tile = 16
    indices = np.flatnonzero(valid)
    floor_tiles = np.floor((xy[indices] - radius[indices, None]) / tile) * tile
    ceil_tiles = (np.floor((xy[indices] + radius[indices, None]) / tile) + 1) * tile
    lower = np.maximum(floor_tiles, (x0, y0)).astype(int)
    upper = np.minimum(ceil_tiles, (x1, y1)).astype(int)
    visible = np.flatnonzero(np.all(lower < upper, axis=1))
    order = visible[np.argsort(depth[indices[visible]], kind="stable")]
    for slot in order:
        index = indices[slot]
        px0, py0 = lower[slot]
        px1, py1 = upper[slot]
        local_x0, local_x1 = px0 - x0, px1 - x0
        local_y0, local_y1 = py0 - y0, py1 - y0
        local = (np.arange(local_y0, local_y1)[:, None] * (x1 - x0)
                 + np.arange(local_x0, local_x1)[None, :]).reshape(-1)
        chosen_pixels = pixels[local]
        dx = chosen_pixels[:, 0] - xy[index, 0]
        dy = chosen_pixels[:, 1] - xy[index, 1]
        conic = inverse[index]
        power = -0.5 * (conic[0, 0] * dx * dx + 2.0 * conic[0, 1] * dx * dy + conic[1, 1] * dy * dy)
        alpha = np.minimum(0.999, opacity[index] * np.exp(power))
        active = transmittance[local] >= 1e-4
        alpha[(power > 0.0) | (alpha < _ALPHA_FLOOR) | ~active] = 0.0
        if not alpha.any():
            continue
        weight = transmittance[local] * alpha
        out[index] += np.bincount(classes[local], weights=weight, minlength=3)[:3]
        transmittance[local] *= 1.0 - alpha
    return out
