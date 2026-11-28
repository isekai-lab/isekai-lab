# Data-derived closed-hand GS initialization

This bounded tool replaces only the frozen master-001 hand ROI with an
equal-count, data-derived watertight surface and then fits only its DC RGB on
the pinned native Metal renderer. Every non-hand PLY row remains bitwise
unchanged. Surface centers, normals, tangent scales, and opacity remain fixed
throughout optimization, so the result cannot collapse back into the two
original sheets. The replacement ROI includes all rows in the bounded local
hand box, including low-opacity ghosts; only activated rows guide geometry and
only activated skin rows guide initialization colours.

The four loss targets are exact baseline renders from calibrated, hand-centred
front/back cameras. They preserve baseline appearance; they are not anatomical
ground truth. Top, side, and oblique views are deliberately excluded from the
loss and must be judged independently.

```sh
.local/character-master/gs-refine/venv/bin/python \
  hd-2d/character-lab/tools/gs-surface-init/gs_surface_init.py freeze \
  --output-dir hd-2d/character-lab/work/shared-art/master-005/surface-fit

.local/character-master/gs-refine/venv/bin/python \
  hd-2d/character-lab/tools/gs-surface-init/gs_surface_init.py fit \
  --run-dir hd-2d/character-lab/work/shared-art/master-005/surface-fit

.local/character-master/gs-refine/venv/bin/python \
  hd-2d/character-lab/tools/gs-surface-init/gs_surface_init.py validate \
  --run-dir hd-2d/character-lab/work/shared-art/master-005/surface-fit
```

`freeze` must complete before `fit`; both refuse existing outputs. The fit is
one fixed 60-step trajectory with checkpoints 0/20/40/60 and an exact-loss
finite-difference gradient check before optimization.
