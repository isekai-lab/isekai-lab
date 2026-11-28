# rig-001 implementation

Current frozen implementation candidate: `run-008/viewer.html`.

- The HTML is offline and embeds the unchanged 33,511-row source PLY plus the normalized skin sidecar.
- `run-008/rig.json` defines the native right-handed Y-up, +Z-forward skeleton and canonical ID contract.
- `run-008/weights.bin` uses one 20-byte row per source PLY row: `uint8 bone[4]`, followed by `float32LE weight[4]`. The SHA-256 is recorded in `checks.json` and `run-008/build-receipt.json`.
- T-pose reset copies the immutable Babylon-converted source buffer. Normal rendering preserves scale, RGB, alpha and all other fixed bytes; weight-debug mode is the explicit temporary RGB exception and returning to normal mode rebuilds from the immutable buffer.
- The latest-frame queue waits for the prior Gaussian texture/sort work before uploading another absolute-time pose. `captureFrame()` then requests and proves a fresh same-camera sort, waits an extra rendered frame and calls `gl.finish()`.

The cape is an approximate five-bone deformation of existing points, not cloth simulation or hidden body completion. Front gold/blue/red coat, sash and pouch rows are pelvis garments; only purple trouser and lower boot/foot materials follow the leg chains. `run-001` through `run-007` and both technical capture directories are preserved development evidence; they are not the current candidate.
