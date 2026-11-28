# GS rig parts experiment

This bounded viewer consumes `avatar-001` body/cape PLYs and `bind-v2` sidecars. It imports the sealed rig-001 dual-quaternion math, bone array, and base clips rather than maintaining a second deformation implementation.

Build into a fresh versioned directory:

```sh
node hd-2d/character-lab/tools/gs-rig-parts/build.mjs --out-dir hd-2d/character-lab/work/shared-art/rig-002/implementation/run-001
```

The standalone Japanese `viewer.html` exposes `window.__gsRigParts` and the compatibility alias `window.__gsRig`. `captureFrame()` waits for the requested pose upload, a current-camera fresh global sort, clean worker flags, a null delayed texture update, an extra rendered frame, and `gl.finish()`.

Generated hands are explicitly geometry prototypes, not final adopted character art. They are dense analytic Gaussian ellipsoid/capsule surfaces and never triangle/surface-mesh rendering.
