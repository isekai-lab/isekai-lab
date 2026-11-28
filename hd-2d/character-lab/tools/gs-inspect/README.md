# GS targeted inspection v2

For new captures use `../gs-inspect-stable/`, which proves the final camera sort request ID has been applied. This legacy helper and historical captures remain available for reproduction.

Build an offline, inline Babylon Gaussian-splat diagnostic viewer. It derives bounds and frozen body, face, and hand targets from the baseline PLY; it does not modify a PLY or judge art adoption.

```sh
node hd-2d/character-lab/tools/gs-inspect/build.mjs --ply hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-gs-v2.ply --out-dir <fresh-viewer-dir>
python3 hd-2d/character-lab/tools/gs-inspect/capture.py --viewer <fresh-viewer-dir>/viewer.html --out-dir <fresh-capture-dir> --source-ply hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-gs-v2.ply
```

To make a separately versioned comparison viewer, add `--candidate candidate.ply --protocol <frozen-viewer-dir>/protocol.json` at build time and use a new output directory. The `--protocol` option reuses frozen baseline targets rather than deriving targets from a candidate. The fixed-capture camera is a FreeCamera with a Z-up look basis at exact poles, avoiding an undefined Y-up pole orientation. Mouse/touch control changes the camera look only; every capture uses a button pose and records actual-vs-expected position, target, and forward-direction alignment. Raw capture frames are PNGs from `canvas.toDataURL`, never DOM screenshots.


Use fresh paths in place of the placeholders. Historical master-004 build/capture
001 and 002 are failed attempts; do not run their paths or overwrite them.
For a combined viewer, capture the candidate with `--variant candidate` and
`--source-ply <candidate.ply>`; the receipt checks the active input hash.

The current barrier waits for actual render generations, WebGL completion, and
the mesh's global depth-sort-settled state where available. The master-004
short outlier probe also confirmed exact repeat stability. **This is not a
formal current-camera sort-request proof.** The pinned Babylon worker has
per-camera `sortRequestId` / `sortAppliedId`; the next capture hardening must
force a new request after the final pose and wait for that exact request to be
applied before rendering/readback. `mesh.isReady()` alone is insufficient after
the first render. Keep this limitation explicit when reviewing old sets.

The final master-004 evidence uses baseline003, candidate001, and a separately
preserved one-pose settled outlier check. It does not replace historical raw
frames with later ones. No capture pass is an art-quality pass.
