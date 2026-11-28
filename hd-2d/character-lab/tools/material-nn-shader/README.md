# Material-aware spatial NN painter

Current art status (2026-11-28): the user rejected `demo-001` because it does
not approach the target painting, lacks contours, and creates unwanted waist
highlights. Its technical operation is not an art improvement. Do not continue
the variance-only objective as the main direction. See
`../../work/material-nn-shader/STATUS.json` and the target-first comparison in
`../../work/material-nn-shader/review-001/`.

The description below documents the historical prototype, not an adopted
production painting method.

`train.py` builds the self-contained `demo-001` artifact. The adopted model is
a 15-channel spatial residual CNN over RGB, alpha, canonical XYZ, and eight
material probabilities. Its final convolution starts at zero and its RGB
residual is bounded. It never uses signed projected normals.

Training deliberately separates two valid signals:

- aligned self-supervision reconstructs an original training-art/material-
  atlas crop after deterministic flattening, quantization, and softening;
- unpaired full-view fitting uses cardinal GS renders and same-material art
  through class-aware nearest-neighbour frozen feature patches, material colour
  roles, and broad low-pass value-group statistics. Art is never asserted to
  be a pixel-aligned GS target.

The independent generated atlas and diagonal GS boxes remain holdout data. The
human GS scene inventory restricts inference to hair, skin, cloth, leather,
and metal; all eight classes remain active for atlas restoration. `report.json`
retains both raw eight-class and inventory-constrained metrics.

Run from the repository root with the project environment. The exact staged
commands and hashes used for the delivered checkpoint are in `report.json`.
Choose a fresh `--out` directory for any continuation; keep the delivered
model and comparison evidence unchanged.
For example, a bounded full-view continuation is:

```sh
.local/character-master/gs-refine/venv/bin/python \
  hd-2d/character-lab/tools/material-nn-shader/train.py \
  --device cpu --steps 0 --full-view-steps 160 \
  --warmstart hd-2d/character-lab/work/material-nn-shader/demo-001/attempt-003/checkpoint.pt \
  --out hd-2d/character-lab/work/material-nn-shader/demo-002
```

The delivered viewer uses real precomputed CNN frames at a reviewed global
gain of `0.38`; its slider interpolates from raw to that adopted output and
does not claim browser inference. Full-gain attempt evidence is preserved as
rejected evidence because it produced black and overbright extremes.

## Frozen perceptual feature source

The early feature extractor reproduces torchvision's SqueezeNet 1.1 layers
0–4 without importing torchvision. It loads the official
`squeezenet1_1-b8a52dc0.pth` weights and ImageNet normalization. Source:
<https://github.com/pytorch/vision/blob/main/torchvision/models/squeezenet.py>.
Torchvision is distributed under the BSD 3-Clause license:
<https://github.com/pytorch/vision/blob/main/LICENSE>.

The quality judge is only a balanced detector for unchanged painted patches
versus blur, noise, and washout. It is not an aesthetic score. Current art
limits are recorded honestly: highlights can look glossy/bloom-like, hair
remains comparatively flat, and the result does not reproduce the original
painting's full pixel-level character.

The delivered comparison controls are checked directly from the packaged
HTML with `node --test hd-2d/character-lab/tools/material-nn-shader/demo.test.mjs`.
This covers RGB interpolation, alpha, material focus, immutable input buffers,
offline payloads and model/source hashes. Browser-host access was unavailable;
these checks do not establish visual browser or mobile-device QA.
