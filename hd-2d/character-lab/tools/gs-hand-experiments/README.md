# Five-cycle hand experiment engine

This directory owns the new master-006..010 implementation helpers. Each
cycle freezes its own inputs and method before writing a candidate, preserves
the 34,366-row contract, and proves all 33,073 non-hand rows unchanged.

- `flat_material.py`: master-006 palette-only flat hand albedo on unchanged
  master-005 geometry.
- `anatomical.py`: master-007 connected wrist/palm/four-finger/thumb capsule
  prior, converted to a watertight variable-thickness mesh and sampled with a
  marker on every source face.
- `control_palette.py`: additive master-007 correction that keeps its geometry
  byte-identical while applying the exact master-006 palette for a controlled
  shape comparison.
- `guide_atlas.py`: calibrated hand-only Metal renders with camera matrices,
  alpha bounds, and wrist/palm/finger/thumb landmarks for later audited input
  work. The clipped first attempt is retained; `guide-atlas-v2` is the accepted
  unclipped framing.
- `rounded_prior.py`: C4 compact proportions and rounded interior-thickness
  prior, with shared-edge BFS winding repair and positive RHS signed volume.
- `density.py`: approved C5 pure-GS append-only density experiment. It retains
  all C4 rows and scales, then adds deterministic detail-weighted samples on
  the unchanged offline source surface.
- `hybrid_export.py`: canceled proposal retained as evidence only. User
  steering forbids runtime mesh mixing, and its command refuses execution.
  `test_hybrid_export.py` is likewise marked skipped/canceled. No hybrid export
  or runtime-mesh presentation was executed or used.

Appearance and shape-fit methods are frozen only after their parent-owned
reference audits are available. The capsule construction is a scaffold prior,
not a claim of final anatomical truth.
