# Whole-body GS illustration trial (M012)

This is a bounded experiment, not a production material or intrinsic-albedo solver. The rendered character and auxiliary eligibility pass are Gaussian splats. No character triangle mesh is drawn. Geometry, scale, rotation, density and per-point opacity are fixed; runtime RGB alone changes.

The final M012 artifact is `work/shared-art/master-012/implementation/runtime-v5/viewer.html`. It is an offline single HTML with embedded inputs and Babylon license. Drag or touch-drag to orbit, wheel or pinch to change distance, and use a fixed-view button to restore a calibrated camera. Original restores source; Base is approximate color normalization and skin continuity; Lighting includes Base; Brush uses Original; Combined includes both. Legacy M011 modes retain their separate default strength `.52`; new modes use `.38`.

## Rebuild from frozen inputs

Run from repository root, using a **new** output directory. Do not overwrite sealed runs.

```sh
node hd-2d/character-lab/tools/gs-body-illustration/build.mjs \
  --ply hd-2d/character-lab/work/shared-art/master-010/implementation/densified-candidate.ply \
  --fields hd-2d/character-lab/work/shared-art/master-012/implementation/appearance-v1/appearance-fields.bin \
  --frozen hd-2d/character-lab/work/shared-art/master-012/implementation/appearance-v1/frozen-appearance.json \
  --protocol hd-2d/character-lab/work/shared-art/master-012/protocol.json \
  --legacy-hand hd-2d/character-lab/work/shared-art/master-011/implementation/hand-normals.json \
  --art hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-tpose-views-v2.png \
  --out-dir /private/tmp/gs-body-new-build
```

`generate_fields.py` produces position-PCA normal and palette/spatial-mask diagnostics. `render_normal_diagnostics.py` and `make_mask_review_sheet.py` produce offline review sheets. `freeze_appearance.py` intentionally pins the approved V4 field SHA; a new research cycle must explicitly approve its own inputs rather than silently replace them. These helpers use existing NumPy/SciPy/Pillow/Torch and the local `gs-surface-init` reader; no package or model installation is involved.

`probe.py` is a browser diagnostic using existing Playwright Chromium. Its CLI requires `--viewer`, new `--out-dir`, `--m010-body` (saved body-front PNG), and `--m011-reference-dir`. It emits 15 saved technical frames plus an auxiliary RTT readback and UI screenshots. Reserve a cumulative budget before rerunning; M012 exceeded its planned 32-readback cap through failed retries, recorded in `master-012/protocol-deviations.json`. Do not run another probe merely to reproduce this completed loop.

## Evidence and capture contract

`window.__gsInspect` exposes `setMode`, `setLight`, `setBrushStrength`, `setPose`, `snapshot`, `captureFrame` and `readAuxiliaryProof`. `captureFrame` requires a fixed protocol pose and settled appearance. Both main and auxiliary GS passes must request and apply a fresh sort for the actual camera, with idle/dirty checks, an additional rendered frame, and GPU completion. Manual orbit is inspected through actual camera position and target, not relabelled as a calibrated capture.

Set **all** light parameters per test. Zero light in Lighting must equal Base exactly; zero Brush is compared with Original at the frozen compositor tolerance. Never compare a legacy frame after inheriting opposite-light or zero-strength test state. The four final M011 legacy comparisons are pixel exact.

M012 final technical evidence is `implementation/probe-v6/probe-receipt.json`; art captures and independent reviews are separate. Earlier failed builds/probes remain available. Body normals and material masks are approximate, baked shading/ink is only partly normalized, semantic interior strokes are not reconstructed, and continuous-animation quality/FPS are unmeasured.
