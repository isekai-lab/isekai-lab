# NN renderer experiment v2

This bounded cycle compares a 35,715-parameter seven-convolution CNN with a
294,723-parameter residual U-Net. Both receive exactly 49 channels:
RGB/alpha plus the same 45-channel encoded-XYZ Fourier basis. `post64` applies
Fourier encoding after XYZ projection; `pre64` consumes the basis projected
per Gaussian. Raw RGB/alpha remain intact everywhere for the residual skip;
only the 45 surface channels are exactly zero outside exported coverage.

The trainer accepts only the frozen four-cardinal `manifest-train.json`. It
validates all 16 basis rows and every RGB, alpha, pre64 and coverage hash before
training, but it never loads evaluation teachers. A batch of four contains all
four training views, so 2,000 updates are exactly 2,000 exposures per view.
The R0-R2 loss is equal-weight normalized valid-foreground teacher L1,
invalid-foreground Raw identity, all-background Raw identity, and output
TV at `0.005`. R3 may add signed target-edge matching with `--edge-weight`.

```sh
PY=.local/character-master/gs-refine/venv/bin/python
CYCLE=hd-2d/character-lab/work/nn-render/cycle-002

$PY hd-2d/character-lab/tools/gs-nn-render/experiment_v2/tests.py

# R0. Use a fresh output directory.
$PY hd-2d/character-lab/tools/gs-nn-render/experiment_v2/train.py \
  $CYCLE/teacher/manifest-train.json \
  --features $CYCLE/basis-001/metadata.json --output-dir FRESH_R0 \
  --arch cnn --feature-mode post64 --max-frequency 64 \
  --steps 2000 --batch-size 4 --device mps

# R1 changes only projection order; R2 changes only architecture.
# R1: --arch cnn  --feature-mode pre64 --max-frequency 64
# R2: --arch unet --feature-mode pre64 --max-frequency 64

# Run only after the train-only model choice is frozen.
$PY hd-2d/character-lab/tools/gs-nn-render/experiment_v2/infer.py \
  $CYCLE/teacher/manifest-eval.json FRESH_RUN/model.pt \
  --features $CYCLE/basis-001/metadata.json \
  --output-dir FRESH_INFERENCE --device mps
```

Training saves complete CPU checkpoints (including Adam state) at steps 375,
1,000 and 2,000, progress receipts, source/input hashes, first-gradient proof,
and an exact same-process four-view `weights_only` reload comparison. Inference
verifies the evaluation-to-training-manifest link, produces metrics only for
genuine admitted teachers, reports `null` metrics for novel angles, and times a
synchronized warmed model forward without PNG I/O. No result is an art-quality
adoption claim until the parent visual review is complete.

`learned_probe.py` is a separate joint-learning pilot: it keeps the original
Gaussian geometry fixed and optimizes eight descriptors per original PLY row
through three actual Metal color projections per camera. The CNN receives
Raw RGBA, fixed XYZ, eight projected descriptors and 34 zero channels. The
descriptor sidecar, row IDs, joint checkpoint and optimizer are saved together.
It uses seed 20261128 and a bounded 500-update budget, so it is not a matched
ablation against the 2,000-update fixed-feature runs.

```sh
$PY hd-2d/character-lab/tools/gs-nn-render/experiment_v2/learned_probe.py \
  --output-dir FRESH_PILOT --arch cnn --steps 500

# Safe default: inspect only the four training cameras first.
$PY hd-2d/character-lab/tools/gs-nn-render/experiment_v2/learned_infer.py \
  FRESH_PILOT/joint-checkpoint.pt --features $CYCLE/basis-001/metadata.json \
  --train-manifest $CYCLE/teacher/manifest-train.json \
  --output-dir FRESH_TRAIN_INSPECTION --train-only

# After freezing selection, replace --train-only with:
# --eval $CYCLE/teacher/manifest-eval.json
```

Cycle 002 completed five configurations and 16-view inference for each. The
learned descriptors reproduced hair and cape detail in the four training views,
but unseen angles developed fragmented lines and colored speckles. No candidate
passed the S0 visual floor across viewpoints. See
`../../../work/nn-render/cycle-002/comparison.html` and `evaluation.json` for the
preserved outcome; the original A1 PLY is unchanged.
