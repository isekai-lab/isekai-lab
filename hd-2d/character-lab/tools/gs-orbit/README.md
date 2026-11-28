# Fixed spherical GS review

This is the legacy master-003 helper. Its fixed delay does not bind the saved framebuffer to an actual render generation or asynchronous Gaussian sort completion. Use `../gs-inspect/` for new defect-focused comparisons. Historical captures remain immutable; lack of adjacent duplicate images does not by itself prove temporal pose alignment.

Build an offline Babylon Gaussian viewer, record 40 known camera poses, and
compare two capture sets without changing their original evidence. All paths
below are relative to the repository root. Use fresh output directories.

```sh
node hd-2d/character-lab/tools/gs-orbit/build-viewer.mjs \
 --ply <baseline.ply> --candidate <candidate.ply> --out-dir <new-viewer-dir>

python3 hd-2d/character-lab/tools/gs-orbit/capture.py \
 --viewer <new-viewer-dir>/viewer.html --source-ply <baseline.ply> \
 --out-dir <new-baseline-captures>
```

`capture.py` captures the **baseline slot** only. Build a separate viewer with
the candidate as `--ply` before recording candidate frames. The candidate button
is for interactive comparison and does not change capture ownership. To reuse a
frozen protocol, supply `--protocol <protocol.json>` when building both viewers.

```sh
python3 hd-2d/character-lab/tools/gs-orbit/compare-captures.py \
 --baseline <new-baseline-captures> --candidate <new-candidate-captures> \
 --out-dir <new-paired-contact-sheet>
```

Camera convention: right-handed Y-up, target origin, azimuth 0 = camera +Z,
90 = +X; positive elevation = above. Default radius 2.6, vertical FOV 49.1°,
azimuths 0..315° every 45°, elevations -60/-30/0/30/60°. The 40 exact poses
are not full sphere coverage: poles and other elevations remain untested.

Capture requires installed Python Playwright and a Chromium executable. Set
`CHARACTER_QA_BROWSER` if auto-discovery does not find the existing Mac cache.
Headless SwiftShader verifies display and input behavior; it does not measure
physical-phone GPU performance. Do not install global dependencies implicitly.

Receipts record source/viewer/image hashes, camera actual vs expected, raw
384-square framebuffer images, page errors, external requests, and desktop/
portrait overflow. Contact-sheet creation fails if these checks fail. Original
failed attempts remain evidence. The paired-sheet helper separately validates
the raw images/protocol/cameras and reports any legacy UI caveat; separate UI QA
must establish the final viewer's behavior. None of these checks establishes art
quality, camera calibration of generated images, or automatic clipping detection.

Before fitting a generated angle, audit identity, pose, occlusion, overall
framing **and internal projected landmarks**. A nominal angle prompt is not
camera calibration. Preserve rejected images and do not mark their audit as
cleared merely to run the optimizer. See master-003's report and the gated
`../gs-refine-mv/` tool. Image generation and independent art decisions are
agent-operated stages, not an unattended automated loop.
