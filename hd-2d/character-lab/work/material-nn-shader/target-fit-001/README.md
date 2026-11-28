# target-fit-001

This package preserves the selected 300-step, native-coordinate tile fit from
`attempt-005-native-tile/run`. It is a bounded recovery of the frozen R4
appearance toward four admitted S0 generated teachers. It does not change the
Gaussian geometry and is not an all-view art-quality success: all four diagonal
views retain serious inherited break-up.

## Reproduce the selected training run

Run from the repository root with the existing character-master Python
environment:

```sh
.local/character-master/gs-refine/venv/bin/python \
  hd-2d/character-lab/tools/material-nn-shader/target_fit/train.py \
  --cache hd-2d/character-lab/work/material-nn-shader/target-fit-001/cache \
  --checkpoint hd-2d/character-lab/work/nn-render/cycle-002/r4-learned8-500-001/joint-checkpoint.pt \
  --manifest hd-2d/character-lab/work/nn-render/cycle-002/teacher/manifest-train.json \
  --basis hd-2d/character-lab/work/nn-render/cycle-002/basis-001/metadata.json \
  --output hd-2d/character-lab/work/material-nn-shader/target-fit-001/reproduction-run \
  --steps 300 --train-size 256 --tile-center 80
```

The packaged `train-source.py` is the exact selected-run source, SHA-256
`85c5268f0584cec5595434480f5664e90aec1f357628033e7ad73f9d1f22089d`.
It imports `RenderCNN` and teacher loading from the fixed repository path
`hd-2d/character-lab/tools/gs-nn-render/experiment_v2/`. The frozen R4
checkpoint SHA-256 is
`e54ceeed9841b2156c80a31d34e683681872352d59ae33bd2d882cfdcb8ac7ec`;
the cache manifest SHA-256 is
`fb6be6f4d2aac558401607c8cfb0f2164b9d1ab5881a3b3ae96c322ace56fd46`.
The teacher manifest and basis hashes are recorded in `report.json`.

`cache-source.py` is the frozen source that created the exact 15-channel input
cache through the Metal renderer. Cache regeneration additionally depends on
the existing `experiment_v2` helpers, sidecar/basis inputs, frozen PLY, and an
MPS-capable Mac; its exact command-line interface is shown by
`python cache-source.py --help`. Training from the preserved cache is CPU-only.

## Result and checks

At the front view, valid-foreground L1 changed from `0.0138171` to `0.0132117`
and target-edge L1 from `0.0353091` to `0.0342677`. Both metrics also improved
at 90°, 180°, and 270°. Full-valid L1 improved at 0° and 180° but regressed
slightly at 90° (`0.0054170` to `0.0054335`) and 270° (`0.0053604` to
`0.0053895`); claims must remain metric-specific.

CPU step-0 replay of R4 was exact for six views and within one 8-bit LSB at 0°
and 90°. Metal cache generation reproduced the saved R4 front exactly. Reloading
the final checkpoint reproduced the output exactly (`reload_equal: true`). A
`+0.02` perturbation of learned descriptor input channel 7 changed output by
mean absolute `0.000537891`, maximum `0.0152630`, showing that the selected
network uses its descriptor input. Exact receipts and hashes are in
`report.json`, `cache/manifest.json`, and `package.json`.

## Attempt history

- `attempt-001` was stopped before step 25 and before a checkpoint after native
  batch-of-four CPU backward measured roughly 3–4 seconds per step.
- `attempt-002` was stopped after the flushed step-75 receipt when machine
  contention reduced it to roughly 2–4% CPU; it produced no candidate.
- `attempt-003-tile-benchmark` completed 10 steps but worsened front
  valid-foreground L1 to `0.0213888` and edge L1 to `0.0416600`.
- `attempt-004-tile-benchmark` completed 10 steps and remained worse than R4 at
  the front (`0.0140808` foreground, `0.0355952` edge).
- `attempt-005-native-tile` completed 300 steps and is the packaged candidate.

## Interpretation limits

The teachers cover only the four cardinal directions and are bounded generated
style supervision, not calibrated 3D truth. Diagonal views have no teacher or
ground-truth metric. RGB ink may extend outside Raw alpha while geometry and
Gaussian data remain unchanged. The 80-pixel tile objective scaled support
dilation to a 5-pixel kernel rather than the intended native-frame 13-pixel
support; no reported metric hides that limitation.

Open `index.html` directly for the self-contained offline comparison. It embeds
all display images and scripts and performs no network requests.
