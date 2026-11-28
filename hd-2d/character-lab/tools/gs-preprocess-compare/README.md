# Whole-body GS preprocessing comparison

This bounded M013 tool compares one audited flat four-view input in two ways:

- A reconstructs a new whole-body GS with the pinned LGM MPS wrapper.
- B keeps the frozen M001 GS position, scale, rotation, opacity, point count,
  and row order, and optimizes all points' DC RGB together.

The command is whole-model only. It has no hand indices, partitions, material
masks, confidence suppression, geometry fitting, opacity fitting, or legacy
modes. Existing complete A/B branches in the output directory are verified and
reused; partial evidence is never overwritten.

```sh
.local/character-master/gs-refine/venv/bin/python \
 hd-2d/character-lab/tools/gs-preprocess-compare/gs_preprocess_compare.py \
 --inputWholebodyPly hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-gs-v2.ply \
 --sourceSheet hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-tpose-views-v2.png \
 --flatSheet hd-2d/character-lab/work/shared-art/master-013/inputs/flat-views-v1.png \
 --outDir hd-2d/character-lab/work/shared-art/master-013/implementation/<fresh-run> \
 --flat-sheet-audit-cleared --projection-reviewed
```

B is frozen to direct RGB, Adam at `0.01`, 60 steps, and the mean of four
unfiltered full-resolution 256x256 RGB L1 losses plus a `0.005` RGB anchor. A
finite nonzero all-point RGB gradient is required before the first update. The
receipt separates parameter coverage, nonzero-gradient coverage, and actual
changed rows. `processed N/N` is not a visual-quality claim.

The standalone viewer embeds Original/A/B raw and all-point-gray GS assets. It
adds no lighting or outline. Only one whole-model GS is enabled per frame,
mouse/touch orbit changes the real camera, and `window.__gsCompare` exposes
fixed-pose capture with current-camera sort request/apply/idle/dirty,
extra-frame, actual-camera, and GPU-completion evidence.
