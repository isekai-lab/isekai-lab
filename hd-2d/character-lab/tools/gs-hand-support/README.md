# Append-only hand surface support probe

This tool freezes and generates the single master-004 hand candidate. It
preserves every baseline row and appends sparse, skin-coloured dorsal, palmar,
and fingertip support derived from the existing hand splats. It does not fit
the unreliable profile-hand targets and does not modify the Metal renderer.

The commands are intentionally separate. `freeze` writes all semantic indices,
local surface measurements, row parameters, and baseline gap metrics before
`generate` may create evidence:

```sh
python3 hd-2d/character-lab/tools/gs-hand-support/gs_hand_support.py freeze \
  --output hd-2d/character-lab/work/shared-art/master-004/hand-support/frozen-plan.json

python3 hd-2d/character-lab/tools/gs-hand-support/gs_hand_support.py freeze-inspection \
  --inspection-receipt hd-2d/character-lab/work/shared-art/master-004/inspection/captures-baseline-003/capture-receipt.json \
  --gpu-attestation hd-2d/character-lab/work/shared-art/master-004/inspection/gpu-attestation004.json \
  --output hd-2d/character-lab/work/shared-art/master-004/hand-support/baseline-evidence.json

python3 hd-2d/character-lab/tools/gs-hand-support/gs_hand_support.py generate \
  --plan hd-2d/character-lab/work/shared-art/master-004/hand-support/frozen-plan.json \
  --baseline-evidence hd-2d/character-lab/work/shared-art/master-004/hand-support/baseline-evidence.json \
  --metric-addendum hd-2d/character-lab/work/shared-art/master-004/hand-support/metric-addendum.json \
  --output hd-2d/character-lab/work/shared-art/master-004/hand-support/candidate.ply \
  --receipt hd-2d/character-lab/work/shared-art/master-004/hand-support/receipt.json
```

All commands refuse existing destinations. The paths above document the completed, immutable case; choose fresh output paths when reproducing it. `metric-addendum.json` is a parent-authored pre-generation measurement/acceptance policy, not an automatically inferred art decision. This wrapper is pinned to the master-004 baseline, not a general arbitrary-avatar repair tool. Geometry-support metrics are
diagnostic only; independent targeted renders decide whether the bridge closes
the gap without making a primitive-looking mitten, plate, or swollen wrist.
