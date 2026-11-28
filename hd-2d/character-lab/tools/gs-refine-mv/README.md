# Manifest-driven bounded Metal GS refit

This tool is the master-003 one-case extension of the pinned, validated
`gs-refine` path. It imports its source/PLY helpers read-only and does not alter
the Metal renderer. Geometry, scales, rotations, row count/order, and cameras
remain fixed; only compatible PLY opacity and DC RGB may change.

The frozen Terra/Babylon camera convention is right-handed Y-up, azimuth 0 at
+Z, azimuth 90 at +X, and **positive elevation above**. Camera position is
`[r*cos(el)*sin(az), r*sin(el), r*cos(el)*cos(az)]`. Angles are declared in
degrees in the manifest and recorded in radians and matrices in receipts.

Files:

- `manifest.schema.json`: expected contract.
- `manifest.example.json`: exact four no-ink source crops/ROIs plus placeholders
  for the audited added reference and evaluation poses.
- `master-003/multiview-fit/fit-plan.json`: weights, learning rates, guards,
  checkpoint steps, and authorized PLY changes frozen before fitting.

Use the existing isolated environment:

```sh
.local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-refine-mv/gs_refine_mv.py preflight \
 --manifest <parent-owned-audited-manifest.json>

.local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-refine-mv/validate_gradients.py \
 --output hd-2d/character-lab/work/shared-art/master-003/multiview-fit/gradient-validation-v2.json

.local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-refine-mv/gs_refine_mv.py diagnose \
 --manifest <parent-owned-audited-manifest.json> --output-dir <fresh-dir>

.local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-refine-mv/gs_refine_mv.py fit \
 --manifest <parent-owned-audited-manifest.json> --output-dir <fresh-dir> \
 --gradient-validation hd-2d/character-lab/work/shared-art/master-003/multiview-fit/gradient-validation-v2.json \
 --input-audits-cleared --baseline-reviewed
```

`fit` is intentionally fixed at one 60-step trajectory and writes checkpoints
at 20/40/60. Evaluation cameras have no images and never enter loss. Existing
output directories are refused. Non-finite loss, gradients, or optimizer state
write the last finite state as a stopped checkpoint before the run fails. A
loss reduction never marks a candidate as adopted; the parent-owned 40-pose
Babylon review remains authoritative.

The earlier `gradient-validation.json` is preserved as raw evidence but used a
generic differentiable objective. `fit` accepts only the v2 receipt, which
finite-differences both logits through the exact frozen loss terms.
