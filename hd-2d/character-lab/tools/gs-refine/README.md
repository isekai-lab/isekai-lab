# Opacity-only Metal GS refinement

Uses MIT-licensed `metal-gauss` pinned at `e2405889cf600e8fdeb605c0e48ddbe3ca2fedca`.
The CLI uses its own bounded binary PLY reader/writer, so the renderer's
optional training/PLY-loader dependency is not part of this refinement path.

## Pinned local setup

No global package installation is needed. From the repository root:

```sh
mkdir -p .local/character-master/gs-refine
git clone https://github.com/nandometzger/metal-gauss.git \
  .local/character-master/gs-refine/metal-gauss
git -C .local/character-master/gs-refine/metal-gauss checkout --detach \
  e2405889cf600e8fdeb605c0e48ddbe3ca2fedca
git -C .local/character-master/gs-refine/metal-gauss status --short
python3 -m venv --system-site-packages .local/character-master/gs-refine/venv
.local/character-master/gs-refine/venv/bin/python -m pip install ninja==1.13.0
```

The final status command must print nothing. The validated environment was
Python 3.11.9, torch 2.9.1, Ninja 1.13.0, on MPS. Runtime compilation stays in
`.local/character-master/gs-refine/torch_extensions`. See `provenance.json` for
source hashes, licenses, and isolation details.

## Baseline and gradient validation

Run with the isolated environment and cache:

```sh
PYTHONPATH=.local/character-master/gs-refine/metal-gauss \
 .local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-refine/gs_refine.py diagnose \
 --output-dir hd-2d/character-lab/work/shared-art/master-002/implementation/baseline-metal

.local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-refine/validate_opacity_gradient.py
```

Refinement is held until the multiview audit and baseline alignment review are
explicitly cleared. It requires both `--input-audit-cleared` and
`--alignment-reviewed`, accepts only 20, 60, or 120 steps, and refuses an existing
output directory. Geometry, scales, rotations, RGB, and cameras remain fixed;
only compatible-Ply opacity logits are optimized. Export retains all input
rows in their original order with every non-opacity field bitwise unchanged;
visibility suppression is recorded without hard pruning. See `fit-plan.json` for the
frozen loss and camera contract. Native Metal renders are diagnostics, not a
substitute for the separate Babylon review.

The corrected Gate-B region treatment is frozen in `fit-plan-v2.json`. The
profile hand/forearm rectangle is `[108,80,150,115]` in both side views, with
RGB and silhouette weight 0.1. A fresh corrected 60-step reproduction is:

```sh
.local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-refine/gs_refine.py refine \
 --steps 60 --input-audit-cleared --alignment-reviewed \
 --output-dir hd-2d/character-lab/work/shared-art/master-002/implementation/<fresh-name>
```

`refine-smoke-020` and `refine-bounded-120` are preserved first-plan evidence:
their profile hand rectangles were wrong. The 120-step result was additionally
rejected after native render review because it introduced dark side-view debris
despite lower training loss. `refine-amended-060` uses the corrected rectangles
but is only a technical comparison candidate; it also requires independent
Babylon review. No run is automatically selected by loss.
